#!/usr/bin/env python3
"""schnee.py – Altschnee aus Sommer-Luftbildern nehmen.

Aufruf:  python3 -I werkzeug/schnee.py allgaeu          (nach luftbild.py, vor farbe.py; liest bild-roh/, schreibt bild-schneefrei/)
         danach  python3 -I werkzeug/farbe.py allgaeu --nur-schnee   und   haeuser_bild.py

Problem: Das bayerische Orthofoto der Hochlagen ist im Frühsommer geflogen, am Nebelhorn und auf dem Zugspitzplatt liegen große Schneefelder. Im Spiel
blieben sie auch im August liegen; Schnee nach Monat und Höhe rechnet das Spiel selbst (welt/gelaende.js).
Erkennen: Schnee ist im Rohbild fast weiß (kleinster Kanal 180–225), Kalkschutt endet bei ≈ 160 (gemessen am Nebelhorn). In anderen Orthofotos ist Fels
ebenso hell; deshalb nur in Rechtecken, die die Gebietsdatei unter "schnee" nennt, und erst ab einer Höhe.
Ersetzen: Farbe aus der schneefreien Umgebung (nah: 20 m, sonst 100 m bis 1 km), Hell und Dunkel aus dem Sommerbild (Sentinel-2, 10 m), Körnung von
schneefreiem Gelände nebenan (verschoben). Was wirklich unter dem Schnee liegt, zeigt das nicht: ANNAHME, es sieht aus wie nebenan.
"""
import importlib.util, json, multiprocessing, os, struct, sys, time
from PIL import Image, ImageChops, ImageFilter, ImageMath

GEBIET = sys.argv[1] if len(sys.argv) > 1 else "allgaeu"
spec = importlib.util.spec_from_file_location("luftbild", os.path.join(os.path.dirname(os.path.abspath(__file__)), "luftbild.py"))
lb = importlib.util.module_from_spec(spec); spec.loader.exec_module(lb)
K, G, RAND = lb.KACHELN, 64, 256            # G: Bildpunkte je z13-Kachel im Übersichtsfeld (≈ 50 m); RAND: Überstand je Kachel, damit keine Nähte entstehen
rechne = ImageMath.lambda_eval


def glatt(e, a, b, x):
    t = e["min"](e["max"]((x - a) / (b - a), 0.0), 1.0)
    return t * t * (3.0 - 2.0 * t)


def kachel_xy(lat, lon, z):
    import math
    r = math.radians(lat)
    return (lon + 180) / 360 * 2 ** z, (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * 2 ** z


def roh(z, x, y):
    p = f"{K}/bild-roh/{z}/{x}/{y}.jpg"
    return Image.open(p).convert("RGB") if os.path.exists(p) else None


def hoehen(z, x, y):
    p = f"{K}/h/{z}/{x}/{y}.u16"
    if not os.path.exists(p):
        return None
    b = Image.new("F", (65, 65)); b.putdata([v / 10 - 500 for v in struct.unpack("<4225H", open(p, "rb").read())])
    return b.resize((512, 512), Image.BILINEAR)


def maske(bild, hoehe, feld, ort):
    """F 0–1: Schnee. ort: z, x, y der Kachel; mit "quelle" zählt nur, was aus diesem Auslandsbild stammt"""
    r, g, b = bild.split(); m = ImageChops.darker(ImageChops.darker(r, g), b).convert("F")
    von, bis = feld.get("hell", (160, 182)); ab = feld.get("ab", 1400)
    w = rechne(lambda e: glatt(e, von, bis, e["m"]) * glatt(e, ab - 60.0, ab + 60.0, e["h"]), m=m, h=hoehe)
    if feld.get("quelle"):
        k = ort + (feld["quelle"],)
        if k not in _flaeche:
            _flaeche[k] = lb.wms(feld["quelle"], *ort).getchannel("A").resize((512, 512))
        w = rechne(lambda e: e["w"] * e["a"] / 255.0, w=w, a=_flaeche[k].convert("F"))
    # Randpunkte sind Mischfarben aus Schnee und Boden: einen Bildpunkt weiter greifen, dann weich
    return w.point(lambda v: v * 255 + 0.5).convert("L").filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(0.8)).convert("F").point(lambda v: v * (1 / 255) + 0)


