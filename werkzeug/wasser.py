#!/usr/bin/env python3
# wasser.py – Seen und Flüsse aus OpenStreetMap als Wassermaske je Kachel und Stufe, dazu der Wasserspiegel aus den Höhenkacheln.
#
# Quelle: OSM (ODbL) über Overpass, eine Abfrage für das ganze Gebiet (gröbste Stufe), Zwischenspeicher
#   quellen/osm/<gebiet>-wasser.json (--neu holt neu). Aufruf: python3 -I werkzeug/wasser.py [gebiet] [--neu]
#   Große Regionen (gebiet.json „wasserFelder“: [Spalten, Zeilen]) werden feldweise geholt (…-wasser-<Spalte>-<Zeile>.json); außerhalb
#   der z13-Hülle nur, was in den groben Stufen sichtbar ist (Umfang der Fläche > 600 m, keine Kanäle).
# Meer: Küstenlinien (natural=coastline, Wasser liegt rechts der Zeichenrichtung) werden auf die Hülle beschnitten und an deren Rand
#   geschlossen („kueste“: true). Lagunen sind in OSM eigene Wasserflächen.
# Ausgabe je Kachel mit Wasser: kacheln/<gebiet>/wasser/z/x/y.png (256², R = Wasseranteil 0…255, G = Abstand zum Ufer,
#   255 ≙ ≥ 30 m, B = fließendes Wasser 0…255), dazu wasser/index.json: "z/x/y" → [Wasserspiegel, p10, p90, Wasseranteil]
#   (Pegel = Median der Geländehöhe unter dem Wasser, in m; Anteil 0…1 der Kachelfläche).
# Flächen: natural=water, waterway=riverbank, landuse=reservoir (Wege und Multipolygone, Ringe zusammengesetzt).
# Flüsse nur als Linie (waterway=river/canal ohne Fläche): mit Breite aus dem Tag width, sonst 12 m bzw. 6 m. Unglaubwürdige Breiten zählen nicht (ein Kanal bei Riva
#   trug width=13759 und setzte das Sarcatal unter Wasser). Unterirdisches (tunnel, covered: Druckstollen, Verrohrungen) wird nicht gezeichnet (30.12.2026).
import json, math, os, sys, time, urllib.request, urllib.parse, array
from PIL import Image, ImageDraw, ImageChops, ImageFilter

if os.path.islink(os.path.expanduser("~/.local/share/gleitschirm-daten/quellen")) and not os.path.isdir(os.path.expanduser("~/.local/share/gleitschirm-daten/quellen")):
    sys.exit("ABBRUCH: Rohdaten sind nicht eingebunden (./rohdaten.sh an)")      # sonst hielte das Werkzeug alles für fehlend, siehe rohdaten.mjs

DATEN = os.environ.get("GLEITSCHIRM_DATEN", os.path.expanduser("~/.local/share/gleitschirm-daten"))
GEBIET = next((a for a in sys.argv[1:] if not a.startswith("--")), "koessen")
K = DATEN + f"/kacheln/{GEBIET}"
QUELLE = DATEN + f"/quellen/osm/{GEBIET}-wasser.json"
AUS = K + "/wasser"
PX = 256            # Bildpunkte je Kachel
SS = 4              # Überabtastung beim Füllen (Kantenglättung)
RAND = 16           # Bildpunkte Rand rundum (Uferabstand über Kachelgrenzen hinweg)
UFER_M = 30.0       # Abstand, ab dem das Wasser als „offen“ gilt

gebiet = json.load(open(K + "/gebiet.json"))
lon2u = lambda lon: (lon + 180) / 360
lat2v = lambda lat: (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2
u2lon = lambda u: u * 360 - 180
v2lat = lambda v: math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * v))))
UMFANG = 40075016.686
k0 = math.cos(math.radians(gebiet["ursprung"]["lat"]))

zmin = min(s["z"] for s in gebiet["stufen"])      # Hülle der gröbsten Stufe (mehrere Rechtecke einer Region)
s0 = {"z": zmin, "x": [min(s["x"][0] for s in gebiet["stufen"] if s["z"] == zmin), max(s["x"][1] for s in gebiet["stufen"] if s["z"] == zmin)],
      "y": [min(s["y"][0] for s in gebiet["stufen"] if s["z"] == zmin), max(s["y"][1] for s in gebiet["stufen"] if s["z"] == zmin)]}
