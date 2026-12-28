#!/usr/bin/env python3
"""farbe.py – großräumige Farbe der feinen Luftbilder (z13–z15) vereinheitlichen.

Aufruf:  python3 -I werkzeug/farbe.py koessen      (nach luftbild.py; liest bild-roh/, schreibt bild/)
         python3 -I werkzeug/farbe.py pustertal --nur-dunst   (schreibt nur dunst.json, Bezug für Nachbarregionen)

Problem: Orthofotos stammen aus verschiedenen Flugjahren und Jahreszeiten (Bayern fleckig, Tirol heller als Salzburg,
Frühjahrsschnee am Kaiser). Die groben Stufen z11/z12 sind Sentinel-2 cloudless (einheitlich, an basemap.at angeglichen).
Lösung: Farbe aus Sentinel-2, Zeichnung aus dem Orthofoto. Beide werden auf der z13-Ebene (64 Pixel je Kachel, ≈ 50 m) zu einem
Gesamtbild zusammengesetzt und auf ≈ 200 m geglättet; das Verhältnis S2/Ortho je Farbkanal ist ein weiches Korrekturfeld, mit dem
jede Kachel z13–z15 multipliziert wird. Weil das Feld aus EINEM Gesamtbild stammt, gibt es keine Kachelnähte, und der Übergang
von z12 (Sentinel-2) zu z13 springt farblich nicht.

Dunst (Claude 27.12.2026): Beide Quellen tragen einen bläulichen Sockel aus Luftstreuung (dunkelste 0,5 % des Orthofotos ≈ RGB
17/27/30 statt fast Schwarz). Würde man erst aufhellen, hellte man den Dunst mit auf: schattige Latschen- und Waldhänge wurden grau-lila
statt dunkelgrün. Daher zuerst den Sockel abziehen (linear, je Kanal, 90 % des 0,5-%-Perzentils, z11–z15) – die Textur soll die
Bodenfarbe zeigen, den Dunst rechnet das Spiel selbst nach Entfernung. Danach gleicht das Feld die Helligkeit voll an, den Farbton
gar nicht mehr (sonst färbte das Sentinel-Bild Kalk und Latschen rosa und Dorfflächen magenta – die beiden Quellen haben
verschieden viel grünen Dunst).

Vegetation im Schatten (Claude 27.12.2026): Dunkle Partien des Orthofotos haben keine verlässliche Farbe mehr (Wald im Mittel blau:
Farbton 0,69/1,07/1,23 statt 0,64/1,14/0,72 in der Sonne; fünfmal mehr Waldpixel sind dunkel als sonnig). Wo WorldCover Vegetation
meldet (bedeckung.png aus werkzeug/bedeckung.mjs), der Hang flacher als ≈ 50° ist (steiler wächst kaum etwas – dort Fels, den
WorldCover hier ebenfalls als „Baum“ führt) und ein Bildpunkt dunkel und farbarm ist, bekommt er den Farbton sonniger Vegetation
(gemessen an den Kössener z15-Bildern) bei gleicher Helligkeit. Helle Flächen (Wege, Kies, Fels) bleiben unberührt.

Schatten entblauen (Claude 27.12.2026): Im Südtiroler Orthofoto (Rohbild, ohne Angleich) erscheinen Fels und heller Kalkschutt im
Schatten kräftig kobaltblau (Himmelslicht; Gadertal, Seceda-Nordwand). Bildpunkte mit Blauüberschuss (B − max(R, G)) / Y über
0,10 … 0,45 verlieren bis zu 80 % ihrer Farbe Richtung Grau gleicher Helligkeit; ein leichter kühler Stich bleibt. Wasser (WorldCover 80)
ist ausgenommen. Wald und Wiese haben keinen Blauüberschuss und bleiben unberührt.
"""
import importlib.util, json, math, os, struct, sys, time
from PIL import Image, ImageFilter, ImageMath

GEBIET = sys.argv[1] if len(sys.argv) > 1 else "koessen"
spec = importlib.util.spec_from_file_location("luftbild", os.path.join(os.path.dirname(os.path.abspath(__file__)), "luftbild.py"))
lb = importlib.util.module_from_spec(spec); spec.loader.exec_module(lb)
K = lb.KACHELN
G = 64            # Pixel je z13-Kachel im Korrekturfeld
GLAETTUNG = 4     # Gauß-Radius in Feldpixeln (≈ 200 m)
DUNST_ANTEIL = 0.9
FARBTON = 0.0     # erlaubte Abweichung des Farbtons vom Helligkeitsverhältnis


