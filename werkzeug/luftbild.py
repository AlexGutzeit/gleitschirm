#!/usr/bin/env python3
"""luftbild.py – Luftbildkacheln (512² JPEG) passend zu den Höhenkacheln eines Gebiets.

Aufruf:  python3 -I werkzeug/luftbild.py koessen
Braucht vorher werkzeug/hoehen.mjs (stufen.json, masken.json, maske/).

Quellen (Lizenzen in daten/QUELLEN.md):
  z11, z12   Sentinel-2 cloudless 2016 (EOX, CC BY 4.0): nahtlos über alle Grenzen, 10 m reichen für die Fernsicht
  z13 … z15  basemap.at Orthofoto (CC BY 4.0) in Österreich; jenseits der Grenze die Auslandsquellen des Gebiets
             (gebiet.json „luftbildAusland“, Vorgabe ["bayern"]): Bayern DOP40 (CC BY 4.0), Südtirol Orthofoto 2023
             (20 cm, laut Datenkatalog CC0, laut Beschreibung CC BY 4.0 → mit Nennung), Trentino Ortofoto PAT 2015 (20 cm, CC BY 4.0;
             außerhalb der Provinz nicht durchsichtig, sondern weißes Rauschen → Maske aus der OSM-Grenze, werkzeug/grenze.py);
             Venetien und Friaul AGEA-Orthofoto 2024 bzw. 2023 (20 cm, CC BY 4.0, Kacheldienst WMTS);
             Baden-Württemberg LGL DOP20 (20 cm, Datenlizenz Deutschland – Namensnennung 2.0, WMS mit Durchsicht, endet mitten im Bodensee am Ufer);
             Slowenien GURS DOF025 (25 cm, CC BY 4.0, WMS; Maske aus der OSM-Grenze);
             Schweiz und Liechtenstein SWISSIMAGE 10 cm (swisstopo, frei mit Quellenangabe, Download-Dienst, werkzeug/swissimage.py);
             wo keine etwas hat, Sentinel-2

Farbangleich: basemap.at ist die Bezugsfarbe. Auslandsquellen und Sentinel-2 werden per Histogrammangleich je Farbkanal daran
angepasst; gemessen dort, wo beide dieselbe Fläche zeigen (die Länder liefern meist einen Streifen über die Grenze hinaus; für
Sentinel-2 werden einige rein österreichische z12-Kacheln zusätzlich von basemap.at geholt).
Rohdaten bleiben im Zwischenspeicher, ein zweiter Lauf lädt nichts neu.

Große Flächen (28.12.2026, feinste Stufe überall):  python3 -I werkzeug/luftbild.py koessen --ergaenzen
  baut nur die Kacheln z14/z15, die in bild-roh/ noch fehlen, mit den vorhandenen Farbtabellen (farbangleich.json; sonst sähen alte und neue Kacheln
  verschieden aus), blockweise je z13-Kachel, und löscht deren Rohdaten danach wieder (ein bayerisches Rohbild ist zehnmal so groß wie die fertige
  Kachel). Abbrechen und neu starten geht jederzeit. --hoechstens=300 begrenzt die Zahl der Blöcke.
Die feinen Stufen landen in bild-roh/; danach werkzeug/farbe.py laufen lassen (vereinheitlicht die Farbe, schreibt bild/).
"""
import importlib.util, io, json, math, os, sys, threading, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from PIL import Image, ImageChops, ImageDraw, ImageFilter

if os.path.islink(os.path.expanduser("~/.local/share/gleitschirm-daten/quellen")) and not os.path.isdir(os.path.expanduser("~/.local/share/gleitschirm-daten/quellen")):
    sys.exit("ABBRUCH: Rohdaten sind nicht eingebunden (./rohdaten.sh an)")      # sonst hielte das Werkzeug alles für fehlend, siehe rohdaten.mjs

GEBIET = sys.argv[1] if len(sys.argv) > 1 else "koessen"
DATEN = os.path.expanduser("~/.local/share/gleitschirm-daten")
KACHELN = f"{DATEN}/kacheln/{GEBIET}"
ROH = f"{DATEN}/quellen/luftbild"
UA = "Mozilla/5.0 (X11; Linux x86_64) gleitschirm-sim-datenkette"
PAUSE = 0.25            # höflich: höchstens etwa 4 Anfragen je Sekunde
R = 6378137.0

