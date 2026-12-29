// haeuser.mjs – Gebäudeumrisse aus OpenStreetMap (© OpenStreetMap-Mitwirkende, ODbL 1.0) je z15-Kachel.
// Holt mit einer Overpass-Abfrage je z15-Rechteck alle Gebäude (Zwischenspeicher unter quellen/osm/; mehrere Rechtecke einer
// Region werden nach OSM-Kennung zusammengeführt), ordnet jedes Gebäude der
// Kachel seines Schwerpunkts zu und schreibt kacheln/<gebiet>/haus/15/x/y.json:
//   { "q": "© OpenStreetMap contributors, ODbL", "g": [[art, stockwerke, höhe_m, dachform, dachstockwerke, [x0,z0,x1,z1,…]], …] }
// Ecken in 1/8192 der Kachelgröße ab ihrer Nordwestecke (x nach Ost, z nach Süd; ≈ 0,1 m), äußerer Ring ohne Wiederholung des
// ersten Punkts. Fehlende Angaben = 0 bzw. "". Diese Kacheln sind eine abgeleitete Datenbank und stehen ebenfalls unter ODbL.
// Aufruf: node werkzeug/haeuser.mjs [gebiet] [--neu]   (--neu holt die Daten erneut von Overpass)
//         node --max-old-space-size=2500 werkzeug/haeuser.mjs grappa --auszug=nord-est,austria     (ganze Region aus Geofabrik-Auszügen
//         quellen/osm/<name>-latest.osm.pbf statt Overpass; so seit 28.12.2026, weil die feinste Stufe jetzt die ganze Fläche deckt)
import "./rohdaten.mjs";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { kachelZuLat, kachelZuLon, stufenKacheln, stufenHuelle } from "./geo.mjs";
import { flaechen } from "./osm_pbf.mjs";

