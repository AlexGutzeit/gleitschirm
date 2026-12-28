"""haeuser_bild.py – Häuser aus den feinsten Luftbildern (z15) retuschieren und ihre Dachfarbe festhalten.

Aufruf:  python3 -I werkzeug/haeuser_bild.py koessen     (nach farbe.py und haeuser.mjs)

Im Spiel stehen innerhalb von ≈ 2,6 km 3D-Häuser; die z15-Luftbilder werden nur bis ≈ 2,3 km gezeigt. Dort wäre jedes Haus
doppelt: als 3D-Körper und als flaches Dachbild daneben (Versatz durch Kippen im Orthofoto, Dachvorsprung, Ungenauigkeit der
Umrisse). Daher:
  1. Dachfarbe je Gebäude aus dem UNRETUSCHIERTEN Bild: Mittel der mittleren Hälfte (nach Helligkeit) der Bildpunkte im auf 70 %
     verkleinerten Umriss – so zählen Sonnen- und Schattenseite des Dachs gleich. Wird als "rrggbb" an jedes Gebäude in
     haus/15/x/y.json angehängt.
  2. Umrisse (auch aus den Nachbarkacheln) um 2 Bildpunkte (≈ 3 m) erweitert maskieren und mit der Umgebung füllen
     (maskiertes Weichzeichnen grob → fein: 40, 16, 6, 3 Bildpunkte; feine Stufe nur, wo genug Boden in der Nähe ist).
  3. Leichter Bodenschatten (Umgebungsverdeckung) um jedes Haus, richtungslos – passt zu jedem Sonnenstand.
Ausgang ist bild/15, wie farbe.py es geschrieben hat; bild-retusche.json merkt sich die Prüfsumme jeder retuschierten Kachel, ein zweiter Lauf lässt
sie in Ruhe. (Bis 28.12.2026 lagen die Ausgangsbilder zusätzlich in bild-mit-haeusern/15; für ganze Regionen wäre das doppelter Platz. Wer neu
retuschieren will, lässt farbe.py vorher noch einmal laufen.) Rechnet auf sechs Prozessen, die Häuser werden je Kachel nachgeladen.
"""
import functools, hashlib, json, multiprocessing, os, sys
from PIL import Image, ImageDraw, ImageFilter, ImageMath, ImageChops

gebiet = sys.argv[1] if len(sys.argv) > 1 else "koessen"
DATEN = os.environ.get("GLEITSCHIRM_DATEN", os.path.expanduser("~/.local/share/gleitschirm-daten"))
K = f"{DATEN}/kacheln/{gebiet}"
# alle z15-Kacheln (mehrere Rechtecke einer Region ohne Doppelte)
KACHELN15 = sorted({(x, y) for s in json.load(open(f"{K}/stufen.json")) if s["z"] == 15
                    for x in range(s["x"][0], s["x"][1] + 1) for y in range(s["y"][0], s["y"][1] + 1)})
TEIL, PX = 8192, 512
f = PX / TEIL

def pruef(p):
    return hashlib.sha256(open(p, "rb").read()).hexdigest()

liste_pfad = f"{K}/bild-retusche.json"
retusche = json.load(open(liste_pfad)) if os.path.exists(liste_pfad) else {}

@functools.lru_cache(maxsize=400)
def haus(x, y):
    p = f"{K}/haus/15/{x}/{y}.json"
    return json.load(open(p)) if os.path.exists(p) else {"g": []}

