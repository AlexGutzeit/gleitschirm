#!/usr/bin/env python3
"""uebersicht_bild.py – Luftbild der 3D-Karte im Menü: alle Gebiete zusammen (kacheln/uebersicht/bild.jpg).

Aufruf:  python3 -I werkzeug/uebersicht_bild.py     (nach node werkzeug/uebersicht.mjs)
Sentinel-2 cloudless 2016 (EOX, CC BY 4.0): die fertigen z11-Kacheln der Gebiete, verkleinert auf 128² je Kachel; in den Lücken des
Rechtecks dieselbe Quelle mit der Farbtabelle der Dolomiten-Region (farbangleich.json). Höchstens 4 Anfragen je Sekunde, Rohbilder
bleiben im Zwischenspeicher.
"""
import sys, io, json, os, time, urllib.request
from PIL import Image

if os.path.islink(os.path.expanduser("~/.local/share/gleitschirm-daten/quellen")) and not os.path.isdir(os.path.expanduser("~/.local/share/gleitschirm-daten/quellen")):
    sys.exit("ABBRUCH: Rohdaten sind nicht eingebunden (./rohdaten.sh an)")      # sonst hielte das Werkzeug alles für fehlend, siehe rohdaten.mjs

DATEN = os.path.expanduser("~/.local/share/gleitschirm-daten")
K, ROH = f"{DATEN}/kacheln", f"{DATEN}/quellen/luftbild/s2"
UA = "Mozilla/5.0 (X11; Linux x86_64) gleitschirm-sim-datenkette"
T = 128
d = json.load(open(f"{K}/uebersicht/uebersicht.json"))
lut = json.load(open(f"{K}/pustertal/farbangleich.json"))["sentinel2"]
gebiete = [g["id"] for g in d["gebiete"]]


def roh(z, x, y):
    p = f"{ROH}/{z}/{x}/{y}.jpg"
    if not os.path.exists(p):
        time.sleep(0.25)
        r = urllib.request.Request(f"https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg", headers={"User-Agent": UA})
        daten = urllib.request.urlopen(r, timeout=30).read()
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p + ".teil", "wb") as f:
            f.write(daten)
        os.replace(p + ".teil", p)
    return Image.open(p).convert("RGB")


bild, geholt = Image.new("RGB", (d["nx"] * T, d["ny"] * T)), 0
for j in range(d["ny"]):
    for i in range(d["nx"]):
        x, y = d["x"] + i, d["y"] + j
        p = next((q for q in (f"{K}/{g}/bild/11/{x}/{y}.jpg" for g in gebiete) if os.path.exists(q)), None)
        if p:
            k = Image.open(p).convert("RGB")
        else:
            k = roh(11, x, y).point(lut)
            geholt += 1
        bild.paste(k.resize((T, T), Image.LANCZOS), (i * T, j * T))
bild.save(f"{K}/uebersicht/bild.jpg", quality=84, optimize=True, progressive=True)
print(f"{bild.width} × {bild.height}, {geholt} Lückenkacheln, {os.path.getsize(f'{K}/uebersicht/bild.jpg') / 1e6:.2f} MB")