def lin(v):
    v /= 255.0
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def srgb(l):
    l = max(0.0, min(1.0, l))
    return 255.0 * (12.92 * l if l <= 0.0031308 else 1.055 * l ** (1 / 2.4) - 0.055)


def perzentil(hist, p):
    n, acc = sum(hist), 0
    for i, h in enumerate(hist):
        acc += h
        if acc >= n * p:
            return i
    return 255


def dunst_lut(hists):
    """Tabelle (3×256) für Image.point: linear den Dunstsockel je Kanal abziehen, Weiß bleibt Weiß."""
    lut = []
    for k in range(3):
        d = lin(float(perzentil(hists[k * 256:(k + 1) * 256], 0.005))) * DUNST_ANTEIL
        lut += [round(srgb((lin(float(v)) - d) / (1.0 - d))) for v in range(256)]
    return lut


# Farbton (linear, je Kanal geteilt durch die Helligkeit Y) sonniger Vegetation, gemessen an bild/15 (Kössen, 27.12.2026)
ZIEL_BAUM = (0.637, 1.136, 0.718)
ZIEL_GRAS = (0.630, 1.145, 0.652)
VEG = {10: 1.0, 20: 1.0, 30: 1.0, 40: 0.8, 90: 1.0, 100: 0.6}     # WorldCover-Klasse → Vegetationsanteil


def glatt(e, a, b, x):
    t = e["min"](e["max"]((x - a) / (b - a), 0.0), 1.0)
    return t * t * (3.0 - 2.0 * t)


def hangfaktor(z, x, y):
    """512²-Bild (F): 1 bis ≈ 42° Hangneigung, 0 ab 55° (aus den 65×65 Höhen der Kachel)."""
    h = struct.unpack("<4225H", open(f"{K}/h/{z}/{x}/{y}.u16", "rb").read())
    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + 0.5) / 2 ** z))))
    sp = 40075016.686 * math.cos(math.radians(lat)) / 2 ** z / 64
    f = Image.new("F", (65, 65)); p = f.load()
    for j in range(65):
        for i in range(65):
            i0, i1, j0, j1 = max(0, i - 1), min(64, i + 1), max(0, j - 1), min(64, j + 1)
            gx = (h[j * 65 + i1] - h[j * 65 + i0]) / 10 / ((i1 - i0) * sp)
            gz = (h[j1 * 65 + i] - h[j0 * 65 + i]) / 10 / ((j1 - j0) * sp)
            g = math.degrees(math.atan(math.hypot(gx, gz)))
            t = min(1.0, max(0.0, (g - 42.0) / 13.0))
            p[i, j] = 1.0 - t * t * (3.0 - 2.0 * t)
    return f.resize((512, 512), Image.BILINEAR)


def vegetation_retten(aus, veg, baum, hang):
    """aus: drei L-Bilder (sRGB); veg/baum: L-Masken 0–255; hang: F 0–1. Gibt drei L-Bilder zurück."""
    l = [ImageMath.lambda_eval(lambda e: (e["a"] / 255.0) ** 2.2, a=c.convert("F")) for c in aus]
    Y = ImageMath.lambda_eval(lambda e: e["r"] * 0.2126 + e["g"] * 0.7152 + e["b"] * 0.0722, r=l[0], g=l[1], b=l[2])
    w = ImageMath.lambda_eval(lambda e: e["v"] / 255.0 * e["h"]
                              * (1.0 - glatt(e, 1.15, 1.45, e["g"] / e["max"](e["max"](e["r"], e["b"]), 0.0001)))
                              * (1.0 - glatt(e, 0.05, 0.11, e["y"])) * 0.85,
                              v=veg.convert("F"), h=hang, r=l[0], g=l[1], b=l[2], y=Y)
    neu = []
    for k in range(3):
        zb, zg = ZIEL_BAUM[k], ZIEL_GRAS[k]
        neu.append(ImageMath.lambda_eval(
            lambda e: (e["min"](e["l"] * (1.0 - e["w"]) + e["y"] * (zg + (zb - zg) * e["t"] / 255.0) * e["w"], 1.0)) ** (1 / 2.2) * 255.0 + 0.5,
            l=l[k], w=w, y=Y, t=baum.convert("F")).convert("L"))
    return neu


