#!/usr/bin/env python3
"""grenze.py – Verwaltungsgrenze aus OpenStreetMap (ODbL) holen und als geschlossene Ringe ablegen.

Aufruf:  python3 -I werkzeug/grenze.py <name> <OSM-Relation>      z. B.  trentino 45756  (Provincia di Trento)
Ergebnis: quellen/grenzen/<name>.json  { name, relation, abgerufen, ringe: [{ rolle: "outer"|"inner", punkte: [[lon, lat], …] }] }

Gebraucht von luftbild.py als Maske für Luftbilddienste, die außerhalb ihres Gebiets nicht durchsichtig sind (Trentino: fast weißes
Rauschen). Die Wege einer Relation sind nicht geordnet und nicht gleich gerichtet; sie werden über gemeinsame Endpunkte zu Ringen
verkettet.
"""
import json, os, sys, time, urllib.parse, urllib.request

if os.path.islink(os.path.expanduser("~/.local/share/gleitschirm-daten/quellen")) and not os.path.isdir(os.path.expanduser("~/.local/share/gleitschirm-daten/quellen")):
    sys.exit("ABBRUCH: Rohdaten sind nicht eingebunden (./rohdaten.sh an)")      # sonst hielte das Werkzeug alles für fehlend, siehe rohdaten.mjs

name, rel = sys.argv[1], int(sys.argv[2])
ZIEL = os.path.expanduser(f"~/.local/share/gleitschirm-daten/quellen/grenzen/{name}.json")
UA = "gleitschirm-sim-datenkette"

abfrage = f"[out:json][timeout:120];rel({rel});out geom;"
for versuch in range(4):
    try:
        req = urllib.request.Request("https://overpass-api.de/api/interpreter",
                                     data=urllib.parse.urlencode({"data": abfrage}).encode(), headers={"User-Agent": UA})
        daten = json.load(urllib.request.urlopen(req, timeout=180))
        break
    except Exception as e:
        print("Overpass:", e, flush=True)
        time.sleep(10 * 2 ** versuch)
else:
    sys.exit("Overpass liefert nicht")

el = daten["elements"][0]
wege = {"outer": [], "inner": []}
for m in el["members"]:
    if m["type"] == "way" and m.get("role") in wege and m.get("geometry"):
        wege[m["role"]].append([(p["lon"], p["lat"]) for p in m["geometry"]])


def ringe_aus(teile):
    """Wegstücke über gemeinsame Endpunkte zu geschlossenen Ringen verketten."""
    offen, fertig = [list(t) for t in teile], []
    while offen:
        ring = offen.pop()
        while ring[0] != ring[-1]:
            for i, t in enumerate(offen):
                if t[0] == ring[-1]:
                    ring += t[1:]
                elif t[-1] == ring[-1]:
                    ring += t[-2::-1]
                elif t[-1] == ring[0]:
                    ring = t[:-1] + ring
                elif t[0] == ring[0]:
                    ring = t[:0:-1] + ring
                else:
                    continue
                offen.pop(i)
                break
            else:
                raise SystemExit(f"Ring bleibt offen ({len(ring)} Punkte) – Relation unvollständig?")
        fertig.append(ring)
    return fertig


ringe = [{"rolle": r, "punkte": p} for r in ("outer", "inner") for p in ringe_aus(wege[r])]
os.makedirs(os.path.dirname(ZIEL), exist_ok=True)
json.dump({"name": el["tags"].get("name"), "relation": rel, "quelle": "OpenStreetMap (ODbL)",
           "abgerufen": time.strftime("%Y-%m-%dT%H:%MZ", time.gmtime()), "ringe": ringe}, open(ZIEL, "w"))
print(f"{el['tags'].get('name')}: {sum(r['rolle'] == 'outer' for r in ringe)} äußere, {sum(r['rolle'] == 'inner' for r in ringe)} innere Ringe, "
      f"{sum(len(r['punkte']) for r in ringe)} Punkte → {ZIEL}")
