#!/usr/bin/env python3
"""Eingebackene Schatten der Befliegung finden (Claude 29.12.2026).

Aufruf:  python3 -I werkzeug/schatten.py <gebiet>            (nach luftbild/schnee/bedeckung/wasser, vor farbe.py)

Ein Orthofoto trägt Licht und Schatten seiner Aufnahme. Bei tiefer Sonne (AGEA 2024: Pelmo, Pala, Civetta) liegen ganze Nordkare fast schwarz oder
türkis im Bild, auch wenn im Spiel im Juli mittags die Sonne darauf scheint – der Schatten zählt dann doppelt. Die Textur soll nur die Bodenfarbe
tragen, den Schatten rechnet das Spiel (welt/bergschatten.js).

Maßstab ist Sentinel-2 cloudless (Sommermittel, Sonne hoch, viel kleinere Schatten): Wo das Orthofoto gegenüber Sentinel-2 deutlich dunkler ist, als es
für dieselbe Bodenklasse ringsum üblich ist, UND dunkler als besonnter Boden dieser Klasse, liegt Schatten. Beides muss zutreffen: Nur der Vergleich
mit Sentinel-2 hielte gemähte Wiesen und Äcker für Schatten, nur die Dunkelheit den dunklen Vulkanfels.

Auch Sentinel-2 (Überflug gegen 11 Uhr) zeigt steile Nordhänge im Schatten. Dort, und nur dort (Höhenmodell, sonnenlage()), gilt als Soll wenigstens
UNTEN Stufen unter besonntem Boden derselben Klasse; sonst blieben mitten im aufgehellten Kar rauchig dunkle Flecken.

Verglichen wird in Blendenstufen (log2 der linearen Helligkeit) auf Medianbildern (≈ 45 m; der Median hält Schattenkanten scharf, keine Höfe).
Ergebnis: kacheln/<gebiet>/schatten/13/x/y.png, R = Anhebung (Stufen × 60), G = Helligkeit, die der Boden in der Sonne hätte (sRGB), B = kahl (255 = Fels, Schutt).
Kacheln ohne Schatten haben keine Datei. Es wird nur angehoben, nie abgedunkelt; Wasser (OSM) bleibt unberührt.
"""
import importlib.util, json, math, multiprocessing, os, shutil, struct, subprocess, sys, time
from functools import lru_cache
from PIL import Image, ImageChops, ImageFilter

spec = importlib.util.spec_from_file_location("farbe", os.path.join(os.path.dirname(os.path.abspath(__file__)), "farbe.py"))
farbe = importlib.util.module_from_spec(spec); spec.loader.exec_module(farbe)
lb, K = farbe.lb, farbe.K

JE_STUFE = 28                                    # Grauwerte je Blendenstufe
AB, STEIGUNG, HOECHST = 0.38, 0.95, 4.2          # Schatten ab 0,38 Stufen Abstand; davon bis zu 95 % ausgleichen, höchstens 4,2 Stufen
UNTEN = 0.8
ORT_HOECHST = 1.4                                # Orte im Schattenkern: nur so weit, wie im Bild noch Zeichnung steckt (farbe.VERSTAERKT); auf Sonnenhelligkeit gehoben standen sie als Nebelflecken im Hang (Val Trompia, 01.01.2027)
SONNE = (0.260, 0.558, 0.788)                    # Richtung zur Sonne beim Überflug von Sentinel-2 im Sommermittel (Ost, Süd, oben): Azimut 155°, Höhe 52°
RAND = 24                                        # Pixel Überlappung mit den Nachbarkacheln für alle Filter (Median 7 + 5, Maximum 3, Weichzeichner 3); teilbar durch 4
Q = 512 + 2 * RAND
KERN = (RAND, RAND, RAND + 512, RAND + 512)      # die Kachel selbst; bis 30.12.2026 filterten die letzten Schritte ohne Überlappung, Schattenkanten sprangen am Kachelrand
GRUPPE = {10: 0, 20: 1, 30: 1, 40: 1, 90: 1, 100: 1}      # WorldCover: 0 Wald, 1 Grün, sonst 2 Offenes (Fels, Schutt, Ort; auch „Wasser“: das ist oft nur Schatten, echtes kommt aus OSM)
LOG = [round(min(255.0, max(0.0, 255.0 + JE_STUFE * math.log2(max(farbe.lin(float(v)), 0.0018))))) for v in range(256)]
UNLOG = [round(farbe.srgb(2.0 ** ((v - 255.0) / JE_STUFE))) for v in range(256)]

