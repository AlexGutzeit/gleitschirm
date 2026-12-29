// leitungen_holen.mjs – holt Freileitungen, Seilbahnen, Zäune und Gipfel aus OpenStreetMap (Overpass, eine Abfrage je Gebiet und Thema).
// Zwischenspeicher unter quellen/osm/: <gebiet>-leitungen.json, <gebiet>-zaeune.json, <gebiet>-gipfel.json. Weiter geht es mit leitungen.mjs.
// Aufruf: node werkzeug/leitungen_holen.mjs [gebiet …] [--neu]
// Daten: © OpenStreetMap-Mitwirkende, ODbL 1.0
import "./rohdaten.mjs";
import { GEBIETE } from "./gebietsliste.mjs";
import fs from "node:fs";
const DATEN = process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`, NEU = process.argv.includes("--neu");
const gebiete = process.argv.slice(2).filter((a) => !a.startsWith("--")); if (!gebiete.length) gebiete.push(...GEBIETE);
const lon = (x, z) => x / 2 ** z * 360 - 180, lat = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI;
const kasten = (s) => [lat(s.y[1] + 1, s.z), lon(s.x[0], s.z), lat(s.y[0], s.z), lon(s.x[1] + 1, s.z)].map((v) => v.toFixed(4)).join(",");
const warte = (s) => new Promise((r) => setTimeout(r, s * 1000));

async function hole(datei, abfrage) {
  const pfad = `${DATEN}/quellen/osm/${datei}`;
  if (!NEU && fs.existsSync(pfad)) { console.log(datei, "aus dem Zwischenspeicher"); return; }
  for (let v = 0; v < 5; v++) {
    const a = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: "data=" + encodeURIComponent(abfrage), headers: { "User-Agent": "gleitschirm-sim-datenkette", "Content-Type": "application/x-www-form-urlencoded" } });
    const text = await a.text();
    if (a.ok) { const d = JSON.parse(text); if (d.remark) throw new Error(d.remark); fs.writeFileSync(pfad, text); console.log(datei, d.elements.length, "Einträge,", (text.length / 1e6).toFixed(1), "MB, Stand", d.osm3s?.timestamp_osm_base); await warte(8); return; }
    console.log(datei, "Overpass", a.status, "– neuer Versuch in", 30 * (v + 1), "s"); await warte(30 * (v + 1));
  }
  throw new Error(`${datei}: Overpass gibt nichts her`);
}
for (const g of gebiete) {
  const G = JSON.parse(fs.readFileSync(`${DATEN}/kacheln/${g}/gebiet.json`)), stufe = (z) => G.stufen.filter((s) => s.z === z), k13 = stufe(13).map(kasten), k12 = stufe(12).map(kasten), k15 = stufe(15).map(kasten);
  const kopf = "[out:json][timeout:180][maxsize:400000000];";
  await hole(`${g}-leitungen.json`, `${kopf}(${k13.map((k) => `way["power"~"^(line|minor_line)$"](${k});way["aerialway"](${k});`).join("")});out body geom qt;(${k13.map((k) => `node["aerialway"~"^(pylon|station)$"](${k});node["power"="tower"](${k});`).join("")});out body qt;`);
  await hole(`${g}-gipfel.json`, `${kopf}(${k12.map((k) => `node["natural"="peak"]["name"](${k});node["mountain_pass"="yes"]["name"](${k});`).join("")});out body qt;`);
  await hole(`${g}-zaeune.json`, `${kopf}(${k15.map((k) => `way["barrier"~"^(fence|wall|hedge)$"](${k});`).join("")});out body geom qt;`);
}
