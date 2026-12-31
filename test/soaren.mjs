// soaren.mjs [gebiet] [Wind km/h] – dynamischer Hangaufwind ohne Thermik (früh um 6 im Juli): Wind quer auf lange Hänge. Wo trägt es, wie hoch über den Grat?
// Vergleich: Potentialströmung über einen Rücken – am Hang w ≈ U·sin(Neigung), am stärksten knapp vor und über der Kante, brauchbar bis etwa zur Hälfte
// der Hanghöhe über dem Grat (bei kräftigem Wind höher), vor dem Hang nimmt es mit dem Abstand rasch ab.
import { readFileSync, promises as fsp } from "node:fs";
import { Hoehen } from "../spiel/js/kern/gelaende-daten.js";
import { Luftdaten } from "../spiel/js/kern/luft/umgebung.js";
import { baueAtmosphaere } from "../spiel/js/kern/atmosphaere.js";
const geb = process.argv[2] || "koessen", kmh = +(process.argv[3] || 22), P = `${process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`}/kacheln/${geb}`;
const holen = async (p) => { const b = await fsp.readFile(`${P}/${p}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }, G = JSON.parse(readFileSync(`${P}/gebiet.json`)), H = new Hoehen(G, holen), D = new Luftdaten(H, holen);
const sp = G.startplaetze[+(process.env.PLATZ || 0)], m0 = H.geoZuWelt(sp.lat, sp.lon); await H.ladeUm(m0.x, m0.z, 7000, 13);
// Hänge suchen: Grat, davor 500–900 m Hang mit gleichmäßiger Neigung quer zu einer der acht Richtungen, seitlich ±300 m ähnlich
const h = (x, z) => H.hoehe(x, z, 13), L = [];
for (let x = m0.x - 4500; x <= m0.x + 4500; x += 125) for (let z = m0.z - 4500; z <= m0.z + 4500; z += 125) for (let q = 0; q < 8; q++) {
  const a = q * Math.PI / 4, ex = Math.sin(a), ez = -Math.cos(a), g = h(x, z), u = h(x + ex * 700, z + ez * 700), hoch = g - u; if (hoch < 280 || hoch > 600 || h(x - ex * 200, z - ez * 200) > g + 10 || h(x + ex * 1500, z + ez * 1500) > g - 200 || h(x + ex * 2500, z + ez * 2500) > g - 100) continue;
  let gut = 0; for (const s of [-450, -300, -150, 150, 300, 450]) { const X = x - ez * s, Z = z + ex * s; if (Math.abs(h(X, Z) - g) < 90 && h(X, Z) - h(X + ex * 700, Z + ez * 700) > 0.7 * hoch) gut++; } if (gut < 5) continue;
  if (L.every((o) => Math.hypot(o.x - x, o.z - z) > 1200)) L.push({ x, z, ex, ez, q, g, hoch }); }
console.log(`${geb}: ${L.length} Hänge, Wind ${kmh} km/h auf Grathöhe, ${process.env.UHR ? `${process.env.UHR} Uhr, nur der dynamische Anteil` : "6 Uhr (keine Thermik)"}`);
const YS = [30, 60, 120, 200, 300, 450], XS = [-200, -100, 0, 100, 200, 350, 500, 700], S = YS.map(() => XS.map(() => [])), WU = []; let neig = [];
for (const o of L.slice(0, 6)) {
  const A = baueAtmosphaere({ hoehen: H, daten: D, uhr: +(process.env.UHR || 6), seed: 3, wahl: { jahr: 2026, monat: 6, tag: 15, thermik: 1, labil: 0, wind: kmh / 3.6, windRichtung: o.q * 45, bezugHoehe: o.g, schneePlus: 0, turbulenz: 0 } }); await A.bereite({ x: o.x, y: o.g + 100, z: o.z });
  neig.push(o.hoch / 700); WU.push(Math.hypot(...Object.values(A.teile({ x: o.x + o.ex * 1500, y: o.g, z: o.z + o.ez * 1500 }, 0).wind)));
  YS.forEach((y, j) => XS.forEach((x, i) => { for (const s of [-200, 0, 200]) { const X = o.x + o.ex * x - o.ez * s, Z = o.z + o.ez * x + o.ex * s, b = H.hoehe(X, Z), Y = Math.max(o.g + y - 60, b + 25); S[j][i].push(A.teile({ x: X, y: Y, z: Z }, 0)[process.env.UHR ? "umgebung" : "w"]); } })); A.ende?.();
}
const mi = (a) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length), U = kmh / 3.6, hoch = mi(L.slice(0, 6).map((o) => o.hoch));
console.log(`mittlere Hanghöhe ${hoch.toFixed(0)} m auf 700 m, Neigung ${(Math.atan(mi(neig)) * 57.3).toFixed(0)}°, Wind im Anflug ${(mi(WU) * 3.6).toFixed(0)} km/h`);
console.log(`Aufwind (m/s); Abstand vor dem Grat (m, negativ = dahinter) →\n über Grat   ${XS.map((x) => String(x).padStart(6)).join("")}`); YS.forEach((y, j) => console.log(`${String(y - 60).padStart(6)} m     ${S[j].map((a) => mi(a).toFixed(1).padStart(6)).join("")}`));
let fehler = 0; const pruefe = (gut, t) => { console.log(`  ${gut ? "ok    " : "FEHLER"} ${t}`); if (!gut) fehler++; }, w = (y, x) => mi(S[YS.indexOf(y)][XS.indexOf(x)]), st = Math.sin(Math.atan(mi(neig)));
if (L.length) { const best = Math.max(...S.flat().map(mi)); pruefe(best > 0.55 * U * st && best < 1.5 * U * st, `bestes Steigen ${best.toFixed(1)} m/s, U·sin(Neigung) = ${(U * st).toFixed(1)}`); pruefe(w(120, 100) > 1.2, `60 m über dem Grat, 100 m davor: ${w(120, 100).toFixed(1)} m/s, das trägt`); pruefe(w(450, 100) < 0.75 * w(120, 100), `390 m über dem Grat nur noch ${w(450, 100).toFixed(1)} m/s`); pruefe(w(120, -200) < 0.5, `200 m hinter dem Grat ${w(120, -200).toFixed(1)} m/s`); }
process.exit(fehler ? 1 : 0);
