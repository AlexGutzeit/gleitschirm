#!/usr/bin/env python3
"""farbe.py – großräumige Farbe der feinen Luftbilder (z13–z15) vereinheitlichen.

Aufruf:  python3 -I werkzeug/farbe.py koessen      (nach luftbild.py; liest bild-roh/, schreibt bild/)
         python3 -I werkzeug/farbe.py grappa --nur-wasser     (nur Kacheln mit Wasser)
         python3 -I werkzeug/farbe.py grappa --nur-grob       (nur Fernsicht z11/z12)
         python3 -I werkzeug/farbe.py allgaeu --nur-schnee    (nur Kacheln um die Schneefelder, nach schnee.py)
         python3 -I werkzeug/farbe.py allgaeu --nur-fein      (ohne Fernsicht z11/z12)
         python3 -I werkzeug/farbe.py allgaeu --weiter --nur-see      (nur Kacheln mit Seen, nach seefarbe.py; danach fernsicht.py)
         python3 -I werkzeug/farbe.py allgaeu --nur-z13 --ordner=bild-probe      (Probe: nur z13, anderer Zielordner)
         python3 -I werkzeug/farbe.py allgaeu --weiter --nur-anders=schatten-alt      (nur Kacheln, in denen das Schattenfeld sich gegen den alten Ordner geändert hat)
         python3 -I werkzeug/farbe.py pustertal --nur-dunst   (schreibt nur dunst.json, Bezug für Nachbarregionen)

Problem: Orthofotos stammen aus verschiedenen Flugjahren und Jahreszeiten (Bayern fleckig, Tirol heller als Salzburg,
Frühjahrsschnee am Kaiser). Die groben Stufen z11/z12 sind Sentinel-2 cloudless (einheitlich, an basemap.at angeglichen).
Lösung: Farbe aus Sentinel-2, Zeichnung aus dem Orthofoto. Beide werden auf der z13-Ebene (64 Pixel je Kachel, ≈ 50 m) zu einem
Gesamtbild zusammengesetzt und auf ≈ 200 m geglättet; das Verhältnis S2/Ortho je Farbkanal ist ein weiches Korrekturfeld, mit dem
jede Kachel z13–z15 multipliziert wird. Weil das Feld aus EINEM Gesamtbild stammt, gibt es keine Kachelnähte, und der Übergang
von z12 (Sentinel-2) zu z13 springt farblich nicht.

Dunst (Claude 27.12.2026): Beide Quellen tragen einen bläulichen Sockel aus Luftstreuung (dunkelste 0,5 % des Orthofotos ≈ RGB
17/27/30 statt fast Schwarz). Würde man erst aufhellen, hellte man den Dunst mit auf: schattige Latschen- und Waldhänge wurden grau-lila
statt dunkelgrün. Daher zuerst den Sockel abziehen (linear, je Kanal, 90 % des 0,5-%-Perzentils, z11–z15) – die Textur soll die
Bodenfarbe zeigen, den Dunst rechnet das Spiel selbst nach Entfernung. Danach gleicht das Feld die Helligkeit voll an, den Farbton
gar nicht mehr (sonst färbte das Sentinel-Bild Kalk und Latschen rosa und Dorfflächen magenta – die beiden Quellen haben
verschieden viel grünen Dunst).

Vegetation im Schatten (Claude 27.12.2026): Dunkle Partien des Orthofotos haben keine verlässliche Farbe mehr (Wald im Mittel blau:
Farbton 0,69/1,07/1,23 statt 0,64/1,14/0,72 in der Sonne; fünfmal mehr Waldpixel sind dunkel als sonnig). Wo WorldCover Vegetation
meldet (bedeckung.png aus werkzeug/bedeckung.mjs), der Hang flacher als ≈ 50° ist (steiler wächst kaum etwas – dort Fels, den
WorldCover hier ebenfalls als „Baum“ führt) und ein Bildpunkt dunkel und farbarm ist, bekommt er den Farbton sonniger Vegetation
(gemessen an den Kössener z15-Bildern) bei gleicher Helligkeit. Helle Flächen (Wege, Kies, Fels) bleiben unberührt.

Schatten entblauen (Claude 27.12.2026): Im Südtiroler Orthofoto (Rohbild, ohne Angleich) erscheinen Fels und heller Kalkschutt im
Schatten kräftig kobaltblau (Himmelslicht; Gadertal, Seceda-Nordwand). Bildpunkte mit Blauüberschuss (B − max(R, G)) / Y über
0,10 … 0,45 verlieren bis zu 80 % ihrer Farbe Richtung Grau gleicher Helligkeit; ein leichter kühler Stich bleibt. Wasser (WorldCover 80)
ist ausgenommen. Wald und Wiese haben keinen Blauüberschuss und bleiben unberührt.

Sommergrün (Claude 28.12.2026): Viele Orthofotos sind im Spätsommer oder Herbst geflogen. In der Dolomitenregion waren zwischen 2100 und
2400 m 77 % der Grasflächen rötlicher als grün (Emberger Alm: ganze Almen braun). Die Textur soll Hochsommer zeigen, das Vergilben nach
Monat und Höhe rechnet das Spiel (spiel/js/welt/jahresfarbe.js). Wo WorldCover Gras, Zwergstrauch oder lichten Wald meldet und ein Bildpunkt
rötlicher ist als Sommergras dieser Höhe, rückt sein Rot/Grün-Verhältnis dorthin; ein Drittel des Unterschieds bleibt, damit die Zeichnung
(Heide, Trittspuren, Mahdgrenzen) bestehen bleibt. Helligkeit unverändert. Graue und sehr helle Bildpunkte (Wege, Fels, Kies) und Äcker
(reifes Getreide ist im Juli gelb) bleiben unberührt. ANNAHME: Zielwerte SOMMER geschätzt, nicht gemessen.

Grün entblauen (Claude 28.12.2026): Auch nach Abzug des Dunstsockels lag Blau/Grün der Talwiesen bei 0,74 (linear), Wiesen wirkten türkis.
Gras und Laub werfen im Blauen nur etwa 40–50 % des Grüns zurück. Klar grüne Bildpunkte rücken deshalb zu drei Vierteln auf BLAU_GRUEN,
Helligkeit unverändert; Wasser ist ausgenommen (Bedeckung, in der Fernsicht über das geringe Rot türkiser Seen).

Eingebackene Schatten (Claude 29.12.2026): schatten.py vergleicht das Orthofoto mit dem Sommermittel von Sentinel-2 und legt ab, wo die Befliegung bei tiefer
Sonne Schatten zeigt (Pelmo, Pala: halbe Massive). schatten_heben() hellt dort auf, höchstens bis zur Helligkeit besonnten Bodens; der Farbton ist vorher schon
berichtigt (die Regeln für dunkle Bildpunkte gelten für die ursprüngliche Helligkeit). Auch das Helligkeitsfeld wird aus dem angehobenen Bild gerechnet.

Farbband (Claude 28.12.2026, nach Alex: „Verbesserungen immer auf allen Karten gleichmäßig“): Die Befliegungen haben eigene Farbstiche, und sie stoßen mitten im
Hang aneinander (Bayern: westlich Oberaudorf giftgrün neben graugrün; Karnien und Vorarlberg gelbgrün). Je Bodenklasse und Höhe gibt es deshalb EINEN Sollfarbton
für alle Gebiete (Median über 2.900 Kacheln der vier Regionen). Bis zu einer Bandbreite darf ein Bildpunkt davon abweichen – das ist Natur: gemähte Wiese, Lärchen,
Laubwald –, darüber hinaus wird die Abweichung gestaucht (band()). Weil je Bildpunkt gerechnet wird, gibt es keine Höfe an den Flugstreifen. Helligkeit unverändert.
Fels, Wege und Dächer behalten ihre Farbe, nur Violett- und Blaustiche gehen weg. Messen: Streuung der Kachelmediane je Klasse (NOTIZEN.md).

Seen (30.12.2026): seebild() gibt offenem Wasser je See eine ruhige Farbe (seefarbe.py); der Uferstreifen (30 m) behält das Orthofoto, ohne die Regeln gegen
Blaustich und Schatten – die machten türkise Bergseen grau.
"""
import hashlib, importlib.util, json, math, multiprocessing, os, struct, sys, time
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageMath

if os.path.islink(os.path.expanduser("~/.local/share/gleitschirm-daten/quellen")) and not os.path.isdir(os.path.expanduser("~/.local/share/gleitschirm-daten/quellen")):
    sys.exit("ABBRUCH: Rohdaten sind nicht eingebunden (./rohdaten.sh an)")      # sonst hielte das Werkzeug alles für fehlend, siehe rohdaten.mjs

GEBIET = sys.argv[1] if len(sys.argv) > 1 else "koessen"
spec = importlib.util.spec_from_file_location("luftbild", os.path.join(os.path.dirname(os.path.abspath(__file__)), "luftbild.py"))
lb = importlib.util.module_from_spec(spec); spec.loader.exec_module(lb)
K = lb.KACHELN
G = 64            # Pixel je z13-Kachel im Korrekturfeld
GLAETTUNG = 4     # Gauß-Radius in Feldpixeln (≈ 200 m)
DUNST_ANTEIL = 0.9
FARBTON = 0.0     # erlaubte Abweichung des Farbtons vom Helligkeitsverhältnis


def lin(v):
    v /= 255.0
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def srgb(l):
    l = max(0.0, min(1.0, l))
    return 255.0 * (12.92 * l if l <= 0.0031308 else 1.055 * l ** (1 / 2.4) - 0.055)


def perzentil(hist, p):
    n, acc = sum(hist), 0
    for i, h in enumerate(hist):
        acc += h
        if acc >= n * p:
            return i
    return 255


def dunst_lut(hists):
    """Tabelle (3×256) für Image.point: linear den Dunstsockel je Kanal abziehen, Weiß bleibt Weiß."""
    lut = []
    for k in range(3):
        d = lin(float(perzentil(hists[k * 256:(k + 1) * 256], 0.005))) * DUNST_ANTEIL
        lut += [round(srgb((lin(float(v)) - d) / (1.0 - d))) for v in range(256)]
    return lut


# Farbton (linear, je Kanal geteilt durch die Helligkeit Y) sonniger Vegetation, gemessen an bild/15 (Kössen, 27.12.2026)
ZIEL_BAUM = (0.637, 1.136, 0.718)
ZIEL_GRAS = (0.630, 1.145, 0.652)
VEG = {10: 1.0, 20: 1.0, 30: 1.0, 40: 0.8, 90: 1.0, 100: 0.6}     # WorldCover-Klasse → Vegetationsanteil


def glatt(e, a, b, x):
    t = e["min"](e["max"]((x - a) / (b - a), 0.0), 1.0)
    return t * t * (3.0 - 2.0 * t)


BLAU_GRUEN = 0.5
BLATT = {10: 0.6, 20: 0.7, 30: 1.0, 40: 0.8, 50: 0.25, 90: 0.8, 100: 0.6}     # WorldCover-Klasse → Anteil beim Grün entblauen