k13 = farbe.kacheln(13)
x0, y0 = min(k[0] for k in k13), min(k[1] for k in k13)
nx, ny = max(k[0] for k in k13) - x0 + 1, max(k[1] for k in k13) - y0 + 1
alle = set(k13)


def tabellen():
    """Dunstsockel wie in farbe.py (aus allen z13-Bildern der Region)"""
    lut = json.load(open(f"{K}/farbangleich.json")).get("sentinel2")
    d = json.load(open(f"{K}/dunst.json")); bezug = lb.gebiet.get("farbBezug")
    s = json.load(open(f"{lb.DATEN}/kacheln/{bezug}/dunst.json"))["sentinel2"] if bezug else d["sentinel2"]
    return d["ortho"], lut, s


@lru_cache(maxsize=90)
def logbilder(x, y):
    """Helligkeit von Orthofoto und Sentinel-2 in Blendenstufen; fehlende Nachbarn: None"""
    if (x, y) not in alle:
        return None
    p = f"{K}/schatten-tmp/{x}-{y}"               # Zwischenablage auf der Platte: der zweite Durchgang braucht jede Kachel für neun Nachbarn
    if os.path.exists(p):
        d = open(p, "rb").read(); return tuple(Image.frombytes("L", (512, 512), d[i:i + 262144]) for i in (0, 262144))
    do, lut, ds = TAB
    s = lb.mosaik("s2", 13, x, y); s = (s.point(lut) if lut else s).point(ds)
    o, s = farbe.rohbild(13, x, y).point(do).convert("L").point(LOG), s.convert("L").point(LOG)
    open(p, "wb").write(o.tobytes() + s.tobytes())
    return o, s


def mit_rand(x, y, k):
    """Bild k (0 Ortho, 1 Sentinel) samt RAND aus den Nachbarn; am Gebietsrand gespiegelt durch Verschieben des eigenen Bildes"""
    q = Q; b = Image.new("L", (q, q)); eigen = logbilder(x, y)[k]
    b.paste(eigen.resize((q, q)), (0, 0))
    for j in (-1, 0, 1):
        for i in (-1, 0, 1):
            n = logbilder(x + i, y + j)
            if n:
                b.paste(n[k], (RAND + 512 * i, RAND + 512 * j))
    return b


def gruppen(x, y, groesse):
    b = BED.crop(((x - x0) * 256, (y - y0) * 256, (x - x0 + 1) * 256, (y - y0 + 1) * 256)).point([GRUPPE.get(v, 2) for v in range(256)])
    return b.resize((groesse, groesse), Image.NEAREST)


def gruppen_rand(x, y):
    """Bodengruppen der Kachel samt RAND; wo es keine Nachbarkachel gibt, das eigene Bild gestreckt"""
    b = gruppen(x, y, Q)
    for j in (-1, 0, 1):
        for i in (-1, 0, 1):
            if (x + i, y + j) in alle:
                b.paste(gruppen(x + i, y + j, 512), (RAND + 512 * i, RAND + 512 * j))
    return b


def ort_rand(x, y):
    """bebaute Flächen (WorldCover 50) samt RAND, weich und etwas verbreitert; None, wenn es keine gibt"""
    b, da = Image.new("L", (Q, Q)), False
    for j in (-1, 0, 1):
        for i in (-1, 0, 1):
            if (x + i, y + j) in alle:
                q = BED.crop(((x + i - x0) * 256, (y + j - y0) * 256, (x + i - x0 + 1) * 256, (y + j - y0 + 1) * 256)).point([255 if v == 50 else 0 for v in range(256)])
                if q.getbbox():
                    b.paste(q.resize((512, 512), Image.NEAREST), (RAND + 512 * i, RAND + 512 * j)); da = True
    return b.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(4)) if da else None


def medianbilder(x, y):
    o = mit_rand(x, y, 0).filter(ImageFilter.MedianFilter(7)); s = mit_rand(x, y, 1).filter(ImageFilter.MedianFilter(5))
    return o, s


GEBIETE = [K] + sorted(p for p in (f"{lb.DATEN}/kacheln/{g}" for g in os.listdir(f"{lb.DATEN}/kacheln")) if p != K and os.path.isdir(f"{p}/h/14"))


