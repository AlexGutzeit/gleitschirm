#!/usr/bin/env python3
"""Gerade Kanten zwischen Befliegungsblöcken im Rohbild finden und ausmessen (Claude 29.12.2026).

Aufruf:  python3 -I werkzeug/bloecke.py <gebiet> [--dazu]        (nach luftbild/schnee, vor schatten.py und farbe.py; rechnet immer über alle Gebiete)

Die Orthofotos sind aus Blöcken zusammengesetzt, jeder mit eigenem Farbstich und eigener Sonne. Wo zwei aneinanderstoßen, bleibt eine schnurgerade
Stufe, oft über 50 km (Dachstein: bläulich gegen oliv, 40 % Helligkeit). Der weiche Farbausgleich in farbe.py kann eine scharfe Kante nicht treffen.

1. Suchen: Die Kanten laufen gerade, waagrecht/senkrecht im Netz der jeweiligen Landesvermessung, also in den Kacheln höchstens um die Meridiankonvergenz
   gekippt. Je Kachel und Richtung wird die Zeile gesucht, an der in fast allen 16 Teilstücken derselbe Farbsprung sitzt; nur Ketten über
   mindestens drei Kacheln zählen (zwei bei sehr deutlichem Sprung). Wege, Ufer und Waldränder laufen nie so lange so gerade. Die Lage wird auf
   Stufe 15 nachgemessen.
2. Messen: Direkt beiderseits der Kante liegt derselbe Boden. Die Verteilungen der Grauwerte müssen also gleich sein; der Ausgleich bildet beide auf
   ihre Mitte ab (je Kanal eine Kennlinie, denn dunkler Wald ist anders verfärbt als heller Fels). Kurze Kanten zuerst, sie enden an langen.
Ergebnis: kacheln/bloecke.json (gemeinsam, weil Kanten über Gebietsgrenzen laufen); farbe.rohbild() wendet es auf 13–15 an (bloecke_ausgleichen).
3. Von Hand (bloecke-hand.json): Treppenkanten. Wo zwei Befliegungen Blatt für Blatt versetzt aneinanderstoßen (Vorarlberg gegen Tirol), ist jedes Stück kürzer als drei
   Kacheln, der Sucher sieht sie nicht. Dort steht der ungefähre Linienzug von Norden nach Süden; die genaue Lage wird auf Stufe 15 nachgemessen (treppe_messen).
   "anschluss" nennt Kanten, die an einer Treppe enden. Mit --dazu bleiben alle vorhandenen Kanten unverändert, nur neue oder verlängerte kommen hinzu: So passt ein
   neues Gebiet zu den schon gerechneten, ohne dass die noch einmal durch farbe.py müssen.
Geschwungene Montagelinien (Italien) und Landesgrenzen sind nicht gemeint.
"""
import importlib.util, json, math, multiprocessing, os, sys, time
from array import array
from PIL import Image, ImageChops

spec = importlib.util.spec_from_file_location("farbe", os.path.join(os.path.dirname(os.path.abspath(__file__)), "farbe.py"))
farbe = importlib.util.module_from_spec(spec); spec.loader.exec_module(farbe)
ALLE = f"{farbe.lb.DATEN}/kacheln"
farbe.BLOECKE = []                              # hier zählen die unberührten Rohbilder
LG = [math.log(v + 6) for v in range(256)]
MITTEL = (9.0, 10.3333, 12.0, 13.3333, 15.0)    # Hauptmeridiane der Landesnetze (UTM 32/33, Gauß-Krüger 4, Lambert Österreich, M28)
PROZESSE, T = 5, 6                              # T: Punkte je Seite für den Sprung

ort = {}                                        # z13-Kachel → Ordner des Gebiets
for g in sorted(os.listdir(ALLE)):
    p = f"{ALLE}/{g}/stufen.json"
    if os.path.exists(p) and os.path.isdir(f"{ALLE}/{g}/bild-roh/13"):
        for s in json.load(open(p)):
            if s["z"] == 13:
                for x in range(s["x"][0], s["x"][1] + 1):
                    for y in range(s["y"][0], s["y"][1] + 1):
                        ort.setdefault((x, y), f"{ALLE}/{g}")
x0, x1, y0, y1 = min(k[0] for k in ort), max(k[0] for k in ort), min(k[1] for k in ort), max(k[1] for k in ort)


def roh(z, x, y):
    """Rohbild wie in farbe.rohbild(), nur ohne Kantenausgleich"""
    b = roh_bild(z, x, y); return b and farbe.entdunsten(b, z, x, y)