_flaeche = {}


def feld_fuer(z, x, y, felder):
    for f in felder:
        s, w, n, o = f["box"]; x0, y0 = kachel_xy(n, w, z); x1, y1 = kachel_xy(s, o, z)
        if x + 1 > x0 and x < x1 and y + 1 > y0 and y < y1:
            return f
    return None


def uebersicht(felder):
    """z13 über alle Rechtecke: schneefreie Farbe je 50-m-Feld, Lücken aus immer weiterer Umgebung"""
    ks = [k for k in kacheln(13) if feld_fuer(13, *k, felder)]
    x0, x1, y0, y1 = min(k[0] for k in ks) - 1, max(k[0] for k in ks) + 1, min(k[1] for k in ks) - 1, max(k[1] for k in ks) + 1
    W, H = (x1 - x0 + 1) * G, (y1 - y0 + 1) * G; farbe = [Image.new("F", (W, H)) for _ in range(3)]; gew = Image.new("F", (W, H))
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            b, h = roh(13, x, y), hoehen(13, x, y)
            if b is None or h is None:
                continue
            f = feld_fuer(13, x, y, felder); w = maske(b, h, f, (13, x, y)) if f else Image.new("F", (512, 512))
            frei = rechne(lambda e: 1.0 - e["min"](e["w"] * 1.5, 1.0), w=w); ort = ((x - x0) * G, (y - y0) * G)
            gew.paste(frei.resize((G, G), Image.BOX), ort)
            for k, c in enumerate(b.split()):
                farbe[k].paste(rechne(lambda e: e["c"] * e["f"], c=c.convert("F"), f=frei).resize((G, G), Image.BOX), ort)
    aus = None
    for r in (24, 8, 2.5, 1):                       # von weit nach nah; das Nähere gewinnt, wo genug Schneefreies liegt
        gb = weich(gew, r); teil = [rechne(lambda e: e["c"] / e["max"](e["g"], 0.001), c=weich(c, r), g=gb) for c in farbe]
        aus = teil if aus is None else [rechne(lambda e: e["a"] + (e["t"] - e["a"]) * glatt(e, 0.08, 0.35, e["g"]), a=a, t=t, g=gb) for a, t in zip(aus, teil)]
    return aus, x0, y0


def weich(b, r):
    """Gauß für F-Bilder (Pillow kann es nur für 8 Bit): drei Kastenmittel hintereinander, je Richtung"""
    n = max(1, round(r * 0.9))
    for _ in range(3):
        for dx, dy in ((1, 0), (0, 1)):
            b = kasten(b, n, dx, dy)
    return b


def kasten(b, n, dx, dy):
    """Mittel über ±n Punkte längs einer Achse, durch Verdoppeln verschobener Summen (Rand wiederholt)"""
    W, H = b.size; g = Image.new("F", (W + 2 * n * dx, H + 2 * n * dy)); g.paste(b, (n * dx, n * dy))
    for q in range(n):                             # Rand wiederholen
        if dx:
            g.paste(b.crop((0, 0, 1, H)), (q, 0)); g.paste(b.crop((W - 1, 0, W, H)), (W + n + q, 0))
        else:
            g.paste(b.crop((0, 0, W, 1)), (0, q)); g.paste(b.crop((0, H - 1, W, H)), (0, H + n + q))
    L, stufe, summe, ab = 2 * n + 1, g, None, 0; laenge = 1
    schiebe = lambda i, d: i.crop((d * dx, d * dy, d * dx + i.size[0], d * dy + i.size[1]))
    while L:
        if L & 1:
            t = schiebe(stufe, ab); summe = t if summe is None else rechne(lambda e: e["a"] + e["b"], a=summe, b=t); ab += laenge
        L >>= 1
        if L:
            stufe = rechne(lambda e: e["a"] + e["b"], a=stufe, b=schiebe(stufe, laenge)); laenge *= 2
    return rechne(lambda e: e["a"] / float(2 * n + 1), a=summe).crop((0, 0, W, H))


