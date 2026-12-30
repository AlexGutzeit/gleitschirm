"""haeuser_bild.py – Häuser aus den feinsten Luftbildern (z15) retuschieren und ihre Dachfarbe festhalten.

Aufruf:  python3 -I werkzeug/haeuser_bild.py koessen                  (nach farbe.py und haeuser.mjs)
         python3 -I werkzeug/haeuser_bild.py koessen --nachbessern    (fertige Kacheln mit alter Füllung einmalig neu füllen, ohne farbe.py)

Im Spiel stehen innerhalb von ≈ 2,6 km 3D-Häuser; die z15-Luftbilder werden nur bis ≈ 2,3 km gezeigt. Dort wäre jedes Haus
doppelt: als 3D-Körper und als flaches Dachbild daneben (Versatz durch Kippen im Orthofoto, Dachvorsprung, Ungenauigkeit der
Umrisse). Daher:
  1. Dachfarbe je Gebäude aus dem UNRETUSCHIERTEN Bild: Mittel der mittleren Hälfte (nach Helligkeit) der Bildpunkte im auf 70 %
     verkleinerten Umriss – so zählen Sonnen- und Schattenseite des Dachs gleich. Wird als "rrggbb" an jedes Gebäude in
     haus/15/x/y.json angehängt.
  2. Maske aus den Umrissen (auch aus den Nachbarkacheln): 1 Bildpunkt (≈ 1,6 m) ringsum immer, bis 3 m alles, was nicht grün ist (Dachrand),
     bis 6 m alles, was dunkel und nicht grün ist (Schlagschatten). Gärten und Straßen bleiben stehen.
  3. Füllung aus der Umgebung über eine Bildpyramide (nah gewinnt vor fern). Dunkles zählt kaum (Schatten). Wo ringsum viel Grün ist, zählt fast nur
     Grün – sonst wird es in dichten Dörfern grau, weil zwischen den Häusern vor allem Dachränder übrig sind (bis 30.12.2026 so gewesen); in einer
     Altstadt oder einem Gewerbegebiet bleibt es Pflaster. Dazu ein feines Korn, damit es nicht wie glattgestrichen aussieht. Gerechnet wird mit
     64 Bildpunkten (≈ 100 m) Rand aus den Nachbarkacheln, sonst sähe man die Kachelgrenzen; geschrieben wird erst in bild-neu15/.
  4. Leichter Bodenschatten (Umgebungsverdeckung) um jedes Haus, richtungslos – passt zu jedem Sonnenstand.
Ausgang ist bild/15, wie farbe.py es geschrieben hat; bild-retusche.json merkt sich die Prüfsumme jeder retuschierten Kachel, ein zweiter Lauf lässt
sie in Ruhe ("_fuellung": 2 = alle Kacheln mit der Füllung vom 30.12.2026). (Bis 28.12.2026 lagen die Ausgangsbilder zusätzlich in
bild-mit-haeusern/15; für ganze Regionen wäre das doppelter Platz. Wer neu retuschieren will, lässt farbe.py vorher noch einmal laufen.)
Rechnet auf sechs Prozessen, die Häuser werden je Kachel nachgeladen.
"""
import functools, hashlib, json, multiprocessing, os, random, shutil, sys
from PIL import Image, ImageDraw, ImageFilter, ImageMath, ImageChops

NACHBESSERN = "--nachbessern" in sys.argv
gebiet = next((a for a in sys.argv[1:] if not a.startswith("--")), "koessen")
DATEN = os.environ.get("GLEITSCHIRM_DATEN", os.path.expanduser("~/.local/share/gleitschirm-daten"))
K = f"{DATEN}/kacheln/{gebiet}"
# alle z15-Kacheln (mehrere Rechtecke einer Region ohne Doppelte)
KACHELN15 = sorted({(x, y) for s in json.load(open(f"{K}/stufen.json")) if s["z"] == 15
                    for x in range(s["x"][0], s["x"][1] + 1) for y in range(s["y"][0], s["y"][1] + 1)})
TEIL, PX = 8192, 512
f = PX / TEIL
RAND = 64; W0 = PX + 2 * RAND                            # Rechenfenster mit Rand
NEU = f"{K}/bild-neu15"

def pruef(p):
    return hashlib.sha256(open(p, "rb").read()).hexdigest()

liste_pfad = f"{K}/bild-retusche.json"
retusche = json.load(open(liste_pfad)) if os.path.exists(liste_pfad) else {}
naht_pfad = f"{K}/bild-naht.json"                             # Prüfsummen von naht.py: beim Nachbessern mitziehen
nahtliste = json.load(open(naht_pfad)) if os.path.exists(naht_pfad) else {}

@functools.lru_cache(maxsize=400)
def haus(x, y):
    p = f"{K}/haus/15/{x}/{y}.json"
    return json.load(open(p)) if os.path.exists(p) else {"g": []}

@functools.lru_cache(maxsize=48)
def lies(x, y):
    p = f"{K}/bild/15/{x}/{y}.jpg"
    return Image.open(p).convert("RGB") if os.path.exists(p) else None