# Auslandsquellen: WMS in EPSG:3857, PNG mit Durchsicht außerhalb des eigenen Landes.
# Farbangleich je Quelle: "kanal" = Histogrammangleich je Farbkanal (Bayern, seit 26.12.2026), "hell" = nur die Helligkeit (Y)
# per Histogramm, dazu ein fester Weißabgleich (mittlere Cb/Cr-Verschiebung), "roh" = keiner. "kanal" kippt in tiefen Schatten
# den Farbton: Südtiroler Nordwände wurden kobaltblau, Schattenwald fast schwarzblau; "hell" dunkelt die Schatten bei gleichem
# Farbanteil ab → violett (beides 27.12.2026 verglichen). Das Südtiroler Rohbild ist farbtreu, die großräumige Helligkeit
# vereinheitlicht farbe.py ohnehin aus Sentinel-2 → "roh".
ANGLEICH = {"bayern": "kanal", "suedtirol": "roh", "trentino": "roh", "agea2024": "roh", "agea2023": "roh", "schweiz": "roh", "slowenien": "roh", "bw": "roh"}
AUSLAND = {
    "bayern": ("by", "https://geoservices.bayern.de/od/wms/dop/v1/dop40?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap"
                     "&LAYERS=by_dop40c&STYLES=&CRS=EPSG:3857&BBOX={bbox}&WIDTH=512&HEIGHT=512&FORMAT=image/png&TRANSPARENT=TRUE"),
    "bw": ("bw", "https://owsproxy.lgl-bw.de/owsproxy/ows/WMS_LGL-BW_ATKIS_DOP_20_C?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap"
                 "&LAYERS=IMAGES_DOP_20_RGB&STYLES=&CRS=EPSG:3857&BBOX={bbox}&WIDTH=512&HEIGHT=512&FORMAT=image/png&TRANSPARENT=TRUE"),
    "suedtirol": ("bz", "https://geoservices.buergernetz.bz.it/mapproxy/ows?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap"
                        "&LAYERS=p_bz-Orthoimagery:Aerial-2023-RGB&STYLES=&CRS=EPSG:3857&BBOX={bbox}&WIDTH=512&HEIGHT=512"
                        "&FORMAT=image/png&TRANSPARENT=TRUE"),
    "trentino": ("tn", "https://siat.provincia.tn.it/geoserver/stem/ecw-rgb-2015/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap"
                       "&LAYERS=ecw-rgb-2015&STYLES=&CRS=EPSG:3857&BBOX={bbox}&WIDTH=512&HEIGHT=512&FORMAT=image/jpeg"),
    "slowenien": ("si", "https://ipi.eprostor.gov.si/wms-si-gurs-dts/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap"
                        "&LAYERS=SI.GURS.ZPDZ:DOF025_3857&STYLES=&CRS=EPSG:3857&BBOX={bbox}&WIDTH=512&HEIGHT=512&FORMAT=image/jpeg"),
}
# Kacheldienste (WMTS, EPSG:3857, 256²; außerhalb der Befliegung durchsichtiges PNG). Der dynamische Bildabruf (exportImage) der AGEA liefert
# verkleinert nur ein Schachbrett, der Kacheldienst die Bilder (28.12.2026).
_AGEA = ("https://geoportale.agea.gov.it/image/rest/services/AgEA/Ortofoto_AgEA_{j}/ImageServer/WMTS/tile/1.0.0/"
         "AgEA_Ortofoto_AgEA_{j}/default/GoogleMapsCompatible/")
KACHELDIENST = {"agea2024": ("ag24", _AGEA.format(j=2024)), "agea2023": ("ag23", _AGEA.format(j=2023))}
# Quellen ohne Durchsicht: Maske aus der Verwaltungsgrenze (quellen/grenzen/<name>.json von werkzeug/grenze.py). Kacheln, die die
# Grenze nicht berühren, werden gar nicht erst abgefragt. Die OSM-Grenze liegt auf wenige Meter genau auf der Schnittkante des
# Dienstes (Pordoi, Sellajoch 27.12.2026 verglichen); 1 Bildpunkt nach innen gezogen. Weiß als Erkennung taugt nicht: heller
# Dolomitfels ist ebenso weiß wie das Rauschen.
# SWISSIMAGE: die Quadrate reichen über die Landesgrenze hinaus, frei ist nur der Teil in der Schweiz und in Liechtenstein. Hier 1 Bildpunkt nach außen,
# sonst bliebe zwischen den Masken zweier Länder ein Strich Sentinel-2 stehen.
GRENZMASKE = {"trentino": (("trentino",), -1), "slowenien": (("slowenien",), 1), "schweiz": (("schweiz", "liechtenstein"), 1)}
gebiet = json.load(open(f"{KACHELN}/gebiet.json"))
QUELLEN = gebiet.get("luftbildAusland", ["bayern"])     # Reihenfolge = Vorrang
stufen = json.load(open(f"{KACHELN}/stufen.json"))
masken = json.load(open(f"{KACHELN}/masken.json"))
_schweiz = []


def schweiz():
    """(Modul swissimage, Verzeichnis der Quadrate dieses Gebiets), erst bei Bedarf geladen"""
    with _schweiz_sperre:
        if not _schweiz:
            s = importlib.util.spec_from_file_location("swissimage", os.path.join(os.path.dirname(os.path.abspath(__file__)), "swissimage.py")); m = importlib.util.module_from_spec(s); s.loader.exec_module(m)
            r = [q for q in stufen if q["z"] >= 13]; g = lambda y, z: math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / 2 ** z))))
            rahmen = [min(q["x"][0] / 2 ** q["z"] * 360 - 180 for q in r), min(g(q["y"][1] + 1, q["z"]) for q in r), max((q["x"][1] + 1) / 2 ** q["z"] * 360 - 180 for q in r), max(g(q["y"][0], q["z"]) for q in r)]
            _schweiz.extend((m, m.Verzeichnis(f"{ROH}/ch/verzeichnis-{GEBIET}.json", rahmen)))
    return _schweiz


