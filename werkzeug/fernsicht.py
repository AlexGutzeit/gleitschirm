#!/usr/bin/env python3
"""fernsicht.py – Fernsicht (z11/z12) aus den fertigen feinen Bildern.

Aufruf:  python3 -I werkzeug/fernsicht.py koessen          (als letzter Bildschritt nach farbe, schnee, haeuser_bild, naht)

Bisher kam die Fernsicht überall aus Sentinel-2: gröber und trotz Angleichung mit anderem Farbton (Wiesen blaugrün, Orte violett). Beim Näherkommen
sprang die Farbe, und am Rand der feinen Fläche standen grelle Berge neben natürlichen. Jetzt:
 1. Wo es feine Kacheln gibt (z13, auch aus den Nachbargebieten), ist die Fernsicht deren Verkleinerung – gleiche Farbe in jeder Entfernung.
 2. Außerhalb bleibt Sentinel-2, umgefärbt nach dem, was die Überlappung lehrt: eine Farbtafel (17 × 17 × 17) der mittleren Abweichung fein − Satellit,
    gemessen an 32 × 32 Feldern je z13-Kachel (≈ 100 m; feiner stören Versatz und Schatten). Farben, die dort nicht vorkommen, erben von den Nachbarfarben.
    Helles Weiß (Gletscher, Firn, Wolkenreste) behält seinen Ton.
 3. An der Grenze wird über 40 Bildpunkte überblendet; der dort verbleibende Farbunterschied klingt nach außen über rund 6 km aus.
Die Satellitenfassung liegt danach in bild-fern-roh/; ein zweiter Lauf geht wieder von ihr aus, solange farbe.py bild/11 und bild/12 nicht neu schreibt.
"""
import hashlib, json, os, shutil, sys, time
from PIL import Image, ImageChops, ImageFilter

GEBIET = sys.argv[1]; PX, N, FELD = 512, 17, 32
DATEN = os.environ.get("GLEITSCHIRM_DATEN") or os.path.expanduser("~/.local/share/gleitschirm-daten")
K = f"{DATEN}/kacheln/{GEBIET}"; # alle Gebiete mit fertigen feinen Bildern (zeichnung.json schreibt farbe.py am Ende eines vollen Laufs)
ALLE = [GEBIET] + sorted(g for g in os.listdir(f"{DATEN}/kacheln") if g != GEBIET and os.path.exists(f"{DATEN}/kacheln/{g}/zeichnung.json"))
pruef = lambda p: hashlib.sha256(open(p, "rb").read()).hexdigest(); LISTE = f"{K}/bild-fern.json"; liste = json.load(open(LISTE)) if os.path.exists(LISTE) else {}; t0 = time.time()


def kacheln(z):
    return sorted((int(x), int(d[:-4])) for x in os.listdir(f"{K}/bild/{z}") for d in os.listdir(f"{K}/bild/{z}/{x}") if d.endswith(".jpg"))


def roh(z, x, y):
    """Satellitenfassung (bei Bedarf aus bild/ übernommen)"""
    da, vor = f"{K}/bild/{z}/{x}/{y}.jpg", f"{K}/bild-fern-roh/{z}/{x}/{y}.jpg"
    if not os.path.exists(vor) or liste.get(f"{z}/{x}/{y}") != pruef(da):
        os.makedirs(os.path.dirname(vor), exist_ok=True); shutil.copy2(da, vor)
    return Image.open(vor).convert("RGB")


def fein(x, y):
    for g in ALLE:
        p = f"{DATEN}/kacheln/{g}/bild/13/{x}/{y}.jpg"
        if os.path.exists(p): return Image.open(p).convert("RGB")


def aus_feinem(x, y):
    """z12-Kachel aus vier z13-Kacheln und Maske der belegten Viertel"""
    b, m = Image.new("RGB", (PX, PX)), Image.new("L", (PX, PX), 0); h = PX // 2
    for i in (0, 1):
        for j in (0, 1):
            f = fein(2 * x + i, 2 * y + j)
            if f: b.paste(f.resize((h, h), Image.BOX), (i * h, j * h)); m.paste(255, (i * h, j * h, i * h + h, j * h + h))
    return b, m