def gruen_entblauen(aus, blatt):
    """aus: drei L-Bilder (sRGB); blatt: L-Maske 0–255 oder None (Fernsicht: überall, nur nicht über türkisem Wasser)"""
    r, g, b = [ImageMath.lambda_eval(lambda e: (e["a"] / 255.0) ** 2.2, a=c.convert("F")) for c in aus]
    helligkeit = lambda e: e["r"] * 0.2126 + e["g"] * 0.7152 + e["b"] * 0.0722
    Y = ImageMath.lambda_eval(helligkeit, r=r, g=g, b=b)
    w = ImageMath.lambda_eval(lambda e: glatt(e, 1.02, 1.20, e["g"] / e["max"](e["max"](e["r"], e["b"]), 0.002)) * 0.75, r=r, g=g, b=b)
    if blatt is None:
        w = ImageMath.lambda_eval(lambda e: e["w"] * 0.75 * glatt(e, 0.36, 0.50, e["r"] / e["max"](e["g"], 0.002)), w=w, r=r, g=g)
    else:
        w = ImageMath.lambda_eval(lambda e: e["w"] * e["m"] / 255.0, w=w, m=blatt.convert("F"))
    b2 = ImageMath.lambda_eval(lambda e: e["b"] + (e["min"](e["b"], e["g"] * BLAU_GRUEN) - e["b"]) * e["w"], b=b, g=g, w=w)
    Y2 = ImageMath.lambda_eval(helligkeit, r=r, g=g, b=b2)
    return [ImageMath.lambda_eval(lambda e: e["min"](e["c"] * e["y"] / e["max"](e["n"], 0.0005), 1.0) ** (1 / 2.2) * 255.0 + 0.5, c=c, y=Y, n=Y2).convert("L")
            for c in (r, g, b2)]


GRUENBAR = {10: 0.75, 20: 1.0, 30: 1.0, 60: 0.35, 90: 0.8, 100: 0.7}     # WorldCover-Klasse → Anteil des Sommergrüns
SOMMER = ((1500, 0.72), (2000, 0.77), (2400, 0.87), (2800, 1.05))          # Höhe (m) → Rot/Grün (linear) einer Bergwiese im Juli
SOMMER_REST = 0.3


def hoehenbild(z, x, y, f):
    """512²-Bild (F) aus den 65×65 Höhen der Kachel, umgerechnet mit f(Meter)"""
    h = struct.unpack("<4225H", open(f"{K}/h/{z}/{x}/{y}.u16", "rb").read())
    b = Image.new("F", (65, 65)); b.putdata([f(v / 10 - 500) for v in h])
    return b.resize((512, 512), Image.BILINEAR)


def sommerziel(z, x, y):
    """512²-Bild (F): Rot/Grün-Ziel nach Höhe"""
    def ziel(m):
        if m <= SOMMER[0][0]:
            return SOMMER[0][1]
        for (h0, a), (h1, b) in zip(SOMMER, SOMMER[1:]):
            if m < h1:
                return a + (b - a) * (m - h0) / (h1 - h0)
        return SOMMER[-1][1]
    return hoehenbild(z, x, y, ziel)


def sommergruen(aus, gruenbar, ziel):
    """aus: drei L-Bilder (sRGB); gruenbar: L-Maske 0–255; ziel: F Rot/Grün. Verbräuntes Gras auf den Farbton des Hochsommers."""
    if gruenbar.getbbox() is None:
        return aus
    r, g, b = [ImageMath.lambda_eval(lambda e: (e["a"] / 255.0) ** 2.2, a=c.convert("F")) for c in aus]
    helligkeit = lambda e: e["r"] * 0.2126 + e["g"] * 0.7152 + e["b"] * 0.0722
    Y = ImageMath.lambda_eval(helligkeit, r=r, g=g, b=b)
    q = ImageMath.lambda_eval(lambda e: e["r"] / e["max"](e["g"], 0.002), r=r, g=g)
    w = ImageMath.lambda_eval(lambda e: e["m"] / 255.0 * glatt(e, 0.0, 0.12, e["q"] - e["t"])
                              * (1.0 - glatt(e, 0.66, 0.84, e["b"] / e["max"](e["g"], 0.002)))
                              * (1.0 - glatt(e, 0.34, 0.50, e["y"])), m=gruenbar.convert("F"), q=q, t=ziel, b=b, g=g, y=Y)
    r2 = ImageMath.lambda_eval(lambda e: e["r"] + (e["g"] * (e["t"] + (e["q"] - e["t"]) * SOMMER_REST) - e["r"]) * e["w"], r=r, g=g, t=ziel, q=q, w=w)
    b2 = ImageMath.lambda_eval(lambda e: e["b"] + (e["min"](e["b"], e["g"] * 0.52) - e["b"]) * e["w"] * 0.6, b=b, g=g, w=w)      # dürres Gras ist auch blasser
    Y2 = ImageMath.lambda_eval(helligkeit, r=r2, g=g, b=b2)
    return [ImageMath.lambda_eval(lambda e: e["min"](e["c"] * e["y"] / e["max"](e["n"], 0.0005), 1.0) ** (1 / 2.2) * 255.0 + 0.5, c=c, y=Y, n=Y2).convert("L")
            for c in (r2, g, b2)]


# Sollfarbton je WorldCover-Klasse (linear): Rot/Grün im Tal, ab 2000 m, ab 2600 m; Blau/Grün; Bandbreiten (ln) Rot, Blau; Anteil
SOLL = {10: (0.67, 0.72, 0.76, 0.60, 0.10, 0.09, 1.0), 20: (0.69, 0.74, 0.80, 0.58, 0.10, 0.09, 1.0), 30: (0.74, 0.84, 0.98, 0.55, 0.11, 0.09, 1.0),
        40: (0.82, 0.82, 0.90, 0.57, 0.28, 0.14, 0.8), 90: (0.72, 0.82, 0.95, 0.57, 0.11, 0.10, 1.0), 100: (0.84, 0.94, 1.03, 0.66, 0.12, 0.12, 0.9),
        50: (0.92, 0.92, 0.95, 0.78, 0.30, 0.16, 0.7), 60: (0.99, 0.99, 1.02, 0.88, 0.14, 0.11, 0.9)}
SOLL_REST = (0.95, 0.95, 0.98, 0.80, 0.4, 0.4, 0.0)       # Wasser, Eis: unberührt
AUSLAUF = 0.07                                         # so weit (ln) kann ein Bildpunkt das Band höchstens noch verlassen


def sollbilder(bed):
    """Tabellen als Bilder in der Teilung der Bedeckung: ln Rot/Grün (3 Höhen), ln Blau/Grün, Bandbreiten, Anteil, bewachsen (alle L, 0–255)"""
    ln = lambda i: bed.point([round((math.log(SOLL.get(v, SOLL_REST)[i]) + 1.0) * 200.0) for v in range(256)])
    br = lambda i: bed.point([round(SOLL.get(v, SOLL_REST)[i] * 500.0) for v in range(256)])
    return [ln(0), ln(1), ln(2), ln(3), br(4), br(5), bed.point([round(SOLL.get(v, SOLL_REST)[6] * 255.0) for v in range(256)]),
            bed.point([255 if v in (10, 20, 30, 90, 100) else 0 for v in range(256)])]


def herbstlage(ortho, bed):
    """Wo ist das Laub im Luftbild großflächig braun oder kahl? L-Bild 0–255 in Feldpixeln. Italiens Befliegung 2024 mischt Sommer- und Spätherbststreifen;
    dort wird das Farbband der Wälder enger, sonst bleibt der Streifen neben dem Sommerbild stumpf und rötlich (Comer See, 01.01.2027)."""
    wald = bed.point([255 if v == 10 else 0 for v in range(256)]).convert("L").resize(ortho.size, Image.BOX); f = ImageFilter.GaussianBlur(HERBST_WEITE)
    r, g = [ImageMath.lambda_eval(lambda e: (e["a"] / 255.0) ** 2.2, a=ortho.getchannel(k).convert("F")) for k in (0, 1)]
    # gewichtet nach Wald und Licht, denn im Schatten sagt der Farbton nichts
    acht = lambda q: ImageMath.lambda_eval(lambda e: e["min"](e["q"] * 1700.0, 255.0), q=q).convert("L").filter(f).convert("F")
    w = ImageMath.lambda_eval(lambda e: e["w"] / 255.0 * e["min"](e["g"], 0.1) * glatt(e, 0.004, 0.02, e["g"]), w=wald.convert("F"), g=g)
    q = ImageMath.lambda_eval(lambda e: e["w"] * e["min"](e["r"] / e["max"](e["g"], 0.002), 1.5) / 1.5, r=r, g=g, w=w)
    return ImageMath.lambda_eval(lambda e: glatt(e, 0.80, 0.98, 1.5 * e["q"] / e["max"](e["w"], 1.0)) * glatt(e, 1.5, 6.0, e["w"]) * 255.0, q=acht(q), w=acht(w)).convert("L")


HERBST_WEITE = 6                                       # Gauß-Radius in Feldpixeln (≈ 300 m)


