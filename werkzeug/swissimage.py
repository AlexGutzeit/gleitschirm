"""swissimage.py – SWISSIMAGE (swisstopo, Orthofoto 10 cm, freie Geobasisdaten mit Quellenangabe) als Auslandsquelle für luftbild.py.

Der Bund liefert je Quadratkilometer eine Datei in LV95 (EPSG:2056, 10 000² Bildpunkte, ≈ 66 MB). Ihre Verkleinerungen stehen vorn in der Datei; ein Teilabruf
der ersten ≈ 1 MB enthält die Stufe mit 80 cm je Bildpunkt. Das ist feiner als unsere feinsten Kacheln (z15: 1,6 m), mehr braucht es nicht.
Der Kacheldienst (WMTS) ist laut swisstopo nicht für Massenabrufe gedacht, der Download-Dienst schon.

  km_liste(z, x, y)     Kilometerquadrate (Ost, Nord in km), die eine Kachel berührt
  kachel(holen, z, x, y) 512²-RGBA in Web-Mercator, durchsichtig, wo es kein Quadrat gibt
"""
import io, json, math, os, struct, threading, time, urllib.request
from collections import OrderedDict
from PIL import Image, ImageChops, ImageFilter, ImageMath, ImageStat

DIENST = "https://data.geo.admin.ch/api/stac/v1/collections/ch.swisstopo.swissimage-dop10/items"
UA = "gleitschirm-sim-datenkette"
TEIL = 1_100_000         # so viele Bytes vom Anfang; reicht das einmal nicht, holt nachschlag() den Rest
STUFE = 1250             # gesuchte Verkleinerung: 1250² Bildpunkte je km (80 cm)
R = 6378137.0

# ---------------------------------------------------------------- Lage: WGS84 → LV95 wie in geo.mjs (dort steht die Quelle)
_A, _F, _BA, _BF = 6378137.0, 1 / 298.257223563, 6377397.155, 1 / 299.1528128
_E2W, _E2 = _F * (2 - _F), _BF * (2 - _BF)
_E = math.sqrt(_E2)
_P0, _L0 = math.radians(46 + 57 / 60 + 8.66 / 3600), math.radians(7 + 26 / 60 + 22.5 / 3600)
_S0 = math.sin(_P0)
_RK = _BA * math.sqrt(1 - _E2) / (1 - _E2 * _S0 * _S0)
_AL = math.sqrt(1 + _E2 / (1 - _E2) * math.cos(_P0) ** 4)
_B0 = math.asin(_S0 / _AL)
_iso = lambda p: _AL * math.log(math.tan(math.pi / 4 + p / 2)) - _AL * _E / 2 * math.log((1 + _E * math.sin(p)) / (1 - _E * math.sin(p)))
_K = math.log(math.tan(math.pi / 4 + _B0 / 2)) - _iso(_P0)


def lv95(lat, lon):
    la, lo = math.radians(lat), math.radians(lon)
    s = math.sin(la); n = _A / math.sqrt(1 - _E2W * s * s)
    x, y, z = n * math.cos(la) * math.cos(lo) - 674.374, n * math.cos(la) * math.sin(lo) - 15.056, n * (1 - _E2W) * s - 405.346
    p, l = math.hypot(x, y), math.atan2(y, x); b = math.atan2(z, p * (1 - _E2))
    for _ in range(6):
        n = _BA / math.sqrt(1 - _E2 * math.sin(b) ** 2); h = p / math.cos(b) - n; b = math.atan2(z, p * (1 - _E2 * n / (n + h)))
    k = 2 * (math.atan(math.exp(_iso(b) + _K)) - math.pi / 4); l = _AL * (l - _L0)
    q = math.atan2(math.sin(l), math.sin(_B0) * math.tan(k) + math.cos(_B0) * math.cos(l))
    c = math.asin(math.cos(_B0) * math.sin(k) - math.sin(_B0) * math.cos(k) * math.cos(l))
    return 2600000 + _RK * q, 1200000 + _RK / 2 * math.log((1 + math.sin(c)) / (1 - math.sin(c)))


def _punkt(z, fx, fy):
    """Kachelkoordinate (mit Nachkommastellen) → LV95"""
    return lv95(math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * fy / 2 ** z)))), fx / 2 ** z * 360 - 180)