def dachfarbe(img, ring):
    pts = [(ring[i] * f, ring[i + 1] * f) for i in range(0, len(ring), 2)]
    cx = sum(p[0] for p in pts) / len(pts); cy = sum(p[1] for p in pts) / len(pts)
    klein = [(cx + (px - cx) * 0.7, cy + (py - cy) * 0.7) for px, py in pts]
    x0 = max(0, int(min(p[0] for p in klein))); x1 = min(PX - 1, int(max(p[0] for p in klein)) + 1)
    y0 = max(0, int(min(p[1] for p in klein))); y1 = min(PX - 1, int(max(p[1] for p in klein)) + 1)
    if x1 < x0 or y1 < y0:
        return None
    m = Image.new("L", (x1 - x0 + 1, y1 - y0 + 1), 0)
    ImageDraw.Draw(m).polygon([(px - x0, py - y0) for px, py in klein], fill=255)
    pix, mp = img.load(), m.load()
    proben = [pix[i, j] for j in range(y0, y1 + 1) for i in range(x0, x1 + 1) if mp[i - x0, j - y0]]
    if len(proben) < 3:
        i, j = min(PX - 1, max(0, int(cx))), min(PX - 1, max(0, int(cy)))
        proben = [pix[i, j]]
    proben.sort(key=lambda c: 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2])
    n = len(proben)
    mitte = proben[n // 4: max(n // 4 + 1, 3 * n // 4)]
    return tuple(round(sum(c[k] for c in mitte) / len(mitte)) for k in range(3))

def mal(a, b, ausdruck):
    """Gleitkomma-Ausdruck über zwei Kanäle, auf 0…255 begrenzt."""
    return ImageMath.lambda_eval(lambda e: e["convert"](e["min"](e["max"](ausdruck(e), 0.0), 255.0) + 0.5, "L"), a=a, b=b)   # + 0.5: Pillow schneidet ab

def eine(k):
    """retuschiert eine Kachel; gibt (Kachel, Prüfsumme oder None, Zahl der Dachfarben) zurück"""
    x, y = k; anzahl_haus = 0; eigen = haus(x, y); ziel = f"{K}/bild/15/{x}/{y}.jpg"
    # Maske aus eigenen und Nachbar-Umrissen
    maske = Image.new("L", (PX, PX), 0)
    d = ImageDraw.Draw(maske)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for geb in haus(x + dx, y + dy)["g"]:
                ring = geb[5]
                d.polygon([(ring[i] * f + dx * PX, ring[i + 1] * f + dy * PX) for i in range(0, len(ring), 2)], fill=255)
    if not eigen["g"] and not maske.getbbox() or not os.path.exists(ziel) or retusche.get(f"{x}/{y}") == pruef(ziel):
        return k, None, 0
    img = Image.open(ziel).convert("RGB")
    # 1. Dachfarben der eigenen Gebäude
    if eigen["g"]:
        for geb in eigen["g"]:
            c = dachfarbe(img, geb[5])
            if len(geb) < 7:
                geb.append("")
            geb[6] = "%02x%02x%02x" % c if c else ""
            anzahl_haus += 1
        p = f"{K}/haus/15/{x}/{y}.json"; json.dump(eigen, open(p + ".teil", "w"), ensure_ascii=False, separators=(",", ":")); os.replace(p + ".teil", p)      # Nachbarprozesse lesen mit
    # 2. Maske erweitern
    if not maske.getbbox():
        return k, None, anzahl_haus
    umriss = maske
    maske = maske.filter(ImageFilter.MaxFilter(5))           # + 2 Bildpunkte (≈ 3 m)
    frei = ImageChops.invert(maske)                            # 255 = Boden behalten
    # 3. Füllen: maskiertes Weichzeichnen, grob → fein (fein gewinnt, wo genug Boden in der Nähe ist)
    schwarz = Image.new("RGB", (PX, PX), 0)
    boden = Image.composite(img, schwarz, frei)
    fuellung = None
    for r, schwelle in ((40, 0), (16, 50), (6, 90), (3, 130)):
        bb = boden.filter(ImageFilter.GaussianBlur(r)); mb = frei.filter(ImageFilter.GaussianBlur(r))
        kanal = [mal(k, mb, lambda e: e["float"](e["a"]) * 255.0 / (e["float"](e["b"]) + 0.5)) for k in bb.split()]
        stufe = Image.merge("RGB", kanal)
        genug = mb.point(lambda v, s=schwelle: 255 if v > s else 0)
        fuellung = stufe if fuellung is None else Image.composite(stufe, fuellung, genug)
    neu = Image.composite(img, fuellung, frei)
    # 4. Bodenschatten: weich um den echten Umriss, am Rand ≈ 11 %, nach ≈ 4 m verklungen
    schatten = umriss.filter(ImageFilter.GaussianBlur(2.5))
    faktor = schatten.point(lambda v: round(255 - 0.22 * v))
    neu = Image.merge("RGB", [ImageChops.multiply(k, faktor) for k in neu.split()])
    neu.save(ziel, "JPEG", quality=84, optimize=True)
    return k, pruef(ziel), anzahl_haus


if __name__ == "__main__":
    n = [0, 0]
    with multiprocessing.get_context("fork").Pool(6) as pool:
        for (x, y), summe, h in pool.imap_unordered(eine, KACHELN15, 16):
            n[0] += h
            if summe:
                retusche[f"{x}/{y}"] = summe; n[1] += 1
    json.dump(retusche, open(liste_pfad, "w"), indent=0)
    print(f"{n[0]} Dachfarben, {n[1]} Luftbilder retuschiert")