def kacheln(z):
    """alle Kacheln der Stufe z ohne Doppelte (mehrere Rechtecke einer Region)"""
    return sorted({(x, y) for s in lb.stufen if s["z"] == z for x in range(s["x"][0], s["x"][1] + 1) for y in range(s["y"][0], s["y"][1] + 1)},
                  key=lambda k: (k[1], k[0]))


ENTBLAUEN = 0.8   # Anteil des Blauüberschusses im Schatten, der wegkommt
# Falle (27.12.2026): Pillow schneidet beim Umwandeln F → L ab statt zu runden (99,7 → 99). Jeder Umweg über Gleitkomma dunkelte so
# 109 von 256 Stufen um 1 ab (drei Umwege → im Mittel ≈ 1,3 Stufen dunkler). Deshalb überall „+ 0.5“ vor convert("L").


def schatten_entblauen(aus, wasser):
    """aus: drei L-Bilder (sRGB); wasser: L-Maske 0–255. Blaustichige Bildpunkte (außer Wasser) Richtung Grau gleicher Helligkeit."""
    l = [ImageMath.lambda_eval(lambda e: (e["a"] / 255.0) ** 2.2, a=c.convert("F")) for c in aus]
    Y = ImageMath.lambda_eval(lambda e: e["r"] * 0.2126 + e["g"] * 0.7152 + e["b"] * 0.0722, r=l[0], g=l[1], b=l[2])
    w = ImageMath.lambda_eval(lambda e: glatt(e, 0.10, 0.45, (e["b"] - e["max"](e["r"], e["g"])) / e["max"](e["y"], 0.004))
                              * ENTBLAUEN * (1.0 - e["m"] / 255.0), r=l[0], g=l[1], b=l[2], y=Y, m=wasser.convert("F"))
    return [ImageMath.lambda_eval(lambda e: (e["min"](e["c"] * (1.0 - e["w"]) + e["y"] * e["w"], 1.0)) ** (1 / 2.2) * 255.0 + 0.5,
                                  c=l[k], w=w, y=Y).convert("L") for k in range(3)]