def hoehen14(x, y):
    """65²-Höhengitter der z14-Kachel; wo sich Gebiete überlappen, liegt es nur beim Nachbarn (Grappa/Pustertal am Pelmo), notfalls aus z13 verfeinert"""
    for g in GEBIETE:
        if os.path.exists(p := f"{g}/h/14/{x}/{y}.u16"):
            return struct.unpack("<4225H", open(p, "rb").read())
    for g in GEBIETE:
        if os.path.exists(p := f"{g}/h/13/{x // 2}/{y // 2}.u16"):
            h = struct.unpack("<4225H", open(p, "rb").read()); i0, j0 = x % 2 * 32, y % 2 * 32
            z = lambda j: [(h[j * 65 + i0 + i // 2] + h[j * 65 + i0 + (i + 1) // 2]) / 2 for i in range(65)]
            return [(a + b) / 2 for j in range(65) for a, b in zip(z(j0 + j // 2), z(j0 + (j + 1) // 2))]
    return None


@lru_cache(maxsize=400)
def lage14(x, y):
    """zwei 64²-Bilder einer z14-Kachel (≈ 26 m je Punkt): Eigenschatten für Sentinel-2 (L: 255 = abgewandt oder nur gestreift, 0 = gut besonnt) und Höhe (F, m)"""
    b, H = Image.new("L", (64, 64), 0), Image.new("F", (64, 64), -9999.0); h = hoehen14(x, y)
    if not h:
        return b, H
    d = weite14(y) * 10; w, m = [], []
    for j in range(64):
        for i in range(64):
            q = j * 65 + i; gx, gz = (h[q + 1] + h[q + 66] - h[q] - h[q + 65]) / 2 / d, (h[q + 65] + h[q + 66] - h[q] - h[q + 1]) / 2 / d      # nach Ost, nach Süd
            c = (SONNE[2] - gx * SONNE[0] - gz * SONNE[1]) / math.sqrt(1 + gx * gx + gz * gz) / SONNE[2]; w.append(round(255 * min(1.0, max(0.0, (0.80 - c) / 0.45))))
            m.append((h[q] + h[q + 1] + h[q + 65] + h[q + 66]) / 40 - 500)
    b.putdata(w); H.putdata(m); return b, H


def weite14(y):
    return 40075016.686 * math.cos(math.atan(math.sinh(math.pi * (1 - 2 * (y + 0.5) / 2 ** 14)))) / 2 ** 14 / 64


def sonnenlage(x, y):
    """Bild der z13-Kachel samt RAND: 255 = für Sentinel-2 im Schatten. Eigenschatten aus lage14, dazu Schlagschatten: Höhen Schritt für Schritt aus der
    Richtung der Sonne heranschieben, bis 1,3 km weit (eine 1600 m hohe Wand)"""
    b, H = Image.new("L", (256, 256)), Image.new("F", (256, 256), -9999.0)
    for j in range(4):
        for i in range(4):
            e, h = lage14(2 * x - 1 + i, 2 * y - 1 + j); b.paste(e, (64 * i, 64 * j)); H.paste(h, (64 * i, 64 * j))
    m = weite14(2 * y); quer = math.hypot(SONNE[0], SONNE[1]); ox, oy = SONNE[0] / quer, SONNE[1] / quer; steil = SONNE[2] / quer * m; S = Image.new("F", (256, 256), -9999.0)
    for k in [*range(1, 12), *range(12, 50, 2)]:
        v = H.transform((256, 256), Image.AFFINE, (1, 0, ox * k, 0, 1, oy * k), Image.NEAREST, fillcolor=-9999.0)
        S = farbe.ImageMath.lambda_eval(lambda e: e["max"](e["s"], e["v"] - e["d"]), s=S, v=v, d=steil * k)
    wurf = farbe.ImageMath.lambda_eval(lambda e: e["min"](e["max"]((e["s"] - e["h"]) * 12.0, 0.0), 255.0), s=S, h=H).convert("L")
    return ImageChops.lighter(b, wurf).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(1)).resize((Q, Q), Image.BILINEAR, box=(64 - RAND / 4, 64 - RAND / 4, 192 + RAND / 4, 192 + RAND / 4))


def zaehlen(kachel):
    """Durchgang 1: Verteilung von Abstand (Sentinel − Ortho) und Ortho-Helligkeit je Bodengruppe"""
    x, y = kachel; o, s = logbilder(x, y); o, s = o.resize((128, 128), Image.BOX), s.resize((128, 128), Image.BOX); g = gruppen(x, y, 128); d = ImageChops.subtract(s, o, 1, 128)
    m = [g.point([255 if v == k else 0 for v in range(256)]) for k in range(3)]
    return kachel, [(d.histogram(mask=q), o.histogram(mask=q)) for q in m]


def seemaske(pfad):
    """0 = stehendes Wasser (OSM); Flüsse und Bäche liegen mit im Schatten und werden mit angehoben"""
    r, _, b = Image.open(pfad).convert("RGB").split()
    return ImageChops.subtract(r, b.point(lambda v: 255 if v > 90 else 0)).resize((512, 512), Image.BILINEAR).filter(ImageFilter.MaxFilter(3)).point(lambda v: 0 if v > 60 else 255)


def seen_rand(x, y):
    """seemaske der Kachel samt RAND; None, wenn hier und ringsum kein Wasser liegt"""
    b = None
    for j in (-1, 0, 1):
        for i in (-1, 0, 1):
            p = f"{K}/wasser/13/{x + i}/{y + j}.png"
            if os.path.exists(p):
                b = b or Image.new("L", (Q, Q), 255); b.paste(seemaske(p), (RAND + 512 * i, RAND + 512 * j))
    return b


def felder(kachel):
    """Durchgang 2: Anhebung und Sonnenhelligkeit; alles samt RAND gerechnet, erst zum Schluss zugeschnitten"""
    x, y = kachel; o, s = medianbilder(x, y); g = gruppen_rand(x, y).filter(ImageFilter.ModeFilter(5)); d = ImageChops.subtract(s, o, 1, 128)
    d0 = Image.new("L", (Q, Q), 128); n0 = Image.new("L", (Q, Q), 0); r = RAND / 512
    for k in range(3):                           # Bezugswerte weich zwischen den Kachelmitten
        q = (x - x0 + 1 - r, y - y0 + 1 - r, x - x0 + 2 + r, y - y0 + 2 + r); m = g.point([255 if v == k else 0 for v in range(256)])
        d0.paste(BEZUG[k][0].transform((Q, Q), Image.EXTENT, q, Image.BILINEAR), (0, 0), m); n0.paste(BEZUG[k][1].transform((Q, Q), Image.EXTENT, q, Image.BILINEAR), (0, 0), m)
    a1 = ImageChops.subtract(d, d0)              # so viel dunkler als üblich gegenüber Sentinel-2
    a2 = ImageChops.subtract(n0, o)              # so viel dunkler als besonnter Boden dieser Gruppe
    lage = sonnenlage(x, y); st = round(UNTEN * JE_STUFE)
    a1 = ImageChops.lighter(a1, Image.composite(a2.point(lambda v: max(0, v - st)), Image.new("L", (Q, Q)), lage))
    a = ImageChops.darker(a1, a2).point([round(60 * min(HOECHST, STEIGUNG * max(0.0, v / JE_STUFE - AB) * (1 + AB / max(v / JE_STUFE, AB)))) for v in range(256)])
    w = seen_rand(x, y)
    if w:
        a = ImageChops.multiply(a, w)
    ort = ort_rand(x, y)
    if ort:
        a = ImageChops.darker(a, ImageChops.invert(ort).point([min(255, round(60 * ORT_HOECHST + v)) for v in range(256)]))
    a = a.filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(1.0)).crop(KERN)
    ziel = f"{K}/schatten-neu/13/{x}/{y}.png"; anteil = sum(a.histogram()[18:]) / 512 / 512
    if anteil > 0.0005:
        os.makedirs(os.path.dirname(ziel), exist_ok=True)
        sonne = ImageChops.subtract(s, d0, 1, 128); sonne = Image.composite(ImageChops.lighter(sonne, n0.point(lambda v: max(0, v - st))), sonne, lage)
        # Bewachsenes, das in der Sonne deutlich heller wäre als Wiese oder Wald ringsum, ist in Wahrheit Schutt oder Fels (Bedeckungskarte zu grob)
        kahl = Image.composite(Image.new("L", (Q, Q), 255), ImageChops.subtract(sonne, n0).point(lambda v: min(255, max(0, v - 8) * 18)), g.point([255 if v == 2 else 0 for v in range(256)]))
        sonne = ImageChops.darker(sonne, Image.composite(n0.point(lambda v: min(255, v + JE_STUFE // 2)), n0, kahl))
        # weich: die Grenzen der Bedeckungskarte sind im Schatten unsicher und stünden sonst als scharfe Vielecke im Hang
        Image.merge("RGB", (a, sonne.filter(ImageFilter.GaussianBlur(3)).crop(KERN).point(UNLOG), kahl.filter(ImageFilter.GaussianBlur(3)).crop(KERN))).save(ziel, optimize=True)      # Sonnenhelligkeit = Sentinel, auf das Ortho umgerechnet
    return anteil


def main():
    global TAB, BED, BEZUG
    t0 = time.time(); Image.MAX_IMAGE_PIXELS = None
    if not os.path.exists(f"{K}/dunst.json"):
        subprocess.run([sys.executable, "-I", os.path.join(os.path.dirname(os.path.abspath(__file__)), "farbe.py"), farbe.GEBIET, "--nur-dunst"], check=True)
    TAB, BED = tabellen(), Image.open(f"{K}/bedeckung.png"); BED.load()      # vor dem Aufteilen laden, sonst lesen alle Prozesse am selben Dateizeiger
    pool = multiprocessing.get_context("fork").Pool
    if "--weiter" not in sys.argv:               # --weiter: Zwischenablage eines früheren Laufs benutzen und behalten (zum Einstellen)
        shutil.rmtree(f"{K}/schatten-tmp", ignore_errors=True)
    os.makedirs(f"{K}/schatten-tmp", exist_ok=True)
    with pool(PROZESSE) as p:
        hist = dict(p.imap_unordered(zaehlen, k13, 8))
    print(f"{len(k13)} Kacheln gezählt ({time.time() - t0:.0f} s)", flush=True)
    BEZUG = []
    for k in range(3):                           # je Kachel aus dem Umkreis 5 × 5; zu wenig Fläche → ganze Region
        paar = []
        for art, anteil in ((0, 0.35), (1, 0.8 if k == 2 else 0.6)):         # Schatten vergrößern den Abstand, deshalb nicht der Median; Fels liegt oft überwiegend im Schatten (Pelmo)
            ganz = [sum(h[k][art][v] for h in hist.values()) for v in range(256)]; region = farbe.perzentil(ganz, anteil); b = Image.new("L", (nx, ny), region)
            for x, y in k13:
                u = [hist[n][k][art] for i in range(-2, 3) for j in range(-2, 3) if (n := (x + i, y + j)) in hist]; h = [sum(z) for z in zip(*u)]
                n = sum(h); t = min(1.0, n / 12000.0)
                b.putpixel((x - x0, y - y0), round(region + (farbe.perzentil(h, anteil) - region) * t) if n else region)
            b = b.filter(ImageFilter.BoxBlur(1)); w = Image.new("L", (nx + 2, ny + 2)); [w.paste(b, o) for o in ((0, 0), (2, 0), (0, 2), (2, 2), (1, 0), (1, 2), (0, 1), (2, 1), (1, 1))]; paar.append(w)      # eine Kachel Rand, gleiche Werte
        BEZUG.append(paar)
        print("Gruppe", ("Wald", "Grün", "Offenes")[k], "Abstand", paar[0].getextrema(), "besonnt", paar[1].getextrema(), flush=True)
    shutil.rmtree(f"{K}/schatten-neu", ignore_errors=True)
    with pool(PROZESSE) as p:
        a = list(p.imap(felder, k13, 8))
    if "--weiter" not in sys.argv:
        shutil.rmtree(f"{K}/schatten-tmp")
    os.makedirs(f"{K}/schatten-neu/13", exist_ok=True)
    if os.path.islink(f"{K}/schatten"):          # ausgelagertes Feld eines fertigen Gebiets: das neue liegt wieder hier
        os.unlink(f"{K}/schatten")
    shutil.rmtree(f"{K}/schatten", ignore_errors=True); os.rename(f"{K}/schatten-neu", f"{K}/schatten")
    print(f"fertig: {100 * sum(a) / len(a):.1f} % der Fläche im Schatten, {sum(v > 0.0005 for v in a)} Kacheln ({time.time() - t0:.0f} s)", flush=True)


PROZESSE = 4
if __name__ == "__main__":
    main()
