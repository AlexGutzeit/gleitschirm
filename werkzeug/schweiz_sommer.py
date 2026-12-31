#!/usr/bin/env python3
"""schweiz_sommer.py – Sommerbild statt Vorfrühling: mischt in SWISSIMAGE zwei Jahrgänge (Claude 31.12.2026).

Aufruf:  python3 -I werkzeug/schweiz_sommer.py <gebiet> [--alt=2022,2021] [--dritt=2019] [--nord=1194] [--probe]
         (nach dem ersten luftbild.py-Lauf, der die neueste Befliegung holt; danach die genannten Rohbilder löschen und luftbild.py --ergaenzen)

swisstopo befliegt im Dreijahrestakt, jede Runde in einer anderen Jahreszeit: 2025 sind Zürich, Zug und Schwyz im März aufgenommen (kahler Wald, braune
Wiesen, Schneereste), 2022 im Sommer; in St. Gallen und im Thurgau ist es umgekehrt. Die Grenze läuft krumm an der Kantonsgrenze. Der weiche Farbausgleich in
farbe.py macht aus kahlem Wald keinen belaubten, deshalb wird vorher je Ort das Sommerbild genommen:
1. Maß: mittleres Grün − Rot über Bewuchs (ohne Wasser, Schnee, Fels, Häuser). Sommer 10 bis 25, Vorfrühling −5 bis 6 (geeicht an 246 Quadraten).
2. Gewicht des älteren Jahrgangs auf einem Netz von 15,6 m: wo das neueste Bild kahl ist (im Umkreis von 100 m und von 600 m) und das ältere deutlich grüner.
   Hochlagen (über 1600 m) und alles südlich von --nord bleiben beim neuesten Bild: dort ist Herbstbraun echt und beide Jahrgänge sind im Spätsommer geflogen.
   Ist auch der ältere Jahrgang kahl (Streifen zwischen den Flugabschnitten im Tösstal), wird je Quadrat der dritte (--dritt) geprüft.
   Wo alle drei kahl sind, zieht swissimage.py nur den Bewuchs auf die Farbe des Sommerwalds daneben (Schlüssel „gruen“) [A]: gemessen, nicht fotografiert.
3. swissimage.py überblendet damit (Ablage quellen/luftbild/ch/sommer-<gebiet>.json und sommer/<gebiet>/<km>.png). Beide Bilder sind lagegenau, der Übergang ist ≈ 60 m weich.
"""
import importlib.util, json, math, multiprocessing, os, sys, threading, time, urllib.request
from PIL import Image, ImageFilter, ImageMath, ImageStat

GEBIET = sys.argv[1]
arg = lambda n, v: next((a.split("=", 1)[1] for a in sys.argv if a.startswith(f"--{n}=")), v)
ALT, DRITT, NORD = arg("alt", "2022,2021").split(","), arg("dritt", "2019"), float(arg("nord", "1194"))
DATEN = os.environ.get("GLEITSCHIRM_DATEN") or os.path.expanduser("~/.local/share/gleitschirm-daten")
CH, K, P = f"{DATEN}/quellen/luftbild/ch", f"{DATEN}/kacheln/{GEBIET}", 64          # P: Netzpunkte je Kilometer
if not os.path.isdir(CH):
    sys.exit("ABBRUCH: Rohdaten sind nicht eingebunden (./rohdaten.sh an)")
s = importlib.util.spec_from_file_location("swissimage", os.path.join(os.path.dirname(os.path.abspath(__file__)), "swissimage.py")); si = importlib.util.module_from_spec(s); s.loader.exec_module(si)
KLEIN, ZIEL = f"{CH}/klein", f"{CH}/sommer/{GEBIET}"
V = json.load(open(f"{CH}/verzeichnis-{GEBIET}.json"))["quadrate"]


def adresse(km, jahr):
    return f"https://data.geo.admin.ch/ch.swisstopo.swissimage-dop10/swissimage-dop10_{jahr}_{km}/swissimage-dop10_{jahr}_{km}_0.1_2056.tif"


def nachschlag(km, jahr):
    def f(von, bis):
        with urllib.request.urlopen(urllib.request.Request(adresse(km, jahr), headers={"User-Agent": si.UA, "Range": f"bytes={von}-{bis}"}), timeout=60) as r:
            return r.read()
    return f