_schweiz_sperre = threading.Lock()
_takte = {}             # je Rechner ein eigener Takt: [Sperre, letzte Anfrage]
_takte_sperre = threading.Lock()
GLEICHZEITIG = 5        # Vorab-Abruf: so viele Anfragen gleichzeitig (der Südtiroler WMS braucht ≈ 1,3 s je Bild); Takt bleibt ≤ 4/s
zaehler = {"geladen": 0, "zwischenspeicher": 0, "fehler": 0}


def ausdauernd(tu, versuche=6):
    """Dateizugriff mit Wiederholung: Rohbilder und Zwischenspeicher liegen über das Netz eingebunden, dort meldet ein kurzer Aussetzer „nicht erlaubt“ (30.12.2026: Lauf nach 3 h abgebrochen)"""
    for i in range(versuche):
        try:
            return tu()
        except FileNotFoundError:
            raise
        except OSError as f:
            if i == versuche - 1:
                raise
            print(f"  nochmal: {str(f.filename)[-32:]} ({f.__class__.__name__})", flush=True); time.sleep(2 ** i)


def _inhalt(pfad):
    with open(pfad, "rb") as f:
        return f.read()


def holen(url, pfad):
    """Datei aus dem Zwischenspeicher oder vom Dienst; None, wenn der Dienst nichts liefert."""
    if os.path.exists(pfad):
        zaehler["zwischenspeicher"] += 1
        return ausdauernd(lambda: _inhalt(pfad)) or None
    with _takte_sperre:
        takt = _takte.setdefault(urllib.parse.urlsplit(url).netloc, [threading.Lock(), 0.0])
    for versuch in range(4):
        with takt[0]:                               # gemeinsamer Takt für alle Abruf-Fäden, je Dienst
            warte = takt[1] + PAUSE - time.time()
            if warte > 0:
                time.sleep(warte)
            takt[1] = time.time()
        try:
            adresse, _, teil = url.partition("#")      # „…#bytes=0-999“: nur dieser Teil der Datei
            with urllib.request.urlopen(urllib.request.Request(adresse, headers={"User-Agent": UA, **({"Range": teil} if teil else {})}), timeout=60 if teil else 30) as r:
                daten = r.read()
            os.makedirs(os.path.dirname(pfad), exist_ok=True)
            with open(pfad + ".teil", "wb") as f:      # erst fertig schreiben, dann umbenennen: ein Abbruch hinterlässt keine halben Bilder
                f.write(daten)
            os.replace(pfad + ".teil", pfad)
            zaehler["geladen"] += 1
            return daten
        except urllib.error.HTTPError as e:
            # AGEA meldet außerhalb seines Kachelgebiets 400 „Invalid URL“ statt 404 (28.12.2026): dort gibt es kein Bild
            if e.code == 404 or e.code == 400 and b"Invalid URL" in e.read(2000):
                os.makedirs(os.path.dirname(pfad), exist_ok=True)
                open(pfad, "wb").close()
                return None
            time.sleep(2 ** versuch)
        except Exception:
            time.sleep(2 ** versuch)
    zaehler["fehler"] += 1
    print("  Fehler:", url, flush=True)
    return None


def mosaik_ziele(dienst, z, x, y):
    """(url, pfad, i, j) der vier WMTS-Kacheln der Stufe z+1"""
    for j in range(2):
        for i in range(2):
            zz, xx, yy = z + 1, 2 * x + i, 2 * y + j
            if dienst == "bm":
                url = f"https://maps.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{zz}/{yy}/{xx}.jpeg"
            else:
                url = f"https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{zz}/{yy}/{xx}.jpg"
            yield url, f"{ROH}/{dienst}/{zz}/{xx}/{yy}.jpg", i, j


def mosaik(dienst, z, x, y):
    """512²-Bild aus den vier Kacheln der Stufe z+1 (WMTS, Google-Schema)."""
    bild = Image.new("RGB", (512, 512))
    for url, pfad, i, j in mosaik_ziele(dienst, z, x, y):
        daten = holen(url, pfad)
        if daten:
            bild.paste(Image.open(io.BytesIO(daten)).convert("RGB").resize((256, 256)), (256 * i, 256 * j))
    return bild


