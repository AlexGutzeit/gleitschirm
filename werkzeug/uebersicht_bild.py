#!/usr/bin/env python3
"""uebersicht_bild.py – Luftbild der 3D-Karte im Menü: alle Gebiete zusammen (kacheln/uebersicht/bild.jpg).

Aufruf:  python3 -I werkzeug/uebersicht_bild.py     (nach node werkzeug/uebersicht.mjs)
Sentinel-2 cloudless 2016 (EOX, CC BY 4.0): die fertigen z11-Kacheln der Gebiete, verkleinert auf 128² je Kachel; in den Lücken des
Rechtecks dieselbe Quelle, behandelt wie die Fernsicht der Gebiete (farbe.py: Farbtabelle und Dunstsockel der Dolomiten-Region, Sommergrün,
neutraler Fels; die Höhen dafür kommen aus hoehe.gz), sonst stünde dort ein bräunlich violettes Rechteck. Höchstens 4 Anfragen je Sekunde, Rohbilder
bleiben im Zwischenspeicher.
"""
import sys, array, gzip, importlib.util, io, json, os, time, urllib.request
from PIL import Image, ImageChops, ImageFilter, ImageStat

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
        for v in range(5):
            try:
                daten = urllib.request.urlopen(r, timeout=30).read()
                break
            except OSError:                     # abgerissene Verbindung: kurz warten, noch einmal
                if v == 4:
                    raise
                time.sleep(3 * (v + 1))
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p + ".teil", "wb") as f:
            f.write(daten)
        os.replace(p + ".teil", p)
    return Image.open(p).convert("RGB")


sys.argv = [sys.argv[0], "pustertal"]           # farbe.py liest das Gebiet beim Laden
spec = importlib.util.spec_from_file_location("farbe", os.path.join(os.path.dirname(os.path.abspath(__file__)), "farbe.py"))
farbe = importlib.util.module_from_spec(spec); spec.loader.exec_module(farbe)
dunst = json.load(open(f"{K}/pustertal/dunst.json"))["sentinel2"]

# Höhen der ganzen Insel (Zeilenunterschiede, erst alle hohen, dann alle niedrigen Bytes)
W, H = d["breite"], d["hoehe"]
b = gzip.decompress(open(f"{K}/uebersicht/hoehe.gz", "rb").read())
hoehen = array.array("h", bytes(2 * W * H))
for j in range(H):
    v = 0
    for q in range(j * W, (j + 1) * W):
        v = (v + (b[q] << 8 | b[W * H + q])) & 65535
        hoehen[q] = v - 65536 if v > 32767 else v


def hoehenbild(z, x, y, f):
    """wie farbe.hoehenbild, aber aus den Inselhöhen (64 Schritte je z11-Kachel)"""
    i0, j0 = (x - d["x"]) * 64, (y - d["y"]) * 64
    m = Image.new("F", (65, 65)); m.putdata([f(hoehen[(j0 + j) * W + i0 + i]) for j in range(65) for i in range(65)])
    return m.resize((512, 512), Image.BILINEAR)


farbe.hoehenbild = hoehenbild


def luecke(x, y):
    """Füllkachel wie in farbe.grobe_stufen"""
    b = roh(11, x, y).point(lut).resize((512, 512), Image.BICUBIC)
    hoch = hoehenbild(11, x, y, lambda m: 230.0 * min(1.0, max(0.0, (m - 1300.0) / 400.0)) + 0.5).convert("L")
    return Image.merge("RGB", farbe.fels_neutral(farbe.sommergruen(farbe.gruen_entblauen(b.point(dunst).split(), None), hoch, farbe.sommerziel(11, x, y)), hoch))


bild, geholt = Image.new("RGB", (d["nx"] * T, d["ny"] * T)), 0
fertig = Image.new("L", bild.size)             # wo die Kacheln eines Gebiets liegen
for j in range(d["ny"]):
    for i in range(d["nx"]):
        x, y = d["x"] + i, d["y"] + j
        p = next((q for q in (f"{K}/{g}/bild/11/{x}/{y}.jpg" for g in gebiete) if os.path.exists(q)), None)
        if p:
            k = Image.open(p).convert("RGB")
        else:
            k = luecke(x, y)
            geholt += 1
        bild.paste(k.resize((T, T), Image.LANCZOS), (i * T, j * T))
        if p:
            fertig.paste(255, (i * T, j * T, (i + 1) * T, (j + 1) * T))


def meer_gleich(bild, fertig):
    """Offenes Meer einheitlich: Die Satellitenquelle hat weit draußen eine leere Fläche, und die Lückenkacheln sind blauer als die fertigen. Ab
    ≈ 3 km vor der Küste gilt überall die mittlere Meeresfarbe der fertigen Kacheln, zum Ufer hin bleibt das Bild."""
    tief = Image.new("L", (W, H)); tief.putdata([255 if h <= 0 else 0 for h in hoehen])
    tief = tief.resize(bild.size, Image.BILINEAR).point(lambda v: 255 if v > 127 else 0)
    r, _, b = bild.split()
    blau = ImageChops.subtract(b, r).point(lambda v: 255 if v > 12 else 0)      # Marschland unter Meereshöhe bleibt draußen
    see = ImageChops.multiply(tief, blau).filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.GaussianBlur(24))
    see = see.point(lambda v: round(255 * (lambda t: t * t * (3 - 2 * t))(min(1, max(0, (v / 255 - 0.72) / 0.26)))))
    # tiefblaues Wasser der Lückenkacheln bis ans Ufer mitnehmen (türkise Flachwasser bleiben)
    g = bild.getchannel("G"); satt = ImageChops.multiply(ImageChops.subtract(b, g).point(lambda v: 255 if v > 22 else 0), ImageChops.invert(fertig))
    satt = ImageChops.multiply(satt, tief.filter(ImageFilter.MaxFilter(5))).filter(ImageFilter.MedianFilter(3)).filter(ImageFilter.GaussianBlur(1))
    see = ImageChops.lighter(see, satt)
    probe = ImageChops.multiply(see, fertig).point(lambda v: 255 if v > 240 else 0)
    if not probe.getbbox():
        return bild
    farbe_meer = tuple(round(v) for v in ImageStat.Stat(bild, probe).median)
    print("Meeresfarbe", farbe_meer)
    return Image.composite(Image.new("RGB", bild.size, farbe_meer), bild, see)


bild = meer_gleich(bild, fertig)
bild.save(f"{K}/uebersicht/bild.jpg", quality=84, optimize=True, progressive=True)
print(f"{bild.width} × {bild.height}, {geholt} Lückenkacheln, {os.path.getsize(f'{K}/uebersicht/bild.jpg') / 1e6:.2f} MB")