def klein(a):
    """64² Bildpunkte eines Quadrats: (Grün − Rot) × Bewuchs und Bewuchs; aus der abgelegten 80-cm-Stufe"""
    km, jahr = a; p = f"{KLEIN}/{km}_{jahr}.png"; q = f"{CH}/km/{km}_{jahr}.teil.tif"
    if not os.path.exists(p):
        if not os.path.exists(q) or not os.path.getsize(q):
            return km, False
        try:
            b = si.lies(open(q, "rb").read(), nachschlag(km, jahr)).resize((4 * P, 4 * P), Image.BOX)
        except Exception as f:
            print(f"  {km} {jahr}: {f}", flush=True); return km, False
        r, g, bl = b.split(); e = ImageMath.lambda_eval
        be = e(lambda d: d["convert"](255 * ((d["b"] <= d["g"] + 4) & (d["min"](d["r"], d["min"](d["g"], d["b"])) <= 150)
               & ((d["max"](d["r"], d["max"](d["g"], d["b"])) - d["min"](d["r"], d["min"](d["g"], d["b"])) >= 7) | (d["g"] <= 90))), "L"), r=r, g=g, b=bl)
        w = e(lambda d: d["convert"](d["max"](d["min"]((d["g"] - d["r"] + 30) * 4, 240), 0) * d["n"] / 255, "L"), g=g, r=r, n=be)
        o = Image.merge("RGB", [w.resize((P, P), Image.BOX), be.resize((P, P), Image.BOX), Image.new("L", (P, P))])
        o.save(p + ".teil", "PNG"); os.replace(p + ".teil", p)
    return km, True


def karte(jahr_von, kms, e0, n1, B, H):
    """Netz über das ganze Gebiet: (Zähler, Bewuchs)"""
    w, n = Image.new("L", (B, H)), Image.new("L", (B, H))
    for km in kms:
        p = f"{KLEIN}/{km}_{jahr_von(km)}.png"
        if os.path.exists(p):
            b = Image.open(p); a = ((int(km[:4]) - e0) * P, (n1 - int(km[5:])) * P); w.paste(b.getchannel(0), a); n.paste(b.getchannel(1), a)
    return w, n


_bedeckt = None


def ohne_orte(c, km):
    """Nachfärbegewicht c (Quadrat samt einem Netzpunkt Rand) in bebauten Flächen auf null: Ziegeldächer sind kein kahler Bewuchs (WorldCover-Klasse 50 aus bedeckung.png)"""
    global _bedeckt
    if _bedeckt is None:
        Image.MAX_IMAGE_PIXELS = None; st = next(q for q in json.load(open(f"{K}/stufen.json")) if q["z"] == 13)
        _bedeckt = (Image.open(f"{K}/bedeckung.png").convert("L").point([255 if v == 50 else 0 for v in range(256)]), st["x"][0], st["y"][0])
    maske, x0, y0 = _bedeckt; e, n = int(km[:4]) * 1000, int(km[5:]) * 1000; ecken = []
    for E, N in ((e - 16, n + 1016), (e - 16, n - 16), (e + 1016, n - 16), (e + 1016, n + 1016)):      # NW, SW, SO, NO; Umkehrung von lv95 durch schrittweises Annähern
        x, y = 4300.0, 2880.0
        for _ in range(8):
            a, b = si._punkt(13, x, y); q = 4891.97 * math.cos(math.radians(46.95)); x += (E - a) / q; y -= (N - b) / q
        ecken += [(x - x0) * 256, (y - y0) * 256]
    ort = maske.transform(c.size, Image.QUAD, ecken, Image.BILINEAR).filter(ImageFilter.GaussianBlur(1.5))
    return ImageMath.lambda_eval(lambda d: d["convert"](d["a"] * (255 - d["min"](d["b"] * 3 / 2, 255)) / 255, "L"), a=c, b=ort)