def fenster(x, y):
    """Bild samt Rand aus den Nachbarkacheln und Maske der fehlenden Nachbarn (255 = kein Bild)"""
    img = Image.new("RGB", (W0, W0)); leer = Image.new("L", (W0, W0), 255)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            t = lies(x + dx, y + dy)
            if t:
                o = (RAND + dx * PX, RAND + dy * PX); img.paste(t, o); leer.paste(0, (o[0], o[1], o[0] + PX, o[1] + PX))
    return img, leer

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

rechne = ImageMath.lambda_eval

def rampe(e, v, a, b):
    return e["min"](e["max"]((v - a) / (b - a), 0.0), 1.0)

def _korn():
    z = random.Random(7); n = Image.new("L", (W0, W0)); n.putdata([int(max(0, min(255, z.gauss(128, 40)))) for _ in range(W0 * W0)])
    return ImageChops.blend(n.filter(ImageFilter.GaussianBlur(0.7)), n.filter(ImageFilter.GaussianBlur(1.8)), 0.5)
KORN = _korn()

def bodenschatten(umriss, k=0.15):
    """Faktor 0…255: unter dem Haus 1 − k, am Rand die Hälfte, nach ≈ 4 m verklungen"""
    return umriss.filter(ImageFilter.GaussianBlur(2.5)).point(lambda v: round(255 - k * v))

def dick(m, n=1, w=ImageChops.lighter):
    """n-mal um einen Bildpunkt wachsen (mit ImageChops.darker: schrumpfen); zehnmal schneller als MaxFilter, am Fensterrand ohne Bedeutung"""
    o = ImageChops.offset
    for _ in range(n):
        m = w(m, w(o(m, 1, 0), o(m, -1, 0))); m = w(m, w(o(m, 0, 1), o(m, 0, -1)))
    return m