def ausland_ziele(quelle, z, x, y):
    """alle (url, pfad), die eine Auslandsquelle für die Kachelfläche braucht"""
    if quelle == "schweiz":
        m, v = schweiz()
        return [a for km in m.km_liste(z, x, y) if (a := v.ziel(km, f"{ROH}/ch/km"))]
    if quelle in KACHELDIENST:
        ordner, basis = KACHELDIENST[quelle]
        return [(f"{basis}{z + 1}/{2 * y + j}/{2 * x + i}", f"{ROH}/{ordner}/{z + 1}/{2 * x + i}/{2 * y + j}.bild") for j in range(2) for i in range(2)]
    return [wms_ziel(quelle, z, x, y)]


def wms_ziel(quelle, z, x, y):
    """(url, pfad) des WMS-Bilds einer Auslandsquelle für die Kachelfläche"""
    ordner, muster = AUSLAND[quelle]
    w = 2 * math.pi * R / 2 ** z
    x0, y1 = -math.pi * R + x * w, math.pi * R - y * w
    bbox = f"{x0:.3f},{y1 - w:.3f},{x0 + w:.3f},{y1:.3f}"
    return muster.format(bbox=bbox), f"{ROH}/{ordner}/{z}/{x}/{y}.{'jpg' if 'image/jpeg' in muster else 'png'}"


_grenzen, _beruehrt = {}, {}


def grenzmaske(quelle, z, x, y):
    """512²-Maske (L) einer Quelle ohne Durchsicht: 255 innerhalb ihrer Grenze; None, wenn die Quelle keine Maske braucht."""
    if quelle not in GRENZMASKE:
        return None
    namen, rand = GRENZMASKE[quelle]
    with _grenzen_sperre:
        for name in namen:
            _lies_grenze(name)
    w = 2 * math.pi * R / 2 ** z
    x0, y1 = -math.pi * R + x * w, math.pi * R - y * w
    m = Image.new("L", (512, 512), 0)
    zeichnen = ImageDraw.Draw(m)
    rnd = w / 64
    for rolle, stuecke, (a, b, c, e) in sorted((r for n in namen for r in _grenzen[n]), key=lambda r: r[0] != "outer"):
        if c < x0 or a > x0 + w or e < y1 - w or b > y1:
            continue
        # nur Grenzstücke an der Kachel Punkt für Punkt; ein Stück, dessen Umriss die Kachel nicht berührt, darf eine gerade Strecke sein (Füllung bleibt gleich)
        zug = [q for u, v, m1, n1, q0 in stuecke for q in (q0 if u <= x0 + w + rnd and m1 >= x0 - rnd and v <= y1 + rnd and n1 >= y1 - w - rnd else q0[:1])]
        zeichnen.polygon([((px - x0) / w * 512, (y1 - py) / w * 512) for px, py in zug], fill=255 if rolle == "outer" else 0)
    return m.filter(ImageFilter.MinFilter(3) if rand < 0 else ImageFilter.MaxFilter(3))


_grenzen_sperre = threading.Lock()


def _lies_grenze(name):
    if name not in _grenzen:
        d = json.load(open(f"{DATEN}/quellen/grenzen/{name}.json"))
        _grenzen[name] = []
        for r in d["ringe"]:
            p = [(lon * math.pi / 180 * R, R * math.log(math.tan(math.pi / 4 + lat * math.pi / 360))) for lon, lat in r["punkte"]]
            xs, ys = [q[0] for q in p], [q[1] for q in p]
            stuecke = []                                    # je 64 Punkte mit Umriss, der den ersten Punkt des nächsten Stücks einschließt
            for i in range(0, len(p), 64):
                q = p[i:i + 64]; k = q + [p[(i + 64) % len(p)] if i + 64 < len(p) else p[0]]; stuecke.append((min(e[0] for e in k), min(e[1] for e in k), max(e[0] for e in k), max(e[1] for e in k), q))
            _grenzen[name].append((r["rolle"], stuecke, (min(xs), min(ys), max(xs), max(ys))))


def beruehrt(quelle, z, x, y):
    """Kann die Quelle für diese Kachel etwas liefern? (Quellen mit Grenzmaske: nur, wenn die Kachel die Grenze berührt)"""
    if quelle in KACHELDIENST and z > 13:
        # die z13-Kachel darüber weiß schon, ob es hier etwas gibt und ob eine vorrangige Quelle ohnehin alles deckt
        k = (quelle, 13, x >> (z - 13), y >> (z - 13))
        if k not in _beruehrt:
            _beruehrt[k] = beruehrt(*k) and wms(*k).getchannel("A").getbbox() is not None
        return _beruehrt[k] and not verdeckt(quelle, *k[1:])
    if quelle in KACHELDIENST:
        return not verdeckt(quelle, z, x, y)
    if quelle not in GRENZMASKE:
        return True
    k = (quelle, z, x, y)
    if k not in _beruehrt:
        _beruehrt[k] = grenzmaske(quelle, z, x, y).getbbox() is not None and (quelle != "schweiz" or bool(ausland_ziele(quelle, z, x, y)))
    return _beruehrt[k]