def gruen(w, n, r):
    """örtliches Mittel von Grün − Rot (F) und Gewicht des Bewuchses (F, 0…1) im Umkreis r (Netzpunkte)"""
    f = ImageFilter.GaussianBlur(r); a, b = w.filter(f), n.filter(f)
    return ImageMath.lambda_eval(lambda d: d["float"](d["a"]) * 255.0 / d["max"](d["float"](d["b"]), 6.0) / 4.0 - 30.0, a=a, b=b), b


def wgs(e, n):
    """LV95 (m) → Breite, Länge, Näherungsformel von swisstopo (≈ 1 m)"""
    y, x = (e - 2600000) / 1e6, (n - 1200000) / 1e6
    lo = 2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x * x - 0.0436 * y ** 3
    la = 16.9023892 + 3.238272 * x - 0.270978 * y * y - 0.002528 * x * x - 0.0447 * y * y * x - 0.0140 * x ** 3
    return la * 100 / 36, lo * 100 / 36


_h = {}


def hoehe(lat, lon):
    from array import array
    x, y = (lon + 180) / 360 * 8192, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * 8192; k = (int(x), int(y))
    if k not in _h:
        p = f"{K}/h/13/{k[0]}/{k[1]}.u16"; a = array("H")
        if os.path.exists(p):
            a.frombytes(open(p, "rb").read())
        _h[k] = a or None
    a = _h[k]
    return a[round((y - k[1]) * 64) * 65 + round((x - k[0]) * 64)] / 10 - 500 if a else 600.0