def kacheln(z):
    return sorted({(x, y) for s in lb.stufen if s["z"] == z for x in range(s["x"][0], s["x"][1] + 1) for y in range(s["y"][0], s["y"][1] + 1)}, key=lambda k: (k[1], k[0]))


SCHRITTE = [(61, 23), (-47, 58), (-71, -39), (38, -83), (131, -52), (-118, 97), (92, 149), (-163, -121), (201, 64), (-83, -214), (-219, 31), (47, 226)]


def kachel(z, x, y, felder, ueber):
    f = feld_fuer(z, x, y, felder); h = hoehen(z, x, y); b = roh(z, x, y)
    if not f or h is None or b is None:
        return None
    if maske(b, h, f, (z, x, y)).resize((1, 1), Image.BOX).getpixel((0, 0)) < 0.0015:
        return None
    S = 512 + 2 * RAND; gross = Image.new("RGB", (S, S)); w = Image.new("F", (S, S))
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            n, hn = roh(z, x + i, y + j), hoehen(z, x + i, y + j)
            da = (z, x + i, y + j)
            if n is None or hn is None:
                n, hn, da = b, h, (z, x, y)
            gross.paste(n, (RAND + i * 512, RAND + j * 512)); w.paste(maske(n, hn, f, da), (RAND + i * 512, RAND + j * 512))
    teil = 2 ** (z - 13); px = 2 ** (15 - z)          # px: wie viele z15-Bildpunkte einer hier misst
    frei = rechne(lambda e: 1.0 - e["min"](e["w"] * 1.5, 1.0), w=w); c = [k.convert("F") for k in gross.split()]
    r = 14 / px; gb = weich(frei, r); nah = [weich(rechne(lambda e: e["c"] * e["f"], c=k, f=frei), r) for k in c]; nah = [rechne(lambda e: e["n"] / e["max"](e["g"], 0.002), n=k, g=gb) for k in nah]
    farbe, x0, y0 = ueber; ex = ((x / teil - x0) * G - RAND / 512 * G / teil, (y / teil - y0) * G - RAND / 512 * G / teil); ew = S / 512 * G / teil
    fern = [k.transform((S, S), Image.EXTENT, (ex[0], ex[1], ex[0] + ew, ex[1] + ew), Image.BICUBIC) for k in farbe]
    grund = [rechne(lambda e: e["f"] + (e["n"] - e["f"]) * glatt(e, 0.04, 0.3, e["g"]), f=a, n=n, g=gb) for a, n in zip(fern, nah)]
    hell = lambda q: rechne(lambda e: e["r"] * 0.3 + e["g"] * 0.59 + e["b"] * 0.11, r=q[0], g=q[1], b=q[2])
    # Körnung: Helligkeit gegen das nahe Mittel, Löcher aus verschobenen Nachbarn
    korn = rechne(lambda e: e["min"](e["max"](e["a"] / e["max"](e["b"], 8.0), 0.5), 1.7), a=hell(c), b=hell(nah)); gut = rechne(lambda e: glatt(e, 0.85, 1.0, e["f"]) * glatt(e, 0.25, 0.5, e["g"]), f=frei, g=gb)
    voll, da = korn, gut
    for nr, (dx, dy) in enumerate(SCHRITTE + [(-dy, dx) for dx, dy in SCHRITTE]):
        if nr == len(SCHRITTE):                    # zweite Runde: auch schon Gefülltes darf weiterwandern (große Schneefelder)
            korn, gut = voll, da
        dx, dy = round(dx / px), round(dy / px); k2, g2 = versetzt(korn, dx, dy), versetzt(gut, dx, dy)
        n = rechne(lambda e: (1.0 - e["d"]) * e["g"], d=da, g=g2); voll = rechne(lambda e: (e["v"] * e["d"] + e["k"] * e["n"]) / e["max"](e["d"] + e["n"], 0.001), v=voll, d=da, k=k2, n=n); da = rechne(lambda e: e["d"] + e["n"], d=da, n=n)
    voll = rechne(lambda e: e["v"] * e["d"] + 1.0 - e["d"], v=voll, d=da)
    # Hell und Dunkel aus dem Sommerbild (z13, 6,5 m je Bildpunkt), gegen sein 100-m-Mittel
    bx, by = x // teil, y // teil; sg = Image.new("F", (1536, 1536))
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            sg.paste(sommer(bx + i, by + j), ((i + 1) * 512, (j + 1) * 512))
    ax, ay, aw = 512 + (x / teil - bx) * 512 - RAND / teil, 512 + (y / teil - by) * 512 - RAND / teil, S / teil
    mod = rechne(lambda e: e["min"](e["max"]((e["a"] + 12.0) / (e["b"] + 12.0), 0.7), 1.35) ** 0.4, a=sg, b=weich(sg, 14)).transform((S, S), Image.EXTENT, (ax, ay, ax + aw, ay + aw), Image.BICUBIC)
    neu = [rechne(lambda e: e["c"] * (1.0 - e["w"]) + e["min"](e["g"] * e["k"] * e["m"], 200.0) * e["w"] + 0.5, c=a, w=w, g=g, k=voll, m=mod).convert("L") for a, g in zip(c, grund)]
    return Image.merge("RGB", neu).crop((RAND, RAND, RAND + 512, RAND + 512))