n0 = 2 ** s0["z"]
W, O = u2lon(s0["x"][0] / n0), u2lon((s0["x"][1] + 1) / n0)
N, S = v2lat(s0["y"][0] / n0), v2lat((s0["y"][1] + 1) / n0)

def abruf(ablage, q):
    if os.path.exists(ablage) and "--neu" not in sys.argv:
        return json.load(open(ablage))
    req = urllib.request.Request("https://overpass-api.de/api/interpreter", data=urllib.parse.urlencode({"data": q}).encode(),
                                 headers={"User-Agent": "gleitschirm-simulation/0.1 (Datenaufbereitung, einmalig)"})
    for versuch in range(6):
        try:
            with urllib.request.urlopen(req, timeout=400) as r:
                d = json.load(r)
            if "remark" in d and "error" in d["remark"]: raise RuntimeError(d["remark"])
            break
        except (OSError, RuntimeError, json.JSONDecodeError) as f:        # überlastet oder Zeitgrenze: später noch einmal
            if versuch == 5: raise
            print(f"  Overpass: {str(f)[:120]} – neuer Versuch in {45 * (versuch + 1)} s", flush=True); time.sleep(45 * (versuch + 1))
    os.makedirs(os.path.dirname(ablage), exist_ok=True)
    json.dump(d, open(ablage + ".teil", "w")); os.replace(ablage + ".teil", ablage)
    time.sleep(3)
    return d

def frage(su, we, no, os_, grob=False):
    bb = f"({su:.5f},{we:.5f},{no:.5f},{os_:.5f})"
    weg = f"{bb}(if:length()>600)" if grob else bb
    return f"""[out:json][timeout:300];
(
  way["natural"="water"]{weg}; relation["natural"="water"]{bb};
  way["waterway"="riverbank"]{weg}; relation["waterway"="riverbank"]{bb};
  way["landuse"="reservoir"]{weg}; relation["landuse"="reservoir"]{bb};
  way["waterway"~"^({"river" if grob else "river|canal"})$"]{bb};
);
out geom;"""

def holen():
    """Liefert die Teilantworten nacheinander (ein Teil je Feld), damit nie alles zugleich im Speicher liegt."""
    felder = gebiet.get("wasserFelder")
    if not felder:
        yield abruf(QUELLE, frage(S, W, N, O)); return
    f13 = [s for s in gebiet["stufen"] if s["z"] == 13]; m = 2 ** 13
    w13, o13 = u2lon(min(s["x"][0] for s in f13) / m), u2lon((max(s["x"][1] for s in f13) + 1) / m)
    n13, s13 = v2lat(min(s["y"][0] for s in f13) / m), v2lat((max(s["y"][1] for s in f13) + 1) / m)
    nx, ny = felder
    for j in range(ny):
        for i in range(nx):
            we, os_ = W + (O - W) * i / nx, W + (O - W) * (i + 1) / nx
            su, no = S + (N - S) * j / ny, S + (N - S) * (j + 1) / ny
            grob = os_ <= w13 or we >= o13 or no <= s13 or su >= n13
            d = abruf(QUELLE.replace(".json", f"-{i}-{j}.json"), frage(su, we, no, os_, grob))
            print(f"  Feld {i}/{j}{' (grob)' if grob else ''}: {len(d['elements'])} Elemente", flush=True)
            yield d