def main():
    t0 = time.time()
    # Gesamtbild über die Hülle der z13-Rechtecke (Lücken der Hülle bleiben schwarz, dort gibt es keine Kacheln)
    k13 = kacheln(13)
    x0, x1, y0, y1 = min(k[0] for k in k13), max(k[0] for k in k13), min(k[1] for k in k13), max(k[1] for k in k13)
    W, H = (x1 - x0 + 1) * G, (y1 - y0 + 1) * G
    lut = json.load(open(f"{K}/farbangleich.json")).get("sentinel2")
    ortho = Image.new("RGB", (W, H)); s2 = Image.new("RGB", (W, H))
    ho = hs = None
    for x, y in k13:
        o = Image.open(f"{K}/bild-roh/13/{x}/{y}.jpg").convert("RGB")
        s = lb.mosaik("s2", 13, x, y)
        if lut:
            s = s.point(lut)
        ho = o.histogram() if ho is None else [a + b for a, b in zip(ho, o.histogram())]
        hs = s.histogram() if hs is None else [a + b for a, b in zip(hs, s.histogram())]
        ortho.paste(o.resize((G, G), Image.BOX), ((x - x0) * G, (y - y0) * G)); s2.paste(s.resize((G, G), Image.BOX), ((x - x0) * G, (y - y0) * G))
    dunst_o, dunst_s = dunst_lut(ho), dunst_lut(hs)
    print(f"Gesamtbilder {W}×{H}, {lb.zaehler}; Dunstsockel Ortho {[perzentil(ho[k*256:(k+1)*256], 0.005) for k in range(3)]}, "
          f"Sentinel-2 {[perzentil(hs[k*256:(k+1)*256], 0.005) for k in range(3)]}  ({time.time() - t0:.0f} s)", flush=True)
    json.dump({"ortho": dunst_o, "sentinel2": dunst_s}, open(f"{K}/dunst.json", "w"))
    if "--nur-dunst" in sys.argv:                    # nur den Sockel für Nachbarregionen („farbBezug“) ablegen, Bilder bleiben unberührt
        return
    bezug = lb.gebiet.get("farbBezug")
    if bezug:                                        # gleicher Sockel wie in der Nachbarregion, sonst springt die Fernsicht an der Naht
        dunst_s = json.load(open(f"{lb.DATEN}/kacheln/{bezug}/dunst.json"))["sentinel2"]
        print(f"Dunstsockel Sentinel-2 aus {bezug}", flush=True)
    ortho, s2 = ortho.point(dunst_o), s2.point(dunst_s)
    ob = ortho.filter(ImageFilter.GaussianBlur(GLAETTUNG)); sb = s2.filter(ImageFilter.GaussianBlur(GLAETTUNG))
    # Verhältnis je Kanal; +8 dämpft dunkle Stellen (Schatten, Wald). Helligkeit voll, Farbton nur ±FARBTON um das
    # Helligkeitsverhältnis; Grenzen gegen Ausreißer
    hell = lambda b: ImageMath.lambda_eval(lambda e: e["r"] * 0.299 + e["g"] * 0.587 + e["b"] * 0.114,
                                           r=b.getchannel(0).convert("F"), g=b.getchannel(1).convert("F"), b=b.getchannel(2).convert("F"))
    fh = ImageMath.lambda_eval(lambda e: e["min"](e["max"]((e["s"] + 8) / (e["o"] + 8), 0.5), 2.0), s=hell(sb), o=hell(ob))
    feld = []
    for k in range(3):
        f = ImageMath.lambda_eval(lambda e: (e["s"] + 8) / (e["o"] + 8), s=sb.getchannel(k).convert("F"), o=ob.getchannel(k).convert("F"))
        f = ImageMath.lambda_eval(lambda e: e["h"] * e["min"](e["max"](e["f"] / e["h"], 1.0 - FARBTON), 1.0 + FARBTON), f=f, h=fh)
        feld.append(f)
    # zur Kontrolle: Feld als Bild (1.0 = Grau 128)
    Image.merge("RGB", [ImageMath.lambda_eval(lambda e: e["f"] * 128, f=f).convert("L") for f in feld]).save(f"{K}/farbfeld.png")
    bed = Image.open(f"{K}/bedeckung.png")
    bed_veg = bed.point([round(255 * VEG.get(v, 0.0)) for v in range(256)])
    bed_baum = bed.point([255 if v in (10, 20) else 0 for v in range(256)])
    bed_wasser = bed.point([255 if v == 80 else 0 for v in range(256)])
    n = 0
    # grobe Stufen (Sentinel-2 wie in luftbild.py, hier zusätzlich ohne Dunst)
    for z in (11, 12):
        for x, y in kacheln(z):
            b = lb.mosaik("s2", z, x, y)
            if lut:
                b = b.point(lut)
            b.point(dunst_s).save(f"{K}/bild/{z}/{x}/{y}.jpg", "JPEG", quality=84, optimize=True)
            n += 1
        print(f"  z{z} fertig, {n} Kacheln  ({time.time() - t0:.0f} s)", flush=True)
    for z in (13, 14, 15):
        teil = 2 ** (z - 13)
        for x, y in kacheln(z):
            fx, fy, w = (x / teil - x0) * G, (y / teil - y0) * G, G / teil
            kan = Image.open(f"{K}/bild-roh/{z}/{x}/{y}.jpg").convert("RGB").point(dunst_o).split()
            aus = []
            for k in range(3):
                r = feld[k].transform((512, 512), Image.EXTENT, (fx, fy, fx + w, fy + w), Image.BILINEAR)
                aus.append(ImageMath.lambda_eval(lambda e: e["a"] * e["r"] + 0.5, a=kan[k].convert("F"), r=r).convert("L"))
            bx, by, bw = (x / teil - x0) * 256, (y / teil - y0) * 256, 256 / teil
            veg = bed_veg.transform((512, 512), Image.EXTENT, (bx, by, bx + bw, by + bw), Image.BILINEAR)
            baum = bed_baum.transform((512, 512), Image.EXTENT, (bx, by, bx + bw, by + bw), Image.BILINEAR)
            aus = vegetation_retten(aus, veg, baum, hangfaktor(z, x, y))
            wasser = bed_wasser.transform((512, 512), Image.EXTENT, (bx, by, bx + bw, by + bw), Image.BILINEAR)
            aus = schatten_entblauen(aus, wasser)
            ziel = f"{K}/bild/{z}/{x}/{y}.jpg"
            os.makedirs(os.path.dirname(ziel), exist_ok=True)
            Image.merge("RGB", aus).save(ziel, "JPEG", quality=84, optimize=True)
            n += 1
        print(f"  z{z} fertig, {n} Kacheln  ({time.time() - t0:.0f} s)", flush=True)


if __name__ == "__main__":
    main()
