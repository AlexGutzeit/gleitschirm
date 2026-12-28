# 7_bilder.py – gebackene Bilder als WebP ins Spiel legen, groß (2048) und klein (1024). Aufruf: python3 -I 7_bilder.py <fertig-Ordner> <spiel/modelle>
import sys, os, shutil
from PIL import Image
Q, Z = sys.argv[1:3]; os.makedirs(Z, exist_ok=True)
for name, guete in (("farbe", 82), ("relief", 86)):
    b = Image.open(f"{Q}/{name}.png").convert("RGB")
    for gr in (2048, 1024):
        b.resize((gr, gr), Image.LANCZOS).save(f"{Z}/pilot-{name}-{gr}.webp", quality=guete, method=6); print(name, gr, os.path.getsize(f"{Z}/pilot-{name}-{gr}.webp"))
for n in ("pilot.bin", "pilot-fern.bin", "pilot-hose.bin"): shutil.copyfile(f"{Q}/{n}", f"{Z}/{n}"); print(n, os.path.getsize(f"{Z}/{n}"))