def meer():
    """Meeresfläche aus Küstenlinien, auf ein Rechteck etwas außerhalb der Hülle beschnitten → Liste von Ringen (Mercator 0…1)."""
    r = 0.05
    d = abruf(QUELLE.replace("-wasser", "-kueste"), f"""[out:json][timeout:300];
way["natural"="coastline"]({S - r - 0.1:.5f},{W - r - 0.1:.5f},{N + r + 0.1:.5f},{O + r + 0.1:.5f});
out geom;""")
    x0, x1, y0, y1 = lon2u(W - r), lon2u(O + r), lat2v(N + r), lat2v(S - r)
    ketten = [merk(e["geometry"]) for e in d["elements"]]
    anf = {k[0]: k for k in ketten}; ende = {k[-1] for k in ketten}
    # Ketten in Zeichenrichtung verbinden
    fertig, benutzt = [], set()
    def folge(k):
        aus = list(k); benutzt.add(id(k))
        while aus[-1] in anf and id(anf[aus[-1]]) not in benutzt:
            k = anf[aus[-1]]; benutzt.add(id(k)); aus += k[1:]
        return aus
    for k in ketten:
        if k[0] not in ende: fertig.append(folge(k))
    for k in ketten:
        if id(k) not in benutzt: fertig.append(folge(k))            # geschlossene Ringe (Inseln)
    innen = lambda p: x0 <= p[0] <= x1 and y0 <= p[1] <= y1
    def schnitt(a, b):                                               # a innen, b außen → Randpunkt
        t = 1.0
        for i, (lo, hi) in enumerate(((x0, x1), (y0, y1))):
            d_ = b[i] - a[i]
            if d_ > 0: t = min(t, (hi - a[i]) / d_)
            elif d_ < 0: t = min(t, (lo - a[i]) / d_)
        return (min(x1, max(x0, a[0] + t * (b[0] - a[0]))), min(y1, max(y0, a[1] + t * (b[1] - a[1]))))
    inseln, stuecke = [], []
    for k in fertig:
        if k[0] == k[-1] and all(innen(p) for p in k): inseln.append(k); continue
        if k[0] == k[-1]:                                            # Ring über den Rand: so drehen, dass er außen beginnt
            i = next(i for i, p in enumerate(k) if not innen(p)); k = k[i:-1] + k[:i + 1]
        akt = [k[0]] if innen(k[0]) else None
        for a, b in zip(k, k[1:]):
            if innen(a) and innen(b): akt.append(b)
            elif innen(a): akt.append(schnitt(a, b)); stuecke.append(akt); akt = None
            elif innen(b): akt = [schnitt(b, a), b]
        if akt: print(f"  Küstenlinie endet im Bild bei {u2lon(akt[-1][0]):.3f}/{v2lat(akt[-1][1]):.3f}", flush=True)
    # am Rand schließen: Wasser rechts → nach dem Austritt am Rand entlang im Uhrzeigersinn (auf der Karte) bis zum nächsten Eintritt
    B, H = x1 - x0, y1 - y0
    def lage(p):                                                     # Weg im Uhrzeigersinn ab Nordwestecke
        if abs(p[1] - y0) < 1e-12: return p[0] - x0
        if abs(p[0] - x1) < 1e-12: return B + p[1] - y0
        if abs(p[1] - y1) < 1e-12: return B + H + x1 - p[0]
        return 2 * B + H + y1 - p[1]
    ecken = [(B, (x1, y0)), (B + H, (x1, y1)), (2 * B + H, (x0, y1)), (2 * (B + H), (x0, y0))]
    U, ringe_, offen = 2 * (B + H), [], list(stuecke)
    while offen:
        erst = offen.pop(); ring = list(erst)
        while True:
            von = lage(ring[-1])
            ziel = min([erst] + offen, key=lambda k: (lage(k[0]) - von) % U)
            weg = (lage(ziel[0]) - von) % U
            ring += [e for d_, e in sorted(((l - von) % U, e) for l, e in ecken) if d_ < weg]
            if ziel is erst: break
            offen = [k for k in offen if k is not ziel]; ring += ziel
        ring.append(ring[0]); ringe_.append(ring)
    print(f"Meer: {len(ketten)} Küstenwege → {len(ringe_)} Flächen, {len(inseln)} Inseln", flush=True)
    return ringe_, inseln

def ringe(wege):
    """Wegstücke (Punktlisten) zu geschlossenen Ringen zusammensetzen."""
    offen = [list(w) for w in wege if len(w) >= 2]
    fertig = []
    while offen:
        r = offen.pop()
        while r[0] != r[-1]:
            for i, w in enumerate(offen):
                if w[0] == r[-1]: r += w[1:]
                elif w[-1] == r[-1]: r += w[-2::-1]
                elif w[-1] == r[0]: r = w[:-1] + r
                elif w[0] == r[0]: r = w[::-1][:-1] + r
                else: continue
                offen.pop(i); break
            else:
                break                                   # nicht schließbar: so lassen (PIL schließt selbst)
        if len(r) >= 4: fertig.append(r)
    return fertig

def flaeche(r):
    return abs(sum(r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1] for i in range(len(r) - 1))) / 2

def merk(g):
    return [(lon2u(p["lon"]), lat2v(p["lat"])) for p in g]

def zahl(t):
    try: return float(str(t).replace(",", ".").split()[0])
    except Exception: return None

def unterirdisch(t):
    return t.get("tunnel", "no") != "no" or t.get("covered") == "yes" or t.get("location") == "underground"