def versetzt(b, dx, dy):
    """verschoben, Ränder umlaufend (liegen im Überstand)"""
    W, H = b.size; dx %= W; dy %= H; n = Image.new("F", (W, H))
    for ox in (dx - W, dx):
        for oy in (dy - H, dy):
            n.paste(b, (ox, oy))
    return n


_sommer = {}


def sommer(x, y):
    if (x, y) not in _sommer:
        if len(_sommer) > 60:
            _sommer.pop(next(iter(_sommer)))
        _sommer[x, y] = lb.mosaik("s2", 13, x, y).convert("L").convert("F")
    return _sommer[x, y]


def eine(auftrag):
    z, x, y = auftrag; ziel = f"{K}/bild-schneefrei/{z}/{x}/{y}.jpg"; b = kachel(z, x, y, FELDER, UEBER)
    if b is None:
        if os.path.exists(ziel):
            os.remove(ziel)
        return 0
    os.makedirs(os.path.dirname(ziel), exist_ok=True); b.save(ziel, "JPEG", quality=95)
    return 1


FELDER = UEBER = None


def main():
    global FELDER, UEBER
    t0 = time.time(); FELDER = lb.gebiet.get("schnee") or []
    if not FELDER:
        print("keine Schneefelder in der Gebietsdatei"); return
    UEBER, n = uebersicht(FELDER), 0; print(f"Umgebungsfarben fertig ({time.time() - t0:.0f} s)", flush=True)
    nur = [tuple(map(int, a.split("/"))) for a in sys.argv[2:] if a.count("/") == 2]           # einzelne Kacheln z/x/y zum Ansehen
    for z in (13, 14, 15):
        liste = [(z, x, y) for x, y in kacheln(z) if feld_fuer(z, x, y, FELDER) and (not nur or (z, x, y) in nur)]
        with multiprocessing.get_context("fork").Pool(4) as pool:          # die Prozesse erben die Umgebungsfarben
            n += sum(pool.imap_unordered(eine, liste, 4))
        print(f"  z{z} fertig, {n} Kacheln ohne Schnee ({time.time() - t0:.0f} s)", flush=True)


if __name__ == "__main__":
    main()