def verdeckt(quelle, z, x, y):
    """Decken die Quellen mit Vorrang zusammen schon die ganze Fläche? (dann braucht diese niemand)"""
    k = ("voll", quelle, z, x, y)
    if k not in _beruehrt:
        a = Image.new("L", (512, 512), 0)
        for q in QUELLEN[:QUELLEN.index(quelle)]:
            a = ImageChops.lighter(a, wms(q, z, x, y).getchannel("A"))
        _beruehrt[k] = a.getextrema()[0] == 255
    return _beruehrt[k]


def vorab(fein):
    """Fehlende Rohdaten der feinen Stufen mit GLEICHZEITIG Fäden holen (nur Abruf, das Zusammensetzen bleibt der Reihe nach)."""
    # Reihenfolge: je Stufe (z13 sagt, wo die feineren suchen müssen), je Quelle (die mit Vorrang zuerst)
    for z in sorted({k[0] for k in fein}):
        for q in QUELLEN:
            _hole_liste([a for zz, x, y, art in fein if zz == z and art != "a" and beruehrt(q, z, x, y) for a in ausland_ziele(q, z, x, y)], f"z{z} {q}")
    _hole_liste([(u, p) for z, x, y, art in fein if art != "x" for u, p, _, _ in mosaik_ziele("bm", z, x, y)], "basemap.at")


def _hole_liste(auftraege, was):
    fehlend = [(u, p) for u, p in dict.fromkeys(auftraege) if not os.path.exists(p)]
    if not fehlend:
        return
    print(f"Vorab-Abruf {was}: {len(fehlend)} von {len(auftraege)} Rohbildern fehlen", flush=True)
    t0 = time.time()
    with ThreadPoolExecutor(GLEICHZEITIG) as ex:
        for k, _ in enumerate(ex.map(lambda a: holen(*a), fehlend), 1):
            if k % 200 == 0:
                print(f"  {k}/{len(fehlend)} geholt, {zaehler}  ({time.time() - t0:.0f} s)", flush=True)