def fuellen(img, umriss, leer, schon=False):
    """Dächer durch Boden ersetzen. schon: Bild trägt bereits die alte Füllung (2 Bildpunkte Rand, Bodenschatten 0,22)"""
    if schon:
        alt = bodenschatten(umriss, 0.22)
        img = Image.merge("RGB", [rechne(lambda e: e["convert"](e["min"](e["float"](e["a"]) * 255.0 / e["float"](e["s"]) + 0.5, 255.0), "L"), a=k, s=alt) for k in img.split()])
    r, g, b = img.split(); L = img.convert("L")
    gruen = rechne(lambda e: e["convert"](255.0 * rampe(e, e["float"](e["g"]) - (e["float"](e["r"]) + e["float"](e["b"])) / 2.0, 2.0, 9.0) * rampe(e, e["float"](e["L"]), 35.0, 60.0), "L"), r=r, g=g, b=b, L=L)
    fremd = gruen.filter(ImageFilter.BoxBlur(1)).point(lambda v: 0 if v > 110 else 255); dunkel = L.point(lambda v: 255 if v < 80 else 0)
    weiter = lambda n: dick(umriss, n)
    maske = ImageChops.lighter(weiter(2 if schon else 1), ImageChops.lighter(ImageChops.darker(weiter(2), fremd), ImageChops.darker(weiter(4), ImageChops.darker(fremd, dunkel))))
    maske = ImageChops.lighter(maske, dick(dick(maske), 1, ImageChops.darker))     # Krümel zwischen den Häusern
    # Grünanteil der freien Punkte ringsum (≈ 50–100 m)
    frei = ImageChops.invert(ImageChops.lighter(maske, leer)); k32 = (W0 // 16, W0 // 16)
    um = [rechne(lambda e: e["float"](e["a"]), a=frei), rechne(lambda e: e["float"](e["a"]) * e["float"](e["g"]) / 255.0, a=frei, g=gruen)]
    um = [k.resize(k32, Image.BOX) for k in um]
    for _ in range(2):
        um = [k.resize((W0 // 32, W0 // 32), Image.BOX).resize(k32, Image.BICUBIC) for k in um]
    anteil = rechne(lambda e: rampe(e, e["g"] / (e["f"] + 1.0), 0.10, 0.30), f=um[0], g=um[1]).resize((W0, W0), Image.BILINEAR)
    # Gewicht je Bildpunkt, dann Pyramide: hinunter mitteln, hinauf auffüllen
    # helle graue Punkte (Straße, Dachreste) zählen weniger, sonst legt sich ein heller Schleier um jede Straße
    W = rechne(lambda e: e["float"](e["m"]) / 255.0 * (0.02 + 0.98 * rampe(e, e["float"](e["L"]), 48.0, 100.0)) * (1.0 - e["t"] * (0.97 - 0.97 * e["float"](e["g"]) / 255.0))
               * (1.0 - 0.75 * rampe(e, e["float"](e["L"]), 125.0, 165.0) * (1.0 - e["float"](e["g"]) / 255.0)), m=frei, L=L, g=gruen, t=anteil)
    C = [rechne(lambda e: e["float"](e["a"]) * e["w"], a=k, w=W) for k in (r, g, b)]
    stufen, q = [(W, C)], W0
    while q > 5:
        q //= 2; W = W.resize((q, q), Image.BOX); C = [k.resize((q, q), Image.BOX) for k in C]; stufen.append((W, C))
    F = None
    for W, C in reversed(stufen):
        N = [rechne(lambda e: e["a"] / (e["w"] + 1e-6), a=k, w=W) for k in C]
        if F is None:
            F = N; continue
        A = rechne(lambda e: e["min"](e["w"] * 3.0, 1.0), w=W)
        F = [rechne(lambda e: e["u"] * (1.0 - e["a"]) + e["n"] * e["a"], u=u.resize(W.size, Image.BICUBIC), n=n, a=A) for u, n in zip(F, N)]
    F = Image.merge("RGB", [rechne(lambda e: e["convert"](e["min"](e["max"](e["a"] * (1.0 + (e["float"](e["r"]) - 128.0) / 128.0 * 0.3) + 0.5, 0.0), 255.0), "L"), a=k, r=KORN) for k in F])
    neu = Image.composite(F, img, ImageChops.lighter(maske, maske.filter(ImageFilter.GaussianBlur(0.8)))); s = bodenschatten(umriss)
    return Image.merge("RGB", [ImageChops.multiply(k, s) for k in neu.split()])

def eine(k):
    """retuschiert eine Kachel; gibt (Kachel, Prüfsumme oder None, Zahl der Dachfarben) zurück"""
    x, y = k; anzahl_haus = 0; eigen = haus(x, y); ziel = f"{K}/bild/15/{x}/{y}.jpg"; mitte = (RAND, RAND, RAND + PX, RAND + PX)
    # Umrisse aus eigenen und Nachbarkacheln
    umriss = Image.new("L", (W0, W0), 0)
    d = ImageDraw.Draw(umriss)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for geb in haus(x + dx, y + dy)["g"]:
                ring = geb[5]
                d.polygon([(ring[i] * f + dx * PX + RAND, ring[i + 1] * f + dy * PX + RAND) for i in range(0, len(ring), 2)], fill=255)
    belegt = umriss.crop(mitte).getbbox()
    if not eigen["g"] and not belegt or not os.path.exists(ziel):
        return k, None, 0
    def schreibe(schon):
        img, leer = fenster(x, y); neu = f"{NEU}/{x}/{y}.jpg"; os.makedirs(os.path.dirname(neu), exist_ok=True)
        fuellen(img, umriss, leer, schon).crop(mitte).save(neu, "JPEG", quality=86 if schon else 84, optimize=True)
        return pruef(neu)
    if NACHBESSERN:
        if not belegt or f"{x}/{y}" not in retusche:
            return k, None, 0
        return k, schreibe(True), 0
    if retusche.get(f"{x}/{y}") == pruef(ziel):
        return k, "schon", 0
    img = lies(x, y)
    # 1. Dachfarben der eigenen Gebäude
    if eigen["g"]:
        for geb in eigen["g"]:
            c = dachfarbe(img, geb[5])
            if len(geb) < 7:
                geb.append("")
            geb[6] = "%02x%02x%02x" % c if c else ""
            anzahl_haus += 1
        p = f"{K}/haus/15/{x}/{y}.json"; json.dump(eigen, open(p + ".teil", "w"), ensure_ascii=False, separators=(",", ":")); os.replace(p + ".teil", p)      # Nachbarprozesse lesen mit
    # 2. bis 4. Dächer durch Boden ersetzen
    return k, schreibe(False) if belegt else None, anzahl_haus


if __name__ == "__main__":
    if NACHBESSERN and retusche.get("_fuellung") == 2:
        sys.exit("schon nachgebessert")
    n = [0, 0, 0]; shutil.rmtree(NEU, ignore_errors=True)
    with multiprocessing.get_context("fork").Pool(6) as pool:
        for (x, y), summe, h in pool.imap_unordered(eine, KACHELN15, 16):
            n[0] += h
            if summe == "schon":
                n[2] += 1
            elif summe:
                if f"15/{x}/{y}" in nahtliste and nahtliste[f"15/{x}/{y}"] == retusche.get(f"{x}/{y}"):
                    nahtliste[f"15/{x}/{y}"] = summe
                retusche[f"{x}/{y}"] = summe; n[1] += 1
    for (x, y) in KACHELN15:                                       # erst jetzt an ihren Platz: die Nachbarn haben mit den Ausgangsbildern gerechnet
        if os.path.exists(f"{NEU}/{x}/{y}.jpg"):
            os.replace(f"{NEU}/{x}/{y}.jpg", f"{K}/bild/15/{x}/{y}.jpg")
    shutil.rmtree(NEU, ignore_errors=True)
    if NACHBESSERN or not n[2]:
        retusche["_fuellung"] = 2
    json.dump(retusche, open(liste_pfad, "w"), indent=0)
    if NACHBESSERN and nahtliste:
        json.dump(nahtliste, open(naht_pfad, "w"), indent=0)
    print(f"{n[0]} Dachfarben, {n[1]} Luftbilder retuschiert" + (f", {n[2]} waren es schon" if n[2] else ""))