def roh_bild(z, x, y):
    teil = 2 ** (z - 13); g = ort.get((x // teil, y // teil))
    for p in (f"{g}/bild-schneefrei/{z}/{x}/{y}.jpg", f"{g}/bild-roh/{z}/{x}/{y}.jpg") if g else ():
        if os.path.exists(p):
            return Image.open(p).convert("RGB")
    return None


def neigungen(x, y):
    """mögliche Kippung (Punkte je Punkt) in der Kachel: 0 (Blattschnitt nach Länge/Breite) und die Meridiankonvergenz jedes Netzes"""
    lon, lat = (x + 0.5) / 8192 * 360 - 180, math.atan(math.sinh(math.pi * (1 - 2 * (y + 0.5) / 8192)))
    return sorted({0.0} | {round(math.tan(math.radians((lon - m) * math.sin(lat))), 4) for m in MITTEL})


def spruenge(bilder):
    """bilder: RGB-Bilder 16 × h untereinander (None = fehlt). Je Streifen und Farbmaß (Blau/Grün, Rot/Grün, Grün) Mittel der T Zeilen ab r minus Mittel der T davor"""
    h = next(b.height for b in bilder if b); L = h * len(bilder); D = []
    summen = [[array("d", bytes(8 * (L + 1))) for _ in range(3)] for _ in range(16)]
    for n, b in enumerate(bilder):
        p = b.tobytes() if b else None; o = n * h
        for s in range(16):
            A, B, C = summen[s]
            for j in range(h):
                if p:
                    q = (j * 16 + s) * 3; g = LG[p[q + 1]]; A[o + j + 1] = A[o + j] + LG[p[q + 2]] - g; B[o + j + 1] = B[o + j] + LG[p[q]] - g; C[o + j + 1] = C[o + j] + g
                else:
                    A[o + j + 1], B[o + j + 1], C[o + j + 1] = A[o + j], B[o + j], C[o + j]
    for s in summen:
        D.append([array("f", [(q[r + 1 + T] - q[r + 1] - q[r] + q[r - T]) / T if T <= r < L - T - 1 else 0.0 for r in range(L)]) for q in s])      # die Zeile r selbst bleibt außen vor
    for n in range(len(bilder) + 1):            # Rand der Karte ist keine Kante
        if (n == 0 or bilder[n - 1] is None) != (n == len(bilder) or bilder[n] is None):
            for s in range(16):
                for m in range(3):
                    for q in range(max(0, n * h - T - 1), min(L, n * h + T + 2)):
                        D[s][m][q] = 0.0
    return D


def bewerten(D, r, vs):
    guete, sprung = 0.0, []
    for m in range(3):
        w = sorted(D[s][m][r + vs[s]] for s in range(16)); med = (w[7] + w[8]) / 2; mad = sorted(abs(v - med) for v in w)[8]; sprung.append(med)
        if abs(med) > 0.018:
            guete = max(guete, abs(med) / (0.46 * mad + (0.010 if m < 2 else 0.03)))
    return guete, sprung


def streifen(b, richtung):
    return (b if richtung == "w" else b.transpose(Image.TRANSPOSE)).resize((16, 512), Image.BOX) if b else None


def suchen(auftrag):
    """Kandidaten einer Kachelspalte (richtung w: waagrechte Kanten) oder Kachelzeile (s): [(richtung, fest, Lage in z13-Punkten, Neigung, Güte, Sprung je Farbmaß)]"""
    richtung, fest = auftrag; a, b = (y0, y1) if richtung == "w" else (x0, x1); k = lambda n: (fest, n) if richtung == "w" else (n, fest); da = [k(n) in ort for n in range(a, b + 1)]
    if not any(da):
        return []
    D = spruenge([streifen(roh(13, *k(n)), richtung) for n in range(a, b + 1)]); L = len(D[0][0]); aus = []
    for n, ok in enumerate(da):
        if not ok:
            continue
        best = {}
        for t in neigungen(*k(a + n)):
            t = t if richtung == "w" else -t     # gekippt ist das ganze Netz: senkrechte Linien laufen in Gegenrichtung schräg
            vs = [round(t * 32 * (s - 7.5)) for s in range(16)]
            for r in range(max(n * 512, 24 + T), min((n + 1) * 512, L - 25 - T)):
                if max(abs(D[1][m][r + vs[1]] + D[5][m][r + vs[5]] + D[10][m][r + vs[10]] + D[14][m][r + vs[14]]) for m in (0, 1, 2)) > 0.08:
                    g, sp = bewerten(D, r, vs)
                    if g > 2.2:
                        best[r, t] = (g, sp)
        while best:                              # beste Lagen, Umgebung unterdrücken
            (r, t), (g, sp) = max(best.items(), key=lambda e: e[1][0]); aus.append((richtung, fest, r + a * 512, t, g, sp)); best = {q: v for q, v in best.items() if abs(q[0] - r) > 14}
    return aus


def ketten(kand):
    """Kandidaten benachbarter Kacheln zu Linien verbinden"""
    linien = []
    for richtung in "ws":
        frei = sorted((k for k in kand if k[0] == richtung), key=lambda k: -k[4]); benutzt = set(); je = {}
        for k in frei:
            je.setdefault(k[1], []).append(k)
        for k in frei:
            if id(k) in benutzt:
                continue
            kette = {k[1]: k}
            for dr in (1, -1):
                n, letzte, luecke = k[1] + dr, k, 0
                while luecke < 3:
                    soll = letzte[2] + letzte[3] * 512 * (n - letzte[1]); fund = None
                    for q in je.get(n, []):
                        if id(q) in benutzt or abs(q[2] - soll) > 8 + 2 * luecke or sum(a * b for a, b in zip(q[5], k[5])) <= 0 and q[4] <= 4:
                            continue
                        if fund is None or q[4] - abs(q[2] - soll) * 0.4 > fund[4] - abs(fund[2] - soll) * 0.4:
                            fund = q
                    if fund:
                        kette[n] = letzte = fund; luecke = 0
                    else:
                        luecke += 1
                    n += dr
            g = [q[4] for q in kette.values()]
            if len(g) >= 3 and sum(g) > 14 or len(g) == 2 and min(g) > 5 and sum(g) > 12:
                benutzt |= {id(q) for q in kette.values()}; linien.append((richtung, [kette[n] for n in sorted(kette)]))
    weiter = True                                # Stücke derselben Geraden verbinden (dazwischen Fels oder Schnee ohne Farbunterschied, oder doppelt gefunden)
    while weiter:
        weiter = False
        for i, (r, a) in enumerate(linien):
            for j, (q, b) in enumerate(linien):
                if i == j or r != q or a[0][1] > b[0][1] or b[0][1] - a[-1][1] > 6:
                    continue
                nah = min(((v, w) for v in a for w in b), key=lambda e: abs(e[0][1] - e[1][1])); n = nah[1][1] - nah[0][1]; steig = [(l[-1][2] - l[0][2]) / (l[-1][1] - l[0][1]) for l in (a, b)]
                if abs(nah[1][2] - nah[0][2] - n * (steig[0] + steig[1]) / 2) < 8 + 2 * abs(n) and abs(steig[0] - steig[1]) < 6:
                    v = {k[1]: k for k in a}
                    for k in b:
                        if k[1] not in v or v[k[1]][4] < k[4]:
                            v[k[1]] = k
                    linien[i] = (r, [v[m] for m in sorted(v)]); del linien[j]; weiter = True; break
            if weiter:
                break
    return linien


def nachmessen(auftrag):
    """Lage auf Stufe 15, je Kachel der Kette an zwei Feinkacheln neben der Mitte; Ergebnis in z13-Punkten"""
    richtung, n, lage, neigung = auftrag; aus = []
    for i in (1, 2):
        l = (lage + neigung * 128 * (i - 1.5)) * 4; c = int(l // 512); bilder = []
        for q in (c - 1, c, c + 1):
            bilder.append(streifen(roh(15, *((4 * n + i, q) if richtung == "w" else (q, 4 * n + i))), richtung))
        if bilder[1] is None:
            continue
        D = spruenge(bilder); vs = [round(neigung * 32 * (s - 7.5)) for s in range(16)]; m = round(l) - (c - 1) * 512
        w = [(bewerten(D, r, vs)[0], r) for r in range(max(24 + T, m - 18), min(len(D[0][0]) - 25 - T, m + 19))]; g, r = max(w)
        if g > 3:
            aus.append((g, (r + 0.5 + (c - 1) * 512) / 4 - neigung * 128 * (i - 1.5)))
    return (richtung, n, max(aus)) if aus else None


def geglaettet(l):
    """Lage der Kante an jeder Kachelmitte: gewichtete Gerade durch höchstens sieben Nachbarn, Ausreißer verworfen; an beiden Enden zwei Kacheln weiter"""
    aus = {}
    for n in range(l[0][1] - 2, l[-1][1] + 3):
        um = sorted(l, key=lambda q: abs(q[1] - n))[:7]
        for _ in range(4):
            W = sum(q[4] for q in um); mx = sum(q[4] * q[1] for q in um) / W; my = sum(q[4] * q[2] for q in um) / W; v = sum(q[4] * (q[1] - mx) ** 2 for q in um)
            b = sum(q[4] * (q[1] - mx) * (q[2] - my) for q in um) / v if v else um[0][3] * 512
            rest = sorted(abs(q[2] - my - b * (q[1] - mx)) for q in um); gut = [q for q in um if abs(q[2] - my - b * (q[1] - mx)) <= max(0.4, 2.5 * rest[len(rest) // 2])]
            if len(gut) < 3 or len(gut) == len(um):
                break
            um = gut
        aus[n] = (my + b * (n - mx)) / 512
    return aus


def ende_suchen(auftrag):
    """Wo genau hört die Kante auf? Sprung in Stücken zu 32 Punkten über die letzten beiden Kacheln und zwei weitere; Ende = wahrscheinlichste Trennstelle zwischen
    „Sprung wie sonst auf dieser Kante“ und „kein Sprung“"""
    a, sprung, ende = auftrag; w = a["richtung"] == "w"; sinn = 1 if ende == "bis" else -1; letzte = a["bis"] - 1 if sinn > 0 else a["von"]; werte = []
    for n in range(letzte - sinn, letzte + 3 * sinn, sinn):
        if not min(a["knoten"]) <= n <= max(a["knoten"]):
            break
        lage = farbe.kantenlage(a, n + 0.5); c = math.floor(lage); b = [roh(13, *((n, c + q) if w else (c + q, n))) for q in (-1, 0, 1)]
        if b[1] is None or lage - c < 0.03 and b[0] is None or lage - c > 0.97 and b[2] is None:
            break
        D = spruenge([streifen(q, a["richtung"]) for q in b]); s16 = []
        for s in range(16):
            r = min(len(D[0][0]) - 1, max(0, math.floor((farbe.kantenlage(a, n + (s + 0.5) / 16) - c + 1) * 512))); s16.append([D[s][m][r] for m in range(3)])
        werte += s16 if sinn > 0 else s16[::-1]
    if not werte:
        return a[ende]
    summe, best, wo = 0.0, 0.0, 0
    for i, v in enumerate(werte):
        summe += sum((v[m] * sprung[m] - sprung[m] ** 2 / 2) / f for m, f in enumerate((0.004, 0.004, 0.02)))
        if summe > best:
            best, wo = summe, i + 1
    return letzte - 1 + wo / 16 if sinn > 0 else letzte + 2 - wo / 16


def anschluesse(linien, pool):
    """Enden mit Querkanten verbinden: läuft die andere durch, endet diese dort (T-Stoß), sonst bilden beide eine Ecke. Lose Enden laufen aus"""
    L = [{"richtung": r, "knoten": geglaettet(l), "von": l[0][1], "bis": l[-1][1] + 1, "stuecke": len(l), "guete": round(sum(q[4] for q in l) / len(l), 1)} for r, l in linien]
    auf = [(a, [sorted(q[5][m] for q in l)[len(l) // 2] for m in range(3)], e) for a, (_, l) in zip(L, linien) for e in ("von", "bis")]; enden = pool.map(ende_suchen, auf, 1)
    for a, von, bis in zip(L, enden[::2], enden[1::2]):
        if bis - von > 0.5:
            a["von"], a["bis"] = von, bis
    schnitt = lambda a, b, u: (lambda s: (s, farbe.kantenlage(a, s)))(farbe.kantenlage(b, farbe.kantenlage(a, farbe.kantenlage(b, farbe.kantenlage(a, u)))))
    i = 0
    while i < len(L):                            # Kreuzung (vier Blöcke): die kürzere teilen, jedes Stück endet an der längeren
        a = L[i]
        for b in L[i + 1:]:
            if b["richtung"] != a["richtung"]:
                u, q = schnitt(a, b, (a["von"] + a["bis"]) / 2)
                if a["von"] + 0.35 < u < a["bis"] - 0.35 and b["von"] + 0.35 < q < b["bis"] - 0.35:
                    L[i:i + 1] = [dict(a, bis=u), dict(a, von=u)]; i -= 1; break
        i += 1
    neu = []
    for a in L:
        for ende in ("von", "bis"):
            best = None
            for j, b in enumerate(L):
                if b["richtung"] == a["richtung"]:
                    continue
                u, q = schnitt(a, b, a[ende]); ecke = not b["von"] + 0.35 < q < b["bis"] - 0.35; weg = (u - a[ende]) * (1 if ende == "von" else -1)      # weg > 0: kürzen, < 0: verlängern
                if b["von"] - 0.7 <= q <= b["bis"] + 0.7 and -0.7 <= weg <= 0.35 and (best is None or abs(u - a[ende]) < abs(best[0] - a[ende])):
                    best = (round(u, 5), j, ecke)
            neu.append(best or (a[ende], None, False))
    for a, v, b in zip(L, neu[::2], neu[1::2]):
        a["von"], a["von_an"], a["von_ecke"] = v; a["bis"], a["bis_an"], a["bis_ecke"] = b
    return L


def feinmessen(auftrag):
    """Lage der Kante i an der Laufkoordinate u (1/8 Kachel lang) auf Stufe 15: (i, u-Mitte, Abweichung von der bisherigen Lage, Güte)"""
    i, u = auftrag; a = farbe.BLOECKE[i]; w = a["richtung"] == "w"; lage = farbe.kantenlage(a, u + 1 / 16); b = Image.new("RGB", (256, 288)); l0 = round(lage * 2048) - 144; o = round(u * 2048)
    for kq in range(l0 // 512, (l0 + 287) // 512 + 1):
        for kl in range(o // 512, (o + 255) // 512 + 1):
            t = roh(15, *((kl, kq) if w else (kq, kl)))
            if t:
                b.paste(t if w else t.transpose(Image.TRANSPOSE), (kl * 512 - o, kq * 512 - l0))
    D = spruenge([b.resize((16, 288), Image.BOX)]); g, r = max((bewerten(D, r, [0] * 16)[0], r) for r in range(24 + T, 288 - 25 - T))
    return i, u + 1 / 16, (l0 + r + 0.5) / 2048 - lage, g


def feinlage(L, pool):
    """Knoten nachziehen: Die Kette kennt je Kachel nur eine Lage; ist die am Ende falsch, läuft die Gerade bis 60 Punkte (Stufe 15) neben der Kante her (Lechtal, 30.12.)"""
    E = pool.map(feinmessen, [(i, a["von"] + 0.03 + k / 4) for i, a in enumerate(L) if not a.get("treppe") and not a.get("fest") for k in range(int((a["bis"] - a["von"] - 0.18) * 4) + 1)], 4)
    for i, a in enumerate(L):
        e = [(u, d, g) for j, u, d, g in E if j == i and g > 4]
        if len(e) < 5:
            continue
        neu = {}
        for n in a["knoten"]:
            um = sorted(e, key=lambda q: abs(q[0] - n - 0.5))[:28]
            for _ in range(6):
                W = sum(q[2] for q in um); mu = sum(q[2] * q[0] for q in um) / W; md = sum(q[2] * q[1] for q in um) / W; v = sum(q[2] * (q[0] - mu) ** 2 for q in um)
                b = sum(q[2] * (q[0] - mu) * (q[1] - md) for q in um) / v if v > 1e-3 else 0.0; rest = sorted(abs(q[1] - md - b * (q[0] - mu)) for q in um)
                gut = [q for q in um if abs(q[1] - md - b * (q[0] - mu)) <= max(0.0015, 2.5 * rest[len(rest) // 2])]
                if len(gut) == len(um) or len(gut) < 5:
                    break
                um = gut
            neu[n] = a["knoten"][n] + md + b * (n + 0.5 - mu)
        m = max(abs(neu[n] - a["knoten"][n]) for n in neu if a["von"] - 1 < n < a["bis"]) * 2048
        if m > 3:
            print(f"   Kante {i}: Lage um bis zu {m:.0f} Punkte (Stufe 15) berichtigt, {len(e)} Messungen", flush=True)
        a["knoten"] = neu


def gegenprobe(auftrag):
    """Sprung quer zur Kante i in der Halbkachel k (Stufe 14), Punktpaare 3–8 Punkte beiderseits: Median je Kanal (vorher, nachher). None: nicht messbar"""
    i, k = auftrag; a = farbe.BLOECKE[i]; w = a["richtung"] == "w"; u = (k + 0.5) / 2
    if not a["von"] + 0.2 < u < a["bis"] - 0.2:
        return None
    lage = farbe.kantenlage(a, u) * 2; q = math.floor(lage); o = round((lage - q) * 512); x, y = (k, q) if w else (q, k); r = roh(14, x, y)
    if o < 9 or o > 502 or r is None:
        return None
    def sprung(b):
        b = b if w else b.transpose(Image.TRANSPOSE); aus = []
        for c in b.split():
            d = sorted(p - s for p, s in zip(c.crop((0, o + 3, 512, o + 8)).resize((128, 1), Image.BOX).tobytes(), c.crop((0, o - 8, 512, o - 3)).resize((128, 1), Image.BOX).tobytes())); aus.append(d[64])
        return aus
    return i, k, sprung(farbe.bloecke_ausgleichen(r, 14, x, y, range(i))), sprung(farbe.bloecke_ausgleichen(r, 14, x, y, range(i + 1)))


def pruefen(i, pool):
    """Gibt es die Kante wirklich? Ohne echten Sprung würde der Ausgleich selbst eine Stufe malen: ganz streichen oder ein Ende ohne Sprung kürzen"""
    a = farbe.BLOECKE[i]; e = [q for q in pool.map(gegenprobe, [(i, k) for k in range(math.floor(a["von"] * 2), math.ceil(a["bis"] * 2))], 1) if q]
    if not e or a.get("treppe"):
        return
    med = lambda w: sorted(w)[len(w) // 2]; mitte = lambda E, s: max(abs(med([q[s][c] for q in E])) for c in range(3)); print(f"      Gegenprobe: Sprung {mitte(e, 2)} → {mitte(e, 3)}", flush=True)
    if mitte(e, 2) < 4 and mitte(e, 3) >= mitte(e, 2):
        print("      kein echter Sprung: Kante gestrichen", flush=True); a["kennlinien"] = {}; return
    for ende, sinn in (("von", 1), ("bis", -1)):
        while a["bis"] - a["von"] > 2:
            rand = [q for q in e if (0 < q[1] / 2 + 0.25 - a["von"] < 1.6 if sinn > 0 else 0 < a["bis"] - q[1] / 2 - 0.25 < 1.6)]
            if len(rand) < 2 or not (mitte(rand, 2) < 6 and mitte(rand, 3) > mitte(rand, 2) + 1):
                break
            a[ende] = a[ende] + sinn; a["gekuerzt"] = True; a[ende + "_an"], a[ende + "_ecke"] = None, False; print(f"      {ende}: ohne echten Sprung, gekürzt auf {a[ende]:.2f}", flush=True)
    a["kennlinien"] = {k: v for k, v in a["kennlinien"].items() if a["von"] - 1 < k < a["bis"]}


def treppe_messen(P):
    """Linienzug nachmessen: je Stück die Lage der Kante alle 1/8 Kachel auf Stufe 15, Ausgleichsgerade, Ecken = Schnittpunkte"""
    geraden = []
    for (ax, ay), (bx, by) in zip(P, P[1:]):
        w = abs(bx - ax) > abs(by - ay); u0, u1 = sorted((ax, bx) if w else (ay, by)); lage = (ay + by) / 2 if w else (ax + bx) / 2; werte = []; n = max(1, round((u1 - u0 - 0.08) * 8))
        for i in range(n):
            u = u0 + 0.04 + (u1 - u0 - 0.08) * i / n; b = Image.new("RGB", (256, 288)); l0 = round(lage * 2048) - 144; o = round(u * 2048)
            for kq in range(l0 // 512, (l0 + 287) // 512 + 1):
                for kl in range(o // 512, (o + 255) // 512 + 1):
                    t = roh(15, *((kl, kq) if w else (kq, kl)))
                    if t:
                        b.paste(t if w else t.transpose(Image.TRANSPOSE), (kl * 512 - o, kq * 512 - l0))
            D = spruenge([b.resize((16, 288), Image.BOX)]); g, r = max((bewerten(D, r, [0] * 16)[0], r) for r in range(24 + T, 288 - 25 - T))
            werte.append((u + 1 / 16, (l0 + r + 0.5) / 2048, g))
        gut = [q for q in werte if q[2] > 2.5] or werte
        for _ in range(6):                      # Gerade mit Güte als Gewicht, Ausreißer raus
            W = sum(q[2] for q in gut); mu = sum(q[2] * q[0] for q in gut) / W; ml = sum(q[2] * q[1] for q in gut) / W; v = sum(q[2] * (q[0] - mu) ** 2 for q in gut)
            b = sum(q[2] * (q[0] - mu) * (q[1] - ml) for q in gut) / v if v > 1e-3 else 0.0; b = b if abs(b) < 0.02 else 0.0
            rest = sorted(abs(q[1] - ml - b * (q[0] - mu)) for q in gut); neu = [q for q in gut if abs(q[1] - ml - b * (q[0] - mu)) <= max(0.0015, 2.5 * rest[len(rest) // 2])]
            if len(neu) == len(gut) or len(neu) < 2:
                break
            gut = neu
        print(f"   Stück {'waagrecht' if w else 'senkrecht'} {u0:.2f}–{u1:.2f}: Lage {ml:.4f} (geschätzt {lage:.3f}), Neigung {b:+.4f}, {len(gut)} von {len(werte)} Messungen, Streuung {rest[len(rest) // 2] * 2048:.1f} Punkte (Stufe 15)", flush=True)
        if rest[len(rest) // 2] * 2048 > 5:
            print("     streut zu sehr, es gilt die geschätzte Lage"); ml, b = lage, 0.0
        geraden.append((w, ml - b * mu, b))
    def punkt(g, u):
        return (u, g[1] + g[2] * u) if g[0] else (g[1] + g[2] * u, u)
    aus = [punkt(geraden[0], P[0][0] if geraden[0][0] else P[0][1])]
    for g, h in zip(geraden, geraden[1:]):
        q, z_ = (g, h) if g[0] else (h, g); x = (z_[1] + z_[2] * q[1]) / (1 - z_[2] * q[2]); aus.append((x, q[1] + q[2] * x))
    aus.append(punkt(geraden[-1], P[-1][0] if geraden[-1][0] else P[-1][1]))
    return [[round(x, 5), round(y, 5)] for x, y in aus]


def treppen(L, nur=""):
    """Handkanten (bloecke-hand.json) anhängen; sie kommen zuletzt, sehen also die anderen schon ausgeglichen"""
    H = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "bloecke-hand.json")))
    for h in H["treppen"]:
        if nur not in h["name"] or not any((math.floor(x), math.floor(y)) in ort for x, y in h["punkte"]):
            continue
        print(f"Treppe {h['name']}", flush=True); P = h["punkte"] if h.get("genau") else treppe_messen(h["punkte"]); r = h.get("richtung", "s"); l = 0 if r == "w" else 1; a = {"richtung": r, "treppe": P, "von": P[0][l], "bis": P[-1][l], "stuecke": len(P) - 1, "guete": 0,
            "von_an": None, "bis_an": None, "von_ecke": False, "bis_ecke": False, "knoten": {}}
        for n in range(math.floor(a["von"]) - 2, math.ceil(a["bis"]) + 2):       # Lage je Kachelzeile (für Kanten, die hier enden)
            m = min(max(n + 0.5, a["von"]), a["bis"]); a["knoten"][n] = next(((p[1 - l] + q[1 - l]) / 2 for p, q in zip(P, P[1:]) if min(p[l], q[l]) <= m <= max(p[l], q[l]) and abs(p[l] - q[l]) > abs(p[1 - l] - q[1 - l])), P[0][1 - l])
        L.append(a)
        for v in h.get("anschluss", []):
            k = min((b for b in L if b["richtung"] == "w" and not b.get("treppe")), key=lambda b: abs(farbe.kantenlage(b, v["bei"]) - v["lage"]))
            if abs(farbe.kantenlage(k, v["bei"]) - v["lage"]) > 0.05:
                print(f"   ACHTUNG: keine Kante bei {v['lage']}", flush=True); continue
            e = v["ende"]; k[e], k[e + "_an"], k[e + "_ecke"] = farbe.kantenlage(a, farbe.kantenlage(k, v["bei"])), len(L) - 1, False
            for n in range(math.floor(k["von"]) - 2, min(k["knoten"])):          # Knoten bis zum neuen Ende verlängern
                g = sorted(k["knoten"]); k["knoten"][n] = k["knoten"][g[0]] + (k["knoten"][g[-1]] - k["knoten"][g[0]]) / (g[-1] - g[0]) * (n - g[0])
    return L


def kennlinien(hA, hB):
    """Beide Seiten auf ihre Mitte: 2 × 256 Verschiebungen (Grauwerte). Gleicher Rang in beiden Verteilungen = gleicher Boden"""
    aus = []
    for a, b in ((hA, hB), (hB, hA)):
        na, nb = sum(a), sum(b); lut = [0.0] * 256; kb, j = 0.0, 0; ka = 0.0; fest = []
        for v in range(256):
            rang = (ka + a[v] / 2) / na; ka += a[v]
            while j < 255 and (kb + b[j]) / nb < rang:
                kb += b[j]; j += 1
            w = j - 0.5 + ((rang * nb - kb) / b[j] if b[j] else 0.5); lut[v] = (w - v) / 2
            if 0.01 < rang < 0.99 and a[v]:
                fest.append(v)
        if not fest:
            return [[0.0] * 256] * 2
        lo, hi = fest[0], fest[-1]; lut = [lut[min(hi, max(lo, v))] * (min(1.0, (v + 4) / (lo + 4)) if v < lo else min(1.0, (259 - v) / (259 - hi)) if v > hi else 1.0) for v in range(256)]
        for _ in range(2):
            lut = [sum(lut[max(0, v - 5):v + 6]) / len(lut[max(0, v - 5):v + 6]) for v in range(256)]
        aus.append([round(q, 2) for q in lut])
    return aus


def messen(auftrag):
    """Verteilungen beiderseits der Kante i in Kachel n (schon ausgeglichene kürzere Kanten eingerechnet): je Kanal zwei Histogramme"""
    i, n = auftrag; a = farbe.BLOECKE[i]
    if a.get("treppe"):                          # Zeile (Spalte) n: alle Kacheln, durch die der Linienzug dort läuft; Streifen 2–16 Punkte beiderseits, ohne Seen
        aus = [[0] * 768, [0] * 768]; X = [p[1 if a["richtung"] == "w" else 0] for p in a["treppe"]]
        for j in range(math.floor(min(X) - 0.04), math.floor(max(X) + 0.04) + 1):
            x, y = (n, j) if a["richtung"] == "w" else (j, n); b = roh(13, x, y)
            if b:
                ab, seite = farbe.treppe_lage(a, 13, x, y)
                if ab.getextrema()[0] < 16 / 512:
                    b = farbe.bloecke_ausgleichen(b, 13, x, y, range(i)); nah = ab.point(lambda v: v * 512).convert("L").point([255 if 2 <= v < 16 else 0 for v in range(256)])
                    see = f"{ort[(x, y)]}/wasser/13/{x}/{y}.png"
                    if os.path.exists(see):
                        nah = ImageChops.subtract(nah, Image.open(see).convert("L").resize((512, 512)).point(lambda v: 255 if v else 0))
                    for s, m in enumerate((seite.point(lambda v: v * -255 + 255), seite.point(lambda v: v * 255))):
                        aus[s] = [p + q for p, q in zip(aus[s], b.histogram(ImageChops.darker(nah, m.convert("L").point([255 if v == 255 else 0 for v in range(256)]))))]
        return i, n, [[h[256 * q:256 * q + 256] for h in aus] for q in range(3)] if min(map(sum, aus)) > 3000 else None
    w = a["richtung"] == "w"; lage = farbe.kantenlage(a, n + 0.5); c = math.floor(lage); m = Image.new("RGB", (512, 1536)); voll = True
    for q in (-1, 0, 1):
        k = (n, c + q) if w else (c + q, n); b = roh(13, *k)
        if b is None:
            if q == 0 or abs(lage - c - (0 if q < 0 else 1)) < 0.05:
                voll = False
            continue
        b = farbe.bloecke_ausgleichen(b, 13, *k, [j for j in range(i)]); m.paste(b if w else b.transpose(Image.TRANSPOSE), (0, 512 * (q + 1)))
    if not voll:
        return i, n, None
    s0, s1 = [(farbe.kantenlage(a, n + e) - c + 1) * 512 for e in (0.0, 1.0)]; f = (s1 - s0) / 512
    l, r = [min(512, max(0, round((a[e] - n) * 512))) for e in ("von", "bis")]
    if r - l < 40:
        return i, n, None
    seiten = [m.transform((512, 14), Image.AFFINE, (1, 0, 0, f, 1, s0 + o), Image.NEAREST).crop((l, 0, r, 14)).histogram() for o in (-16, 2)]
    return i, n, [[h[256 * q:256 * q + 256] for h in seiten] for q in range(3)]


def main():
    t0 = time.time(); pool = multiprocessing.get_context("fork").Pool
    with pool(PROZESSE) as p:
        kand = [k for l in p.imap_unordered(suchen, [("w", x) for x in range(x0, x1 + 1)] + [("s", y) for y in range(y0, y1 + 1)], 1) for k in l]; kand.sort(key=lambda k: k[:4])
        linien = sorted(ketten(kand), key=lambda l: len(l[1])); print(f"{len(ort)} Kacheln, {len(kand)} Kandidaten, {len(linien)} Kanten ({time.time() - t0:.0f} s)", flush=True)
        f = {(i, k[1]): e[2] for (i, k), e in zip([(i, k) for i, (r, l) in enumerate(linien) for k in l], p.imap(nachmessen, [(r, k[1], k[2] + 0.5, k[3]) for r, l in linien for k in l], 2)) if e}
    linien = [(r, [(*k[:2], f[i, k[1]][1], k[3], k[4] + f[i, k[1]][0], k[5]) if (i, k[1]) in f else (*k[:2], k[2] + 0.5, k[3], k[4] * 0.1, k[5]) for k in l]) for i, (r, l) in enumerate(linien)]
    with pool(PROZESSE) as p:
        L = farbe.BLOECKE = treppen(anschluesse(linien, p))
    if "--dazu" in sys.argv:                     # vorhandene Kanten behalten, wie sie sind (ihre Gebiete sind damit schon gerechnet)
        for v in json.load(open(os.environ.get("ALT", f"{ALLE}/bloecke.json"))):
            gleich = lambda b: 0.0 if b["richtung"] != v["richtung"] or bool(b.get("treppe")) != bool(v.get("treppe")) or b.get("fest") or not v.get("treppe") and abs(farbe.kantenlage(b, (v["von"] + v["bis"]) / 2) - {int(k): w for k, w in v["knoten"].items()}[math.floor((v["von"] + v["bis"]) / 2)]) > 0.05 else min(b["bis"], v["bis"]) - max(b["von"], v["von"])
            i = max(range(len(L)), key=lambda i: gleich(L[i])); b = L[i]
            if gleich(b) <= 0:
                print(f"   ACHTUNG: alte Kante {v['richtung']} {v['von']:.2f}–{v['bis']:.2f} nicht wiedergefunden, entfällt"); continue
            if v["kennlinien"] and not v.get("gekuerzt") and (v["von"] - b["von"] > 0.5 or b["bis"] - v["bis"] > 0.5):
                print(f"   verlängert: {v['richtung']} {v['von']:.2f}–{v['bis']:.2f} → {b['von']:.2f}–{b['bis']:.2f}"); continue
            L[i] = {**v, "fest": True, "knoten": {int(k): w for k, w in v["knoten"].items()}, "kennlinien": {int(k): w for k, w in v["kennlinien"].items()}, **{k + e: b[k + e] if abs(b[k] - v[k]) < 0.5 else w for k in ("von", "bis") for e, w in (("_an", None), ("_ecke", False))}}
    with pool(PROZESSE) as p:
        feinlage(L, p)
    print(f"Lage auf Stufe 15 nachgemessen: {len(f)} von {sum(len(l) for _, l in linien)} Stellen ({time.time() - t0:.0f} s)", flush=True)
    for i, a in enumerate(L):                    # der Reihe nach: jede Kante sieht die kürzeren schon ausgeglichen
        if a.pop("fest", None):
            continue
        a["kennlinien"] = {}; n = range(math.floor(a["von"]), math.ceil(a["bis"]))
        with pool(PROZESSE) as p:
            h = {e[1]: e[2] for e in p.imap(messen, [(i, k) for k in n], 1) if e[2]}
        for k in n:
            um = [(1 if j else 2, h[k + j]) for j in (-1, 0, 1) if k + j in h]
            if um:
                a["kennlinien"][k] = [kennlinien(*[[sum(g * e[c][s][v] for g, e in um) for v in range(256)] for s in (0, 1)]) for c in range(3)]
        m = [max(abs(q[c][0][v]) for q in a["kennlinien"].values() for v in (40, 80, 120, 180)) for c in range(3)] if a["kennlinien"] else [0, 0, 0]
        print(f"{i:3d} {'waagrecht' if a['richtung'] == 'w' else 'senkrecht'} {a['von']:.2f}–{a['bis']:.2f} ({a['stuecke']} Kacheln) bei {farbe.kantenlage(a, a['von']):.3f} … {farbe.kantenlage(a, a['bis']):.3f}{' (Treppe)' if a.get('treppe') else ''}, Güte {a['guete']}, "
              f"größte Verschiebung R/G/B {m[0]:.0f}/{m[1]:.0f}/{m[2]:.0f}, Enden an {a['von_an']}{' Ecke' * a['von_ecke']} / {a['bis_an']}{' Ecke' * a['bis_ecke']}", flush=True)
        with pool(PROZESSE) as p:
            pruefen(i, p)
    ziel = os.environ.get("ZIEL", f"{ALLE}/bloecke.json")   # ZIEL=andere Datei: erst vergleichen, solange eine farbe.py läuft
    json.dump(L, open(f"{ziel}.neu", "w"), separators=(",", ":")); os.replace(f"{ziel}.neu", ziel)
    print(f"fertig ({time.time() - t0:.0f} s)")


if __name__ == "__main__":
    main()
