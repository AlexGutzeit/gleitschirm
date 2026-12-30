#!/usr/bin/env python3
# stand.py – kacheln/stand.json: je Gebiet und Kachelart eine kurze Kennung aus Namen, Größen und Zeiten der Dateien. Daran merkt das Spiel (spiel/js/welt/vorrat.js), ob das
# Gelände auf einem Gerät noch aktuell ist, ohne jede Kachel nachzufragen. Dort aufrufen, wo die Kacheln ausgeliefert werden, nachdem sie alle liegen; geht auch ohne
# (dann fragt das Spiel nach sieben Tagen nach).   Aufruf: python3 stand.py <Ordner kacheln>
import hashlib, json, os, re, sys
W = sys.argv[1]; KACHEL = re.compile(r"^(.+)/\d+/\d+\.\w+$"); NIE = {"stand.json", "stand.neu"}
stand = {}; n = 0
for g in sorted(os.listdir(W)):
    o = os.path.join(W, g)
    if not os.path.isdir(o): continue
    art = {}
    for p, dirs, dateien in os.walk(o):
        dirs.sort(); r = os.path.relpath(p, o)
        for d in sorted(dateien):
            s = os.stat(os.path.join(p, d)); name = d if r == "." else f"{r}/{d}"; m = KACHEL.match(name); a = m.group(1) if m else name; n += 1
            art.setdefault(a, hashlib.sha256()).update(f"{name} {s.st_size} {int(s.st_mtime)}\n".encode())
    stand[g] = {a: h.hexdigest()[:8] for a, h in sorted(art.items())}
with open(os.path.join(W, "stand.neu"), "w") as f: json.dump(stand, f, separators=(",", ":"))
os.chmod(os.path.join(W, "stand.neu"), 0o644); os.replace(os.path.join(W, "stand.neu"), os.path.join(W, "stand.json"))
print(f"{len(stand)} Gebiete, {n} Dateien, {os.path.getsize(os.path.join(W, 'stand.json'))} Bytes")
