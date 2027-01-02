#!/usr/bin/env python3
# bw_null.py – Das DGM1 aus Baden-Württemberg schreibt jenseits der Landesgrenze (Bodensee) 0,00 m statt „keine Daten“. In der 5-m-Ablage werden solche
# Felder (unter 50 m) und ihre Nachbarn (Mittel aus echten Punkten und Nullen) auf „keine Daten“ gesetzt. Mehrfacher Aufruf schadet nicht.
import array, glob, os
Z = os.path.expanduser("~/.local/share/gleitschirm-daten/quellen/bw-dgm/5m/")
def lies(e, n):
    try:
        a = array.array("H"); a.frombytes(open(f"{Z}{e}_{n}.u16", "rb").read()); return a
    except OSError: return None
GRENZE = (250 + 500) * 10      # tiefer liegt im geholten Gebiet nichts (Rhein bei Basel 245 m wäre die erste Ausnahme)
namen = [os.path.basename(f)[:-4] for f in glob.glob(Z + "*.u16")]; roh = {}
for s in namen:
    a = lies(*s.split("_")); q = [i for i, v in enumerate(a) if 0 < v < GRENZE]
    if q: roh[tuple(map(int, s.split("_")))] = (a, q)
weg = {}
for (e, n), (a, q) in roh.items():
    for i in q:
        x, y = i % 200, i // 200
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                X, Y, E, N = x + dx, y + dy, e, n
                if X < 0: X, E = 199, e - 1
                elif X > 199: X, E = 0, e + 1
                if Y < 0: Y, N = 199, n + 1
                elif Y > 199: Y, N = 0, n - 1
                weg.setdefault((E, N), set()).add(Y * 200 + X)
m = 0
for (e, n), q in weg.items():
    a = roh[(e, n)][0] if (e, n) in roh else lies(e, n)
    if a is None: continue
    for i in q:
        if a[i]: a[i] = 0; m += 1
    p = f"{Z}{e}_{n}.u16"; open(p + ".neu", "wb").write(a.tobytes()); os.replace(p + ".neu", p)
print(len(namen), "Kacheln,", len(weg), "geändert,", m, "Felder auf „keine Daten“")
