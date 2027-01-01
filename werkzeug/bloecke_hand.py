#!/usr/bin/env python3
"""Nur neue Handkanten messen und anhängen, alle vorhandenen bleiben unberührt (Claude 01.01.2027).

Aufruf:  ZIEL=<probe.json> python3 -I werkzeug/bloecke_hand.py <gebiet> "<Teil des Namens in bloecke-hand.json>"
Dauert eine Minute statt zehn; die Suche nach neuen Kanten über alle Gebiete macht weiter bloecke.py.
"""
import importlib.util, json, math, os, sys
s = importlib.util.spec_from_file_location("bloecke", os.path.join(os.path.dirname(os.path.abspath(__file__)), "bloecke.py")); bl = importlib.util.module_from_spec(s); sys.modules["bloecke"] = bl; s.loader.exec_module(bl)
import multiprocessing
farbe, pool = bl.farbe, multiprocessing.get_context("fork").Pool
alt = [{**v, "knoten": {int(k): w for k, w in v["knoten"].items()}, "kennlinien": {int(k): w for k, w in v["kennlinien"].items()}} for v in json.load(open(f"{bl.ALLE}/bloecke.json"))]
neu = []; bl.treppen(neu, sys.argv[2])
L = farbe.BLOECKE = alt + neu; print(len(alt), "vorhandene,", len(neu), "neue Kanten", flush=True)
for i in range(len(alt), len(L)):
    a = L[i]; a["kennlinien"] = {}; n = range(math.floor(a["von"]), math.ceil(a["bis"]))
    with pool(bl.PROZESSE) as p:
        h = {e[1]: e[2] for e in p.imap(bl.messen, [(i, k) for k in n], 1) if e[2]}
    for k in n:
        um = [(1 if j else 2, h[k + j]) for j in (-1, 0, 1) if k + j in h]
        if um:
            a["kennlinien"][k] = [bl.kennlinien(*[[sum(g * e[c][s][v] for g, e in um) for v in range(256)] for s in (0, 1)]) for c in range(3)]
    for k, q in a["kennlinien"].items():
        print(k, "Verschiebung bei Grau 20/40/80/120/180:", [[round(q[c][0][v], 1) for v in (20, 40, 80, 120, 180)] for c in range(3)], flush=True)
    with pool(bl.PROZESSE) as p:
        bl.pruefen(i, p)
ziel = os.environ.get("ZIEL") or sys.exit("ohne ZIEL= wird nichts geschrieben")
json.dump(L, open(f"{ziel}.neu", "w"), separators=(",", ":")); os.replace(f"{ziel}.neu", ziel); print("fertig")