def band(aus, soll, hoch, hang, herbst=None):
    """aus: drei L-Bilder (sRGB); soll: acht Bilder der Kachel (sollbilder); hoch: F Meter; hang: F 0–1 (0 = Steilwand)"""
    r, g, b = [ImageMath.lambda_eval(lambda e: e["max"]((e["a"] / 255.0) ** 2.2, 0.0004), a=c.convert("F")) for c in aus]
    helligkeit = lambda e: e["r"] * 0.2126 + e["g"] * 0.7152 + e["b"] * 0.0722
    Y = ImageMath.lambda_eval(helligkeit, r=r, g=g, b=b); lt, lm, lh, lb_, br, bb, an, veg = [q.convert("F") for q in soll]
    ziel = ImageMath.lambda_eval(lambda e: (e["t"] + (e["m"] - e["t"]) * glatt(e, 1300.0, 2000.0, e["h"]) + (e["o"] - e["m"]) * glatt(e, 2000.0, 2600.0, e["h"])) / 200.0 - 1.0, t=lt, m=lm, o=lh, h=hoch)
    # ln über Potenzen: Pillow kennt keinen Logarithmus. ln q ≈ (q^k − 1)/k mit k = 1/32 (Fehler < 0,3 % im Bereich 0,3–3)
    ln = lambda a, c: ImageMath.lambda_eval(lambda e: ((e["a"] / e["c"]) ** 0.015625 - (e["c"] / e["a"]) ** 0.015625) * 32.0, a=a, c=c)
    exp = lambda x: ImageMath.lambda_eval(lambda e: ((e["x"] / 64.0 + 1.0) / (1.0 - e["x"] / 64.0)) ** 32, x=x)
    lr, lb1 = ln(r, g), ln(b, g)
    # Graues auf bewachsenem Grund (Weg, Fels, Kies, Dach) bleibt grau, außer im Dunkeln: dort ist Grau nur Himmelslicht im Schatten. An Steilwänden bleibt Fels Fels.
    grau = ImageMath.lambda_eval(lambda e: glatt(e, -0.36, -0.18, e["b"]) * glatt(e, -0.20, -0.06, e["r"]) * e["max"](glatt(e, 0.045, 0.09, e["y"]), 1.0 - e["h"]) * e["v"] / 255.0, b=lb1, r=lr, y=Y, v=veg, h=hang)
    if herbst is not None:                       # F 0–1: braunes oder kahles Laub, nur Wald und nicht an Felswänden
        eng = ImageMath.lambda_eval(lambda e: e["x"] * e["h"], x=herbst, h=hang)
        br, bb = [ImageMath.lambda_eval(lambda e: e["b"] * (1.0 - 0.75 * e["x"]), b=q, x=eng) for q in (br, bb)]; grau = ImageMath.lambda_eval(lambda e: e["g"] * (1.0 - 0.7 * e["x"]), g=grau, x=eng)
    w = ImageMath.lambda_eval(lambda e: e["a"] / 255.0 * (1.0 - e["g"]), a=an, g=grau)
    # Abweichung x: bis zur Bandbreite unverändert, danach auslaufend auf höchstens Band + AUSLAUF
    def stauche(l, z, breite, nur_hoch=None):
        x = ImageMath.lambda_eval(lambda e: e["l"] - e["z"], l=l, z=z); u = ImageMath.lambda_eval(lambda e: e["max"](abs(e["x"]) - e["b"] / 500.0, 0.0), x=x, b=breite)
        weg = ImageMath.lambda_eval(lambda e: e["u"] - e["u"] / (1.0 + e["u"] / AUSLAUF), u=u)      # so viel kommt weg
        return ImageMath.lambda_eval(lambda e: e["w"] * e["g"] * (e["min"](e["x"] * 1000.0, 1.0)), w=weg, x=ImageMath.lambda_eval(lambda e: e["max"](e["x"] * 1000.0, -1.0) / 1000.0, x=x), g=w)
    zb = ImageMath.lambda_eval(lambda e: e["b"] / 200.0 - 1.0, b=lb_); dr, db = stauche(lr, ziel, br), stauche(lb1, zb, bb)
    # Kahles und Orte: Rot darf bleiben (Gneis, Verrucano, Ziegel), nur nach unten (grünlich) begrenzen
    dr = ImageMath.lambda_eval(lambda e: e["d"] * e["v"] / 255.0 + e["min"](e["d"], 0.0) * (1.0 - e["v"] / 255.0), d=dr, v=veg)
    r2, b2 = ImageMath.lambda_eval(lambda e: e["c"] / e["f"], c=r, f=exp(dr)), ImageMath.lambda_eval(lambda e: e["c"] / e["f"], c=b, f=exp(db)); Y2 = ImageMath.lambda_eval(helligkeit, r=r2, g=g, b=b2)
    return [ImageMath.lambda_eval(lambda e: e["min"](e["c"] * e["y"] / e["n"], 1.0) ** (1 / 2.2) * 255.0 + 0.5, c=c, y=Y, n=Y2).convert("L") for c in (r2, g, b2)]


def hangfaktor(z, x, y, von=42.0, bis=55.0):
    """512²-Bild (F): 1 bis zur Hangneigung von (Grad), 0 ab bis (aus den 65×65 Höhen der Kachel)."""
    h = struct.unpack("<4225H", open(f"{K}/h/{z}/{x}/{y}.u16", "rb").read())
    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + 0.5) / 2 ** z))))
    sp = 40075016.686 * math.cos(math.radians(lat)) / 2 ** z / 64
    f = Image.new("F", (65, 65)); p = f.load()
    for j in range(65):
        for i in range(65):
            i0, i1, j0, j1 = max(0, i - 1), min(64, i + 1), max(0, j - 1), min(64, j + 1)
            gx = (h[j * 65 + i1] - h[j * 65 + i0]) / 10 / ((i1 - i0) * sp)
            gz = (h[j1 * 65 + i] - h[j0 * 65 + i]) / 10 / ((j1 - j0) * sp)
            g = math.degrees(math.atan(math.hypot(gx, gz)))
            t = min(1.0, max(0.0, (g - von) / (bis - von)))
            p[i, j] = 1.0 - t * t * (3.0 - 2.0 * t)
    return f.resize((512, 512), Image.BILINEAR)


def vegetation_retten(aus, veg, baum, hang):
    """aus: drei L-Bilder (sRGB); veg/baum: L-Masken 0–255; hang: F 0–1. Gibt drei L-Bilder zurück."""
    l = [ImageMath.lambda_eval(lambda e: (e["a"] / 255.0) ** 2.2, a=c.convert("F")) for c in aus]
    Y = ImageMath.lambda_eval(lambda e: e["r"] * 0.2126 + e["g"] * 0.7152 + e["b"] * 0.0722, r=l[0], g=l[1], b=l[2])
    w = ImageMath.lambda_eval(lambda e: e["v"] / 255.0 * e["h"]
                              * (1.0 - glatt(e, 1.15, 1.45, e["g"] / e["max"](e["max"](e["r"], e["b"]), 0.0001)))
                              * (1.0 - glatt(e, 0.05, 0.11, e["y"])) * 0.85,
                              v=veg.convert("F"), h=hang, r=l[0], g=l[1], b=l[2], y=Y)
    neu = []
    for k in range(3):
        zb, zg = ZIEL_BAUM[k], ZIEL_GRAS[k]
        neu.append(ImageMath.lambda_eval(
            lambda e: (e["min"](e["l"] * (1.0 - e["w"]) + e["y"] * (zg + (zb - zg) * e["t"] / 255.0) * e["w"], 1.0)) ** (1 / 2.2) * 255.0 + 0.5,
            l=l[k], w=w, y=Y, t=baum.convert("F")).convert("L"))
    return neu


REICHWEITE = 1.2                 # so weit (z13-Kacheln, ≈ 4 km) läuft der Ausgleich einer Blockkante aus
BLOECKE = None                   # Kanten der Befliegungsblöcke aus werkzeug/bloecke.py (für alle Gebiete gemeinsam)


def bloecke():
    global BLOECKE
    if BLOECKE is None:
        p = f"{lb.DATEN}/kacheln/bloecke.json"; BLOECKE = json.load(open(p)) if os.path.exists(p) else []
        for a in BLOECKE:
            for f in ("knoten", "kennlinien"):
                a[f] = {int(k): v for k, v in a[f].items()}
        if not BLOECKE:
            print("ACHTUNG: keine Blockkanten (werkzeug/bloecke.py)", flush=True)
    return BLOECKE


def kantenlage(a, u):
    """Lage der Kante (z13-Kacheln) quer zur Laufrichtung an der Laufkoordinate u; Knoten in den Kachelmitten"""
    k = a["knoten"]; n = min(max(k) - 1, max(min(k), math.floor(u - 0.5))); t = u - 0.5 - n
    return k[n] * (1 - t) + k[n + 1] * t


