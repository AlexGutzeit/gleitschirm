// waerme.mjs – Wärmekarte des Bodens für die Thermik: welcher Teil der Sonnenstrahlung heizt die Luft, und wie rau ist der Boden?
// Aus der WorldCover-Klassenkarte (bedeckung.png, vorher werkzeug/bedeckung.mjs) je z12-Kachel 64×64 Felder (≈ 104 m):
//   luft/boden/12/x/y.u8, drei Lagen zu je 4096 Byte, je Feld zweimal 4 Bit (oben | unten):
//   1. Wärmeanteil (0…15 → 0…0,60) | Waldanteil (0…15 → 0…1)   2. Wasseranteil | Kanten   3. bebaut | Fels und Geröll
//   Kanten: wie viel Waldrand, Ufer und Ortsrand durch das Feld läuft (15 = eine klare Kante quer durch). Dort löst sich die warme Bodenluft ab: Der Wind hebt
//   sie an den Bäumen, über dem kühlen Wasser verliert sie den Halt. Locker gestreute Bäume geben keine Kante. (Bis 31.12.2026 gab es nur die erste Lage.)
// Aufruf: node werkzeug/waerme.mjs [gebiet]
//
// Wärmeanteil = Grundwert je Bodenart (fühlbare Wärme / einfallende Sonnenstrahlung): Wald 0,34, Wiese 0,24, Acker 0,28, bebaut 0,36, Fels und Geröll 0,42,
// Wasser 0,03, Schnee und Eis 0, Feuchtgebiet 0,12. Was davon je Monat, Höhe und Tageszeit wirklich in der Luft ankommt (Wiesen im Sommer nur gut die Hälfte,
// Wald etwas mehr), rechnet spiel/js/kern/luft/feld.js (waermeAnteil) mit den belegten Werten; die Karte braucht sich dafür nicht zu ändern.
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
  const [kx, ky] = s.split("/").map(Number), d = new Uint8Array(64 * 64 * 3);
  for (let j = 0; j < 64; j++) for (let i = 0; i < 64; i++) {
    // ein Feld = 8×8 Werte der Klassenkarte (256 je z13-Kachel)
    let w = 0, wald = 0, m = 0, nass = 0, stadt = 0, fels = 0, kWald = 0, kUfer = 0, kOrt = 0;
    for (let b = 0; b < 8; b += 2) for (let a = 0; a < 8; a += 2) {
      const x = (kx * 2 - st.x[0]) * 256 + i * 8 + a, y = (ky * 2 - st.y[0]) * 256 + j * 8 + b;
      if (x < 0 || y < 0 || x >= NX || y >= NY) continue;
      const k = klasse(x, y); w += WAERME[k] ?? 0.28; if (k === 10) wald++; m++;
    }
    // Kanten: Wechsel zwischen Nachbarwerten (13 m) nach Osten und Süden; eine gerade Kante quer durchs Feld gibt acht
    const kl = (x, y) => (x < 0 || y < 0 || x >= NX || y >= NY ? 0 : klasse(x, y));
    for (let b = 0; b < 8; b++) for (let a = 0; a < 8; a++) {
      const x = (kx * 2 - st.x[0]) * 256 + i * 8 + a, y = (ky * 2 - st.y[0]) * 256 + j * 8 + b, k = kl(x, y); if (!k) continue;
      nass += k === 80; stadt += k === 50; fels += k === 60;
      for (const q of [kl(x + 1, y), kl(x, y + 1)]) { if (!q || q === k) continue; if ((q === 10) !== (k === 10)) kWald++; else if ((q === 80) !== (k === 80)) kUfer++; else if ((q === 50) !== (k === 50)) kOrt++; }
    }
    if (!m) { w = 0.3; m = 1; }
    const p = kWald + 0.8 * kUfer + 0.5 * kOrt, kante = Math.min(1, p / 10) * (1 - 0.6 * Math.min(1, Math.max(0, (p - 22) / 30)));
    d[4096 + j * 64 + i] = Math.round(nass / 64 * 15) << 4 | Math.round(kante * 15); d[8192 + j * 64 + i] = Math.round(stadt / 64 * 15) << 4 | Math.round(fels / 64 * 15);
    summe += w / m; felder++;
    d[j * 64 + i] = Math.min(15, Math.round(w / m / 0.04)) << 4 | Math.round(wald / m * 15);
  }
  mkdirSync(`${AUS}/luft/boden/12/${kx}`, { recursive: true });
  writeFileSync(`${AUS}/luft/boden/12/${kx}/${ky}.u8`, d); n++;
}
console.log(`${gebiet}: ${n} Kacheln (${n * 12} KB), Wärmeanteil im Mittel ${(summe / felder).toFixed(3)}`);