def wms(quelle, z, x, y):
    """512²-RGBA einer Auslandsquelle für die Kachelfläche (EPSG:3857); durchsichtig, wo die Quelle nichts hat."""
    if not beruehrt(quelle, z, x, y):
        return Image.new("RGBA", (512, 512))
    if quelle == "schweiz":
        m, v = schweiz(); bild = m.kachel(holen, v, f"{ROH}/ch/km", z, x, y)
        bild.putalpha(ImageChops.multiply(bild.getchannel("A"), grenzmaske(quelle, z, x, y)))
        return bild
    if quelle in KACHELDIENST:
        bild = Image.new("RGBA", (512, 512))
        for n, (url, pfad) in enumerate(ausland_ziele(quelle, z, x, y)):
            daten = holen(url, pfad)
            if daten:
                try:
                    bild.paste(Image.open(io.BytesIO(daten)).convert("RGBA"), (256 * (n % 2), 256 * (n // 2)))
                except Exception:
                    os.remove(pfad)
                    zaehler["fehler"] += 1
        return bild
    url, pfad = wms_ziel(quelle, z, x, y)
    daten = holen(url, pfad)
    if not daten:
        return Image.new("RGBA", (512, 512))
    try:
        bild = Image.open(io.BytesIO(daten)).convert("RGBA")
    except Exception:                       # Fehlerseite statt Bild: nicht verwenden, beim nächsten Lauf neu holen
        os.remove(pfad)
        zaehler["fehler"] += 1
        return Image.new("RGBA", (512, 512))
    maske = grenzmaske(quelle, z, x, y)
    if maske is not None:
        bild.putalpha(ImageChops.multiply(bild.getchannel("A"), maske))
    return bild


def maske_at(z, x, y, art):
    """Österreich-Maske 512² (L): 255 = basemap.at zuständig."""
    if art == "a":
        return Image.new("L", (512, 512), 255)
    if art == "x":
        return Image.new("L", (512, 512), 0)
    p = f"{KACHELN}/maske/{z}/{x}/{y}.pgm"
    return Image.open(p).resize((512, 512), Image.BILINEAR) if os.path.exists(p) else Image.new("L", (512, 512), 255)


def weiss(bild, ab=244):
    """Maske der fast weißen Pixel (basemap.at füllt das Ausland weiß)."""
    r, g, b = bild.split()
    f = lambda k: k.point(lambda v: 255 if v > ab else 0)
    return ImageChops.multiply(ImageChops.multiply(f(r), f(g)), f(b))


def lut_aus(hist_quelle, hist_ziel):
    """Histogrammangleich je Kanal: Tabelle, die die Verteilung der Quelle auf die des Ziels abbildet."""
    tabelle = []
    for k in range(3):
        hq, hz = hist_quelle[256 * k:256 * k + 256], hist_ziel[256 * k:256 * k + 256]
        nq, nz = sum(hq) or 1, sum(hz) or 1
        cq, cz, s = [], [], 0
        for v in hq:
            s += v; cq.append(s / nq)
        s = 0
        for v in hz:
            s += v; cz.append(s / nz)
        j = 0
        for v in range(256):
            while j < 255 and cz[j] < cq[v]:
                j += 1
            tabelle.append(j)
    # glätten, damit keine Treppen entstehen
    glatt = []
    for k in range(3):
        t = tabelle[256 * k:256 * k + 256]
        for v in range(256):
            a, b = max(0, v - 3), min(255, v + 3)
            glatt.append(round(sum(t[a:b + 1]) / (b - a + 1)))
    return glatt


def angleichen(bild, lut):
    """Farbangleich anwenden: Liste = Tabelle je Kanal, dict = Helligkeitskurve + Weißabgleich in YCbCr."""
    if not lut:
        return bild
    if isinstance(lut, list):
        return bild.point(lut)
    y, cb, cr = bild.convert("YCbCr").split()
    y = y.point(lut["y"])
    cb = cb.point(lambda v: max(0, min(255, round(v + lut["cb"]))))
    cr = cr.point(lambda v: max(0, min(255, round(v + lut["cr"]))))
    return Image.merge("YCbCr", (y, cb, cr)).convert("RGB")


def mittel(hist):
    n = sum(hist) or 1
    return sum(i * v for i, v in enumerate(hist)) / n


def summe(a, b):
    return [p + q for p, q in zip(a, b)] if a else list(b)


def kachelliste(zs):
    """Kacheln der Stufen zs; überlappende Rechtecke einer Region liefern jede Kachel nur einmal."""
    gesehen = set()
    for s in stufen:
        if s["z"] in zs:
            for y in range(s["y"][0], s["y"][1] + 1):
                for x in range(s["x"][0], s["x"][1] + 1):
                    if (s["z"], x, y) not in gesehen:
                        gesehen.add((s["z"], x, y))
                        yield s["z"], x, y, masken[f"{s['z']}/{x}/{y}"]


def feinbild(z, x, y, art, luts, lut_s2):
    """Orthofoto einer Kachel z13–z15 aus allen Quellen zusammengesetzt (512² RGB, Farbe noch nicht vereinheitlicht)"""
    bild = a = None
    if art == "a" and "bayern" in QUELLEN and weiss(mosaik("bm", z, x, y), 252).filter(ImageFilter.MinFilter(9)).getbbox():
        art = "m"                             # laut Höhenmaske ganz in Österreich, das Bild reicht aber nicht so weit: Nachbarbild mit ansehen
    if art != "a":
        a = None
        for q in reversed(QUELLEN):           # niedrigster Vorrang zuerst, die nächste deckt darüber
            by = wms(q, z, x, y)
            rgb = angleichen(by.convert("RGB"), luts.get(q))
            aq = by.getchannel("A")
            bild, a = (rgb, aq) if bild is None else (Image.composite(rgb, bild, aq), ImageChops.lighter(a, aq))
        if a.getextrema()[0] < 255:          # Lücken in den Auslandsbildern: Sentinel-2 darunter
            s2 = mosaik("s2", z, x, y)
            if lut_s2:
                s2 = s2.point(lut_s2)
            bild = Image.composite(bild, s2, a)
    if art != "x":
        bm = mosaik("bm", z, x, y)
        if bild is None:
            bild = bm
        else:
            at = maske_at(z, x, y, art)
            # nahe der Grenze: weiße basemap-Füllung nicht übernehmen
            band = ImageChops.subtract(at.filter(ImageFilter.MaxFilter(15)), at.filter(ImageFilter.MinFilter(15)))
            band = band.point(lambda v: 255 if v > 0 else 0)
            raus = ImageChops.multiply(weiss(bm).filter(ImageFilter.MaxFilter(3)), band)
            # und weiter draußen: Wo basemap.at großflächig reinweiß ist und eine andere Quelle ein Bild hat, gilt das andere Bild (Lücke bei Freilassing, 500 m breit, 01.01.2027)
            if a is not None:
                leer = weiss(bm, 252).filter(ImageFilter.MinFilter(9)).filter(ImageFilter.MaxFilter(27))
                raus = ImageChops.lighter(raus, ImageChops.multiply(leer, a.point(lambda v: 255 if v == 255 else 0)))
            alpha = ImageChops.multiply(at, ImageChops.invert(raus)).filter(ImageFilter.GaussianBlur(1.5))
            bild = Image.composite(bm, bild, alpha)
    return bild


GROSSBILD = ("slowenien",)      # WMS, die ein z13-Feld in einem Stück (2048²) schneller liefern als eine einzelne 512er-Kachel (30.12.2026: 3 s gegen bis zu 35 s; Bild gleich)


def grossbild(q, bx, by_, kacheln):
    """fehlende WMS-Bilder eines z13-Felds aus EINER Anfrage schneiden und als Einzelkacheln in den Zwischenspeicher legen; klappt es nicht, holt wms() sie einzeln"""
    fehlt = [(k, wms_ziel(q, *k)[1]) for k in kacheln]; fehlt = [(k, p) for k, p in fehlt if not os.path.exists(p)]
    if len(fehlt) < 3:
        return
    url, pfad = wms_ziel(q, 13, bx, by_); url = url.replace("WIDTH=512&HEIGHT=512", "WIDTH=2048&HEIGHT=2048"); pfad = pfad.replace("/13/", "/13gross/"); daten = holen(url, pfad)
    try:
        g = Image.open(io.BytesIO(daten)).convert("RGB"); assert g.size == (2048, 2048)
        for (z, x, y), p in fehlt:
            n = 2048 >> (z - 13); i, j = (x - (bx << (z - 13))) * n, (y - (by_ << (z - 13))) * n; s = g.crop((i, j, i + n, j + n)); s = s if n == 512 else s.resize((512, 512), Image.BOX)
            os.makedirs(os.path.dirname(p), exist_ok=True); s.save(p + ".teil", "JPEG", quality=95); os.replace(p + ".teil", p)
    except Exception as f:
        print(f"  Großbild {q} {bx}/{by_}: {f.__class__.__name__}, hole einzeln", flush=True)
    if os.path.exists(pfad):
        os.remove(pfad)


def ergaenzen():
    """fehlende feine Kacheln blockweise holen, zusammensetzen, Rohdaten der Blöcke wieder löschen"""
    t0 = time.time(); luts = json.load(open(f"{KACHELN}/farbangleich.json")); lut_s2 = luts.pop("sentinel2", None)
    grenze = next((int(a[13:]) for a in sys.argv if a.startswith("--hoechstens=")), 10 ** 9); bloecke = {}
    for z, x, y, art in kachelliste((13, 14, 15)):
        if not os.path.exists(f"{KACHELN}/bild-roh/{z}/{x}/{y}.jpg"):
            bloecke.setdefault((x >> (z - 13), y >> (z - 13)), []).append((z, x, y, art))
    offen = sorted(bloecke.items(), key=lambda b: (b[0][1], b[0][0]))[:grenze]; gesamt = sum(len(v) for _, v in offen); fertig = [0, 0]; sperre = threading.Lock()
    print(f"{gesamt} Kacheln fehlen, in {len(offen)} Blöcken", flush=True)

    def block(b):
        (bx, by_), liste = b; weg = set(); fehler = zaehler["fehler"]
        for z, x, y, art in liste:
            ziele = [(u, p) for u, p, _, _ in mosaik_ziele("bm", z, x, y)] if art != "x" else []
            if art != "a":
                ziele += [a for q in QUELLEN if q != "schweiz" and beruehrt(q, z, x, y) for a in ausland_ziele(q, z, x, y)]      # Schweizer Quadrate teilen sich mehrere Blöcke: bleiben liegen
            if z > 13:                                  # z13 bleibt liegen: die Quellen mit Vorrang werden dort nachgeschlagen
                weg.update(p for _, p in ziele)
        # acht Blöcke nebeneinander; der Takt je Dienst (≤ 4 Anfragen/s) gilt für alle zusammen
        for q in GROSSBILD:
            if q in QUELLEN:
                grossbild(q, bx, by_, [(z, x, y) for z, x, y, art in liste if z > 13 and art != "a" and beruehrt(q, z, x, y)])
        for z, x, y, art in liste:
            bild = feinbild(z, x, y, art, luts, lut_s2)
            if zaehler["fehler"] > fehler:              # lieber fehlen lassen und beim nächsten Lauf neu versuchen als ein Loch speichern
                return
            ziel = f"{KACHELN}/bild-roh/{z}/{x}/{y}.jpg"

            def lege(b=bild, z1=ziel):
                os.makedirs(os.path.dirname(z1), exist_ok=True)
                b.save(z1 + ".teil", "JPEG", quality=84, optimize=True); os.replace(z1 + ".teil", z1)
            ausdauernd(lege)
        for p in weg:
            if os.path.exists(p):
                os.remove(p)
        with sperre:
            fertig[0] += 1; fertig[1] += len(liste)
            if fertig[0] % 10 == 0:
                s = time.time() - t0; print(f"  {fertig[1]}/{gesamt} Kacheln, {zaehler}  ({s:.0f} s, noch etwa {s / fertig[1] * (gesamt - fertig[1]) / 60:.0f} min)", flush=True)

    with ThreadPoolExecutor(8) as ex:
        for f in [ex.submit(block, b) for b in offen]:
            f.result()
    print(f"fertig: {fertig[1]} von {gesamt} Kacheln, {zaehler}  ({time.time() - t0:.0f} s)", flush=True)


def main():
    if "--ergaenzen" in sys.argv:
        return ergaenzen()
    t0 = time.time()
    fein = list(kachelliste((13, 14, 15)))
    grob = list(kachelliste((11, 12)))
    vorab(fein)
    _hole_liste([(u, p) for z, x, y, art in grob + ([k for k in fein if k[0] == 13]) for u, p, _, _ in mosaik_ziele("s2", z, x, y)], "Sentinel-2")

    # 1) Farbangleich jeder Auslandsquelle → basemap.at im Überlappstreifen der gemischten Kacheln
    luts = {}
    for q in QUELLEN:
        if ANGLEICH.get(q) == "roh":
            luts[q] = None
            print(f"Farbangleich {q}: keiner (Rohbild)", flush=True)
            continue
        print(f"Farbangleich {q}: {sum(1 for k in fein if k[3] == 'm')} Grenzkacheln", flush=True)
        hb = hz = None
        for z, x, y, art in fein:
            if art != "m":
                continue
            bm, by, at = mosaik("bm", z, x, y), wms(q, z, x, y), maske_at(z, x, y, art)
            innen = at.point(lambda v: 255 if v > 250 else 0).filter(ImageFilter.MinFilter(9))   # sicher in Österreich
            sel = ImageChops.multiply(ImageChops.multiply(innen, by.getchannel("A").point(lambda v: 255 if v == 255 else 0)),
                                      ImageChops.invert(weiss(bm).filter(ImageFilter.MaxFilter(5))))
            if sel.getbbox() is None:
                continue
            if ANGLEICH.get(q, "kanal") == "hell":   # Histogramme in YCbCr: Y, Cb, Cr
                hb = summe(hb, by.convert("RGB").convert("YCbCr").histogram(mask=sel))
                hz = summe(hz, bm.convert("YCbCr").histogram(mask=sel))
            else:
                hb = summe(hb, by.convert("RGB").histogram(mask=sel))
                hz = summe(hz, bm.histogram(mask=sel))
        if not (hb and sum(hb) > 10000):
            # Region ohne Österreich (Alpenvorland): Tabelle der Nachbarregion, sonst stünde dieselbe Quelle beiderseits der Gebietsgrenze verschieden da
            luts[q] = json.load(open(f"{DATEN}/kacheln/{gebiet['farbBezug']}/farbangleich.json")).get(q) if gebiet.get("farbBezug") else None
        elif ANGLEICH.get(q, "kanal") == "hell":
            yq, yz = hb[:256], hz[:256]
            luts[q] = {"y": lut_aus(yq * 3, yz * 3)[:256],
                       "cb": max(-8, min(8, mittel(hz[256:512]) - mittel(hb[256:512]))),
                       "cr": max(-8, min(8, mittel(hz[512:768]) - mittel(hb[512:768])))}
            print(f"  Weißabgleich Cb {luts[q]['cb']:+.1f}, Cr {luts[q]['cr']:+.1f}", flush=True)
        else:
            luts[q] = lut_aus(hb, hz)
        print(f"  Überlapp {sum(hb[:256]) if hb else 0} Pixel, Angleich {'ja' if luts[q] else 'nein'}  ({time.time() - t0:.0f} s)", flush=True)

    # 2) Farbangleich Sentinel-2 → basemap.at an rein österreichischen z12-Kacheln (jede dritte)
    hs = hz = None
    probe = [k for k in grob if k[0] == 12 and k[3] == "a"][::3]
    print(f"Farbangleich Sentinel-2: {len(probe)} Probekacheln", flush=True)
    for z, x, y, art in probe:
        s2, bm = mosaik("s2", z, x, y), mosaik("bm", z, x, y)
        sel = ImageChops.invert(weiss(bm))
        hs = summe(hs, s2.histogram(mask=sel))
        hz = summe(hz, bm.histogram(mask=sel))
    lut_s2 = lut_aus(hs, hz) if hs else None
    if not lut_s2 and gebiet.get("farbBezug"):       # Region ohne basemap.at: Tabelle der Nachbarregion, damit die Übergänge passen
        lut_s2 = json.load(open(f"{DATEN}/kacheln/{gebiet['farbBezug']}/farbangleich.json")).get("sentinel2")
        print(f"  keine Probekacheln, Tabelle aus {gebiet['farbBezug']}", flush=True)
    print(f"  ({time.time() - t0:.0f} s)", flush=True)
    json.dump({**luts, "sentinel2": lut_s2}, open(f"{KACHELN}/farbangleich.json", "w"))

    # 3) Kacheln zusammensetzen
    n = 0
    for z, x, y, art in grob + fein:
        # fein: Rohbild, die Farbe vereinheitlicht danach farbe.py (bild-roh/ → bild/)
        ziel = f"{KACHELN}/{'bild' if z <= 12 else 'bild-roh'}/{z}/{x}/{y}.jpg"
        if z <= 12:
            bild = mosaik("s2", z, x, y)
            if lut_s2:
                bild = bild.point(lut_s2)
        else:
            bild = feinbild(z, x, y, art, luts, lut_s2)
        os.makedirs(os.path.dirname(ziel), exist_ok=True)
        bild.save(ziel, "JPEG", quality=84, optimize=True)
        n += 1
        if n % 50 == 0:
            print(f"  {n}/{len(grob) + len(fein)} Kacheln, {zaehler}  ({time.time() - t0:.0f} s)", flush=True)
    print(f"fertig: {n} Kacheln, {zaehler}  ({time.time() - t0:.0f} s)", flush=True)


if __name__ == "__main__":
    main()
