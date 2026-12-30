#!/usr/bin/env python3
"""luftloch.py – weiße Fehlstellen der Orthofotos in offenem Wasser füllen (Claude 30.12.2026).

Aufruf:  python3 -I werkzeug/luftloch.py <gebiet>        (nach luftbild.py, vor farbe.py)

basemap.at füllt Wasserflächen ohne Aufnahme weiß, auch weit vor der Grenze (Bodensee vor dem Rheindelta, 800 m breit). Die Gebietsdatei nennt die Rechtecke unter
"loecher": [[z13-x von, y von, x bis, y bis], …] in Kachelbruchteilen. Darin (nur offenes, dunkles Wasser!) wird jeder helle Punkt durch die weich verlaufende Farbe des Wassers ringsum ersetzt.
"""
import json, os, sys
from PIL import Image, ImageChops, ImageFilter

G = sys.argv[1]; HIER = os.path.dirname(os.path.abspath(__file__)); R = os.path.expanduser(f"~/.local/share/gleitschirm-daten/kacheln/{G}/bild-roh")
for kasten in json.load(open(f"{HIER}/gebiete/{G}.json")).get("loecher", []):
    for z in (13, 14, 15):
        f = 2 ** (z - 13); x0, y0, x1, y1 = (round(v * f * 512) for v in kasten); kx, ky = range(x0 // 512, (x1 - 1) // 512 + 1), range(y0 // 512, (y1 - 1) // 512 + 1)
        T = Image.new("RGB", (len(kx) * 512, len(ky) * 512)); o = (kx[0] * 512, ky[0] * 512)
        for x in kx:
            for y in ky:
                T.paste(Image.open(f"{R}/{z}/{x}/{y}.jpg").convert("RGB"), (x * 512 - o[0], y * 512 - o[1]))
        b = (x0 - o[0], y0 - o[1], x1 - o[0], y1 - o[1]); A = T.crop(b); m = None
        for k in A.split():
            k = k.point(lambda v: 255 if v > 140 else 0); m = k if m is None else ImageChops.darker(m, k)
        # Glitzerpunkte bleiben (Median), dünne waagrechte Striche (Rand der Fehlstelle, 1–2 Punkte hoch) zählen mit
        strich = A.convert("L").resize((A.width // 8, A.height), Image.BOX).point(lambda v: 255 if v > 85 else 0).resize(A.size, Image.NEAREST)
        m = ImageChops.lighter(m.filter(ImageFilter.MedianFilter(3)), strich); n = m.histogram()[255]
        if not n:
            print(f"  {z}: nichts Weißes"); continue
        # Saum mitnehmen: Der weiche Übergang unten (2f Punkte) muss ganz außerhalb des Weißen liegen, sonst bleibt ein heller Rand stehen
        for _ in range(2 * f + 1):
            m = m.filter(ImageFilter.MaxFilter(7))
        # Farbe ringsum: Bild ohne Loch stark verwischen und durch die ebenso verwischte Deckung teilen (auf 1/8, sonst dauert es)
        kl = (max(1, A.width // (4 * f)), max(1, A.height // (4 * f))); gut = ImageChops.invert(m); d = gut.resize(kl, Image.BOX)
        rad = max(kl) / 7; summe = None
        px = Image.composite(A, Image.new("RGB", A.size), gut).resize(kl, Image.BOX)
        for r in (rad, rad * 2.5):
            p, w = px.filter(ImageFilter.GaussianBlur(r)), d.filter(ImageFilter.GaussianBlur(r)); q = Image.new("RGB", kl)
            q.putdata([tuple(min(255, round(c * 255 / g)) if g > 12 else 0 for c in v) for v, g in zip(p.get_flattened_data(), w.get_flattened_data())])
            ok = w.point(lambda g: 255 if g > 12 else 0); summe = q if summe is None else Image.composite(summe, q, alt)
            alt = ok
        voll = summe.resize(A.size, Image.BICUBIC); T.paste(Image.composite(voll, A, m.filter(ImageFilter.GaussianBlur(2 * f))), b[:2])
        for x in kx:
            for y in ky:
                p = f"{R}/{z}/{x}/{y}.jpg"; k = (x * 512 - o[0], y * 512 - o[1]); T.crop((*k, k[0] + 512, k[1] + 512)).save(p + ".teil", "JPEG", quality=88, optimize=True); os.replace(p + ".teil", p)
        print(f"  {z}: {n} Punkte gefüllt", flush=True)
