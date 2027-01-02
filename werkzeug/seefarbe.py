#!/usr/bin/env python3
"""seefarbe.py – eine ruhige Farbe je See (30.12.2026), Vorstufe von farbe.py.

Aufruf:  python3 -I werkzeug/seefarbe.py          (alle Gebiete, die gesamt-o.png/gesamt-s.png haben; danach farbe.py <gebiet> [--nur-see])

Warum: Orthofotos zeigen offenes Wasser als Flickenteppich aus Einzelbildern (Gardasee: türkise und schwarzblaue Rechtecke), und die Regeln gegen
Blaustich und Schatten in farbe.py machten türkise Bergseen grau (Achensee, Tegernsee, Reschensee, Weissensee). Offenes Wasser hat aber je See eine
ziemlich gleiche Farbe: die Mitte aus dem Median des Orthofotos und dem von Sentinel-2 (beide nach Abzug des Dunstsockels) [A: beide gleich viel wert].
Hell und dunkel (Flachwasser vor Sirmione, tiefe Mitte) kommt weich geglättet aus der Helligkeit von Sentinel-2, das über einem See ohne Bildkanten ist.
Gerechnet wird über alle Gebiete zusammen, sonst hätte ein See an einer Gebietsgrenze zwei Farben (Walchensee).
Ergebnis: kacheln/seen.json {"seen": [{"farbe": [r, g, b], "hell": Y des S2-Medians (linear), "px": Zahl, "ort": [lat, lon]}], "proben": {"x/y": [[px, py, nr], …]}} – Probe = ein Bildpunkt (64 je
z13-Kachel) je Kachel und See, daran erkennt farbe.py den See wieder."""
import json, math, os
from PIL import Image, ImageChops, ImageFilter

DATEN = os.path.expanduser("~/.local/share/gleitschirm-daten"); K = f"{DATEN}/kacheln"; G = 64
MINDEST = 12          # Bildpunkte à ≈ 50 m, die wenigstens 50 m vom Ufer liegen (≈ 3 ha)
lin = lambda v: (v / 255.0) ** 2.2
ROT = 0.74           # ANNAHME: größtes Rot/Grün-Verhältnis blauer Seen (Comer See 0,60, Gardasee 0,52)


def stehend(ordner, x, y):
    """L 64²: Anteil stehenden Wassers (wasser.py: R Anteil, B fließend), None ohne Wasser"""
    p = f"{ordner}/wasser/13/{x}/{y}.png"
    if not os.path.exists(p):
        return None
    r, _, b = Image.open(p).convert("RGB").split()
    return ImageChops.multiply(r, ImageChops.invert(b)).resize((G, G), Image.BOX)


def innen(maske):
    """Bildpunkte ganz im Wasser, einen Bildpunkt vom Ufer weg"""
    return maske.point(lambda v: 255 if v > 235 else 0).filter(ImageFilter.MinFilter(3))


def seen(punkte):
    """zusammenhängende Flächen einer Punktmenge (4 Nachbarn); punkte wird geleert"""
    while punkte:
        a = punkte.pop(); s, stapel = [a], [a]
        while stapel:
            x, y = stapel.pop()
            for n in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                if n in punkte:
                    punkte.discard(n); s.append(n); stapel.append(n)
        yield s


def median(v):
    v = sorted(v); return v[len(v) // 2]


def main():
    farbe = {}                      # Bildpunkt → (Ortho RGB, Sentinel-2 RGB)
    for g in sorted(os.listdir(K)):
        d = f"{K}/{g}"
        if not all(os.path.exists(f"{d}/{n}") for n in ("gesamt-o.png", "gesamt-s.png", "dunst.json", "gebiet.json", "stufen.json", "wasser/index.json")):
            continue
        k13 = sorted({(x, y) for s in json.load(open(f"{d}/stufen.json")) if s["z"] == 13 for y in range(s["y"][0], s["y"][1] + 1) for x in range(s["x"][0], s["x"][1] + 1)})
        x0, y0 = min(k[0] for k in k13), min(k[1] for k in k13); du = json.load(open(f"{d}/dunst.json")); bezug = json.load(open(f"{d}/gebiet.json")).get("farbBezug")
        ds = json.load(open(f"{K}/{bezug}/dunst.json"))["sentinel2"] if bezug else du["sentinel2"]
        o, s = Image.open(f"{d}/gesamt-o.png").convert("RGB").point(du["ortho"]), Image.open(f"{d}/gesamt-s.png").convert("RGB").point(ds)
        m = Image.new("L", o.size)
        for x, y in k13:
            w = stehend(d, x, y)
            if w:
                m.paste(w, ((x - x0) * G, (y - y0) * G))
        # Rand des Gebiets nicht als Ufer zählen: um einen Bildpunkt nach außen verlängern
        gross = Image.new("L", (m.width + 2, m.height + 2)); gross.paste(m.resize(gross.size), (0, 0)); gross.paste(m, (1, 1)); i = innen(gross).crop((1, 1, m.width + 1, m.height + 1))
        b, po, ps, n = i.tobytes(), o.load(), s.load(), 0
        for j in range(m.height):
            zeile = b[j * m.width:(j + 1) * m.width]
            if any(zeile):
                for h, v in enumerate(zeile):
                    if v and any(po[h, j]):
                        farbe.setdefault((x0 * G + h, y0 * G + j), (po[h, j], ps[h, j])); n += 1
        print(f"{g}: {n} Wasserpunkte", flush=True)
    aus, proben = [], {}
    for s in sorted(seen(set(farbe)), key=len, reverse=True):
        if len(s) < MINDEST:
            break
        o, q = [median([farbe[p][0][c] for p in s]) for c in range(3)], [median([farbe[p][1][c] for p in s]) for c in range(3)]
        f = [round(255.0 * (0.5 * (lin(o[c]) + lin(q[c]))) ** (1 / 2.2)) for c in range(3)]; f = [round(sum(f) / 3 * k) for k in (0.82, 1.02, 1.16)] if min(f[0], f[2]) > f[1] + 2 else f
        if f[2] > 1.2 * f[1] and f[0] > ROT * f[1]:          # blaues Wasser schluckt Rot am stärksten, sonst wirkt es violett (Garlate-See 61/71/96); Helligkeit bleibt
            k = sum(f) / ((1 + ROT) * f[1] + f[2]); f = [round(v * k) for v in (ROT * f[1], f[1], f[2])]
        hell = sum(lin(v + 1) * a for v, a in zip(q, (0.2126, 0.7152, 0.0722)))
        mx, my = s[len(s) // 2]; lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * my / G / 8192))))
        for p in s:
            k = f"{p[0] // G}/{p[1] // G}"; l = proben.setdefault(k, [])
            if not any(e[2] == len(aus) for e in l):
                l.append([p[0] % G, p[1] % G, len(aus)])
        aus.append({"farbe": f, "hell": round(hell, 5), "px": len(s), "ort": [round(lat, 4), round(mx / G / 8192 * 360 - 180, 4)], "ortho": o, "s2": q})
    json.dump({"seen": aus, "proben": proben}, open(f"{K}/seen.json.neu", "w")); os.replace(f"{K}/seen.json.neu", f"{K}/seen.json")
    print(f"{len(aus)} Seen")
    for a in aus[:30]:
        print(f"  {a['px'] * 0.0025 * math.cos(math.radians(a['ort'][0])) ** 2 / 0.46:7.1f} km²  {a['ort']}  Ortho {a['ortho']}  S2 {a['s2']}  Farbe {a['farbe']}")


if __name__ == "__main__":
    main()
