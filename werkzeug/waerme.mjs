// waerme.mjs – Wärmekarte des Bodens für die Thermik: welcher Teil der Sonnenstrahlung heizt die Luft, und wie rau ist der Boden?
// Aus der WorldCover-Klassenkarte (bedeckung.png, vorher werkzeug/bedeckung.mjs) je z12-Kachel 64×64 Felder (≈ 104 m):
//   luft/boden/12/x/y.u8, je Feld ein Byte: obere 4 Bit Wärmeanteil (0…15 → 0…0,60), untere 4 Bit Waldanteil (0…15 → 0…1).
// Aufruf: node werkzeug/waerme.mjs [gebiet]
//
// Wärmeanteil = fühlbare Wärme / einfallende Sonnenstrahlung an einem Schönwettertag im Sommer (Größenordnung aus Energiebilanzen;
// ANNAHME im Einzelwert): Nadelwald 0,34 (dunkel, verdunstet mäßig), Almwiese 0,24 (verdunstet viel), Acker 0,28, bebaut 0,36,
// Fels und Geröll 0,42 (trocken), Wasser 0,03, Schnee und Eis 0, Feuchtgebiet 0,12.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { stufenKacheln, stufenHuelle } from "./geo.mjs";

const gebiet = process.argv[2] || "koessen";
const DATEN = process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`;
const AUS = `${DATEN}/kacheln/${gebiet}`, stufen = JSON.parse(readFileSync(`${AUS}/stufen.json`, "utf8")), st = stufenHuelle(stufen, 13);
const WAERME = { 10: 0.34, 20: 0.30, 30: 0.24, 40: 0.28, 50: 0.36, 60: 0.42, 70: 0, 80: 0.03, 90: 0.12, 95: 0.2, 100: 0.3 };

// bedeckung.png (selbst geschrieben: Graustufen, Filter 0)
const png = readFileSync(`${AUS}/bedeckung.png`), NX = png.readUInt32BE(16), NY = png.readUInt32BE(20), idat = [];
for (let o = 8; o < png.length;) { const l = png.readUInt32BE(o); if (png.toString("latin1", o + 4, o + 8) === "IDAT") idat.push(png.subarray(o + 8, o + 8 + l)); o += 12 + l; }
const roh = inflateSync(Buffer.concat(idat)), klasse = (x, y) => roh[y * (NX + 1) + 1 + x];

const z12 = new Set(stufenKacheln(stufen, 13).map(([x, y]) => `${x >> 1}/${y >> 1}`));
let n = 0, summe = 0, felder = 0;
for (const s of z12) {
  const [kx, ky] = s.split("/").map(Number), d = new Uint8Array(64 * 64);
  for (let j = 0; j < 64; j++) for (let i = 0; i < 64; i++) {
    // ein Feld = 8×8 Werte der Klassenkarte (256 je z13-Kachel)
    let w = 0, wald = 0, m = 0;
    for (let b = 0; b < 8; b += 2) for (let a = 0; a < 8; a += 2) {
      const x = (kx * 2 - st.x[0]) * 256 + i * 8 + a, y = (ky * 2 - st.y[0]) * 256 + j * 8 + b;
      if (x < 0 || y < 0 || x >= NX || y >= NY) continue;
      const k = klasse(x, y); w += WAERME[k] ?? 0.28; if (k === 10) wald++; m++;
    }
    if (!m) { w = 0.3; m = 1; }
    summe += w / m; felder++;
    d[j * 64 + i] = Math.min(15, Math.round(w / m / 0.04)) << 4 | Math.round(wald / m * 15);
  }
  mkdirSync(`${AUS}/luft/boden/12/${kx}`, { recursive: true });
  writeFileSync(`${AUS}/luft/boden/12/${kx}/${ky}.u8`, d); n++;
}
console.log(`${gebiet}: ${n} Kacheln (${n * 4} KB), Wärmeanteil im Mittel ${(summe / felder).toFixed(3)}`);
