// tinitaly_dgm.mjs – TINITALY 1.1 (INGV, ganz Italien, 10 m, CC BY 4.0) für ein Gebiet holen.
// Aufruf: node werkzeug/tinitaly_dgm.mjs <gebiet>
// Legt je 10 × 10 km (EPSG:32632, volle 10 000 m) eine Datei quellen/tinitaly/E<km>_N<km>.u16 ab: 1000 × 1000 Uint16, Zeile 0 = Nord,
// Wert = (h + 500)·10, 0 = keine Daten. Die Ablage ist gemeinsam für alle Gebiete; was da ist, wird nicht neu geholt.
// Geholt wird die Fläche der z13-Rechtecke. Der Dienst (GeoServer-WCS) antwortet gelegentlich mit 502, darum Wiederholung; eine Anfrage
// nach der anderen. Nennung: Tarquini S., I. Isola, M. Favalli, A. Battistini, G. Dotta (2023), https://doi.org/10.13127/tinitaly/1.1
import "./rohdaten.mjs";
import { fromArrayBuffer } from "geotiff";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { wgsZuUtm, kachelZuLat, kachelZuLon, latZuKachel, lonZuKachel } from "./geo.mjs";

const gebiet = process.argv[2]; if (!gebiet) throw new Error("Aufruf: node werkzeug/tinitaly_dgm.mjs <gebiet>");
const G = JSON.parse(readFileSync(new URL(`./gebiete/${gebiet}.json`, import.meta.url)));
const ZIEL = `${process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`}/quellen/tinitaly`; mkdirSync(ZIEL, { recursive: true });
const WCS = "https://tinitaly.pi.ingv.it/TINItaly_1_1/wcs?service=WCS&version=2.0.1&request=GetCoverage&coverageId=TINItaly_1_1__tinitaly_dem&format=image/geotiff";
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const felder = new Set();
for (const s of G.stufen.filter((s) => s.z === 13)) {
  const x0 = Math.floor(lonZuKachel(s.lon[0], 13)), x1 = Math.floor(lonZuKachel(s.lon[1], 13)) + 1, y0 = Math.floor(latZuKachel(s.lat[1], 13)), y1 = Math.floor(latZuKachel(s.lat[0], 13)) + 1;
  for (let i = 0; i <= 60; i++) for (let j = 0; j <= 60; j++) {
    const [E, N] = wgsZuUtm(kachelZuLat(y0 + (y1 - y0) * j / 60, 13), kachelZuLon(x0 + (x1 - x0) * i / 60, 13));
    for (const [a, b] of [[-200, -200], [200, 200], [-200, 200], [200, -200]]) felder.add(`${Math.floor((E + a) / 10000) * 10}_${Math.floor((N + b) / 10000) * 10}`);
  }
}
const liste = [...felder].map((f) => f.split("_").map(Number)).filter(([e, n]) => !existsSync(`${ZIEL}/E${e}_N${n}.u16`)), t0 = Date.now();
console.log(`${felder.size} Felder zu 10 × 10 km, ${liste.length} fehlen`);
let k = 0, leer = 0;
for (const [e, n] of liste) {
  let puffer = null, draussen = false;
  for (let v = 0; v < 6 && !puffer; v++) {
    try {
      const a = await fetch(`${WCS}&subset=E(${e * 1000},${e * 1000 + 10000})&subset=N(${n * 1000},${n * 1000 + 10000})`, { headers: { "User-Agent": "gleitschirm-sim-datenkette" }, signal: AbortSignal.timeout(60000) });
      if (a.ok && (a.headers.get("content-type") || "").includes("tiff")) puffer = await a.arrayBuffer();
      else { const txt = await a.text(); if (/outside|InvalidSubsetting|Empty intersection/i.test(txt)) { draussen = true; break; } console.log(`  E${e} N${n}: ${a.status} ${txt.replace(/\s+/g, " ").slice(0, 120)}`); await pause(3000 * (v + 1)); }
    } catch (f) { console.log(`  E${e} N${n}: ${f.message}`); await pause(3000 * (v + 1)); }
  }
  const aus = new Uint16Array(1e6);
  if (puffer) {
    const im = await (await fromArrayBuffer(puffer)).getImage(), [d] = await im.readRasters(), [w, s, o, no] = im.getBoundingBox(), B = im.getWidth(), H = im.getHeight();
    if (Math.abs((o - w) / B - 10) > 1e-6) throw new Error("Auflösung ist nicht 10 m");
    const di = Math.round((w - e * 1000) / 10), dj = Math.round((n * 1000 + 10000 - no) / 10);      // Rand des Datensatzes: Fenster kann kleiner sein
    for (let j = 0; j < H; j++) for (let i = 0; i < B; i++) { const v = d[j * B + i], a = j + dj, b = i + di; if (v > -400 && a >= 0 && a < 1000 && b >= 0 && b < 1000) aus[a * 1000 + b] = Math.round((v + 500) * 10); }
  } else if (!draussen) throw new Error(`E${e} N${n}: Dienst antwortet nicht, später noch einmal`);      // sonst gälte das Feld für immer als leer
  else leer++;
  writeFileSync(`${ZIEL}/E${e}_N${n}.u16`, Buffer.from(aus.buffer));
  if (++k % 20 === 0) console.log(`  ${k}/${liste.length} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  await pause(250);
}
console.log(`fertig, ${leer} ohne Daten, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
