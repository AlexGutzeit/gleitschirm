// wald.mjs – Waldkarte je z15-Kachel aus ESA WorldCover 10 m 2021 v200 (CC BY 4.0).
// Liest per HTTP-Teilabruf nur den Ausschnitt des Gebiets aus der 3°-Kachel (Cloud-optimiertes GeoTIFF auf AWS) und hält ihn
// unter quellen/worldcover/ vor. Ausgabe: kacheln/<gebiet>/wald/15/x/y.u8 mit 128×128 Werten (Zeile 0 = Nord, ≈ 6,4 m je Wert):
// Anteil Baumbedeckung (Klasse 10) 0…250, aus 3×3 Stichproben je Wert. Dazu wald-z15.pgm als Übersicht zur Sichtprüfung.
// Hat die z15-Stufe mehrere Rechtecke (Region), wird je Rechteck ein eigener Ausschnitt geladen; die Übersicht deckt die Hülle ab.
// Aufruf: node werkzeug/wald.mjs [gebiet]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { kachelZuLat, kachelZuLon, stufenHuelle } from "./geo.mjs";
import { worldcover } from "./worldcover.mjs";

const gebiet = process.argv[2] || "koessen";
const DATEN = process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`;
const AUS = `${DATEN}/kacheln/${gebiet}`;
const stufen = JSON.parse(readFileSync(`${AUS}/stufen.json`, "utf8")), rechtecke = stufen.filter((s) => s.z === 15);
const st = stufenHuelle(stufen, 15);
const Z = 15, M = 128, SUB = 3;
// je Rechteck ein Ausschnitt (bei nur einem Rechteck derselbe Zwischenspeicher wie früher)
const teile = [];
for (const [i, r] of rechtecke.entries()) {
  const lonMin = kachelZuLon(r.x[0], Z) - 0.002, lonMax = kachelZuLon(r.x[1] + 1, Z) + 0.002;
  const latMax = kachelZuLat(r.y[0], Z) + 0.002, latMin = kachelZuLat(r.y[1] + 1, Z) - 0.002;
  teile.push({ r, klasse: await worldcover(gebiet, rechtecke.length > 1 ? `-r${i}` : "", lonMin, lonMax, latMin, latMax) });
}

// Mosaik zur Sichtprüfung (32 Werte je Kachel)
const NX = st.x[1] - st.x[0] + 1, NY = st.y[1] - st.y[0] + 1, V = 32;
const mosaik = new Uint8Array(NX * V * NY * V);
let summe = 0, n = 0, dateien = 0;
const fertig = new Set();
for (const { r, klasse } of teile) for (let y = r.y[0]; y <= r.y[1]; y++) for (let x = r.x[0]; x <= r.x[1]; x++) {
  if (fertig.has(x * 65536 + y)) continue;
  fertig.add(x * 65536 + y);
  const karte = new Uint8Array(M * M);
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    let baum = 0;
    for (let b = 0; b < SUB; b++) for (let a = 0; a < SUB; a++) {
      const fx = x + (i + (a + 0.5) / SUB) / M, fy = y + (j + (b + 0.5) / SUB) / M;
      if (klasse(kachelZuLat(fy, Z), kachelZuLon(fx, Z)) === 10) baum++;
    }
    const v = Math.round(250 * baum / (SUB * SUB));
    karte[j * M + i] = v; summe += v; n++;
  }
  mkdirSync(`${AUS}/wald/${Z}/${x}`, { recursive: true });
  writeFileSync(`${AUS}/wald/${Z}/${x}/${y}.u8`, karte); dateien++;
  for (let j = 0; j < V; j++) for (let i = 0; i < V; i++)
    mosaik[((y - st.y[0]) * V + j) * NX * V + (x - st.x[0]) * V + i] = karte[(j * M / V) * M + i * M / V];
}
writeFileSync(`${AUS}/wald-z15.pgm`, Buffer.concat([Buffer.from(`P5 ${NX * V} ${NY * V} 255\n`), Buffer.from(mosaik)]));
console.log(`${dateien} Kacheln, Waldanteil im Gebiet ${(100 * summe / (250 * n)).toFixed(1)} %`);
