// haeuser.mjs – Hauslogik ohne Browser prüfen: Zerlegung an Musterformen, dann alle echten Umrisse (Bauweg, Dreiecke, Zeit).
// Aufruf: node test/haeuser.mjs
import { readFileSync, readdirSync } from "node:fs";
import { _pruefen } from "../spiel/js/welt/haeuser.js";
const { rechteck, zerlege, alsTeil, bauart, flaeche, Puffer, kiste } = _pruefen;

const formen = {
  rechteck: [[0, 0], [12, 0], [12, 9], [0, 9]],
  L: [[0, 0], [16, 0], [16, 8], [8, 8], [8, 18], [0, 18]],
  T: [[0, 0], [24, 0], [24, 8], [16, 8], [16, 20], [8, 20], [8, 8], [0, 8]],
  schraegesL: null,
};
const dreh = (P, w) => P.map(([x, z]) => [x * Math.cos(w) - z * Math.sin(w) + 100, x * Math.sin(w) + z * Math.cos(w) + 50]);
formen.schraegesL = dreh(formen.L, 0.6);
for (const [name, P] of Object.entries(formen)) {
  const R = rechteck(P), A = Math.abs(flaeche(P)), recht = A / R.A;
  const teile = recht >= 0.86 ? [alsTeil(R.ux, R.uz, R.s0, R.s1, R.t0, R.t1)] : zerlege(P, R);
  const fl = teile ? teile.reduce((s, T) => s + 4 * T.a * T.b, 0) : 0;
  console.log(`${name.padEnd(12)} Fläche ${A.toFixed(0)} m², Rechteckigkeit ${recht.toFixed(2)}, Teile ${teile?.length ?? "–"}:`,
    teile?.map((T) => `${(2 * T.a).toFixed(1)}×${(2 * T.b).toFixed(1)}`).join(", "), `(Summe ${fl.toFixed(0)} m²)`);
}
// Außenseiten: jede Dreiecksnormale (aus der Reihenfolge) muss zur gewünschten Normale passen
{
  const pf = new Puffer(), T = alsTeil(1, 0, -6, 6, -4.5, 4.5);
  const bau = { art: 3, He: 6, tanP: 0.5, ueT: 1.2, ueG: 1 };
  kiste(pf, T, -2.5, 6, 6, bau, [1, 1, 1], [0.4, 0.3, 0.3], 0.5, 0);
  let falsch = 0;
  for (let i = 0; i < pf.p.length; i += 9) {
    const a = pf.p.slice(i, i + 3), b = pf.p.slice(i + 3, i + 6), c = pf.p.slice(i + 6, i + 9);
    const e1 = b.map((v, k) => v - a[k]), e2 = c.map((v, k) => v - a[k]);
    const g = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const n = pf.n.slice(i, i + 3);
    if (g[0] * n[0] + g[1] * n[1] + g[2] * n[2] < 0) falsch++;
  }
  console.log(`Satteldachhaus: ${pf.dreiecke} Dreiecke, falsch herum: ${falsch}`);
}
// alle echten Umrisse
const D = `${process.env.HOME}/.local/share/gleitschirm-daten/kacheln/koessen/haus/15`;
const g = 824, f = g / 8192;
let n = 0, wege = { rechteck: 0, zerlegt: 0, halle: 0, notfall: 0 }, teileSumme = 0, dreiecke = 0, maxT = 0;
const t0 = performance.now();
for (const x of readdirSync(D)) for (const datei of readdirSync(`${D}/${x}`)) {
  const t1 = performance.now();
  const j = JSON.parse(readFileSync(`${D}/${x}/${datei}`, "utf8"));
  const pf = new Puffer();
  for (const [typ, stock, hoehe, dach, , fl] of j.g) {
    const P = []; for (let i = 0; i < fl.length; i += 2) P.push([fl[i] * f, fl[i + 1] * f]);
    const A = Math.abs(flaeche(P)); if (A < 4) continue;
    const R = rechteck(P); n++;
    const recht = A / R.A, ganz = alsTeil(R.ux, R.uz, R.s0, R.s1, R.t0, R.t1);
    let teile = recht >= 0.86 ? [ganz] : zerlege(P, R);
    if (recht >= 0.86) wege.rechteck++; else if (teile) wege.zerlegt++; else if (A > 500) { wege.halle++; continue; } else { wege.notfall++; teile = [ganz]; }
    let s = 1; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const bau = bauart(typ, stock, hoehe, dach, A, ganz.b, r);
    for (const T of teile) kiste(pf, T, -2.5, bau.He, bau.He, bau, [1, 1, 1], [0.5, 0.5, 0.5], 0.5, 0);
    teileSumme += teile.length;
  }
  dreiecke += pf.dreiecke; maxT = Math.max(maxT, performance.now() - t1);
}
console.log(`${n} Gebäude: ${JSON.stringify(wege)}, im Mittel ${(teileSumme / (n - wege.halle)).toFixed(2)} Teile, ${(dreiecke / 1000).toFixed(0)}k Dreiecke gesamt`);
console.log(`Rechenzeit gesamt ${(performance.now() - t0).toFixed(0)} ms, langsamste Kachel ${maxT.toFixed(1)} ms`);
