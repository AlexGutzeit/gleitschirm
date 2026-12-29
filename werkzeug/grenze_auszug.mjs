// grenze_auszug.mjs – Verwaltungsgrenze aus einem schon geladenen OSM-Auszug (Geofabrik; © OpenStreetMap-Mitwirkende, ODbL 1.0) lesen.
// Gleiches Ergebnis wie grenze.py, aber ohne Overpass-Abfrage: quellen/grenzen/<name>.json { name, relation, abgerufen, ringe: [{ rolle, punkte }] }
// Aufruf:  node werkzeug/grenze_auszug.mjs <auszug> <name> <OSM-Relation>     z. B.  switzerland schweiz 51701
import { writeFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { relation } from "./osm_pbf.mjs";

const Q = homedir() + "/.local/share/gleitschirm-daten/quellen", [auszug, name, rel] = process.argv.slice(2), datei = `${Q}/osm/${auszug}-latest.osm.pbf`;
if (!existsSync(datei)) throw new Error("Auszug fehlt (Rohdaten eingebunden?): " + datei);
const t0 = Date.now(), R = relation(datei, Number(rel)); if (!R) throw new Error("Relation nicht im Auszug");
const fehlt = R.wege.filter((w) => !w.punkte).length; if (fehlt) console.log(`  ${fehlt} Wege nicht (vollständig) im Auszug`);
const gleich = (a, b) => a[0] === b[0] && a[1] === b[1];
/** Wegstücke über gemeinsame Endpunkte zu geschlossenen Ringen verketten (sie sind weder geordnet noch gleich gerichtet) */
function ringe(teile) {
  const offen = teile.map((t) => t.slice()), fertig = [];
  while (offen.length) {
    let ring = offen.pop();
    while (!gleich(ring[0], ring.at(-1))) {
      const i = offen.findIndex((t) => gleich(t[0], ring.at(-1)) || gleich(t.at(-1), ring.at(-1))); if (i < 0) throw new Error(`Ring bleibt offen (${ring.length} Punkte)`);
      const t = offen.splice(i, 1)[0]; ring = ring.concat(gleich(t[0], ring.at(-1)) ? t.slice(1) : t.slice(0, -1).reverse());
    }
    fertig.push(ring);
  }
  return fertig;
}
const aus = [];
for (const rolle of ["outer", "inner"]) for (const punkte of ringe(R.wege.filter((w) => w.punkte && w.rolle === rolle).map((w) => w.punkte)))
  aus.push({ rolle, punkte: punkte.map(([o, a]) => [Math.round(o * 1e7) / 1e7, Math.round(a * 1e7) / 1e7]) });
/** Fläche in km² zur Probe (Trapezformel auf der Kugel, genau genug zum Vergleich mit der amtlichen Zahl) */
const flaeche = (p) => { let f = 0; for (let i = 1; i < p.length; i++) f += (p[i][0] - p[i - 1][0]) * (Math.sin((p[i][1] * Math.PI) / 180) + Math.sin((p[i - 1][1] * Math.PI) / 180)); return (Math.abs(f) * Math.PI / 180 * 6371 ** 2) / 2; };
mkdirSync(Q + "/grenzen", { recursive: true });
writeFileSync(`${Q}/grenzen/${name}.json`, JSON.stringify({ name: R.tags.name, relation: Number(rel), abgerufen: statSync(datei).mtime.toISOString().slice(0, 10) + " (Geofabrik-Auszug)", ringe: aus }));
console.log(`${R.tags.name}: ${aus.length} Ringe, ${aus.reduce((s, r) => s + r.punkte.length, 0)} Punkte, ${aus.reduce((s, r) => s + (r.rolle === "outer" ? 1 : -1) * flaeche(r.punkte), 0).toFixed(0)} km², ${Math.round((Date.now() - t0) / 1000)} s`);