def tafel(z12):
    """Farbtafel fein − Satellit; Rückgabe als ImageFilter.Color3DLUT"""
    n3 = N * N * N; summe, gew = [[0.0] * n3 for _ in range(3)], [0.0] * n3; paare = 0; s = (N - 1) / 255.0
    for x, y in z12:
        b, m = aus_feinem(x, y)
        if m.getextrema()[1] == 0: continue
        k = FELD * 2; a = roh(12, x, y).resize((k, k), Image.BOX).load(); f = b.resize((k, k), Image.BOX).load(); q = m.resize((k, k), Image.BOX).load()
        for j in range(k):
            for i in range(k):
                if q[i, j] < 255: continue
                r, g, bl = a[i, j]; fr, fg, fb = f[i, j]; d = (fr - r, fg - g, fb - bl); paare += 1
                pr, pg, pb = r * s, g * s, bl * s; ir, ig, ib = min(N - 2, int(pr)), min(N - 2, int(pg)), min(N - 2, int(pb)); ur, ug, ub = pr - ir, pg - ig, pb - ib
                for c in range(8):
                    w = (ur if c & 1 else 1 - ur) * (ug if c & 2 else 1 - ug) * (ub if c & 4 else 1 - ub)
                    if w < 0.02: continue
                    o = ir + (c & 1) + N * (ig + (c >> 1 & 1) + N * (ib + (c >> 2 & 1))); gew[o] += w
                    for e in range(3): summe[e][o] += w * d[e]
    # Glätten und Auffüllen: jeder Knoten mischt seine Messung mit dem Mittel der sechs Nachbarn, je weniger Messungen, desto mehr
    wert = [[summe[e][o] / gew[o] if gew[o] > 0 else 0.0 for o in range(n3)] for e in range(3)]; mess = [v[:] for v in wert]; nb = []
    for o in range(n3):
        i, j, k = o % N, o // N % N, o // (N * N); nb.append([p for p, ok in ((o - 1, i > 0), (o + 1, i < N - 1), (o - N, j > 0), (o + N, j < N - 1), (o - N * N, k > 0), (o + N * N, k < N - 1)) if ok])
    for _ in range(400):
        for e in range(3):
            v = wert[e]; wert[e] = [(mess[e][o] * gew[o] + 60.0 * sum(v[p] for p in nb[o]) / len(nb[o])) / (gew[o] + 60.0) for o in range(n3)]
    lut = []
    for o in range(n3):
        c = [(o % N) / s, (o // N % N) / s, (o // (N * N)) / s]; hell, bunt = min(c), max(c) - min(c)
        weiss = min(1.0, max(0.0, (hell - 165) / 40)) * min(1.0, max(0.0, (60 - bunt) / 25)); lut += [min(1.0, max(0.0, (c[e] + (1 - weiss) * max(-70.0, min(70.0, wert[e][o]))) / 255.0)) for e in range(3)]
    print(f"  Farbtafel aus {paare} Feldern, {sum(1 for g in gew if g > 1)} von {n3} Farben belegt  ({time.time() - t0:.0f} s)", flush=True); return ImageFilter.Color3DLUT(N, lut)


def restfeld(z12, lut):
    """Was am Rand der feinen Fläche an Farbunterschied bleibt, als grobes Feld (8 Punkte je z12-Kachel ≈ 800 m), nach außen ausklingend"""
    x0, y0 = min(x for x, _ in z12) , min(y for _, y in z12); w, h = (max(x for x, _ in z12) - x0 + 1) * 8, (max(y for _, y in z12) - y0 + 1) * 8
    werte, da = [[0.0] * (w * h) for _ in range(3)], [0.0] * (w * h)
    for x, y in z12:
        b, m = aus_feinem(x, y)
        if m.getextrema()[1] == 0: continue
        a, f, q = roh(12, x, y).filter(lut).resize((8, 8), Image.BOX).load(), b.resize((8, 8), Image.BOX).load(), m.resize((8, 8), Image.BOX).load()
        for j in range(8):
            for i in range(8):
                if q[i, j] == 255:
                    o = (x - x0) * 8 + i + w * ((y - y0) * 8 + j); da[o] = 1.0
                    for e in range(3): werte[e][o] = float(f[i, j][e] - a[i, j][e])
    # Mittel mit Gauß-Gewicht über Zähler und Nenner; das Gewicht selbst lässt die Korrektur draußen verschwinden
    def weich(v):
        g = [2.718281828 ** (-(d / 3.0) ** 2 / 2) for d in range(-9, 10)]; g = [q / sum(g) for q in g]; t = [0.0] * (w * h); u = [0.0] * (w * h)
        for j in range(h):
            for i in range(w): t[j * w + i] = sum(g[d + 9] * v[j * w + min(w - 1, max(0, i + d))] for d in range(-9, 10))
        for j in range(h):
            for i in range(w): u[j * w + i] = sum(g[d + 9] * t[min(h - 1, max(0, j + d)) * w + i] for d in range(-9, 10))
        return u
    n = weich(da); kanal = []
    for e in range(3):
        v = weich(werte[e]); bild = Image.new("L", (w, h)); bild.putdata([int(round(128 + max(-60, min(60, v[o] / max(n[o], 1e-6) * min(1.0, 2.2 * n[o]))))) if n[o] > 1e-4 else 128 for o in range(w * h)]); kanal.append(bild)
    return Image.merge("RGB", kanal), x0, y0


def main():
    z12 = kacheln(12); lut = tafel(z12); rest, x0, y0 = restfeld(z12, lut); neu, n = {}, 0
    rest = rest.resize((rest.width * 8, rest.height * 8), Image.BICUBIC)      # 64 Punkte je Kachel
    dazu = lambda b, r: ImageChops.add(b, r, 1, -128)
    maske = lambda x, y: any(os.path.exists(f"{DATEN}/kacheln/{g}/bild/13/{x}/{y}.jpg") for g in ALLE)
    for x, y in z12:
        b, m = aus_feinem(x, y); voll = m.getextrema()[0] == 255
        if voll and all(maske(2 * x + i, 2 * y + j) for i in range(-1, 3) for j in range(-1, 3)): aus = b
        else:
            u, v = (x - x0) * 64, (y - y0) * 64; aus = dazu(roh(12, x, y).filter(lut), rest.resize((PX, PX), Image.BICUBIC, box=(u, v, u + 64, v + 64)))
            if m.getextrema()[1]:
                # weiche Grenze: Maske mit Nachbarn, nach innen überblendet
                g = Image.new("L", (192, 192), 0)
                for i in range(-1, 3):
                    for j in range(-1, 3):
                        if maske(2 * x + i, 2 * y + j): g.paste(255, (64 + i * 32, 64 + j * 32, 96 + i * 32, 96 + j * 32))
                g = g.filter(ImageFilter.BoxBlur(2.5)).point([max(0, min(255, int((t - 128) * 2))) for t in range(256)]).crop((60, 60, 132, 132)).resize((576, 576), Image.BICUBIC).crop((32, 32, 544, 544))
                aus = Image.composite(b, aus, ImageChops.multiply(g, m))
        neu[(x, y)] = aus; p = f"{K}/bild/12/{x}/{y}.jpg"; aus.save(p, "JPEG", quality=86, optimize=True); liste[f"12/{x}/{y}"] = pruef(p); n += 1
        neu[(x, y)] = aus.resize((256, 256), Image.BOX)
    print(f"  z12 fertig, {n} Kacheln  ({time.time() - t0:.0f} s)", flush=True)
    for x, y in kacheln(11):
        aus = roh(11, x, y).filter(lut); w, h = rest.size; u, v = (2 * x - x0) * 64, (2 * y - y0) * 64
        if 0 <= u and 0 <= v and u + 128 <= w and v + 128 <= h: aus = dazu(aus, rest.resize((PX, PX), Image.BICUBIC, box=(u, v, u + 128, v + 128)))
        for i in (0, 1):
            for j in (0, 1):
                t = neu.get((2 * x + i, 2 * y + j))
                if t: aus.paste(t, (i * 256, j * 256))
        p = f"{K}/bild/11/{x}/{y}.jpg"; aus.save(p, "JPEG", quality=86, optimize=True); liste[f"11/{x}/{y}"] = pruef(p); n += 1
    json.dump(liste, open(LISTE, "w")); print(f"{GEBIET}: Fernsicht fertig, {n} Kacheln  ({time.time() - t0:.0f} s)", flush=True)


main()
