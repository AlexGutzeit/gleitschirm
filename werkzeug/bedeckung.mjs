// bedeckung.mjs – Bodenbedeckung für das ganze feine Gebiet (z13-Ausdehnung) aus ESA WorldCover 10 m 2021 v200 (CC BY 4.0).
// Gebraucht von farbe.py: In schattigen Partien des Orthofotos steckt keine verlässliche Farbe mehr (Latschen und Fels im Schatten sehen
// gleich blaugrau aus); mit der Klasse je Ort bekommt Vegetation ihren Farbton zurück, Fels bleibt grau.
// Ausgabe: kacheln/<gebiet>/bedeckung.png – Graustufenbild mit der WorldCover-Klasse (10 Baum, 20 Gebüsch, 30 Grasland, 40 Acker,
// 50 bebaut, 60 kahl/spärlich, 70 Schnee/Eis, 80 Wasser, 90 Feuchtgebiet, 95 Mangrove, 100 Moos/Flechten), 256 Werte je z13-Kachel
// (≈ 13 m), Zeile 0 = Nordrand der obersten z13-Kachel, Web-Mercator wie die Kacheln. Hat die z13-Stufe mehrere Rechtecke,
// deckt das Bild ihre Hülle ab. Reicht das Gebiet über mehrere WorldCover-Kacheln, werden die Ausschnitte zusammengesetzt.
// Aufruf: node werkzeug/bedeckung.mjs [gebiet]
import { readFileSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { kachelZuLat, kachelZuLon, stufenHuelle } from "./geo.mjs";
import { worldcover } from "./worldcover.mjs";

const gebiet = process.argv[2] || "koessen";
const DATEN = process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`;
const AUS = `${DATEN}/kacheln/${gebiet}`;
const st = stufenHuelle(JSON.parse(readFileSync(`${AUS}/stufen.json`, "utf8")), 13);
const Z = 13, V = 256;
const lonMin = kachelZuLon(st.x[0], Z) - 0.002, lonMax = kachelZuLon(st.x[1] + 1, Z) + 0.002;
const latMax = kachelZuLat(st.y[0], Z) + 0.002, latMin = kachelZuLat(st.y[1] + 1, Z) - 0.002;
const klasse = await worldcover(gebiet, "-z13", lonMin, lonMax, latMin, latMax);

const NX = (st.x[1] - st.x[0] + 1) * V, NY = (st.y[1] - st.y[0] + 1) * V;
const aus = new Uint8Array(NX * NY), zahl = {};
const lons = Float64Array.from({ length: NX }, (_, i) => kachelZuLon(st.x[0] + (i + 0.5) / V, Z));
for (let j = 0; j < NY; j++) {
  const lat = kachelZuLat(st.y[0] + (j + 0.5) / V, Z);
  for (let i = 0; i < NX; i++) {
    const k = klasse(lat, lons[i]);
    aus[j * NX + i] = k; zahl[k] = (zahl[k] || 0) + 1;
  }
}
// PNG (Graustufen, 8 Bit) ohne Zusatzpaket
const crcTab = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTab[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const stueck = (typ, daten) => { const l = Buffer.alloc(4); l.writeUInt32BE(daten.length); const td = Buffer.concat([Buffer.from(typ), daten]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const kopf = Buffer.alloc(13); kopf.writeUInt32BE(NX, 0); kopf.writeUInt32BE(NY, 4); kopf[8] = 8; kopf[9] = 0;
const zeilen = Buffer.alloc(NY * (NX + 1));
for (let j = 0; j < NY; j++) { zeilen[j * (NX + 1)] = 0; Buffer.from(aus.buffer, j * NX, NX).copy(zeilen, j * (NX + 1) + 1); }
writeFileSync(`${AUS}/bedeckung.png`, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), stueck("IHDR", kopf), stueck("IDAT", deflateSync(zeilen, { level: 9 })), stueck("IEND", Buffer.alloc(0))]));
const n = NX * NY;
console.log(`bedeckung.png ${NX}×${NY}:`, Object.entries(zahl).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}: ${(100 * v / n).toFixed(1)} %`).join(", "));
