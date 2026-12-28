#!/usr/bin/env python3
"""naht.py – gerade Kanten im Luftbild weich ausgleichen.

Aufruf:  python3 -I werkzeug/naht.py pustertal          (nach farbe.py und haeuser_bild.py; schreibt bild/13 … bild/15)

Orthofotos sind aus vielen Überflügen zusammengesetzt. Wo zwei mit anderer Sonne oder anderem Farbabgleich aneinanderstoßen, bleibt eine gerade
Kante, die man aus der Luft als Strich in der Wiese sieht. Die auffälligen stehen in werkzeug/naehte.json als grober Linienzug (lat, lon). Das
Werkzeug sucht die Kante auf wenige Bildpunkte genau, misst entlang der Linie den Farbversatz beider Seiten (Median, je Kanal) und verteilt ihn:
an der Kante treffen sich beide Seiten in der Mitte, nach „breite“ Bildpunkten (z15, ≈ 1,6 m) ist die Korrektur ausgeklungen.
Die Ausgangsbilder liegen danach in bild-vor-naht/; ein zweiter Lauf geht wieder von ihnen aus, solange bild/ nicht neu geschrieben wurde.
"""
import hashlib, json, math, os, shutil, sys
from PIL import Image, ImageFilter

GEBIET = sys.argv[1] if len(sys.argv) > 1 else "pustertal"
DATEN = os.environ.get("GLEITSCHIRM_DATEN") or os.path.expanduser("~/.local/share/gleitschirm-daten")
K, PX = f"{DATEN}/kacheln/{GEBIET}", 512
naehte = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "naehte.json"))).get(GEBIET, [])
pruef = lambda p: hashlib.sha256(open(p, "rb").read()).hexdigest()
liste_pfad, haus_pfad = f"{K}/bild-naht.json", f"{K}/bild-retusche.json"
liste = json.load(open(liste_pfad)) if os.path.exists(liste_pfad) else {}
hausliste = json.load(open(haus_pfad)) if os.path.exists(haus_pfad) else {}
glatt = lambda t: 0.0 if t <= 0 else 1.0 if t >= 1 else t * t * (3 - 2 * t)
median = lambda l: sorted(l)[len(l) // 2]


def ausgang(z, x, y):
    """Bild ohne Nahtausgleich (bei Bedarf aus bild/ übernommen)"""
    vor, da, k = f"{K}/bild-vor-naht/{z}/{x}/{y}.jpg", f"{K}/bild/{z}/{x}/{y}.jpg", f"{z}/{x}/{y}"
    if not os.path.exists(da): return None
    if not os.path.exists(vor) or liste.get(k) != pruef(da):
        os.makedirs(os.path.dirname(vor), exist_ok=True); shutil.copy2(da, vor)
    return vor


def punkt(lat, lon, z=15):
    n = 2 ** z * PX
    return (lon + 180) / 360 * n, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n


class Mosaik:
    """Ausschnitt der Stufe 15, leicht entrauscht, Werte als Logarithmus"""
    def __init__(self, x0, y0, x1, y1):
        self.i0, self.j0 = int(x0 // PX), int(y0 // PX); i1, j1 = int(x1 // PX), int(y1 // PX)
        self.b = Image.new("RGB", ((i1 - self.i0 + 1) * PX, (j1 - self.j0 + 1) * PX)); self.leer = set()
        for i in range(self.i0, i1 + 1):
            for j in range(self.j0, j1 + 1):
                p = ausgang(15, i, j)
                if p: self.b.paste(Image.open(p).convert("RGB"), ((i - self.i0) * PX, (j - self.j0) * PX))
                else: self.leer.add((i, j))
        self.b = self.b.filter(ImageFilter.MedianFilter(3)); self.p = self.b.load(); self.lg = [math.log(v + 4) for v in range(256)]

    def wert(self, x, y):
        a, b = int(x) - self.i0 * PX, int(y) - self.j0 * PX
        if not (0 <= a < self.b.width and 0 <= b < self.b.height): return None
        r, g, bl = self.p[a, b]
        return self.lg[r], self.lg[g], self.lg[bl]


def feinlage(M, P, such=16):
    """Jedes Teilstück auf die wirkliche Kante schieben: je Station den Querversatz mit dem deutlichsten Farbsprung suchen, dann eine Gerade hindurch"""
    stuecke = []
    for (ax, ay), (bx, by) in zip(P, P[1:]):
        l = math.hypot(bx - ax, by - ay); ux, uy = (bx - ax) / l, (by - ay) / l; nx, ny = -uy, ux; punkte = []
        for s in range(4, int(l) - 4, 6):
            quer = []
            for o in range(-such - 9, such + 10):
                w = [M.wert(ax + ux * (s + t) + nx * o, ay + uy * (s + t) + ny * o) for t in (-4, 0, 4)]; w = [q for q in w if q]
                quer.append(None if not w else (sum(q[2] - q[1] for q in w) / len(w), sum(q[0] - q[1] for q in w) / len(w), sum(q[1] for q in w) / len(w)))
            if None in quer: continue
            best, wo = 0, None
            for o in range(-such, such + 1):
                m = o + such + 9; A, B = quer[m + 2:m + 9], quer[m - 8:m - 1]; d = sum(abs(sum(q[c] for q in A) - sum(q[c] for q in B)) / 7 * g for c, g in ((0, 1.0), (1, 0.6), (2, 0.35)))
                if d > best: best, wo = d, o
            if wo is not None: punkte.append((s, wo, best))
        # Gerade o = a + b·s, Ausreißer in fünf Runden verwerfen
        a, b, gut = 0.0, 0.0, punkte
        for runde in range(6):
            W = sum(q[2] for q in gut)
            if len(gut) < 5 or W <= 0: break
            ms, mo = sum(q[0] * q[2] for q in gut) / W, sum(q[1] * q[2] for q in gut) / W; vs = sum(q[2] * (q[0] - ms) ** 2 for q in gut)
            b = sum(q[2] * (q[0] - ms) * (q[1] - mo) for q in gut) / vs if vs else 0.0; a = mo - b * ms
            rest = max(1.5, 1.6 * median([abs(q[1] - a - b * q[0]) for q in gut])); gut = [q for q in punkte if abs(q[1] - a - b * q[0]) <= rest]
        treu = len(gut) / max(1, len(punkte))
        if treu < 0.3: a = b = 0.0                                     # keine klare Kante (Wald): Lage aus der Liste
        stuecke.append(((ax + nx * a, ay + ny * a), (bx + nx * (a + b * l), by + ny * (a + b * l)), treu))
    Q = [stuecke[0][0]]
    for (a, e, _), (f, b, _) in zip(stuecke, stuecke[1:]):             # Knick: Schnittpunkt der beiden Geraden, bei flachem Winkel die Mitte
        ux, uy, vx, vy = e[0] - a[0], e[1] - a[1], b[0] - f[0], b[1] - f[1]; q = ux * vy - uy * vx; mitte = ((e[0] + f[0]) / 2, (e[1] + f[1]) / 2)
        if abs(q) > 0.2 * math.hypot(ux, uy) * math.hypot(vx, vy):
            t = ((f[0] - a[0]) * vy - (f[1] - a[1]) * vx) / q; s = (a[0] + ux * t, a[1] + uy * t)
            if math.hypot(s[0] - mitte[0], s[1] - mitte[1]) < 2 * such: mitte = s
        Q.append(mitte)
    return Q + [stuecke[-1][1]], [t for *_, t in stuecke]


def versatz(M, P, schritt=12):
    """Farbversatz (Logarithmus, Seite links minus rechts der Laufrichtung) an Stationen entlang der Linie, geglättet, an den Enden auslaufend"""
    st, weg = [], 0.0
    for (ax, ay), (bx, by) in zip(P, P[1:]):
        l = math.hypot(bx - ax, by - ay); ux, uy = (bx - ax) / l, (by - ay) / l; nx, ny = -uy, ux
        for i in range(int(l // schritt)):
            s = (i + 0.5) * schritt; je = []
            for o in (4, 7, 11, 16, 22, 29):
                A = [M.wert(ax + ux * (s + t) + nx * o, ay + uy * (s + t) + ny * o) for t in (-4, 0, 4)]; B = [M.wert(ax + ux * (s + t) - nx * o, ay + uy * (s + t) - ny * o) for t in (-4, 0, 4)]
                for q, r in zip(A, B):
                    if q and r: je.append([q[c] - r[c] for c in range(3)])
            st.append((weg + s, [median([q[c] for q in je]) for c in range(3)] if je else [0, 0, 0]))
        weg += l
    aus = []
    for i, (s, _) in enumerate(st):                                   # Median über ± 12 Stationen (≈ 230 m), damit Wege und Bäume nicht stören
        um = [q for _, q in st[max(0, i - 12):i + 13]]; rand = glatt(min(s, weg - s) / 110)
        aus.append([max(-0.5, min(0.5, median([q[c] for q in um]))) * rand for c in range(3)])
    n = len(aus); aus = [[sum(aus[j][c] for j in range(max(0, i - 5), min(n, i + 6))) / (min(n, i + 6) - max(0, i - 5)) for c in range(3)] for i in range(n)]
    return aus, weg


felder = []
for N in naehte:
    P = [punkt(*q) for q in N["punkte"]]; breite = N.get("breite", 260); r = breite + 20
    M = Mosaik(min(p[0] for p in P) - 60, min(p[1] for p in P) - 60, max(p[0] for p in P) + 60, max(p[1] for p in P) + 60)
    vorher = P
    P, treu = feinlage(M, P, N.get("such", 16)); V, weg = versatz(M, P)
    print(f"{N['name']}: {weg * 1.65:.0f} m, Kante gefunden auf {', '.join(f'{t * 100:.0f} %' for t in treu)}; verschoben um höchstens {max(math.hypot(a[0] - b[0], a[1] - b[1]) for a, b in zip(vorher, P)):.0f} Punkte; Versatz im Mittel R/G/B {' '.join(f'{100 * (math.exp(sum(v[c] for v in V) / len(V)) - 1):+.0f} %' for c in range(3))}")
    seg, s0 = [], 0.0
    for (ax, ay), (bx, by) in zip(P, P[1:]): l = math.hypot(bx - ax, by - ay); seg.append((ax, ay, (bx - ax) / l, (by - ay) / l, l, s0)); s0 += l
    felder.append((seg, V, breite, weg, (min(p[0] for p in P) - r, min(p[1] for p in P) - r, max(p[0] for p in P) + r, max(p[1] for p in P) + r)))

n = 0
for z in (15, 14, 13):
    m = 2 ** (15 - z); kacheln = set()
    for *_, (x0, y0, x1, y1) in felder:
        for i in range(int(x0 // (PX * m)), int(x1 // (PX * m)) + 1):
            for j in range(int(y0 // (PX * m)), int(y1 // (PX * m)) + 1): kacheln.add((i, j))
    for i, j in sorted(kacheln):
        p = ausgang(z, i, j)
        if not p: continue
        b = Image.open(p).convert("RGB"); q = b.load(); anders = False
        for seg, V, breite, weg, (x0, y0, x1, y1) in felder:
            for b_y in range(PX):
                Y = (j * PX + b_y + 0.5) * m
                if not y0 <= Y <= y1: continue
                for b_x in range(PX):
                    X = (i * PX + b_x + 0.5) * m
                    if not x0 <= X <= x1: continue
                    d0, seite, s = 1e18, 0, 0
                    for ax, ay, ux, uy, l, s0 in seg:
                        dx, dy = X - ax, Y - ay; t = dx * ux + dy * uy; o = dy * ux - dx * uy; e = 0 if 0 <= t <= l else -t if t < 0 else t - l; d = o * o + e * e
                        if d < d0: d0, seite, s = d, o, s0 + min(l, max(0, t))
                    d = math.sqrt(d0)
                    if d >= breite: continue
                    # am Knick und an den Enden: weich zwischen den Seiten statt hart an der gedachten Verlängerung
                    v = V[min(len(V) - 1, int(s / weg * len(V)))]; k = 0.5 * (1 - glatt(d / breite)) * (1 if seite > 0 else -1) * min(1, abs(seite) / max(d, 1e-6)); r, g, bl = q[b_x, b_y]
                    q[b_x, b_y] = tuple(min(255, max(0, round((w + 4) * math.exp(-k * v[c]) - 4))) for c, w in enumerate((r, g, bl))); anders = True
        if not anders: continue
        ziel = f"{K}/bild/{z}/{i}/{j}.jpg"; b.save(ziel, "JPEG", quality=86, optimize=True); liste[f"{z}/{i}/{j}"] = h = pruef(ziel); n += 1
        if z == 15 and f"{i}/{j}" in hausliste: hausliste[f"{i}/{j}"] = h      # sonst hielte haeuser_bild.py das Bild für neu
json.dump(liste, open(liste_pfad, "w"), indent=0)
if hausliste: json.dump(hausliste, open(haus_pfad, "w"), indent=0)
print(f"{n} Kacheln ausgeglichen")