def km_liste(z, x, y):
    p = [_punkt(z, x + i / 2, y + j / 2) for i in range(3) for j in range(3)]
    e, n = [q[0] for q in p], [q[1] for q in p]
    return [(a, b) for a in range(int((min(e) - 5) // 1000), int((max(e) + 5) // 1000) + 1) for b in range(int((min(n) - 5) // 1000), int((max(n) + 5) // 1000) + 1)]


# ---------------------------------------------------------------- Verzeichnis: Quadrat → Adresse der neuesten Befliegung
class Verzeichnis:
    def __init__(self, pfad, rahmen=None):
        """rahmen: (West, Süd, Ost, Nord) in Grad; einmal seitenweise abgefragt, dann aus der Datei"""
        if not os.path.exists(pfad):
            url, d, n = f"{DIENST}?limit=100&bbox={','.join(f'{v:.4f}' for v in rahmen)}", {}, 0
            while url:
                with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=60) as r:
                    s = json.load(r)
                for f in s["features"]:
                    _, jahr, km = f["id"].rsplit("_", 2); a = next((v["href"] for k, v in f["assets"].items() if "_0.1_2056.tif" in k or "_0.1_2056.tif" in v["href"]), None)
                    if a and jahr > d.get(km, ("0",))[0]:
                        d[km] = (jahr, a)
                n += len(s["features"]); url = next((l["href"] for l in s.get("links", []) if l.get("rel") == "next"), None); time.sleep(0.25)
            os.makedirs(os.path.dirname(pfad), exist_ok=True)
            with open(pfad + ".teil", "w") as f:
                json.dump({"rahmen": rahmen, "abgerufen": time.strftime("%Y-%m-%d"), "quadrate": d}, f)
            os.replace(pfad + ".teil", pfad)
            print(f"SWISSIMAGE: {len(d)} Quadrate im Rahmen ({n} Einträge)", flush=True)
        self.d = json.load(open(pfad))["quadrate"]
        s = os.path.join(os.path.dirname(pfad), os.path.basename(pfad).replace("verzeichnis-", "sommer-", 1)); j = json.load(open(s)) if os.path.exists(s) else {"jahr": {}}
        self.gruen = set(j.get("gruen", []))
        self.sommer, self.gewicht = j["jahr"], f"{os.path.dirname(pfad)}/sommer/{j.get('gebiet')}"      # schweiz_sommer.py: älteres Sommerbild statt Vorfrühling

    def ziel(self, km, ordner):
        """(Adresse, Zwischenspeicher) eines Quadrats oder None"""
        q = self.d.get(f"{km[0]}-{km[1]}")
        return (f"{q[1]}#bytes=0-{TEIL - 1}", f"{ordner}/{km[0]}-{km[1]}_{q[0]}.teil.tif") if q else None

    def aelter(self, km, ordner):
        """(Adresse, Zwischenspeicher, Gewichtsbild) des beigemischten älteren Jahrgangs oder None"""
        k = f"{km[0]}-{km[1]}"; j = self.sommer.get(k); q = self.d.get(k)
        return (f"{q[1].replace(f'_{q[0]}_', f'_{j}_')}#bytes=0-{TEIL - 1}", f"{ordner}/{k}_{j}.teil.tif", f"{self.gewicht}/{k}.png") if j and q else None


# ---------------------------------------------------------------- die gesuchte Verkleinerung aus dem Dateianfang lesen
def _ifds(d):
    o = {b"II": "<", b"MM": ">"}[d[:2]]; gross = struct.unpack(o + "H", d[2:4])[0] == 43
    pos = struct.unpack(o + "Q", d[8:16])[0] if gross else struct.unpack(o + "I", d[4:8])[0]
    art = {1: "B", 2: "s", 3: "H", 4: "I", 7: "B", 12: "d", 16: "Q"}
    while pos and pos + 8 < len(d):
        n = struct.unpack(o + ("Q" if gross else "H"), d[pos:pos + (8 if gross else 2)])[0]; p, t, eintrag = pos + (8 if gross else 2), {}, 20 if gross else 12
        for i in range(n):
            q = p + i * eintrag; tag, typ = struct.unpack(o + "HH", d[q:q + 4]); zahl = struct.unpack(o + ("Q" if gross else "I"), d[q + 4:q + (12 if gross else 8)])[0]
            c = art.get(typ)
            if not c:
                continue
            g = struct.calcsize(o + ("B" if c == "s" else c)) * zahl; wo = q + (12 if gross else 8); platz = 8 if gross else 4
            if g > platz:
                wo = struct.unpack(o + ("Q" if gross else "I"), d[wo:wo + platz])[0]
            if wo + g <= len(d):
                t[tag] = d[wo:wo + g] if c in "sB" else struct.unpack(f"{o}{zahl}{c}", d[wo:wo + g])
        yield t
        q = p + n * eintrag; pos = struct.unpack(o + ("Q" if gross else "I"), d[q:q + (8 if gross else 4)])[0]


def lies(d, nachschlag=None):
    """Dateianfang (Bytes) → RGB-Bild der 80-cm-Stufe; nachschlag(von, bis) holt fehlende Bytes"""
    for t in _ifds(d):
        if t.get(256, (0,))[0] == STUFE:
            break
    else:
        raise ValueError("80-cm-Stufe nicht im Dateianfang")
    b, h, kb, kh, wo, gr = t[256][0], t[257][0], t[322][0], t[323][0], t[324], t[325]; bild = Image.new("RGB", (b, h)); tab = t.get(347, b"")[2:-2]
    for i, (a, g) in enumerate(zip(wo, gr)):
        if not g:
            continue
        s = d[a:a + g] if a + g <= len(d) else nachschlag(a, a + g - 1)
        k = Image.open(io.BytesIO(s[:2] + tab + s[2:]))          # gemeinsame JPEG-Tabellen hinter den Anfangsmarker setzen
        bild.paste(k.convert("RGB"), (i % -(-b // kb) * kb, i // -(-b // kb) * kh))
    return bild


def seemitte(bild):
    """Quadrat, in dem nur offenes Wasser liegt: überall fast dieselbe blaue Farbe"""
    st = ImageStat.Stat(bild.resize((50, 50), Image.BOX))
    return max(st.stddev) < 5 and st.mean[2] > st.mean[0] + 10


_bilder, _sperre, _einzeln = OrderedDict(), threading.Lock(), {}      # zuletzt gebrauchte Quadrate (je ≈ 5 MB); je Quadrat eine Sperre, damit es nur einer holt


def _quadrat(holen, verz, ordner, km):
    with _sperre:
        eigen = _einzeln.setdefault(km, threading.Lock())
    with eigen:
        return _hole(holen, verz, ordner, km)


def _entpackt(holen, url, pfad, km):
    d = holen(url, pfad)
    if not d:
        return None

    def nach(von, bis):
        with urllib.request.urlopen(urllib.request.Request(url.split("#")[0], headers={"User-Agent": UA, "Range": f"bytes={von}-{bis}"}), timeout=60) as r:
            return r.read()
    try:
        return lies(d, nach)
    except Exception as e:
        print(f"  Fehler: Quadrat {km}: {e}", flush=True)
        if os.path.exists(pfad):
            os.remove(pfad)
        raise


# Kahler Bewuchs → Sommerfarbe, gemessen am 31.12.2026 im Tösstal, kahler Streifen gegen Sommerbild daneben: Wald (60, 61, 50) → (61, 77, 53), Wiese (114, 116, 94) → (99, 121, 83)
_KURVE = [[(0, 0), (60, 61), (114, 99), (190, 175), (255, 255)], [(0, 0), (61, 77), (116, 121), (190, 190), (255, 255)], [(0, 0), (50, 53), (94, 83), (180, 166), (255, 255)]]


def begruene(bild, g):
    """zieht kahlen Bewuchs auf Sommerfarbe, Gewicht g (L, gleiche Größe); Straßen, Dächer und Wasser bleiben"""
    tab = [round(next(b0 + (b1 - b0) * (v - a0) / (a1 - a0) for (a0, b0), (a1, b1) in zip(k, k[1:]) if v <= a1)) for k in _KURVE for v in range(256)]
    r, gr, b = bild.split(); e = ImageMath.lambda_eval
    be = e(lambda d: d["convert"](d["max"](d["min"](d["max"]((d["max"](d["r"], d["max"](d["g"], d["b"])) - d["min"](d["r"], d["min"](d["g"], d["b"])) - 6) * 20, (110 - d["g"]) * 8), 255), 0) * (d["b"] <= d["g"] + 6), "L"), r=r, g=gr, b=b)
    return Image.composite(bild.point(tab), bild, ImageChops.multiply(be.filter(ImageFilter.BoxBlur(1)), g))


def _hole(holen, verz, ordner, km):
    with _sperre:
        if km in _bilder:
            _bilder.move_to_end(km); return _bilder[km]
    z = verz.ziel(km, ordner); bild = _entpackt(holen, *z, km) if z else None
    if bild and seemitte(bild):
        bild = None                                     # dort liegt laut swisstopo ein Satellitenbild eines anderen Anbieters: nicht frei → Sentinel-2
    if bild and (q := verz.aelter(km, ordner)):
        alt = _entpackt(holen, q[0], q[1], km)
        if alt and not seemitte(alt):
            g = Image.open(io.BytesIO(holen(None, q[2]))); n = g.width - 2      # ein Netzpunkt Rand, damit benachbarte Quadrate stetig aneinanderpassen
            bild = Image.composite(alt, bild, g.resize(bild.size, Image.BILINEAR, box=(1, 1, n + 1, n + 1)))
    if bild and f"{km[0]}-{km[1]}" in verz.gruen:
        g = Image.open(io.BytesIO(holen(None, f"{verz.gewicht}/{km[0]}-{km[1]}-gruen.png"))); n = g.width - 2; bild = begruene(bild, g.resize(bild.size, Image.BILINEAR, box=(1, 1, n + 1, n + 1)))
    with _sperre:
        _bilder[km] = bild
        while len(_bilder) > 48:
            _bilder.popitem(last=False)
    return bild


def kachel(holen, verz, ordner, z, x, y):
    """512²-RGBA der Kachel, auf doppelter Größe abgetastet und dann gemittelt (sonst flimmert das feinere Rohbild)"""
    kms = km_liste(z, x, y); aus = Image.new("RGBA", (512, 512))
    da = {km: b for km in kms if (b := _quadrat(holen, verz, ordner, km)) is not None}
    if not da:
        return aus
    e0, n1 = min(k[0] for k in kms), max(k[1] for k in kms) + 1; bb, hh = max(k[0] for k in kms) + 1 - e0, n1 - min(k[1] for k in kms)
    ziel = 40075016.686 / 2 ** z / 1024 * 0.68; teil = max(1, int(ziel / 0.8)); s = STUFE // teil                    # Bildpunkte je km im Mosaik
    m = Image.new("RGB", (bb * s, hh * s)); a = Image.new("L", m.size, 0)
    for (e, n), b in da.items():
        q = b if s == STUFE else b.resize((s, s), Image.BOX)
        m.paste(q, ((e - e0) * s, (n1 - 1 - n) * s)); a.paste(255, ((e - e0) * s, (n1 - 1 - n) * s, (e - e0 + 1) * s, (n1 - n) * s))
    netz, N = [], 4                                             # in 4×4 Feldern je viereckig verzogen: Fehler weit unter einem Bildpunkt
    p = [[((q[0] / 1000 - e0) * s, (n1 - q[1] / 1000) * s) for q in (_punkt(z, x + i / N, y + j / N) for i in range(N + 1))] for j in range(N + 1)]
    for j in range(N):
        for i in range(N):
            f = 1024 // N; netz.append(((i * f, j * f, (i + 1) * f, (j + 1) * f), (*p[j][i], *p[j + 1][i], *p[j + 1][i + 1], *p[j][i + 1])))
    rgb = m.transform((1024, 1024), Image.MESH, netz, Image.BILINEAR).resize((512, 512), Image.BOX)
    al = a.transform((1024, 1024), Image.MESH, netz, Image.NEAREST).resize((512, 512), Image.BOX).point(lambda v: 255 if v == 255 else 0)
    rgb.putalpha(al)
    return rgb
