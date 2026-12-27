// eichen.mjs – Flugmodell in ruhiger Luft vermessen: Trimm, Polare, Beschleuniger, Kurven, Abriss.
// Aufruf: node test/eichen.mjs [einstellwinkel | fest]  (ohne Angabe: Einstellwinkel für die Trimmfahrt suchen)
import { SCHIRME, PILOT } from "../spiel/js/kern/schirm-daten.js";
import { baueSchirm, startZustand, schritt, messwerte } from "../spiel/js/kern/flugmodell.js";
import { lageWinkel } from "../spiel/js/kern/mathe.js";
const d = structuredClone(SCHIRME.codexL);
const ruhig = () => ({ x: 0, y: 0, z: 0 });
const DT = 1 / 150;
function fliege(S, ein, sek, z0) {
  const z = z0 || startZustand(S, { x: 0, y: 1200, z: 0 }, 0, 10.8);
  for (let t = 0; t < sek; t += DT) schritt(S, z, typeof ein === "function" ? ein(z.t) : ein, ruhig, DT);
  return z;
}
function mittel(S, ein, sek = 40, mess = 10) {
  const z = fliege(S, ein, sek - mess);
  let f = 0, vz = 0, dr = 0, n = 0, roll = 0;
  for (let t = 0; t < mess; t += DT) { schritt(S, z, ein, ruhig, DT); const m = messwerte(S, z, ruhig); f += m.fahrt; vz += m.vario; dr += m.drehrate; roll += lageWinkel(z.qq).roll; n++; }
  return { fahrt: f / n * 3.6, sinken: -vz / n, drehrate: dr / n, roll: roll / n, z };
}
const arg = process.argv[2];
if (arg === "fest") { /* Wert aus schirm-daten.js */ }
else if (arg) d.einstellwinkel = +arg;
else {
  // Einstellwinkel so suchen, dass die Trimmfahrt stimmt
  let lo = -6, hi = 8;
  for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; d.einstellwinkel = m; const S = baueSchirm(d, PILOT); const r = mittel(S, {}, 30, 8); if (r.fahrt > d.ziel.trimm) lo = m; else hi = m; }
  d.einstellwinkel = +((lo + hi) / 2).toFixed(3);
}
const S = baueSchirm(d, PILOT);
console.log(`Einstellwinkel ${d.einstellwinkel}°  Bogen phiTip ${(S.phiTip * 57.3).toFixed(1)}°  proj. Spannweite ${S.spannweiteProj.toFixed(2)} m  proj. Fläche ${S.flaecheProj.toFixed(2)} m²  cRoot ${S.cRoot.toFixed(2)} m  Masse ${S.masse}`);
console.log("Massenmatrix-Diagonale (starr):", S.Mrb.map((r, i) => r[i].toFixed(0)).join(" "), " Schein:", S.Ma.map((r, i) => r[i].toFixed(0)).join(" "));
console.log("\nBremse  Fahrt km/h  Sinken m/s  Gleitzahl  Abriss");
for (const b of [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0]) {
  const r = mittel(S, { bremseL: b, bremseR: b });
  console.log(`${b.toFixed(1).padStart(5)}  ${r.fahrt.toFixed(1).padStart(9)}  ${r.sinken.toFixed(2).padStart(9)}  ${(r.fahrt / 3.6 / r.sinken).toFixed(1).padStart(8)}  ${r.z.abrissAnteil.toFixed(2)}  klapp ${r.z.geklappt.toFixed(2)}`);
}
console.log("\nBeschl. Fahrt km/h  Sinken m/s  Gleitzahl");
for (const b of [0.25, 0.5, 0.75, 1.0]) {
  const r = mittel(S, { beschleuniger: b });
  console.log(`${b.toFixed(2).padStart(5)}  ${r.fahrt.toFixed(1).padStart(9)}  ${r.sinken.toFixed(2).padStart(9)}  ${(r.fahrt / 3.6 / r.sinken).toFixed(1).padStart(8)}  klapp ${r.z.geklappt.toFixed(2)}`);
}
console.log("\nKurve: Bremse innen/außen, Gewicht → Drehrate °/s, 360° in s, Roll °, Sinken");
for (const [bi, ba, g] of [[0.2, 0, 0], [0.35, 0, 0], [0.5, 0, 0], [0.35, 0.1, 0.6], [0.3, 0.1, 1], [0, 0, 1], [0.7, 0, 1]]) {
  const r = mittel(S, { bremseL: ba, bremseR: bi, gewicht: g }, 40, 12);
  console.log(`innen ${bi} außen ${ba} Gewicht ${g}:  ${r.drehrate.toFixed(1)} °/s  ${(360 / Math.abs(r.drehrate)).toFixed(1)} s  Roll ${r.roll.toFixed(1)}°  Sinken ${r.sinken.toFixed(2)}  Fahrt ${r.fahrt.toFixed(1)}`);
}