def treppe_lage(a, z, x, y):
    """Treppenkante (Grenze zweier Befliegungen, Blatt für Blatt versetzt): Abstand zum Linienzug a["treppe"] in z13-Kacheln und Seite (1 = östlich, bei richtung "w"
    südlich), beides 512² F. Der Linienzug läuft von Norden nach Süden, bei richtung "w" von Westen nach Osten; Punkte in z13-Kacheln"""
    teil = 2 ** (z - 13); px = 512 * teil; x0, y0 = x / teil, y / teil; P = a["treppe"]; ab = None
    X = _reihe([(k + 0.5) / px for k in range(512)]).resize((512, 512), Image.NEAREST); Y = _reihe([(k + 0.5) / px for k in range(512)]).transpose(Image.TRANSPOSE).resize((512, 512), Image.NEAREST)
    # genau vermessene Ränder haben über hundert Stücke: rechnen nur mit denen, die der Kachel am nächsten sein können
    S = [(max(min(ax, bx) - x0 - 1 / teil, x0 - max(ax, bx), 0.0), max(min(ay, by) - y0 - 1 / teil, y0 - max(ay, by), 0.0), ax, ay, bx, by) for (ax, ay), (bx, by) in zip(P, P[1:])]
    weit = min((u * u + v * v) ** 0.5 for u, v, *_ in S) + 2 ** 0.5 / teil + max(((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2) ** 0.5 for p, q in zip(P, P[1:]))
    for u, v, ax, ay, bx, by in S:
        if (u * u + v * v) ** 0.5 > weit:
            continue
        dx, dy = bx - ax, by - ay; q = dx * dx + dy * dy; ax -= x0; ay -= y0
        t = ImageMath.lambda_eval(lambda e: e["max"](e["min"](((e["x"] - ax) * dx + (e["y"] - ay) * dy) / q, 1.0), 0.0), x=X, y=Y)
        d = ImageMath.lambda_eval(lambda e: ((e["x"] - ax - e["t"] * dx) * (e["x"] - ax - e["t"] * dx) + (e["y"] - ay - e["t"] * dy) * (e["y"] - ay - e["t"] * dy)) ** 0.5, x=X, y=Y, t=t)
        ab = d if ab is None else ImageMath.lambda_eval(lambda e: e["min"](e["a"], e["d"]), a=ab, d=d)
    R = [(x0 - 9, P[0][1]), *P, (x0 + 9, P[-1][1]), (x0 + 9, y0 + 9), (x0 - 9, y0 + 9)] if a["richtung"] == "w" else [(P[0][0], y0 - 9), *P, (P[-1][0], y0 + 9), (x0 + 9, y0 + 9), (x0 + 9, y0 - 9)]
    m = Image.new("L", (2048, 2048))
    ImageDraw.Draw(m).polygon([((u - x0) * px * 4 - 0.5, (v - y0) * px * 4 - 0.5) for u, v in R], fill=255)
    return ab, ImageMath.lambda_eval(lambda e: e["m"] / 255.0, m=m.resize((512, 512), Image.BOX).convert("F"))


def bloecke_ausgleichen(bild, z, x, y, welche=None):
    """Farbstufen gerader Blockkanten ausgleichen: beide Seiten treffen sich an der Kante in der Mitte, mit dem Abstand läuft der Ausgleich aus.
    T-Stoß: die endende Kante wirkt nur bis zur durchlaufenden. Ecke: innen und außen je eine Kennlinie, die nähere der beiden Kanten zählt."""
    L = bloecke(); teil = 2 ** (z - 13); px = 512 * teil; g1 = (512, 512)
    zeile = lambda werte, w: (lambda b: b if w else b.transpose(Image.TRANSPOSE))(_reihe(werte)).resize(g1, Image.NEAREST)      # Werte entlang (w: x läuft)
    rech = lambda f, **k: ImageMath.lambda_eval(f, **k)
    stufe = lambda e, v: e["max"](e["min"](v * px + 0.5, 1.0), 0.0)
    for i in range(len(L)) if welche is None else welche:
        a = L[i]; w = a["richtung"] == "w"; u0, v0 = (x / teil, y / teil) if w else (y / teil, x / teil); u1 = u0 + 1 / teil
        if not a["kennlinien"] or u1 < a["von"] - REICHWEITE or u0 > a["bis"] + REICHWEITE:
            continue
        T = a.get("treppe"); lagen = [p[1 if w else 0] for p in T] if T else [kantenlage(a, u0)]
        if not (min(lagen) < v0 + 1 / teil + REICHWEITE and max(lagen) > v0 - REICHWEITE):
            continue
        U = [u0 + (j + 0.5) / px for j in range(512)]; quer = zeile([(j + 0.5) / px for j in range(512)], not w)
        d, seite = treppe_lage(a, z, x, y) if T else (rech(lambda e: e["q"] - e["l"], q=quer, l=zeile([kantenlage(a, u) - v0 for u in U], w)), None)
        ueber = [max(0.0, a["von"] - u, u - a["bis"]) * (8.0 if (a["von_an"] if u < a["von"] else a["bis_an"]) is None else 1.0) for u in U]      # loses Ende: rasch auslaufen
        ab = rech(lambda e: (e["d"] * e["d"] + e["o"] * e["o"]) ** 0.5, d=d, o=zeile(ueber, w))
        plus = seite or rech(lambda e: stufe(e, e["d"]), d=d); kraft = rech(lambda e: e["max"](1.0 - e["a"] / REICHWEITE, 0.0), a=ab); kraft = rech(lambda e: e["k"] * e["k"] * (3.0 - 2.0 * e["k"]), k=kraft)
        mitte = (a["von"] + a["bis"]) / 2
        for ende, sinn in (("von", -1), ("bis", 1)):
            j = a[ende + "_an"]
            if j is None or abs((u0 + u1) / 2 - a[ende]) > REICHWEITE + 1.5:
                continue
            b = L[j]; eb = rech(lambda e: e["u"] - e["l"], u=zeile([(k + 0.5) / px for k in range(512)], w), l=zeile([kantenlage(b, v0 + (k + 0.5) / px) - u0 for k in range(512)], not w))
            innen = rech(lambda e: stufe(e, e["b"] * -sinn), b=eb)
            if not a[ende + "_ecke"]:
                kraft = rech(lambda e: e["k"] * e["i"], k=kraft, i=innen); continue
            nach = 1 if abs(b["von"] - kantenlage(a, a[ende])) < abs(b["bis"] - kantenlage(a, a[ende])) else -1      # wohin die andere Kante läuft
            I = rech(lambda e: stufe(e, e["d"] * nach) * e["i"], d=d, i=innen); neu = I if nach > 0 else rech(lambda e: 1.0 - e["i"], i=I)
            halb = zeile([1.0 if (u < mitte) == (sinn < 0) else 0.0 for u in U], w); plus = rech(lambda e: e["n"] * e["h"] + e["p"] * (1.0 - e["h"]), n=neu, p=plus, h=halb)
            V = [v0 + (k + 0.5) / px for k in range(512)]; ob = zeile([max(0.0, b["von"] - v, v - b["bis"]) for v in V], not w)
            kraft = rech(lambda e: e["k"] * (1.0 - e["h"] + e["h"] * (e["b"] * e["b"] + e["o"] * e["o"] + 1e-9) / (e["b"] * e["b"] + e["o"] * e["o"] + e["a"] * e["a"] + 1e-9)), k=kraft, h=halb, b=eb, o=ob, a=ab)
        if kraft.getextrema()[1] < 0.004:
            continue
        k = a["kennlinien"]; n0 = min(max(k), max(min(k), math.floor((u0 + u1) / 2 - 0.5))); nah = lambda n: k[min(k, key=lambda m: abs(m - n))]; A, B = nah(n0), nah(n0 + 1)
        anteil = zeile([min(1.0, max(0.0, u - 0.5 - n0)) for u in U], w); aus = []
        if teil == 1:                            # die Kachelmitte ist selbst ein Knoten: links davon gilt der vorige
            n0 = math.floor(u0); C = nah(n0 - 1); A, B = nah(n0), nah(n0 + 1); anteil = zeile([u - 0.5 - n0 for u in U], w)
        for c, q in enumerate(bild.split()):
            lut = lambda s, S: q.point([min(255, max(0, round(128 + 2.5 * S[c][s][v]))) for v in range(256)]).convert("F")
            misch = lambda s: rech(lambda e: e["a"] + (e["b"] - e["a"]) * e["max"](e["t"], 0.0) + ((e["c"] - e["a"]) * e["max"](0.0 - e["t"], 0.0) if teil == 1 else 0.0), a=lut(s, A), b=lut(s, B), c=lut(s, C) if teil == 1 else q.convert("F"), t=anteil)
            aus.append(rech(lambda e: e["v"] + ((e["m"] * (1.0 - e["p"]) + e["n"] * e["p"]) - 128.0) / 2.5 * e["k"] + 0.5, v=q.convert("F"), m=misch(0), n=misch(1), p=plus, k=kraft).convert("L"))
        bild = Image.merge("RGB", aus)
    return bild


def _reihe(werte):
    b = Image.new("F", (512, 1)); b.putdata(werte); return b


def lies(p, versuche=6):
    """Bild ganz lesen; die Rohbilder liegen über das Netz eingebunden, ein kurzer Aussetzer soll keinen Lauf von zwei Stunden abbrechen (30.12.2026)"""
    for i in range(versuche):
        try:
            with Image.open(p) as b:
                return b.convert("RGB")
        except FileNotFoundError:
            raise
        except OSError as f:
            if i == versuche - 1:
                raise
            print(f"  nochmal: {p[-28:]} ({f.__class__.__name__})", flush=True); time.sleep(2 ** i)


def ganz(p, seit):
    """Kachel schon fertig? Nach dem Zeitpunkt geschrieben und mit Endmarke (ein Abbruch kann halbe Dateien hinterlassen)"""
    try:
        if os.path.getmtime(p) < seit or os.path.getsize(p) < 200:
            return False
        with open(p, "rb") as d:
            d.seek(-2, 2); return d.read() == b"\xff\xd9"
    except OSError:
        return False


DUNSTFELD = None


def entdunsten(bild, z, x, y):
    """Örtlichen Dunst einer Bildquelle abziehen (dunstfeld.py): linear je Kanal, zwischen den Kachelmitten weich, nur innerhalb der Grenze der Quelle; sonst unverändert"""
    global DUNSTFELD
    if DUNSTFELD is None:
        p = f"{lb.DATEN}/kacheln/dunstfeld.json"; DUNSTFELD = json.load(open(p)) if os.path.exists(p) else {}
    teil = 2 ** (z - 13)
    for q, F in DUNSTFELD.items():
        if f"{x // teil}/{y // teil}" not in F:
            continue
        m = lb.grenzmaske(q, z, x, y)
        if m.getextrema()[1] == 0:
            continue

        def wert(u, v, c):                       # Feld an der Stelle u, v (z13-Kacheln)
            u -= 0.5; v -= 0.5; i, j = math.floor(u), math.floor(v); a, b = u - i, v - j; g = [(F.get(f"{i + k}/{j + l}"), (a if k else 1 - a) * (b if l else 1 - b)) for k in (0, 1) for l in (0, 1)]
            n = sum(w for f, w in g if f); return sum(f[c] * w for f, w in g if f) / n if n else 0.0
        neu = []
        for c, k in enumerate(bild.split()):
            d = [wert((x + i / 2) / teil, (y + j / 2) / teil, c) for j in range(3) for i in range(3)]; lo, hi = min(d), max(d)
            tab = lambda t: [round(srgb((lin(float(v)) - t) / (1.0 - t))) for v in range(256)]
            if hi - lo < 1e-5:
                neu.append(k.point(tab(lo))); continue
            w = Image.new("L", (3, 3)); w.putdata([round(255 * (t - lo) / (hi - lo)) for t in d])
            neu.append(Image.composite(k.point(tab(hi)), k.point(tab(lo)), w.transform((512, 512), Image.EXTENT, (0.5, 0.5, 2.5, 2.5), Image.BILINEAR)))
        neu = Image.merge("RGB", neu); bild = neu if m.getextrema()[0] == 255 else Image.composite(neu, bild, m)
    return bild


def rohbild(z, x, y):
    """Orthofoto der Kachel; wo schnee.py Altschnee entfernt hat, dessen Fassung. Örtlicher Dunst ist abgezogen, Stufen zwischen Befliegungsblöcken sind ausgeglichen"""
    p = f"{K}/bild-schneefrei/{z}/{x}/{y}.jpg"
    return bloecke_ausgleichen(entdunsten(lies(p if os.path.exists(p) else f"{K}/bild-roh/{z}/{x}/{y}.jpg"), z, x, y), z, x, y)


def kacheln(z):
    """alle Kacheln der Stufe z ohne Doppelte (mehrere Rechtecke einer Region)"""
    return sorted({(x, y) for s in lb.stufen if s["z"] == z for x in range(s["x"][0], s["x"][1] + 1) for y in range(s["y"][0], s["y"][1] + 1)},
                  key=lambda k: (k[1], k[0]))


ENTBLAUEN = 0.8   # Anteil des Blauüberschusses im Schatten, der wegkommt
# Falle (27.12.2026): Pillow schneidet beim Umwandeln F → L ab statt zu runden (99,7 → 99). Jeder Umweg über Gleitkomma dunkelte so
# 109 von 256 Stufen um 1 ab (drei Umwege → im Mittel ≈ 1,3 Stufen dunkler). Deshalb überall „+ 0.5“ vor convert("L").


def schatten_entblauen(aus, wasser):
    """aus: drei L-Bilder (sRGB); wasser: L-Maske 0–255. Blaustichige Bildpunkte (außer Wasser) Richtung Grau gleicher Helligkeit."""
    l = [ImageMath.lambda_eval(lambda e: (e["a"] / 255.0) ** 2.2, a=c.convert("F")) for c in aus]
    Y = ImageMath.lambda_eval(lambda e: e["r"] * 0.2126 + e["g"] * 0.7152 + e["b"] * 0.0722, r=l[0], g=l[1], b=l[2])
    w = ImageMath.lambda_eval(lambda e: glatt(e, 0.10, 0.45, (e["b"] - e["max"](e["r"], e["g"])) / e["max"](e["y"], 0.004))
                              * ENTBLAUEN * (1.0 - e["m"] / 255.0), r=l[0], g=l[1], b=l[2], y=Y, m=wasser.convert("F"))
    return [ImageMath.lambda_eval(lambda e: (e["min"](e["c"] * (1.0 - e["w"]) + e["y"] * e["w"], 1.0)) ** (1 / 2.2) * 255.0 + 0.5,
                                  c=l[k], w=w, y=Y).convert("L") for k in range(3)]


def wasser_osm(z, x, y, ersatz):
    """L-Maske echter Seen und Flüsse (wasser.py, OSM). Die Bedeckungskarte hält dunkle Schattenwände für Wasser (Civetta), sie ist nur
    der Ersatz, solange wasser.py noch nicht gelaufen ist."""
    if not os.path.exists(f"{K}/wasser/index.json"):
        return ersatz
    p = f"{K}/wasser/{z}/{x}/{y}.png"
    return Image.open(p).convert("RGB").split()[0].resize((512, 512), Image.BILINEAR) if os.path.exists(p) else Image.new("L", (512, 512), 0)


def seebild(k13, x0, y0, W, H, s2):
    """(Farbe, Gewicht) offenen Wassers im Raster des Gesamtbilds (G Bildpunkte je z13-Kachel): ein Ton je See aus kacheln/seen.json, Helligkeit weich nach Sentinel-2"""
    p = f"{lb.DATEN}/kacheln/seen.json"
    if not os.path.exists(p):
        print("ACHTUNG: keine Seefarben (werkzeug/seefarbe.py), Seen bleiben, wie das Orthofoto sie zeigt", flush=True); return None
    s = importlib.util.spec_from_file_location("seefarbe", os.path.join(os.path.dirname(os.path.abspath(__file__)), "seefarbe.py")); sf = importlib.util.module_from_spec(s); s.loader.exec_module(sf)
    d = json.load(open(p)); m = Image.new("L", (W, H))
    for x, y in k13:
        w = sf.stehend(K, x, y)
        if w:
            m.paste(w, ((x - x0) * G, (y - y0) * G))
    gross = Image.new("L", (W + 2, H + 2)); gross.paste(m.resize(gross.size), (0, 0)); gross.paste(m, (1, 1)); b = sf.innen(gross).crop((1, 1, W + 1, H + 1)).tobytes()
    punkte = {(i % W, i // W) for i, v in enumerate(b) if v}; ps = s2.load(); farbe, da, rel, zahl = Image.new("RGB", (W, H)), Image.new("L", (W, H)), Image.new("L", (W, H), 100), 0
    pf, pd, pr = farbe.load(), da.load(), rel.load(); lin = [((v + 1) / 255.0) ** 2.2 for v in range(256)]
    for see in sf.seen(punkte):
        menge = set(see); f = None
        for kx, ky in {(px // G + x0, py // G + y0) for px, py in see}:
            f = f or next((d["seen"][nr] for px, py, nr in d["proben"].get(f"{kx}/{ky}", ()) if ((kx - x0) * G + px, (ky - y0) * G + py) in menge), None)
        if f is None:
            continue
        zahl += 1; ton = tuple(f["farbe"]); ring = see
        for a in see:
            q = ps[a]; pf[a] = ton; pd[a] = 255; pr[a] = round(100.0 * min(2.0, max(0.6, (lin[q[0]] * 0.2126 + lin[q[1]] * 0.7152 + lin[q[2]] * 0.0722) / f["hell"])) ** 0.7)
        for _ in range(4):                       # Farbe über das Ufer hinaus verlängern, damit beim Vergrößern nichts vom Land hereinläuft
            neu = {n for x, y in ring for n in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)) if 0 <= n[0] < W and 0 <= n[1] < H and not pd[n]}
            for n in neu:
                pf[n] = ton; pd[n] = 255
            ring = neu
    print(f"{zahl} Seen mit eigener Farbe", flush=True)
    rel = rel.filter(ImageFilter.GaussianBlur(3)).convert("F")          # ≈ 150 m; an Land steht 1, zum Ufer hin läuft es darauf zu
    farbe = [ImageMath.lambda_eval(lambda e: e["min"](e["c"] * (e["r"] / 100.0) ** (1 / 2.2), 255.0), c=c.convert("F"), r=rel) for c in farbe.split()]
    return farbe, da.filter(ImageFilter.MinFilter(3))


def stehend(r, b):
    """L-Maske stehenden Wassers aus R (Anteil) und B (fließend); an Flussrändern bleibt aus der Kantenglättung bis 63 übrig, das zählt nicht"""
    return ImageChops.multiply(r, ImageChops.invert(b)).point([max(0, round((v - 72) * 255 / 183)) for v in range(256)])


def ohne_violett(aus, steht):
    """Dunkles Moorwasser (Abtsdorfer See, Torfstiche) ist in den bayerischen Orthofotos violett. Wasser schluckt Rot am stärksten: Wo Rot und Blau über Grün liegen, dunkles Blaugrün gleicher Helligkeit"""
    r, g, b = aus; viel = ImageChops.multiply(steht, ImageChops.subtract(ImageChops.darker(r, b), g).point([min(255, v * 42) for v in range(256)]))
    if viel.getextrema()[1] < 40:
        return aus
    m = ImageMath.lambda_eval(lambda e: (e["r"] + e["g"] + e["b"]) / 3.0, r=r.convert("F"), g=g.convert("F"), b=b.convert("F"))
    return [Image.composite(ImageMath.lambda_eval(lambda e: e["min"](e["m"] * k + 0.5, 255.0), m=m).convert("L"), c, viel) for c, k in zip(aus, (0.82, 1.02, 1.16))]


def see_malen(aus, vor, see, z, x, y, fx, fy, w):
    """aus: drei L-Bilder nach allen Regeln; vor: dieselben vor den Regeln gegen Schatten und Blaustich. Stehendes Wasser: am Ufer vor, ab 30 m Abstand die Seefarbe"""
    p = f"{K}/wasser/{z}/{x}/{y}.png"
    if not os.path.exists(p):
        return aus
    r, g, b = Image.open(p).convert("RGB").resize((512, 512), Image.BILINEAR).split(); steht = stehend(r, b)
    if not steht.getbbox():
        return aus
    aus = [Image.composite(v, a, steht) for v, a in zip(vor, aus)]
    if see:
        kasten = (fx, fy, fx + w, fy + w); da = see[1].transform((512, 512), Image.EXTENT, kasten, Image.BILINEAR)
        if da.getextrema()[1]:
            offen = ImageChops.multiply(ImageChops.multiply(steht, da), g.point([round(255 * min(1.0, max(0.0, (v / 255.0 - 0.15) / 0.85)) ** 0.8) for v in range(256)]))
            aus = [Image.composite(ImageMath.lambda_eval(lambda e: e["s"] + 0.5, s=s.transform((512, 512), Image.EXTENT, kasten, Image.BILINEAR)).convert("L"), a, offen) for s, a in zip(see[0], aus)]
    return ohne_violett(aus, steht)


def hat_see(z, x, y):
    p = f"{K}/wasser/{z}/{x}/{y}.png"
    if not os.path.exists(p):
        return False
    r, _, b = Image.open(p).convert("RGB").split(); return sum(stehend(r, b).histogram()[128:]) >= 8


_schatten = {}


def schattenfeld(x, y):
    """Anhebung und Sonnenhelligkeit der z13-Kachel aus schatten.py, sonst None"""
    if (x, y) not in _schatten:
        if len(_schatten) > 40:
            _schatten.clear()
        try:                                         # fertige Gebiete haben ihr Schattenfeld ausgelagert (Verknüpfung auf rohdaten/): „lies“ wiederholt bei Aussetzern
            _schatten[x, y] = lies(f"{K}/schatten/13/{x}/{y}.png")
        except FileNotFoundError:
            _schatten[x, y] = None
    return _schatten[x, y]


VERSTAERKT = 2.1                 # Blendenstufen, die reines Verstärken leisten darf; mehr bläst nur Rauschen und JPEG-Blöcke auf
FELS_SONNE = (1.03, 1.0, 0.87)   # Farbton (linear, Verhältnis zu Grün) besonnter Kalkflächen


ZEICHNUNG, ZEICHNUNG_VON, ZEICHNUNG_BIS = 4.4, 0.45, 1.9      # Steilheit und Grenzen der Feinzeichnung im Schattenkern (weicher Verlauf, Mitte 1; dort ≈ 1,5-facher Exponent, 2,2 wäre voller Kontrast)
ohne_zeichnung = "--ohne-zeichnung" in sys.argv


def schatten_anders(alt, z, x, y):
    """Hat sich das Schattenfeld in dieser Kachel gegen den Ordner alt sichtbar geändert? (Anhebung um mehr als 0,13 Blendenstufen, oder Fels gegen Bewuchs im Schatten, auf über 0,3 % der Fläche)"""
    teil = 2 ** (z - 13); k = (x // teil, y // teil)
    if k not in _anders:
        q = [f"{K}/{o}/13/{k[0]}/{k[1]}.png" for o in (alt, "schatten")]; a, b = (Image.open(p).convert("RGB") if os.path.exists(p) else Image.new("RGB", (512, 512)) for p in q)
        r, _, c = ImageChops.difference(a, b).split(); tief = ImageChops.lighter(a.getchannel(0), b.getchannel(0)).point(lambda v: 255 if v > 20 else 0)
        _anders[k] = ImageChops.lighter(r.point(lambda v: 255 if v > 8 else 0), ImageChops.darker(tief, c.point(lambda v: 255 if v > 60 else 0)))
    w = 512 // teil; i, j = x % teil * w, y % teil * w; return _anders[k].crop((i, j, i + w, j + w)).histogram()[255] > 0.003 * w * w


_anders = {}


def kernmittel(ortho, heb):
    """Mittlere Helligkeit des unbehandelten Orthofotos im Schatten (sRGB × 4, nur Schattenpunkte zählen, ≈ 60 m) über die ganze Region, damit es an
    Kachelrändern keine Nähte gibt"""
    v = ImageMath.lambda_eval(lambda e: e["min"]((e["r"] * 0.2126 + e["g"] * 0.7152 + e["b"] * 0.0722) * 4.0, 255.0) + 0.5, r=ortho.getchannel(0).convert("F"), g=ortho.getchannel(1).convert("F"), b=ortho.getchannel(2).convert("F")).convert("L")
    w = heb.point([round(255 * min(1.0, max(0.0, (q / 60.0 - 1.2) / 1.0))) for q in range(256)]); m = None
    for _ in range(3):                               # besonnte Sprenkel (deutlich über dem Mittel) zählen im nächsten Durchgang nicht mehr, sonst gerät der Kern zu dunkel
        g = w if m is None else ImageMath.lambda_eval(lambda e: e["w"] * (1.0 - glatt(e, 1.15, 1.5, e["v"] / (e["m"] + 4.0))) + 0.5, w=w.convert("F"), v=v.convert("F"), m=m).convert("L")
        p = Image.merge("RGB", (ImageChops.multiply(v, g), g, g)); a, b = p.filter(ImageFilter.GaussianBlur(1.2)), p.filter(ImageFilter.GaussianBlur(5))
        m = ImageMath.lambda_eval(lambda e: (e["a"] + 0.04 * e["b"]) / (e["c"] + 0.04 * e["d"] + 0.02) * 255.0, a=a.getchannel(0).convert("F"), b=b.getchannel(0).convert("F"), c=a.getchannel(1).convert("F"), d=b.getchannel(1).convert("F"))
    return m


def feinzeichnung(roh, mittel, teil):
    """Helligkeit der Bildpunkte gegen das Mittel des Schattens ringsum: Rinnen, Bänder und Schuttstreifen, die auch im schwärzesten Schatten noch im Bild
    stecken (S-charl: 14–40 von 255). Leicht geglättet gegen Rauschen und JPEG-Blöcke; roh: unbehandeltes RGB-Bild"""
    v = ImageMath.lambda_eval(lambda e: e["min"]((e["r"] * 0.2126 + e["g"] * 0.7152 + e["b"] * 0.0722) * 4.0, 255.0) + 0.5, r=roh.getchannel(0).convert("F"), g=roh.getchannel(1).convert("F"), b=roh.getchannel(2).convert("F")).convert("L")
    v = v.filter(ImageFilter.GaussianBlur(0.28 * teil))
    q = ImageMath.lambda_eval(lambda e: ((e["v"] + 10.0) / (e["m"] + 10.0)) ** ZEICHNUNG, v=v.convert("F"), m=mittel); c = (ZEICHNUNG_BIS - 1.0) / (1.0 - ZEICHNUNG_VON)
    return ImageMath.lambda_eval(lambda e: (e["q"] / (e["q"] + c)) * (ZEICHNUNG_BIS - ZEICHNUNG_VON) + ZEICHNUNG_VON, q=q)


def hat_kern(z, x, y):
    """Reicht der Schatten so tief, dass eine Grundhelligkeit dazukommt? (≥ 0,05 % der Fläche)"""
    teil = 2 ** (z - 13); s = schattenfeld(x // teil, y // teil); w = 512 // teil
    return s is not None and sum(s.getchannel(0).crop((x % teil * w, y % teil * w, (x % teil + 1) * w, (y % teil + 1) * w)).histogram()[round(VERSTAERKT * 60) + 6:]) > w * w * 0.0005


def gehoben(Y, a, soll, baum, zeichnung, teil, koernung=True):
    """Helligkeit nach dem Anheben (linear)"""
    KORN, GRUND = (0.5, 0.83) if zeichnung else (1.0, 0.75)      # mit Zeichnung etwas mehr, dann bleibt die mittlere Helligkeit gleich (gemessen an sechs Wänden)
    # Grundhelligkeit im Schattenkern mit etwas Korn, damit dunkler Wald nicht als glatte Fläche dasteht (Baumkronen ≈ 7 m)
    korn = Image.new("F", (512, 512), 0.0) if not koernung else ImageMath.lambda_eval(lambda e: (e["n"] - 128.0) / 128.0, n=Image.effect_noise((512, 512), 34 * teil ** 0.8).filter(ImageFilter.GaussianBlur((teil - 1) * 0.55)).convert("F"))
    Y2 = ImageMath.lambda_eval(lambda e: e["y"] * 2.0 ** e["min"](e["a"], VERSTAERKT) + e["s"] * (GRUND * e["d"] + e["k"] * (0.12 + 0.38 * e["m"] / 255.0) * KORN) * (1.0 - 2.0 ** (0.0 - e["max"](e["a"] - VERSTAERKT, 0.0))),
                               y=Y, a=a, s=soll, k=korn, m=baum.convert("F"), d=zeichnung or Image.new("F", (512, 512), 1.0))
    # Über 0,92 des Sonnenwerts läuft es weich auf höchstens 1,32 zu (das 1,4-Fache landet bei 1,14): Halbschatten an der Kante leuchtete sonst als heller Saum
    return ImageMath.lambda_eval(lambda e: e["max"](e["y"], e["min"](e["v"], 0.92 * e["s"]) + 0.4 * e["s"] * (1.0 - 1.0 / (1.0 + e["max"](e["v"] - 0.92 * e["s"], 0.0) / (0.4 * e["s"])))),
                               y=Y, v=Y2, s=ImageMath.lambda_eval(lambda e: e["max"](e["s"], 0.0005), s=soll))


def schattenlage(aus, z, x, y, helligkeit):
    """Anhebung a (Stufen), Helligkeit Y und Sollwert (linear) der Kachel; None: kein Schatten"""
    teil = 2 ** (z - 13); s = schattenfeld(x // teil, y // teil)
    if s is None:
        return None
    w = 512 / teil; i, j = (x % teil) * w, (y % teil) * w
    s = s.transform((512, 512), Image.EXTENT, (i, j, i + w, j + w), Image.BILINEAR)
    if s.getchannel(0).getextrema()[1] < 3:
        return None
    r, g, b = [ImageMath.lambda_eval(lambda e: (e["a"] / 255.0) ** 2.2, a=c.convert("F")) for c in aus]
    Y = ImageMath.lambda_eval(lambda e: e["max"](e["r"] * 0.2126 + e["g"] * 0.7152 + e["b"] * 0.0722, 0.0003), r=r, g=g, b=b)
    a = ImageMath.lambda_eval(lambda e: e["a"] / 60.0, a=s.getchannel(0).convert("F")); soll = ImageMath.lambda_eval(lambda e: (e["s"] / 255.0 * e["h"]) ** 2.2, s=s.getchannel(1).convert("F"), h=helligkeit)
    # Bildpunkte, die näher am Sonnenwert liegen als am Schatten ringsum, sind schon besonnt: nicht heben, sonst leuchten Säume an der Schattenkante
    a = ImageMath.lambda_eval(lambda e: e["a"] * (1.0 - glatt(e, 1.0, 1.5, e["y"] / e["s"] * 2.0 ** (e["a"] * 0.5))), a=a, y=Y, s=ImageMath.lambda_eval(lambda e: e["max"](e["s"], 0.002), s=soll))
    return teil, s, r, g, b, Y, a, soll


def kernfaktor(aus, z, x, y, helligkeit, baum, zeichnung, wasser):
    """Für --nur-kern: Faktor (sRGB) von „ohne“ zu „mit Zeichnung“, ohne Korn (das steckt schon im fertigen Bild)"""
    v = schattenlage(aus, z, x, y, helligkeit)
    if v is None:
        return Image.new("F", (512, 512), 1.0)
    teil, _, _, _, _, Y, a, soll = v; alt, neu = (gehoben(Y, a, soll, baum, q, teil, False) for q in (None, zeichnung))
    return ImageMath.lambda_eval(lambda e: 1.0 + (((e["n"] + 0.0005) / (e["a"] + 0.0005)) ** (1 / 2.2) - 1.0) * (1.0 - e["w"] / 255.0), n=neu, a=alt, w=wasser.convert("F"))


def schatten_heben(aus, z, x, y, helligkeit, bewachsen, baum, zeichnung=None):
    """aus: drei L-Bilder (sRGB); helligkeit: F, Helligkeitsfeld dieser Kachel (der Sollwert aus schatten.py kennt es nicht); bewachsen: F 0–1; baum: L-Maske.
    Bis VERSTAERKT wird verstärkt; im Schattenkern (bis 4 Stufen unter Soll) kommt der Rest als Grundhelligkeit dazu, darauf die Zeichnung des
    Orthofotos (feinzeichnung(), 30.12.2026) – vorher standen dort glatte graue Flächen.
    Im tiefen Schatten hat das Bild keinen verlässlichen Farbton: Kahles bekommt den warmen Ton besonnten Kalks, Bewachsenes den besonnter Wiesen (nach
    Höhe) und Wälder nebenan (gemessen am Pelmo: Wiese Rot/Grün 0,89, Blau/Grün 0,51; Wald 0,69–0,82, 0,68–0,80)."""
    v = schattenlage(aus, z, x, y, helligkeit)
    if v is None:
        return aus
    teil, s, r, g, b, Y, a, soll = v
    bewachsen = ImageMath.lambda_eval(lambda e: e["v"] * (1.0 - e["k"] / 255.0), v=bewachsen, k=s.getchannel(2).convert("F"))
    Y2 = gehoben(Y, a, soll, baum, zeichnung, teil)
    w = ImageMath.lambda_eval(lambda e: e["min"](e["a"] / 0.7, 1.0) * 0.93, a=a); m = baum.convert("F"); mix = lambda fels, wiese, wald: ImageMath.lambda_eval(
        lambda e: fels + ((e["g"] * (1.0 - e["m"] / 255.0) + wald * e["m"] / 255.0) - fels) * e["v"], g=wiese, m=m, v=bewachsen)
    rot, blau = mix(FELS_SONNE[0], ImageMath.lambda_eval(lambda e: e["z"] + 0.06, z=sommerziel(z, x, y)), 0.74), mix(FELS_SONNE[2], Image.new("F", (512, 512), 0.55), 0.68)
    n = ImageMath.lambda_eval(lambda e: e["r"] * 0.2126 + 0.7152 + e["b"] * 0.0722, r=rot, b=blau)
    return [ImageMath.lambda_eval(lambda e: e["min"]((e["c"] / e["y"] * (1.0 - e["w"]) + e["t"] / e["q"] * e["w"]) * e["n"], 1.0) ** (1 / 2.2) * 255.0 + 0.5, c=c, y=Y, n=Y2, w=w, t=ton, q=n).convert("L")
            for c, ton in ((r, rot), (g, Image.new("F", (512, 512), 1.0)), (b, blau))]


def kuehl_ausgleichen(aus, veg, baum, offen, hang, bett=None, flach=None):
    """Türkisgraue Bildpunkte (wenig Rot, Blau ≈ Grün: Schatten bei tiefer Sonne, Dunst; AGEA 2024 bei Belluno, Auwald am Tagliamento).
    Vegetation bekommt den Farbton sonniger Vegetation, Orte und Felder werden neutral. Fels bleibt (Rot ≈ Grün). Kiesbetten im Schatten
    (bett: L-Maske Wasser/Kies; mittlere Helligkeit) werden ebenfalls neutral, sonnige türkise Flüsse und dunkle Seen bleiben.
    flach (F, 0 am Hang): Am Hang ist nichts türkis – AGEA 2024 zeigt Fels im Schatten so (Civetta, Tofana)"""
    r, g, b = [ImageMath.lambda_eval(lambda e: (e["a"] / 255.0) ** 2.2, a=c.convert("F")) for c in aus]
    Y = ImageMath.lambda_eval(lambda e: e["r"] * 0.2126 + e["g"] * 0.7152 + e["b"] * 0.0722, r=r, g=g, b=b)
    kuehl = ImageMath.lambda_eval(lambda e: (1.0 - glatt(e, 0.78, 0.92, e["r"] / e["max"](e["g"], 0.002))) * glatt(e, 0.78, 0.98, e["b"] / e["max"](e["g"], 0.002)), r=r, g=g, b=b)
    wv = ImageMath.lambda_eval(lambda e: e["k"] * e["v"] / 255.0 * e["h"] * (1.0 - glatt(e, 0.14, 0.26, e["y"])) * 0.8, k=kuehl, v=veg.convert("F"), h=hang, y=Y)
    wo = ImageMath.lambda_eval(lambda e: e["k"] * e["o"] / 255.0 * (1.0 - e["w"]) * 0.75, k=kuehl, o=offen.convert("F"), w=wv)
    if bett is not None:
        wo = ImageMath.lambda_eval(lambda e: e["max"](e["o"], glatt(e, 0.55, 0.85, e["b"] / e["max"](e["g"], 0.002)) * (1.0 - glatt(e, 0.75, 0.95, e["r"] / e["max"](e["g"], 0.002)))
                                                      * e["m"] / 255.0 * glatt(e, 0.03, 0.055, e["y"]) * (1.0 - glatt(e, 0.13, 0.22, e["y"])) * 0.85 * (1.0 - e["v"])),
                                   o=wo, v=wv, m=bett.convert("F"), r=r, g=g, b=b, y=Y)
    if flach is not None:
        wo = ImageMath.lambda_eval(lambda e: e["max"](e["o"], glatt(e, 0.60, 0.90, e["b"] / e["max"](e["g"], 0.002)) * (1.0 - glatt(e, 0.84, 0.98, e["r"] / e["max"](e["g"], 0.002)))
                                                      * (1.0 - e["f"]) * 0.9 * (1.0 - e["v"])), o=wo, v=wv, f=flach, r=r, g=g, b=b)
    neu = []
    for c, k, grau in ((r, 0, 0.97), (g, 1, 1.01), (b, 2, 0.98)):
        neu.append(ImageMath.lambda_eval(lambda e: e["min"](e["c"] * (1.0 - e["v"] - e["o"]) + e["y"] * (e["v"] * (ZIEL_GRAS[k] + (ZIEL_BAUM[k] - ZIEL_GRAS[k]) * e["t"] / 255.0) + e["o"] * grau), 1.0) ** (1 / 2.2) * 255.0 + 0.5,
                                         c=c, v=wv, o=wo, y=Y, t=baum.convert("F")).convert("L"))
    return neu


FELS_GRAU = (1.0, 1.0, 0.90)      # Farbton von Kalk- und Dolomitfels in den feinen Orthofotos (gemessen: Rot/Grün 0,92–1,03, Blau/Grün 0,78–0,96)


def fels_neutral(aus, hoch):
    """Fernsicht (Sentinel-2): Fels und Schutt über der Waldgrenze sind dort rötlich braun (Rot/Grün 1,03–1,06, Blau/Grün 0,75); mit dem blauen Dunst
    des Spiels wirkten ferne Berge lila. Rötliche, farbarme Bildpunkte rücken zu vier Fünfteln auf den Farbton FELS_GRAU, Helligkeit unverändert."""
    r, g, b = [ImageMath.lambda_eval(lambda e: (e["a"] / 255.0) ** 2.2, a=c.convert("F")) for c in aus]
    Y = ImageMath.lambda_eval(lambda e: e["r"] * 0.2126 + e["g"] * 0.7152 + e["b"] * 0.0722, r=r, g=g, b=b)
    w = ImageMath.lambda_eval(lambda e: glatt(e, 0.88, 1.0, e["r"] / e["max"](e["g"], 0.002)) * (1.0 - glatt(e, 2.0, 2.8, e["r"] / e["max"](e["g"], 0.002)))      # im Schatten bis 1,9
                              * glatt(e, 0.45, 0.65, e["b"] / e["max"](e["g"], 0.002)) * e["h"] / 255.0 * 0.9, r=r, g=g, b=b, h=hoch.convert("F"))
    n = FELS_GRAU[0] * 0.2126 + FELS_GRAU[1] * 0.7152 + FELS_GRAU[2] * 0.0722
    return [ImageMath.lambda_eval(lambda e: e["min"](e["c"] * (1.0 - e["w"]) + e["y"] * e["w"] * (FELS_GRAU[k] / n), 1.0) ** (1 / 2.2) * 255.0 + 0.5, c=c, w=w, y=Y).convert("L") for k, c in enumerate((r, g, b))]


def grobe_stufen(dunst_s, lut, t0):
    """z11/z12: Sentinel-2 wie in luftbild.py, hier zusätzlich ohne Dunst"""
    n = 0
    for z in (11, 12):
        for x, y in kacheln(z):
            b = lb.mosaik("s2", z, x, y)
            if lut:
                b = b.point(lut)
            # Sommergrün auch in der Fernsicht, sonst springt die Alm beim Näherkommen von braun auf grün. Die Bedeckungskarte reicht nur über
            # die feinen Rechtecke; hier zählt deshalb überall die Höhe (ab ≈ 1500 m wächst in den Alpen kein Acker mehr)
            hoch = hoehenbild(z, x, y, lambda m: 230.0 * min(1.0, max(0.0, (m - 1300.0) / 400.0)) + 0.5).convert("L")
            b = Image.merge("RGB", fels_neutral(sommergruen(gruen_entblauen(b.point(dunst_s).split(), None), hoch, sommerziel(z, x, y)), hoch))
            os.makedirs(f"{K}/bild/{z}/{x}", exist_ok=True)
            b.save(f"{K}/bild/{z}/{x}/{y}.jpg", "JPEG", quality=84, optimize=True)
            n += 1
        print(f"  z{z} fertig, {n} Kacheln  ({time.time() - t0:.0f} s)", flush=True)
    return n


def main():
    t0 = time.time()
    if "--nur-grob" in sys.argv:                     # nur die Fernsicht z11/z12 neu, mit dem Dunstsockel des letzten vollen Laufs
        d = json.load(open(f"{lb.DATEN}/kacheln/{lb.gebiet.get('farbBezug') or GEBIET}/dunst.json"))
        grobe_stufen(d["sentinel2"], json.load(open(f"{K}/farbangleich.json")).get("sentinel2"), t0)
        return
    # Gesamtbild über die Hülle der z13-Rechtecke (Lücken der Hülle bleiben schwarz, dort gibt es keine Kacheln)
    k13 = kacheln(13)
    x0, x1, y0, y1 = min(k[0] for k in k13), max(k[0] for k in k13), min(k[1] for k in k13), max(k[1] for k in k13)
    W, H = (x1 - x0 + 1) * G, (y1 - y0 + 1) * G
    lut = json.load(open(f"{K}/farbangleich.json")).get("sentinel2")
    ortho = Image.new("RGB", (W, H)); s2 = Image.new("RGB", (W, H))
    ho = hs = None; ab = [f"{K}/gesamt-{n}.png" for n in "os"]; weiter = "--weiter" in sys.argv and all(map(os.path.exists, ab)) and os.path.exists(f"{K}/dunst.json")
    if weiter:                                       # zum Einstellen: Gesamtbilder und Dunstsockel des letzten Laufs
        ortho, s2 = (Image.open(p).convert("RGB") for p in ab); d = json.load(open(f"{K}/dunst.json")); dunst_o, dunst_s = d["ortho"], d["sentinel2"]
    for x, y in [] if weiter else k13:
        o = rohbild(13, x, y)
        s = lb.mosaik("s2", 13, x, y)
        if lut:
            s = s.point(lut)
        ho = o.histogram() if ho is None else [a + b for a, b in zip(ho, o.histogram())]
        hs = s.histogram() if hs is None else [a + b for a, b in zip(hs, s.histogram())]
        ortho.paste(o.resize((G, G), Image.BOX), ((x - x0) * G, (y - y0) * G)); s2.paste(s.resize((G, G), Image.BOX), ((x - x0) * G, (y - y0) * G))
    if not weiter:
        dunst_o, dunst_s = dunst_lut(ho), dunst_lut(hs); ortho.save(ab[0]); s2.save(ab[1])
        json.dump({"ortho": dunst_o, "sentinel2": dunst_s}, open(f"{K}/dunst.json", "w"))
        print(f"Gesamtbilder {W}×{H}, {lb.zaehler}; Dunstsockel Ortho {[perzentil(ho[k*256:(k+1)*256], 0.005) for k in range(3)]}, "
              f"Sentinel-2 {[perzentil(hs[k*256:(k+1)*256], 0.005) for k in range(3)]}  ({time.time() - t0:.0f} s)", flush=True)
    if "--nur-dunst" in sys.argv:                    # nur den Sockel für Nachbarregionen („farbBezug“) ablegen, Bilder bleiben unberührt
        return
    bezug = lb.gebiet.get("farbBezug")
    if bezug:                                        # gleicher Sockel wie in der Nachbarregion, sonst springt die Fernsicht an der Naht
        dunst_s = json.load(open(f"{lb.DATEN}/kacheln/{bezug}/dunst.json"))["sentinel2"]
        print(f"Dunstsockel Sentinel-2 aus {bezug}", flush=True)
    ortho0 = ortho; ortho, s2 = ortho.point(dunst_o), s2.point(dunst_s); mittel = None; see = seebild(k13, x0, y0, W, H, s2)
    if os.path.islink(f"{K}/schatten") and not os.path.isdir(f"{K}/schatten/13"):
        sys.exit("Schattenfeld liegt bei den Rohdaten, die nicht eingebunden sind: ./rohdaten.sh an")
    if os.path.isdir(f"{K}/schatten"):               # das Helligkeitsfeld aus dem angehobenen Bild, sonst würde der Schatten doppelt ausgeglichen
        heb = Image.new("L", (W, H))
        for x, y in k13:
            if schattenfeld(x, y):
                heb.paste(schattenfeld(x, y).getchannel(0).resize((G, G), Image.BOX), ((x - x0) * G, (y - y0) * G))
        mittel = None if ohne_zeichnung else kernmittel(ortho0, heb)
        ortho = Image.merge("RGB", [ImageMath.lambda_eval(lambda e: e["min"](e["c"] * 2.0 ** (e["a"] / 132.0) + 0.5, 255.0), c=c.convert("F"), a=heb.convert("F")).convert("L") for c in ortho.split()])
    else:
        print("ACHTUNG: kein Schattenfeld (werkzeug/schatten.py), eingebackene Schatten bleiben", flush=True)
    ob = ortho.filter(ImageFilter.GaussianBlur(GLAETTUNG)); sb = s2.filter(ImageFilter.GaussianBlur(GLAETTUNG))
    # Verhältnis je Kanal; +8 dämpft dunkle Stellen (Schatten, Wald). Helligkeit voll, Farbton nur ±FARBTON um das
    # Helligkeitsverhältnis; Grenzen gegen Ausreißer
    hell = lambda b: ImageMath.lambda_eval(lambda e: e["r"] * 0.299 + e["g"] * 0.587 + e["b"] * 0.114,
                                           r=b.getchannel(0).convert("F"), g=b.getchannel(1).convert("F"), b=b.getchannel(2).convert("F"))
    fh = ImageMath.lambda_eval(lambda e: e["min"](e["max"]((e["s"] + 8) / (e["o"] + 8), 0.5), 2.0), s=hell(sb), o=hell(ob))
    feld = []
    for k in range(3):
        f = ImageMath.lambda_eval(lambda e: (e["s"] + 8) / (e["o"] + 8), s=sb.getchannel(k).convert("F"), o=ob.getchannel(k).convert("F"))
        f = ImageMath.lambda_eval(lambda e: e["h"] * e["min"](e["max"](e["f"] / e["h"], 1.0 - FARBTON), 1.0 + FARBTON), f=f, h=fh)
        feld.append(f)
    # zur Kontrolle: Feld als Bild (1.0 = Grau 128)
    Image.merge("RGB", [ImageMath.lambda_eval(lambda e: e["f"] * 128, f=f).convert("L") for f in feld]).save(f"{K}/farbfeld.png")
    bed = Image.open(f"{K}/bedeckung.png")
    herbst = herbstlage(ortho0.point(dunst_o), bed); bed_wald = bed.point([255 if v == 10 else 0 for v in range(256)])
    bed_veg = bed.point([round(255 * VEG.get(v, 0.0)) for v in range(256)])
    bed_baum = bed.point([255 if v in (10, 20) else 0 for v in range(256)])
    bed_offen = bed.point([{50: 255, 40: 180, 30: 120}.get(v, 0) for v in range(256)])
    bed_bett = bed.point([{60: 255, 80: 255}.get(v, 0) for v in range(256)])
    bed_wasser = bed.point([255 if v == 80 else 0 for v in range(256)])
    bed_blatt = bed.point([round(255 * BLATT.get(v, 0.0)) for v in range(256)])
    bed_gruen = bed.point([round(255 * GRUENBAR.get(v, 0.0)) for v in range(256)])
    nur_see = "--nur-see" in sys.argv                 # nur feine Kacheln mit stehendem Wasser (nach seefarbe.py)
    nur_kern = "--nur-kern" in sys.argv               # nur die Zeichnung der Schattenkerne in fertige Bilder (einmalig, 30.12.2026; ein voller Lauf hat sie schon)
    merk = f"{K}/zeichnung.json"
    if nur_kern and os.path.exists(merk) and ORDNER == "bild":
        sys.exit("Die Schattenkerne haben ihre Zeichnung schon (zeichnung.json)")
    nur_wasser = "--nur-wasser" in sys.argv           # nur feine Kacheln mit Wasserflächen neu (nach Änderungen an Flussbetten)
    nur_osm = "--nur-osmwasser" in sys.argv           # nur Kacheln mit einer Wassermaske (wenn wasser.py erst nach farbe.py lief)
    nur = next(([int(v) for v in a[6:].replace("/", "-").split("-")] for a in sys.argv if a.startswith("--nur=")), None)      # Probe: --nur=x0-x1/y0-y1 (z13)
    nur_schnee = "--nur-schnee" in sys.argv           # nur, wo schnee.py etwas geändert hat, samt einer z13-Kachel ringsum (so weit reicht das Farbfeld)
    if nur_schnee:
        d = f"{K}/bild-schneefrei/13"; um = {(int(a) + i, int(b[:-4]) + j) for a in os.listdir(d) for b in os.listdir(f"{d}/{a}") for i in (-1, 0, 1) for j in (-1, 0, 1)}
    anders = next((a[13:] for a in sys.argv if a.startswith("--nur-anders=")), None)
    if anders and not os.path.isdir(f"{K}/{anders}/13"):
        sys.exit(f"ABBRUCH: {K}/{anders} fehlt")
    soll = sollbilder(bed); n = 0 if nur or anders or nur_wasser or nur_osm or nur_see or nur_kern or nur_schnee or "--nur-fein" in sys.argv or "--nur-z13" in sys.argv else grobe_stufen(dunst_s, lut, t0)

    def feine(auftrag):
        z, x, y = auftrag; teil = 2 ** (z - 13); fx, fy, w = (x / teil - x0) * G, (y / teil - y0) * G, G / teil
        roh = rohbild(z, x, y); kan = roh.point(dunst_o).split()
        aus = []
        for k in range(3):
            r = feld[k].transform((512, 512), Image.EXTENT, (fx, fy, fx + w, fy + w), Image.BILINEAR)
            aus.append(ImageMath.lambda_eval(lambda e: e["a"] * e["r"] + 0.5, a=kan[k].convert("F"), r=r).convert("L"))
        ziel = f"{K}/{ORDNER}/{z}/{x}/{y}.jpg"; os.makedirs(os.path.dirname(ziel), exist_ok=True)
        if nur_see:                                  # nur das Wasser ins fertige Bild setzen: Land, Hausretusche und Nähte bleiben, wie sie sind
            Image.merge("RGB", see_malen(lies(f"{K}/bild/{z}/{x}/{y}.jpg").split(), aus, see, z, x, y, fx, fy, w)).save(ziel, "JPEG", quality=84, optimize=True)
            return 1
        bx, by, bw = (x / teil - x0) * 256, (y / teil - y0) * 256, 256 / teil
        hole = lambda q: q.transform((512, 512), Image.EXTENT, (bx, by, bx + bw, by + bw), Image.BILINEAR)
        if nur_kern:                                 # Verhältnis mit zu ohne Zeichnung aufs fertige Bild; Farbton, Haus- und Nahtretusche und Wasser bleiben
            f = kernfaktor(aus, z, x, y, feld[1].transform((512, 512), Image.EXTENT, (fx, fy, fx + w, fy + w), Image.BILINEAR), hole(bed_baum),
                           feinzeichnung(roh, mittel.transform((512, 512), Image.EXTENT, (fx, fy, fx + w, fy + w), Image.BILINEAR), teil), wasser_osm(z, x, y, hole(bed_wasser)))
            Image.merge("RGB", [ImageMath.lambda_eval(lambda e: e["min"](e["c"] * e["f"] + 0.5, 255.0), c=c.convert("F"), f=f).convert("L") for c in lies(f"{K}/bild/{z}/{x}/{y}.jpg").split()]).save(ziel, "JPEG", quality=84, optimize=True)
            return 1
        veg, baum, hang = hole(bed_veg), hole(bed_baum), hangfaktor(z, x, y); vor = aus
        aus = vegetation_retten(aus, veg, baum, hang)
        # Türkis bleibt nur, wo Wasser sein kann: im Tal auf flachem Grund (Kiesbänke, Teiche), über ≈ 1500 m nur bei OSM-Wasser oder fast ebener
        # Fläche – schattige Karböden unter Pelmo und Civetta waren sonst türkis (29.12.2026)
        wasser = wasser_osm(z, x, y, hole(bed_wasser))
        flach = ImageMath.lambda_eval(lambda e: e["max"](e["t"] * (1.0 - e["h"]) + e["f"] * e["h"], e["w"] / 255.0), t=hangfaktor(z, x, y, 14.0, 26.0), f=hangfaktor(z, x, y, 2.0, 5.0),
                                      h=hoehenbild(z, x, y, lambda m: min(1.0, max(0.0, (m - 1300.0) / 300.0))), w=wasser.convert("F"))
        aus = kuehl_ausgleichen(aus, veg, baum, hole(bed_offen), hang, hole(bed_bett), flach)
        aus = schatten_entblauen(aus, wasser)
        lage = (z, x, y, feld[1].transform((512, 512), Image.EXTENT, (fx, fy, fx + w, fy + w), Image.BILINEAR), ImageMath.lambda_eval(lambda e: e["v"] / 255.0 * e["h"], v=veg.convert("F"), h=hang), baum)
        fein = feinzeichnung(roh, mittel.transform((512, 512), Image.EXTENT, (fx, fy, fx + w, fy + w), Image.BILINEAR), teil) if mittel and schattenfeld(x // teil, y // teil) else None
        aus = schatten_heben(aus, *lage, fein)
        aus = sommergruen(gruen_entblauen(aus, hole(bed_blatt)), hole(bed_gruen), sommerziel(z, x, y))
        aus = band(aus, [hole(q) for q in soll], hoehenbild(z, x, y, lambda m: m), hang,
                   ImageMath.lambda_eval(lambda e: e["h"] * e["w"] / 65025.0, h=herbst.transform((512, 512), Image.EXTENT, (fx, fy, fx + w, fy + w), Image.BILINEAR).convert("F"), w=hole(bed_wald).convert("F")))
        aus = see_malen(aus, vor, see, z, x, y, fx, fy, w)
        Image.merge("RGB", aus).save(ziel, "JPEG", quality=84, optimize=True)
        return 1

    seit = next((float(a[7:]) for a in sys.argv if a.startswith("--seit=")), 0)      # abgebrochenen Lauf fortsetzen: Kacheln, die seit diesem Zeitpunkt (Unix-Sekunden) fertig sind, bleiben
    global _feine
    _feine = feine
    for z in (13,) if "--nur-z13" in sys.argv else (13, 14, 15):
        teil = 2 ** (z - 13); liste = []
        for x, y in kacheln(z):
            if nur_schnee and (x // teil, y // teil) not in um:
                continue
            if nur and not (nur[0] <= x // teil <= nur[1] and nur[2] <= y // teil <= nur[3]):
                continue
            if anders and not schatten_anders(anders, z, x, y):
                continue
            if nur_osm and not os.path.exists(f"{K}/wasser/{z}/{x}/{y}.png"):
                continue
            if nur_see and not hat_see(z, x, y):
                continue
            if nur_kern and not hat_kern(z, x, y):
                continue
            if nur_wasser and bed_wasser.crop((int((x / teil - x0) * 256), int((y / teil - y0) * 256), int((x / teil - x0) * 256) + 256 // teil, int((y / teil - y0) * 256) + 256 // teil)).getbbox() is None:
                continue
            if seit and ganz(f"{K}/{ORDNER}/{z}/{x}/{y}.jpg", seit):
                continue
            liste.append((z, x, y))
        # Hausretusche merkt sich Prüfsummen: für Kacheln, die danach unberührt waren, die neue eintragen, sonst würde noch einmal retuschiert
        rp = f"{K}/bild-retusche.json"; ret = json.load(open(rp)) if (nur_see or nur_kern) and z == 15 and ORDNER == "bild" and os.path.exists(rp) else {}
        summe = lambda k: hashlib.sha256(open(f"{K}/bild/15/{k}.jpg", "rb").read()).hexdigest(); gleich = [k for k in (f"{x}/{y}" for _, x, y in liste) if ret.get(k) and ret[k] == summe(k)]
        with multiprocessing.get_context("fork").Pool(PROZESSE) as pool:        # die Prozesse erben Farbfeld und Bedeckung
            n += sum(pool.imap_unordered(_eine_feine, liste, 8))
        if gleich:
            ret.update({k: summe(k) for k in gleich}); json.dump(ret, open(rp + ".neu", "w")); os.replace(rp + ".neu", rp)
        print(f"  z{z} fertig, {n} Kacheln  ({time.time() - t0:.0f} s)", flush=True)
    if ORDNER == "bild" and mittel and (nur_kern or n and not (nur or anders or nur_see or nur_wasser or nur_osm or nur_schnee or "--nur-z13" in sys.argv)):
        json.dump({"am": time.strftime("%Y-%m-%d %H:%M"), "kacheln": n}, open(merk, "w"))


PROZESSE = 6
ORDNER = next((a[9:] for a in sys.argv if a.startswith("--ordner=")), "bild")     # anderes Ziel zum Vergleichen
_feine = None


def _eine_feine(auftrag):
    return _feine(auftrag)


if __name__ == "__main__":
    main()