def main():
    t0 = time.time(); os.makedirs(KLEIN, exist_ok=True); os.makedirs(ZIEL, exist_ok=True); neu = {km: v[0] for km, v in V.items()}
    kms = [k for k in V if int(k[5:]) >= NORD - 2]; Pool = multiprocessing.get_context("fork").Pool
    with Pool(4) as p:
        da = dict(p.imap_unordered(klein, [(k, neu[k]) for k in kms], 8))
    kms = [k for k in kms if da[k]]; e0, e1 = min(int(k[:4]) for k in kms), max(int(k[:4]) for k in kms); n0, n1 = min(int(k[5:]) for k in kms), max(int(k[5:]) for k in kms)
    B, H = (e1 - e0 + 1) * P, (n1 - n0 + 1) * P; print(f"{len(kms)} Quadrate gemessen, Netz {B}×{H} ({time.time() - t0:.0f} s)", flush=True)
    wn, nn = karte(lambda k: neu[k], kms, e0, n1, B, H); nah, _ = gruen(wn, nn, 6); fern, _ = gruen(wn, nn, 38)
    # kahl: örtlich und in der Umgebung wenig Grün; ist es die ganze Umgebung, zählen auch grüne Felder und Nadelwald darin mit (sonst Flickenteppich)
    kahl = ImageMath.lambda_eval(lambda d: d["convert"](d["max"](d["max"](d["min"]((10.0 - d["a"]) / 4.0, 1.0), 0.0) * d["max"](d["min"]((11.0 - d["b"]) / 3.0, 1.0), 0.0),
                                                                  d["max"](d["min"]((8.0 - d["b"]) / 3.0, 1.0), 0.0)) * 255.0, "L"), a=nah, b=fern)
    hoch = Image.new("L", ((e1 - e0 + 1) * 4, (n1 - n0 + 1) * 4))          # Höhe und Nordgrenze, alle 250 m
    for i in range(hoch.width):
        for j in range(hoch.height):
            e, n = e0 + (i + 0.5) / 4, n1 + 1 - (j + 0.5) / 4; h = hoehe(*wgs(e * 1000, n * 1000))
            hoch.putpixel((i, j), round(255 * max(0, min(1, (1600 - h) / 250)) * max(0, min(1, (n - NORD) / 4))))
    hoch = hoch.resize((B, H), Image.BILINEAR); kahl = ImageMath.lambda_eval(lambda d: d["convert"](d["a"] * d["b"] / 255, "L"), a=kahl, b=hoch); alt = {}
    for k in kms:
        a = ((int(k[:4]) - e0) * P, (n1 - int(k[5:])) * P); f = kahl.crop((max(0, a[0] - 8), max(0, a[1] - 8), a[0] + P + 8, a[1] + P + 8))
        if ImageStat.Stat(f).mean[0] > 4 and (j := next((j for j in ALT if j != neu[k]), None)):
            alt[k] = j
    print(f"{len(alt)} Quadrate mit kahlem Bild ({time.time() - t0:.0f} s)", flush=True)
    if "--probe" in sys.argv:
        kahl.resize((B // 4, H // 4), Image.BOX).save(f"{ZIEL}-kahl.png"); return
    sperre, letzte, fehlt = threading.Lock(), [0.0], []

    def lade(k, ziel, jahre):
        for j in jahre:
            q = f"{CH}/km/{k}_{j}.teil.tif"
            if os.path.exists(q) and os.path.getsize(q):
                ziel[k] = j; return
            for v in range(5):
                with sperre:
                    w = letzte[0] + 0.28 - time.time(); time.sleep(max(0, w)); letzte[0] = time.time()
                try:
                    with urllib.request.urlopen(urllib.request.Request(adresse(k, j), headers={"User-Agent": si.UA, "Range": f"bytes=0-{si.TEIL - 1}"}), timeout=60) as r:
                        d = r.read()
                    open(q + ".teil", "wb").write(d); os.replace(q + ".teil", q); ziel[k] = j; return
                except urllib.error.HTTPError as f:
                    if f.code in (403, 404):
                        break
                    time.sleep(4 * 2 ** v)
                except OSError:
                    time.sleep(4 * 2 ** v)
        fehlt.append(k)

    def hole(ziel, kms, jahre):
        liste, laeufer = sorted(kms), []; fehlt.clear()
        def arbeiter():
            while True:
                with sperre:
                    if not liste:
                        return
                    k = liste.pop(); n = len(liste)
                lade(k, ziel, jahre(k))
                if n % 200 == 0:
                    print(f"  noch {n} Quadrate ({time.time() - t0:.0f} s)", flush=True)
        for _ in range(4):
            t = threading.Thread(target=arbeiter); t.start(); laeufer.append(t)
        for t in laeufer:
            t.join()
    hole(alt, list(alt), lambda k: [alt[k], *[x for x in ALT if x != alt[k]]])
    for k in fehlt:
        del alt[k]
    print(f"{len(alt)} ältere Quadrate da, {len(fehlt)} gibt es nicht ({time.time() - t0:.0f} s)", flush=True)
    with Pool(4) as p:
        da = dict(p.imap_unordered(klein, sorted(alt.items()), 8))
    alt = {k: j for k, j in alt.items() if da[k]}
    # Auch das ältere Bild kahl? Dann den dritten Jahrgang ansehen und nehmen, wenn er deutlich grüner ist
    ort = lambda k, r=0: ((int(k[:4]) - e0) * P - r, (n1 - int(k[5:])) * P - r, (int(k[:4]) - e0 + 1) * P + r, (n1 - int(k[5:]) + 1) * P + r)
    def mittel(jahr_von, ks):
        w, n = karte(jahr_von, kms, e0, n1, B, H); aus = {}
        for k in ks:
            o = ort(k); kk = kahl.crop(o); a, b = (ImageStat.Stat(x.crop(o), kk.point(lambda v: 255 if v > 60 else 0)) for x in (w, n)); aus[k] = a.mean[0] * 255 / max(b.mean[0], 6) / 4 - 30 if a.count[0] > 200 else 99
        return aus
    arm = {k: v for k, v in mittel(lambda k: alt.get(k, neu[k]), alt).items() if v < 9 and alt[k] != DRITT and neu[k] != DRITT}; dritt = {}
    hole(dritt, list(arm), lambda k: [DRITT])
    with Pool(4) as p:
        gut = dict(p.imap_unordered(klein, sorted(dritt.items()), 8))
    m3 = mittel(lambda k: dritt.get(k, alt.get(k, neu[k])), [k for k in dritt if gut[k]]); wahl = [k for k, v in m3.items() if v > arm[k] + 3]
    for k in wahl:
        alt[k] = DRITT
    print(f"{len(arm)} Quadrate auch im älteren Jahrgang kahl, {len(wahl)} davon {DRITT} grüner ({time.time() - t0:.0f} s)", flush=True)
    wa, na = karte(lambda k: alt.get(k, neu[k]), kms, e0, n1, B, H); anders, _ = gruen(wa, na, 6); weit, _ = gruen(wa, na, 38)
    vorteil = ImageMath.lambda_eval(lambda d: d["max"](d["a"] - d["n"], d["b"] - d["f"]), a=anders, n=nah, b=weit, f=fern)
    g = ImageMath.lambda_eval(lambda d: d["convert"](d["max"](d["min"]((d["v"] - 3.0) / 4.0, 1.0), 0.0) * d["float"](d["k"]), "L"), v=vorteil, k=kahl)
    # über Wasser und Fels gibt es kein Maß: dort das Gewicht der Umgebung
    m = Image.new("L", (B, H))
    for k in alt:
        m.paste(255, ((int(k[:4]) - e0) * P, (n1 - int(k[5:])) * P, (int(k[:4]) - e0 + 1) * P, (n1 - int(k[5:]) + 1) * P))
    be = ImageMath.lambda_eval(lambda d: d["convert"](d["min"](d["a"] * 2, 255), "L"), a=nn.filter(ImageFilter.GaussianBlur(4))); f = ImageFilter.GaussianBlur(24)
    um = ImageMath.lambda_eval(lambda d: d["convert"](d["min"](d["float"](d["a"]) * 255.0 / d["max"](d["float"](d["b"]), 2.0), 255.0), "L"), a=ImageMath.lambda_eval(lambda d: d["convert"](d["a"] * d["b"] / 255, "L"), a=g, b=be).filter(f), b=be.filter(f))
    g = Image.composite(g, um, be).filter(ImageFilter.GaussianBlur(2))
    rand = m.filter(ImageFilter.MinFilter(9)).filter(ImageFilter.GaussianBlur(2)); g = ImageMath.lambda_eval(lambda d: d["convert"](d["a"] * d["b"] / 255, "L"), a=g, b=rand)      # am Rand der geholten Quadrate auf null
    jahr = {}
    for k in alt:
        x, y = (int(k[:4]) - e0) * P, (n1 - int(k[5:])) * P; c = g.crop((x - 1, y - 1, x + P + 1, y + P + 1))
        if c.getextrema()[1] > 6:
            c.save(f"{ZIEL}/{k}.png"); jahr[k] = alt[k]
    # Rest: nach dem Mischen immer noch kahl → nur die Farbe des Bewuchses
    w2, n2 = Image.composite(wa, wn, g), Image.composite(na, nn, g); nah2, _ = gruen(w2, n2, 6); fern2, _ = gruen(w2, n2, 20)
    rest = ImageMath.lambda_eval(lambda d: d["convert"](d["max"](d["min"]((10.0 - d["a"]) / 6.0, 1.0), 0.0) * d["max"](d["min"]((9.0 - d["b"]) / 4.0, 1.0), 0.0) * d["max"](d["min"]((d["float"](d["n"]) - 90.0) / 60.0, 1.0), 0.0)
                                  * d["float"](d["h"]), "L"), a=nah2, b=fern2, n=n2.filter(ImageFilter.GaussianBlur(12)), h=hoch).filter(ImageFilter.GaussianBlur(3)); gr = []
    for k in kms:
        c = ohne_orte(rest.crop(ort(k, 1)), k)
        if ImageStat.Stat(c).mean[0] > 8:
            c.save(f"{ZIEL}/{k}-gruen.png"); gr.append(k)
    print(f"{len(gr)} Quadrate ohne Sommerbild: Bewuchs nachgefärbt ({time.time() - t0:.0f} s)", flush=True); rest.resize((B // 4, H // 4), Image.BOX).save(f"{ZIEL}-gruen.png")
    json.dump({"gebiet": GEBIET, "jahr": jahr, "gruen": gr, "nord": NORD, "abgerufen": time.strftime("%Y-%m-%d")}, open(f"{CH}/sommer-{GEBIET}.json.teil", "w")); os.replace(f"{CH}/sommer-{GEBIET}.json.teil", f"{CH}/sommer-{GEBIET}.json")
    g.resize((B // 4, H // 4), Image.BOX).save(f"{ZIEL}-gewicht.png"); print(f"fertig: {len(jahr)} Quadrate mit Sommerbild ({time.time() - t0:.0f} s)", flush=True)


if __name__ == "__main__":
    main()
