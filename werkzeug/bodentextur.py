#!/usr/bin/env python3
# bodentextur.py – Feinstruktur für den Boden in der Nähe: Helligkeit von Gras und Fels als eine Textur (R = Gras, G = Fels).
# Quelle: Poly Haven „Leafy Grass“ und „Rock Face 03“ (CC0), Kopie aus der Drachenwacht (spiel/texturen/gras.jpg, fels.jpg).
# Nur die Helligkeit, ohne großräumige Flecken (geteilt durch das 48-px-Mittel → Mittelwert 128): die Farbe kommt weiter aus
# dem Luftbild, die Textur gibt nur Körnung. Ausgabe: spiel/texturen/boden.jpg (1024², JPEG 4:4:4, Kachelmuster nahtlos wie die Vorlage).
import sys
from PIL import Image, ImageFilter

# Aufruf: python3 -I werkzeug/bodentextur.py <Ordner mit gras.jpg und fels.jpg>
import os
Q = os.path.join(sys.argv[1] if len(sys.argv) > 1 else ".", "")
AUS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "spiel", "texturen", "boden.jpg")

def kanal(datei):
    L = Image.open(Q + datei).convert("L")
    # nahtlos weichzeichnen: dreifach gekachelt, Mitte ausschneiden
    w, h = L.size
    gross = Image.new("L", (3 * w, 3 * h))
    for j in range(3):
        for i in range(3):
            gross.paste(L, (i * w, j * h))
    mittel = gross.filter(ImageFilter.GaussianBlur(48)).crop((w, h, 2 * w, 2 * h))
    return _teile(L, mittel)

def _teile(L, M):
    a, b = L.load(), M.load()
    w, h = L.size
    out = Image.new("L", (w, h)); o = out.load()
    for y in range(h):
        for x in range(w):
            o[x, y] = max(0, min(255, round(a[x, y] * 128.0 / max(1, b[x, y]))))
    return out

if __name__ == "__main__":
    os.makedirs(os.path.dirname(AUS), exist_ok=True)
    g, f = kanal("gras.jpg"), kanal("fels.jpg")
    Image.merge("RGB", (g, f, Image.new("L", g.size, 128))).save(AUS, quality=84, subsampling=0, optimize=True)   # 4:4:4, sonst mischen sich die Kanäle
    print("geschrieben:", AUS, os.path.getsize(AUS) // 1024, "KB")
