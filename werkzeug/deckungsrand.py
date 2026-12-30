#!/usr/bin/env python3
"""Rand einer Befliegung aus der Durchsicht ihrer Rohkacheln (AGEA 2023, Stufe 16) als Linienzug für bloecke-hand.json (Claude 30.12.2026).

Aufruf: python3 -I werkzeug/deckungsrand.py x0 x1 y0 y1 <Startseite w|n> <Start> [Toleranz]      (z13-Kacheln; Start = ungefähre Lage auf dieser Seite,
        Toleranz in Punkten der Stufe 15, je ≈ 1,7 m)
Die Bildblöcke des Dienstes sind gegen das Kachelnetz gekippt (Meridiankonvergenz), der Rand ist also kein Treppenzug aus Geraden, sondern sägezahnartig versetzt
(bis 70 m). Farbkanten suchen (bloecke.treppe_messen) streut dort; die Maske ist auf den Punkt genau. Gedeckt heißt: AGEA 2023 oder Südtirol 2023 (hat Vorrang).
"""
import importlib.util, io, os, sys
from PIL import Image, ImageChops
R = os.path.expanduser("~/.local/share/gleitschirm-daten/quellen/luftbild/"); N = 2048      # Punkte je z13-Kachel (Stufe 15 zu 512)
A = sys.argv; sys.argv = ["luftbild.py", "gardasee"]
spec = importlib.util.spec_from_file_location("lb", os.path.join(os.path.dirname(os.path.abspath(__file__)), "luftbild.py")); lb = importlib.util.module_from_spec(spec); spec.loader.exec_module(lb); sys.argv = A
x0, x1, y0, y1 = map(int, sys.argv[1:5]); seite, start = sys.argv[5], float(sys.argv[6]); W, H = (x1 - x0 + 1) * N, (y1 - y0 + 1) * N; _felder = {}


def lies(p):
    return Image.open(p).convert("RGBA").getchannel("A") if os.path.exists(p) and os.path.getsize(p) else None


_grob = {}


def grob(x, y):
    """Deckung der z14-Kachel (256²): sie sagt, durch welche Felder der Rand läuft"""
    if (x, y) not in _grob:
        a = lies(f"{R}ag23/14/{x}/{y}.bild") or Image.new("L", (256, 256), 0); b = lies(f"{R}bz/13/{x // 2}/{y // 2}.png")
        if b:
            a = ImageChops.lighter(a, b.crop((256 * (x % 2), 256 * (y % 2), 256 * (x % 2) + 256, 256 * (y % 2) + 256)))
        _grob[x, y] = a
    return _grob[x, y]


def feld(i, j):
    """Deckung eines 256er-Felds der Stufe 16: aus der z14-Kachel, am Rand aus der Kachel selbst (nachgeladen, im Takt von luftbild.holen)"""
    x, y = x0 * 8 + i, y0 * 8 + j; g = grob(x // 4, y // 4); k = (64 * (x % 4), 64 * (y % 4)); g = g.crop((*k, k[0] + 64, k[1] + 64)); lo, hi = g.getextrema()
    if lo == hi:
        return bytes([hi]) * 65536
    b = lies(f"{R}bz/13/{x // 8}/{y // 8}.png"); d = lb.holen(f"{lb.KACHELDIENST['agea2023'][1]}16/{y}/{x}", f"{R}ag23/16/{x}/{y}.bild")
    a = Image.open(io.BytesIO(d)).convert("RGBA").getchannel("A") if d else Image.new("L", (256, 256), 0)
    if b:
        a = ImageChops.lighter(a, b.crop((64 * (x % 8), 64 * (y % 8), 64 * (x % 8) + 64, 64 * (y % 8) + 64)).resize((256, 256), Image.NEAREST))
    return a.point(lambda v: 255 if v > 127 else 0).tobytes()


def da(c, r):
    if not (0 <= c < W and 0 <= r < H):
        return False
    k = (c >> 8, r >> 8)
    if k not in _felder:
        _felder[k] = feld(*k)
    return _felder[k][(r & 255) * 256 + (c & 255)] > 0


# Rand verfolgen: auf den Gitterlinien entlang, das Gedeckte links (Start von Westen) bzw. links (Start von Norden: östlich)
if seite == "w":
    r = min((r for r in range(1, H) if da(0, r - 1) and not da(0, r)), key=lambda r: abs(y0 + r / N - start)); p, d = (0, r), (1, 0)
else:
    c = min((c for c in range(1, W) if da(c, 0) and not da(c - 1, 0)), key=lambda c: abs(x0 + c / N - start)); p, d = (c, 0), (0, 1)
zug = [p]
links = lambda p, d: {(1, 0): (p[0], p[1] - 1), (0, 1): (p[0], p[1]), (-1, 0): (p[0] - 1, p[1]), (0, -1): (p[0] - 1, p[1] - 1)}[d]      # Feld links voraus
rechts = lambda p, d: {(1, 0): (p[0], p[1]), (0, 1): (p[0] - 1, p[1]), (-1, 0): (p[0] - 1, p[1] - 1), (0, -1): (p[0], p[1] - 1)}[d]
for _ in range(2000000):
    p = (p[0] + d[0], p[1] + d[1]); zug.append(p)
    if not (0 < p[0] < W and 0 < p[1] < H):
        break
    if not da(*links(p, d)):
        d = (d[1], -d[0])                       # Gedecktes weicht zurück: nach links
    elif da(*rechts(p, d)):
        d = (-d[1], d[0])                       # Gedecktes voraus: nach rechts


def duenner(Z, tol):
    """Douglas-Peucker ohne Rekursion"""
    halt = {0, len(Z) - 1}; stapel = [(0, len(Z) - 1)]
    while stapel:
        a, b = stapel.pop(); (ax, ay), (bx, by) = Z[a], Z[b]; dx, dy = bx - ax, by - ay; q = dx * dx + dy * dy; best, wo = 0.0, None
        for i in range(a + 1, b):
            t = max(0.0, min(1.0, ((Z[i][0] - ax) * dx + (Z[i][1] - ay) * dy) / q)) if q else 0.0; e = (Z[i][0] - ax - t * dx) ** 2 + (Z[i][1] - ay - t * dy) ** 2
            if e > best:
                best, wo = e, i
        if best > tol * tol:
            halt.add(wo); stapel += [(a, wo), (wo, b)]
    return [Z[i] for i in sorted(halt)]


P = [[round(x0 + a / N, 5), round(y0 + b / N, 5)] for a, b in duenner(zug, float(sys.argv[7]) if len(sys.argv) > 7 else 2.0)]
print("[" + ", ".join(f"[{a}, {b}]" for a, b in P) + "]"); print(len(zug), "Schritte,", len(P), "Punkte", file=sys.stderr)