def merkmale(teile):
    schon = set()
    flaechen, linien = [], []        # flaechen: (aussen[], innen[], bbox, fläche, fluss); linien: (punkte, breite_m, bbox)
    for e in (e for d in teile for e in d["elements"]):
        if (e["type"], e["id"]) in schon: continue       # Felder überlappen
        schon.add((e["type"], e["id"]))
        t = e.get("tags", {})
        if unterirdisch(t):
            continue
        if e["type"] == "way" and t.get("waterway") in ("river", "canal"):
            p = merk(e["geometry"]); fluss = t["waterway"] == "river"
            b = zahl(t.get("width")) or 0.0
            if not 0.5 <= b <= (600.0 if fluss else 150.0):
                b = 12.0 if fluss else 6.0
            linien.append((p, b, (min(x for x, _ in p), min(y for _, y in p), max(x for x, _ in p), max(y for _, y in p))))
            continue
        if t.get("intermittent") == "yes" or t.get("water") in ("wastewater",):
            continue
        if e["type"] == "way":
            p = merk(e["geometry"])
            if len(p) < 4 or p[0] != p[-1]: continue
            aussen, innen = [p], []
        else:
            aussen = ringe([merk(m["geometry"]) for m in e.get("members", []) if m.get("role") == "outer" and m.get("geometry")])
            innen = ringe([merk(m["geometry"]) for m in e.get("members", []) if m.get("role") == "inner" and m.get("geometry")])
            if not aussen: continue
        xs = [x for r in aussen for x, _ in r]; ys = [y for r in aussen for _, y in r]
        fluss = t.get("waterway") == "riverbank" or t.get("water") in ("river", "canal", "stream", "rapids")
        flaechen.append((aussen, innen, (min(xs), min(ys), max(xs), max(ys)), sum(flaeche(r) for r in aussen), fluss))
    if gebiet.get("kueste"):
        aussen, innen = meer()
        for a in aussen:
            xs, ys = [x for x, _ in a], [y for _, y in a]
            flaechen.append(([a], innen, (min(xs), min(ys), max(xs), max(ys)), flaeche(a) + 1, False))
    flaechen.sort(key=lambda f: -f[3])               # große zuerst: Inseln werden frei, kleine Teiche darauf danach wieder Wasser
    return flaechen, linien

def hoehen(z, x, y):
    p = f"{K}/h/{z}/{x}/{y}.u16"
    if not os.path.exists(p): return None
    a = array.array("H"); a.frombytes(open(p, "rb").read())
    return a