const gebiet = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : "koessen";
const neu = process.argv.includes("--neu"), auszug = process.argv.find((a) => a.startsWith("--auszug="))?.slice(9).split(",");
const DATEN = process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`;
const AUS = `${DATEN}/kacheln/${gebiet}`;
const QUELLE = process.env.OSM_ORDNER?.replace(/\/$/, "") || `${DATEN}/quellen/osm`;      // OSM_ORDNER: örtliche Kopie der Auszüge, wenn quellen/ übers Netz eingebunden ist
const stufen = JSON.parse(readFileSync(`${AUS}/stufen.json`, "utf8")), rechtecke = stufen.filter((s) => s.z === 15);
const Z = 15, N = 2 ** Z, TEIL = 8192;
const liste = stufenKacheln(stufen, Z), imGebiet = new Set(liste.map(([x, y]) => `${x}/${y}`));
const BAUWERKE = (JSON.parse(readFileSync(`${AUS}/gebiet.json`, "utf8")).bauwerke || []).filter((b) => b.kasten);
const lonZuFx = (lon) => (lon + 180) / 360 * N;
const latZuFy = (lat) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * N; };

mkdirSync(QUELLE, { recursive: true });
const roh = { elements: [] }, schon = new Set();
for (const [i, st] of auszug ? [] : rechtecke.entries()) {
  const w = kachelZuLon(st.x[0], Z), e = kachelZuLon(st.x[1] + 1, Z), n = kachelZuLat(st.y[0], Z), s = kachelZuLat(st.y[1] + 1, Z);
  const flaeche = [s, w, n, e].map((v) => v.toFixed(4)).join("_");
  const ablage = `${QUELLE}/${gebiet}-gebaeude${rechtecke.length > 1 ? `-${flaeche}` : ""}.json`;   // nach Fläche benannt: Rechtecke dürfen sich ändern
  let teil;
  if (existsSync(ablage) && !neu) {
    teil = JSON.parse(readFileSync(ablage, "utf8"));
    console.log(`Gebäude${rechtecke.length > 1 ? ` (Rechteck ${i})` : ""} aus dem Zwischenspeicher, Stand`, teil.osm3s?.timestamp_osm_base);
  } else {
    const bbox = [s, w, n, e].map((v) => v.toFixed(6)).join(",");
    const abfrage = `[out:json][timeout:180];(way["building"](${bbox});relation["building"]["type"="multipolygon"](${bbox}););out tags geom;`;
    console.log("Overpass-Abfrage für", bbox);
    let antwort;
    for (let v = 0; v < 4; v++) {
      antwort = await fetch("https://overpass-api.de/api/interpreter", {
        method: "POST", body: new URLSearchParams({ data: abfrage }),
        headers: { "User-Agent": "gleitschirm-simulation/0.1 (Datenaufbereitung, einmalig)" },
      });
      if (antwort.ok || ![429, 502, 503, 504].includes(antwort.status)) break;
      console.log("  Overpass", antwort.status, "– neuer Versuch in", 30 * (v + 1), "s");
      await new Promise((r) => setTimeout(r, 30000 * (v + 1)));
    }
    if (!antwort.ok) throw new Error(`Overpass antwortet ${antwort.status}: ${(await antwort.text()).slice(0, 300)}`);
    teil = await antwort.json();
    writeFileSync(ablage, JSON.stringify(teil));
    console.log("geladen, Stand", teil.osm3s?.timestamp_osm_base);
  }
  roh.osm3s ??= teil.osm3s;
  for (const el of teil.elements) { const k = `${el.type}${el.id}`; if (!schon.has(k)) { schon.add(k); roh.elements.push(el); } }
}

const zahl = (v) => { const x = parseFloat(String(v ?? "").replace(",", ".")); return Number.isFinite(x) ? x : 0; };
// In OSM steht als Gebäudehöhe hin und wieder die Höhe über dem Meer (Haus mit 1044 m im Lesachtal) oder die einer Staumauer. Glaubhaft [A]: Hütten, Ställe und
// Einfamilienhäuser bis 20 m, Türme und Kirchen bis 120 m (Mortegliano hat 113 m), alles andere (Hochhaus, Silo, Kamin) bis 100 m. Sonst gilt sie als unbekannt.
const NIEDRIG = new Set(["hut", "cabin", "shed", "garage", "garages", "carport", "barn", "stable", "cowshed", "sty", "farm_auxiliary", "greenhouse", "house", "detached", "semidetached_house", "bungalow", "farm", "roof", "toilets", "kiosk"]);
const glaubhaft = (typ, h) => (h <= (NIEDRIG.has(typ) ? 20 : /^(campanile|tower|church|cathedral|bauwerk)$/.test(typ) ? 120 : 100) ? h : 0);
const kacheln = new Map();
let anzahl = 0, ohne = 0;
const arten = {};
/** Ein Gebäude in die Kachel seines Schwerpunkts; ring: [lon, lat, …] in Grad */
function gebaeude(t, ring) {
  const art = t.building;
  if (!art || ["no", "ruins", "construction", "demolished", "destroyed", "collapsed", "proposed"].includes(art)) return;
  if (!ring || ring.length < 8) { ohne++; return; }
  const pts = []; for (let i = 0; i < ring.length; i += 2) pts.push([lonZuFx(ring[i]), latZuFy(ring[i + 1])]);
  if (pts.length > 1 && pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1]) pts.pop();
  if (pts.length < 3) { ohne++; return; }
  let cx = 0, cy = 0;
  for (const [x, y] of pts) { cx += x; cy += y; }
  cx /= pts.length; cy /= pts.length;
  const kx = Math.floor(cx), ky = Math.floor(cy), key = `${kx}/${ky}`;
  if (!imGebiet.has(key)) return;
  if (!kacheln.has(key)) kacheln.set(key, []);
  const flach = [];
  for (const [x, y] of pts) flach.push(Math.round((x - kx) * TEIL), Math.round((y - ky) * TEIL));
  const hoehe = zahl(t.height) || 0, stock = zahl(t["building:levels"]) || 0;
  const dach = t["roof:shape"] || "", dachStock = zahl(t["roof:levels"]) || 0;
  const lat = kachelZuLat(cy, Z), lon = kachelZuLon(cx, Z), eigen = BAUWERKE.some((b) => lat > b.kasten[0] && lat < b.kasten[2] && lon > b.kasten[1] && lon < b.kasten[3]);      // zeichnet bauwerke.js; hier nur noch für Waldlücke und Retusche
  const typ = eigen ? "bauwerk" : (t.amenity === "place_of_worship" && art === "yes") ? "church" : t["tower:type"] === "bell_tower" ? "campanile" : (t["man_made"] === "tower" && art === "yes") ? "tower" : art;
  kacheln.get(key).push([typ, stock <= 40 ? stock : 0, glaubhaft(typ, Math.round(hoehe * 10) / 10), dach, dachStock, flach]);
  arten[typ] = (arten[typ] || 0) + 1;
  anzahl++;
}
if (auszug) {
  // Nachbarländer überlappen sich an der Grenze: jede OSM-Kennung nur einmal
  const h = stufenHuelle(stufen, Z), kasten = [kachelZuLat(h.y[1] + 1, Z) - 0.01, kachelZuLon(h.x[0], Z) - 0.01, kachelZuLat(h.y[0], Z) + 0.01, kachelZuLon(h.x[1] + 1, Z) + 0.01];
  for (const name of auszug) {
    const t0 = Date.now(), r = flaechen(`${QUELLE}/${name}-latest.osm.pbf`, kasten, "building", ["height", "building:levels", "roof:shape", "roof:levels", "amenity", "tower:type", "man_made"], (typ, id, tags, ring) => {
      const k = (typ === "way" ? "w" : "r") + id; if (schon.has(k)) return; schon.add(k); gebaeude(tags, ring);
    });
    console.log(`${name}: ${r.zahl} Gebäude im Kasten, ${r.knoten} Knoten (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }
} else for (const el of roh.elements) {
  // Weg direkt, Multipolygon → größter äußerer Ring
  let ring = null;
  if (el.type === "way" && el.geometry) ring = el.geometry;
  else if (el.type === "relation" && el.members) { let best = 0; for (const m of el.members) if (m.role === "outer" && m.geometry && m.geometry.length > best) { best = m.geometry.length; ring = m.geometry; } }
  gebaeude(el.tags || {}, ring?.flatMap((p) => [p.lon, p.lat]));
}
let dateien = 0;
for (const [x, y] of liste) {
  const g = kacheln.get(`${x}/${y}`) || [];
  mkdirSync(`${AUS}/haus/${Z}/${x}`, { recursive: true });
  writeFileSync(`${AUS}/haus/${Z}/${x}/${y}.json`, JSON.stringify({ q: "© OpenStreetMap contributors, ODbL", g }));
  dateien++;
}
console.log(`${anzahl} Gebäude in ${dateien} Kacheln (${ohne} ohne brauchbaren Umriss).`);
console.log("Arten:", Object.entries(arten).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", "));
