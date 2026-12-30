#!/usr/bin/env python3
"""dunstfeld.py – örtlichen Dunst einer Bildquelle messen (Claude 30.12.2026).

Aufruf:  python3 -I werkzeug/dunstfeld.py        (nach luftbild.py/schnee.py, vor bloecke.py, schatten.py und farbe.py; rechnet über alle Gebiete)

Das slowenische Orthofoto trägt mehr Luftlicht als das österreichische, und zwar örtlich verschieden: Die dunkelsten 0,5 % liegen beim Blau zwischen 25 (Karst)
und 70 (Bled, Jesenice), in Österreich im Mittel bei 34. farbe.py zieht je Gebiet nur EINEN Sockel ab, der Rest machte den Wald milchig und flach.
Gemessen wird je z13-Kachel innerhalb der Grenze der Quelle, dann geglättet: das untere Viertel der Nachbarn (eine Kachel ohne echten Schatten, etwa Ebene oder
Stadt, darf den Dunst nicht vortäuschen), danach ein weiches Mittel. Abgelegt wird nur der Überschuss über den Bezug, linear je Kanal.
Ergebnis: kacheln/dunstfeld.json {quelle: {"x/y": [r, g, b]}}; farbe.entdunsten() zieht ihn beim Lesen der Rohbilder ab, die Rohbilder selbst bleiben unverändert.
"""
import importlib.util, json, os, sys

HIER = os.path.dirname(os.path.abspath(__file__))
ziel = next((a[7:] for a in sys.argv[1:] if a.startswith("--ziel=")), None); sys.argv = ["bloecke.py", "koessen"]
s = importlib.util.spec_from_file_location("bloecke", os.path.join(HIER, "bloecke.py")); b = importlib.util.module_from_spec(s); s.loader.exec_module(b); farbe = b.farbe
QUELLEN = ("slowenien",)
BEZUG = (29, 39, 34)     # Median des 0,5-%-Perzentils je z13-Kachel in Österreich (422 Kacheln in Kärnten, 30.12.2026)


def nachbarn(F, x, y):
    return [(F[(x + i, y + j)], (2 - abs(i)) * (2 - abs(j))) for i in (-1, 0, 1) for j in (-1, 0, 1) if (x + i, y + j) in F]


aus = {}
for q in QUELLEN:
    F = {}
    for x, y in sorted(b.ort):
        m = farbe.lb.grenzmaske(q, 13, x, y)
        if m.getextrema()[1] == 0 or sum(m.histogram()[128:]) < 40000:
            continue
        o = b.roh_bild(13, x, y)
        if o:
            h = o.histogram(m.point(lambda v: 255 if v > 200 else 0)); F[(x, y)] = [farbe.perzentil(h[256 * c:256 * c + 256], 0.005) for c in range(3)]
    V = {k: [sorted(n[0][c] for n in nachbarn(F, *k))[len(nachbarn(F, *k)) // 4] for c in range(3)] for k in F}
    W = {k: [sum(v[c] * g for v, g in nachbarn(V, *k)) / sum(g for _, g in nachbarn(V, *k)) for c in range(3)] for k in V}
    for _ in range(2):                           # über den Rand hinaus fortsetzen, damit dort zwischen Kachelmitten gerechnet werden kann
        neu = {(x + i, y + j) for x, y in W for i in (-1, 0, 1) for j in (-1, 0, 1)} - set(W)
        W.update({k: [sum(v[c] for v, _ in nachbarn(W, *k)) / len(nachbarn(W, *k)) for c in range(3)] for k in neu})
    aus[q] = {f"{x}/{y}": [round(max(0.0, farbe.lin(w[c]) - farbe.lin(float(BEZUG[c]))), 5) for c in range(3)] for (x, y), w in sorted(W.items())}
    print(q, len(F), "Kacheln gemessen, Sockel geglättet von", [round(min(w[c] for w in W.values())) for c in range(3)], "bis", [round(max(w[c] for w in W.values())) for c in range(3)], flush=True)
p = ziel or f"{b.ALLE}/dunstfeld.json"
json.dump(aus, open(p + ".teil", "w"), separators=(",", ":")); os.replace(p + ".teil", p)