def kachel(z, x, y, flaechen, linien):
    n = 2 ** z
    gross = (PX + 2 * RAND) * SS
    # Kachel samt Rand in Mercator
    u0, v0 = (x - RAND / PX) / n, (y - RAND / PX) / n
    u1, v1 = (x + 1 + RAND / PX) / n, (y + 1 + RAND / PX) / n
    s = gross / (u1 - u0)
    trifft = lambda b: b[2] >= u0 and b[0] <= u1 and b[3] >= v0 and b[1] <= v1
    f = [e for e in flaechen if trifft(e[2])]
    meter_je_px = UMFANG * k0 / n / PX
    l = [e for e in linien if trifft(e[2]) and e[1] / meter_je_px >= 0.6]
    if not f and not l: return None
    bild = Image.new("L", (gross, gross), 0); fb = Image.new("L", (gross, gross), 0)
    g, gf = ImageDraw.Draw(bild), ImageDraw.Draw(fb)
    P = lambda r: [((px - u0) * s, (py - v0) * s) for px, py in r]
    for pkt, breite, _ in l:
        for gg in (g, gf): gg.line(P(pkt), fill=255, width=max(1, round(breite / meter_je_px * SS)), joint="curve")
    for aussen, innen, _, _, fluss in f:
        for r in aussen: g.polygon(P(r), fill=255); gf.polygon(P(r), fill=255 if fluss else 0)
        for r in innen: g.polygon(P(r), fill=0); gf.polygon(P(r), fill=0)
    voll = bild.resize((PX + 2 * RAND, PX + 2 * RAND), Image.BOX)
    fliesst = fb.resize((PX + 2 * RAND, PX + 2 * RAND), Image.BOX).crop((RAND, RAND, RAND + PX, RAND + PX))
    anteil = voll.crop((RAND, RAND, RAND + PX, RAND + PX))
    if anteil.getextrema()[1] < 40: return None
    # Uferabstand: wiederholt schrumpfen (3×3), je Stufe ein Bildpunkt
    stufen = min(RAND, max(1, math.ceil(UFER_M / meter_je_px)))
    m = voll.point(lambda v: 255 if v >= 128 else 0)
    summe = Image.new("L", m.size, 0)
    for _ in range(stufen):
        summe = ImageChops.add(summe, m.point(lambda v: 1 if v else 0))
        m = m.filter(ImageFilter.MinFilter(3))
    abstand = summe.crop((RAND, RAND, RAND + PX, RAND + PX)).point(lambda v: min(255, round(v * meter_je_px / UFER_M * 255)))
    # Wasserspiegel: Median der Geländehöhe unter sicherem Wasser (voll, mindestens zwei Bildpunkte vom Ufer)
    h = hoehen(z, x, y)
    werte = []
    if h:
        A, D = anteil.load(), summe.load()
        for j in range(0, PX, 2):
            for i in range(0, PX, 2):
                if A[i, j] == 255 and D[i + RAND, j + RAND] >= min(2, stufen):
                    gx, gy = (i + 0.5) / PX * 64, (j + 0.5) / PX * 64
                    ix, iy = min(63, int(gx)), min(63, int(gy)); fx, fy = gx - ix, gy - iy
                    v = lambda a, b: h[b * 65 + a] / 10 - 500
                    werte.append((v(ix, iy) * (1 - fx) + v(ix + 1, iy) * fx) * (1 - fy) + (v(ix, iy + 1) * (1 - fx) + v(ix + 1, iy + 1) * fx) * fy)
        if not werte:                                   # schmale Flüsse: kein Punkt weit genug vom Ufer → jeder Wasserpunkt
            for j in range(PX):
                for i in range(PX):
                    if A[i, j] >= 128:
                        gx, gy = (i + 0.5) / PX * 64, (j + 0.5) / PX * 64
                        ix, iy = min(63, int(gx)), min(63, int(gy)); fx, fy = gx - ix, gy - iy
                        v = lambda a, b: h[b * 65 + a] / 10 - 500
                        werte.append((v(ix, iy) * (1 - fx) + v(ix + 1, iy) * fx) * (1 - fy) + (v(ix, iy + 1) * (1 - fx) + v(ix + 1, iy + 1) * fx) * fy)
    werte.sort()
    flaeche = sum(i * c for i, c in enumerate(anteil.histogram())) / 255 / PX / PX
    pegel = [round(werte[len(werte) // 2], 1), round(werte[len(werte) // 10], 1), round(werte[len(werte) * 9 // 10], 1), round(flaeche, 4)] if werte else None
    rgb = Image.merge("RGB", (anteil, abstand, fliesst))
    return rgb, pegel

def main():
    flaechen, linien = merkmale(holen())
    print(f"OSM: {len(flaechen)} Flächen, {len(linien)} Flusslinien")
    index = {}
    gesehen = set()
    for st in sorted(gebiet["stufen"], key=lambda s: s["z"]):
        z, n = st["z"], 0
        for x in range(st["x"][0], st["x"][1] + 1):
            for y in range(st["y"][0], st["y"][1] + 1):
                if (z, x, y) in gesehen: continue      # Rechtecke einer Region überlappen
                gesehen.add((z, x, y))
                e = kachel(z, x, y, flaechen, linien)
                if not e: continue
                rgb, pegel = e
                os.makedirs(f"{AUS}/{z}/{x}", exist_ok=True)
                rgb.save(f"{AUS}/{z}/{x}/{y}.png.neu", "PNG", optimize=True); os.replace(f"{AUS}/{z}/{x}/{y}.png.neu", f"{AUS}/{z}/{x}/{y}.png")
                index[f"{z}/{x}/{y}"] = pegel
                n += 1
        print(f"  Stufe {z}: {n} Kacheln mit Wasser")
    json.dump({"q": "OSM-Mitwirkende (ODbL)", "k": index}, open(f"{AUS}/index.json", "w"), separators=(",", ":"))
    weg = 0                                      # Kacheln eines früheren Laufs, die kein Wasser mehr haben (farbe.py, schatten.py und das Hochladen gehen nach den Dateien)
    for st in gebiet["stufen"]:
        for x in range(st["x"][0], st["x"][1] + 1):
            for y in range(st["y"][0], st["y"][1] + 1):
                if f"{st['z']}/{x}/{y}" not in index and os.path.exists(f"{AUS}/{st['z']}/{x}/{y}.png"):
                    os.remove(f"{AUS}/{st['z']}/{x}/{y}.png"); weg += 1
    print(f"fertig: {len(index)} Kacheln → {AUS}" + (f", {weg} alte ohne Wasser entfernt" if weg else ""))

if __name__ == "__main__":
    main()
