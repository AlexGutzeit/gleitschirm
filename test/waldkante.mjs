// waldkante.mjs – Wind an Waldrand, Baumreihe und Haus: gegen die Formel, dann als Flug. Steigt man vor und über einer Waldkante, und wie sieht es dahinter aus?
import { Umfeld } from "../spiel/js/kern/umfeld.js";
import { baueHindernisse, baueKanten } from "../spiel/js/kern/luft/hindernis.js";
let fehler = 0; const pruefe = (gut, text) => { console.log(`  ${gut ? "ok    " : "FEHLER"} ${text}`); if (!gut) fehler++; };
const KG = 1000, H = { weltZuKachel: (x, z) => ({ fx: x / KG + 100, fy: z / KG + 100 }) };
// Bäume 25 m hoch alle 6 m, von x = 0 bis tiefe, 900 m breit; Wind aus Westen (nach +x)
function welt(tiefe, haus = false) {
  const U = new Umfeld(H); if (haus) { U.setzeHaeuser(1, [{ cx: 6, cz: 500, ax: 1, az: 0, a: 6, b: 9, u: 0, e: 7, tan: 0.5, ut: 0.5, ug: 0.5, form: "flach" }]); return U; }
  for (let k = 0; k <= Math.floor((tiefe - 1) / KG); k++) { const L = []; for (let x = 3; x < tiefe; x += 6) for (let z = 53; z < 950; z += 6) if (Math.floor(x / KG) === k) L.push(x - k * KG, 0, z, 25, 3.2); U.setzeBaeume((100 + k) * 100000 + 100, { x: k * KG, z: 0 }, KG, L, [], 5); }
  return U;
}
const U = 7, tafel = (W, xs, ys, was) => { console.log(`  Höhe \\ x   ${xs.map((x) => String(x).padStart(6)).join("")}`); for (const y of ys) console.log(`  ${String(y).padStart(5)} m    ${xs.map((x) => W(x, 500, y, U, 0)[was].toFixed(was === "w" ? 1 : 2).padStart(6)).join("")}`); };
// Vor dem Wald Luv: Steigen. Hinter dem Wald Lee: Sinken, und zwar überall bis über die Wipfel (Alex, 31.12.2026)
function lee(W, rand, was) {
  let hoch = -9, wo = "", tief = 0; for (let x = rand + 12; x <= rand + 200; x += 6) for (const y of [4, 8, 15, 22, 28]) { const w = W(x, 500, y, U, 0).w; if (w > hoch) { hoch = w; wo = `${x - rand} m dahinter, ${y} m hoch`; } tief = Math.min(tief, w); }
  pruefe(hoch < 0.05, `${was}: dahinter steigt es nirgends (höchster Wert ${hoch.toFixed(2)} m/s, ${wo}), stärkstes Sinken ${tief.toFixed(1)} m/s`);
  let auf = 0, ab = 0; for (let x = -700; x <= rand + 700; x += 3) { const w = W(x, 500, 28, U, 0).w * 3; if (w > 0) auf += w; else ab -= w; } pruefe(ab < 1.35 * auf && ab > 0.6 * auf, `Bilanz in 28 m Höhe: ${auf.toFixed(0)} m²/s hinauf, ${ab.toFixed(0)} hinunter (U · H = ${U * 25})`);
}
const xs = [-120, -80, -50, -30, -15, 0, 15, 30, 60, 120], ys = [80, 60, 45, 35, 28, 15];
{ const W = baueHindernisse(welt(900)); console.log(`Großer Wald ab x = 0, 25 m hoch, Wind 25 km/h darauf zu: Aufwind (m/s)`); tafel(W, xs, ys, "w");
  const an = (y) => U * 25 / Math.PI / y; pruefe(Math.abs(W(0, 500, 40, U, 0).w - an(40)) < 0.25, `über der Kante in 40 m: ${W(0, 500, 40, U, 0).w.toFixed(2)} m/s, Formel für die Stufe ${an(40).toFixed(2)}`);
  pruefe(W(-5, 500, 35, U, 0).w > 1.15 && W(-5, 500, 70, U, 0).w < 1.0, "Soaren trägt knapp über den Wipfeln, 45 m darüber nicht mehr"); pruefe(W(-100, 500, 35, U, 0).w < 0.4, "100 m davor trägt nichts"); pruefe(W(-5, 500, 35, 4, 0).w < 1.1, "bei 14 km/h Wind reicht es nicht"); }
{ const W = baueHindernisse(welt(24)), x2 = [-60, -20, 10, 40, 80, 130, 200, 300, 450]; console.log("Baumreihe, 24 m tief, 25 m hoch: Aufwind (m/s)"); tafel(W, x2, [60, 40, 28, 15, 5], "w"); console.log("  Wind geschwächt um"); tafel(W, x2, [40, 28, 15, 5], "schutz"); console.log("  zusätzliche Böen (m/s)"); tafel(W, x2, [60, 40, 28, 15, 5], "sigma");
  pruefe(W(80, 500, 10, U, 0).schutz > 0.3 && W(80, 500, 25, U, 0).sigma > 0.6, "80 m dahinter: Windschatten und Wirbel"); pruefe(W(250, 500, 20, U, 0).sigma < 0.6 * W(80, 500, 25, U, 0).sigma, "250 m dahinter deutlich ruhiger"); pruefe(W(50, 500, 6, U, 0).schutz > 0.65 && W(50, 500, 6, U, 0).schutz < 1, "hinter der durchlässigen Reihe am Boden stark gebremst, aber keine feste Rückströmung"); lee(W, 24, "Baumreihe"); }
{ const T = 300, W = baueHindernisse(welt(T)), x2 = [-60, -20, 0, 20, 50, 80, 130, 200, 300].map((x) => x + T); console.log(`Wind weht aus einem ${T} m tiefen Wald heraus (Waldrand bei x = ${T}): Aufwind (m/s)`); tafel(W, x2, [80, 60, 40, 28, 15, 5], "w"); lee(W, T, "Waldrand im Lee"); pruefe(W(T + 40, 500, 5, U, 0).schutz > 1.02, `40 m dahinter weht es am Boden mit ${(3.6 * U * 0.6 * (W(T + 40, 500, 5, U, 0).schutz - 1)).toFixed(1)} km/h zurück (Leerotor)`); }
{ const W = baueHindernisse(welt(0, true)), x2 = [-30, -10, 5, 20, 40, 70, 120]; console.log("Einzelnes Haus 12 × 18 m, 7 m hoch: Aufwind, Böen"); tafel(W, x2, [25, 12, 5], "w"); tafel(W, x2, [25, 12, 5], "sigma"); pruefe(W(5, 500, 20, U, 0).w < 0.6, "ein Haus trägt niemanden"); }
// Toplanden: scharfe und runde Kante, 80 m hoch, dahinter eben; Wind 25 km/h von vorn
{ const scharf = { hoehe: (x) => (x > 0 ? 500 : 500 + 1.0 * Math.max(-80, x)) }, rund = { hoehe: (x) => (x > 0 ? 500 : 500 - 80 * (1 - Math.exp(-((x / 160) ** 2)))) }, A = baueKanten(scharf), B = baueKanten(rund);
  console.log("Hochfläche hinter 80 m hoher Kante: Wind geschwächt um, in 10 m Höhe"); console.log(`  m hinter der Kante ${[20, 60, 120, 200, 300, 400, 500].map((x) => String(x).padStart(6)).join("")}`); for (const [t, K] of [["scharf", A], ["rund  ", B]]) console.log(`  ${t}             ${[20, 60, 120, 200, 300, 400, 500].map((x) => K(x, 0, 10, U, 0).schutz.toFixed(2).padStart(6)).join("")}`);
  pruefe(A(120, 0, 10, U, 0).schutz > 0.4 && A(120, 0, 25, U, 0).sigma > 0.6, "scharfe Kante: 120 m dahinter Lee und Wirbel"); pruefe(A(500, 0, 10, U, 0).schutz < 0.05, "500 m dahinter weht es wieder"); pruefe(A(330, 0, 10, 4, 0).schutz < 0.1, "bei 15 km/h schon nach dem Vierfachen landbar"); pruefe(B(120, 0, 10, U, 0).schutz < 0.05, "runde Schulter: kein Lee"); }
console.log(fehler ? `${fehler} FEHLER` : "alles ok"); process.exit(fehler ? 1 : 0);
