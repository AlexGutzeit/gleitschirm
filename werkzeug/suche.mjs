// suche.mjs – Verzeichnis für die Suche auf der 3D-Karte: Orte, Gipfel, Gebirge, Seen, Täler, Pässe, Hütten, Burgen und Schlösser auf der ganzen Insel.
// Start- und Landeplätze und die Fluggebiete stehen schon in uebersicht.json, die Suche nimmt sie von dort (spiel/js/kartensuche.js).
// Holt je Thema eine Abfrage aus OpenStreetMap (Overpass), Zwischenspeicher quellen/osm/insel-<thema>.json; --neu holt neu.
// Ergebnis: kacheln/uebersicht/suche.gz (gzip) { quelle, arten: […], eintraege: [[Name, Breite, Länge, Art, Gewicht 0–99, Größe km oder Höhe m, Zweitname], …] }
// Aufruf: node werkzeug/suche.mjs [--neu]     nach uebersicht.mjs      Daten: © OpenStreetMap-Mitwirkende, ODbL 1.0
import "./rohdaten.mjs";
import fs from "node:fs";
import { gzipSync } from "node:zlib";
import { kachelZuLat, kachelZuLon } from "./geo.mjs";
const DATEN = process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`, U = JSON.parse(fs.readFileSync(`${DATEN}/kacheln/uebersicht/uebersicht.json`));
const NEU = process.argv.includes("--neu"), warte = (s) => new Promise((r) => setTimeout(r, s * 1000));
const s = kachelZuLat(U.y + U.ny, U.z), n = kachelZuLat(U.y, U.z), w = kachelZuLon(U.x, U.z), o = kachelZuLon(U.x + U.nx, U.z), K = [s, w, n, o].map((v) => v.toFixed(3)).join(",");
async function hole(thema, was) {
  const pfad = `${DATEN}/quellen/osm/insel-${thema}.json`; if (!NEU && fs.existsSync(pfad)) return JSON.parse(fs.readFileSync(pfad)).elements;
  for (let v = 1; v <= 5; v++) {
    const a = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: "data=" + encodeURIComponent(`[out:json][timeout:180][maxsize:400000000];(${was.map((q) => `${q}(${K});`).join("")});out tags bb qt;`), headers: { "User-Agent": "gleitschirm-sim-datenkette", "Content-Type": "application/x-www-form-urlencoded" } }), text = await a.text();
    if (a.ok) { const d = JSON.parse(text); if (d.remark) throw new Error(d.remark); fs.writeFileSync(pfad, text); console.log(thema, d.elements.length, "Einträge,", (text.length / 1e6).toFixed(1), "MB"); await warte(10); return d.elements; }
    console.log(thema, "Overpass", a.status, "– neuer Versuch in", 40 * v, "s"); await warte(40 * v);
  }
  throw new Error(`${thema}: Overpass gibt nichts her`);
}
const ARTEN = ["Ort", "Berg", "Gebirge", "See", "Tal", "Pass", "Hütte", "Burg", "Gegend"], aus = [], klemme = (v, a, b) => Math.min(b, Math.max(a, v)), KM = 111.2;
const lage = (e) => e.lat != null ? e : e.bounds ? { lat: (e.bounds.minlat + e.bounds.maxlat) / 2, lon: (e.bounds.minlon + e.bounds.maxlon) / 2 } : null, weite = (e) => e.bounds ? Math.hypot((e.bounds.maxlat - e.bounds.minlat) * KM, (e.bounds.maxlon - e.bounds.minlon) * KM * Math.cos(e.bounds.minlat * Math.PI / 180)) : 0;
// deutscher Name zuerst; bei „Bozen - Bolzano“ der erste Teil, der Rest bleibt als Zweitname suchbar
function namen(t) {
  const teile = [t["name:de"], ...(t.name || "").split(/ (?:[-–/]) |\s*\/\s*/), t["name:it"], t["name:sl"], t["name:lld"], t.alt_name?.split(";")[0]].map((q) => q?.trim()).filter((q) => q && q.length > 1 && q.length < 42);
  const ein = [...new Set(teile)]; return ein.length ? [ein[0], ein.slice(1, 3).join(" · ")] : null;
}
function rein(e, art, gewicht, mass) { const p = lage(e), nm = p && e.tags && namen(e.tags); if (!nm || p.lat < s || p.lat > n || p.lon < w || p.lon > o) return; aus.push([nm[0], +p.lat.toFixed(4), +p.lon.toFixed(4), art, Math.round(klemme(gewicht, 0, 99)), mass, nm[1]]); }
const hoch = (t) => { const h = parseFloat(String(t.ele || "").replace(",", ".")); return h > 50 && h < 4900 ? Math.round(h) : 0; };

for (const e of await hole("orte", ['node["place"~"^(city|town|village)$"]["name"]'])) {
  const t = e.tags, ew = parseInt(t.population) || 0; rein(e, 0, { city: 84, town: 62, village: 34 }[t.place] + Math.min(14, 4 * Math.log10(1 + ew / 500)), { city: 12, town: 6, village: 3 }[t.place]);
}
{ // Gipfel: Gewicht nach Eigenständigkeit (Abstand zum nächsten höheren)
  const L = (await hole("gipfel", ['node["natural"="peak"]["name"]'])).map((e) => ({ e, h: hoch(e.tags) })).sort((a, b) => b.h - a.h), c = Math.cos(46.8 * Math.PI / 180), raster = new Map(), k = (i, j) => i * 1000 + j;
  for (const p of L) {
    const x = p.e.lon * KM * c, y = p.e.lat * KM, i = Math.floor(x / 4), j = Math.floor(y / 4); let d = 60;
    for (let r = 0; r <= 15 && r * 4 - 4 < d; r++) for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) { if (Math.max(Math.abs(a), Math.abs(b)) !== r) continue; for (const q of raster.get(k(i + a, j + b)) || []) d = Math.min(d, Math.hypot(q[0] - x, q[1] - y)); }
    if (!raster.has(k(i, j))) raster.set(k(i, j), []); raster.get(k(i, j)).push([x, y]);
    if (p.h && d > 0.25) rein(p.e, 1, 18 + 40 * Math.log10(1 + d) + (p.h - 1500) / 250, p.h);
  }
}
for (const e of await hole("gebirge", ['nwr["natural"="mountain_range"]["name"]', 'relation["region:type"="mountain_area"]["name"]'])) rein(e, 2, 60 + 14 * Math.log10(1 + weite(e) / 5), Math.round(klemme(weite(e) || 25, 8, 180)));
for (const e of await hole("seen", ['way["natural"="water"]["water"~"^(lake|reservoir)$"]["name"]', 'relation["natural"="water"]["water"~"^(lake|reservoir)$"]["name"]'])) { const g = weite(e); if (g > 0.25) rein(e, 3, 34 + 34 * Math.log10(g + 1) + (g > 3 ? 10 : 0), +g.toFixed(1)); }
for (const e of await hole("taeler", ['nwr["natural"="valley"]["name"]'])) { const g = weite(e); rein(e, 4, 34 + 22 * Math.log10(1 + g / 3), Math.round(klemme(g || 6, 3, 70))); }
for (const e of await hole("paesse", ['node["mountain_pass"="yes"]["name"]', 'node["natural"="saddle"]["name"]'])) rein(e, 5, e.tags.mountain_pass === "yes" ? 36 : 20, hoch(e.tags));
for (const e of await hole("huetten", ['nwr["tourism"="alpine_hut"]["name"]'])) rein(e, 6, 26, hoch(e.tags));
for (const e of await hole("burgen", ['nwr["historic"="castle"]["name"]["wikipedia"]'])) rein(e, 7, 30 + (e.tags.tourism ? 12 : 0), 0);
// Namen, unter denen in OSM kein Eintrag dieser Art steht: Lage von Hand
for (const [de, it, lat, lon, art, w, mass] of [["Drei Zinnen", "Tre Cime di Lavaredo", 46.6187, 12.3028, 1, 90, 2999], ["Bodensee", "Bregenzer Bucht", 47.512, 9.66, 3, 92, 14], ["Großer Ahornboden", "Eng", 47.4035, 11.565, 8, 50, 4]]) rein({ lat, lon, tags: { name: de, alt_name: it } }, art, w, mass);

// Doppelte (gleicher Name, gleiche Art, nah beieinander): der wichtigste bleibt
aus.sort((a, b) => b[4] - a[4]); const da = new Map(), L = aus.filter((q) => { const k = q[0] + q[3], v = da.get(k) || []; if (v.some((p) => Math.abs(p[1] - q[1]) < 0.03 && Math.abs(p[2] - q[2]) < 0.045)) return false; v.push(q); da.set(k, v); return true; });
for (const q of L) if (!q[6]) q.length = 6;
const text = JSON.stringify({ quelle: "© OpenStreetMap-Mitwirkende (ODbL)", arten: ARTEN, eintraege: L }); const gz = gzipSync(text, { level: 9 }); fs.writeFileSync(`${DATEN}/kacheln/uebersicht/suche.gz`, gz);
console.log(L.length, "Einträge,", (gz.length / 1e6).toFixed(2), "MB:", ARTEN.map((a, i) => `${a} ${L.filter((q) => q[3] === i).length}`).join(", "));
for (let i = 0; i < ARTEN.length; i++) console.log(`${ARTEN[i]}: ${L.filter((q) => q[3] === i).slice(0, 14).map((q) => `${q[0]} ${q[5]}`).join(", ")}`);
