// boe_bremse.mjs – Eine einzelne Abwindböe auf die linke Hälfte (oder die ganze Kappe): Ab welcher Stärke klappt es, und was bringt die Bremse? Nach DHV-Info 186 verhindert sofortiges Nachziehen den Klapper oder macht
// ihn kleiner. Gesucht ist je Verhalten die Böe (m/s), ab der mehr als 20 % der Kappe einfallen. Aufruf: node test/boe_bremse.mjs [schirm,…] [Länge m,…] [halb|ganz]
import { SCHIRME, pilotFuer } from "../spiel/js/kern/schirm-daten.js"; import { baueSchirm, startZustand, schritt } from "../spiel/js/kern/flugmodell.js";
const [arten = "epsilon,codexL", laengen = "10,20,40,80", art = "halb"] = process.argv.slice(2), DT = 1 / 150;
/** Pilot, der die Bremsen aktiv führt (DHV-Info 186): Fällt der Steuerdruck auf einer Seite ab, zieht er dort sofort nach, bis er wieder wie gewohnt ist. verzug (s): überrascht rund 0,4, vorgewarnt rund 0,1; ab, bis: nur in dieser Zeit */
function aktiver(S, verzug, ab = 0, bis = 1e9) {
  const spur = [], h = [0.08, 0.08]; let gewohnt = null; return (t, z) => { const P = [0, 0], F = [0, 0]; if (z.alpha) for (let i = 0; i < S.N; i++) { const s = S.stuecke[i], k = s.seite < 0 ? 0 : 1, v = Math.hypot(z.vb.x, z.vb.y, z.vb.z); P[k] += Math.max(0, z.alpha[i] + 0.06 + 0.19 * (z._dB?.[i] || 0)) * v * v * s.S * z.f[i]; F[k] += s.S; }
    const p = [P[0] / F[0], P[1] / F[1]], m = (p[0] + p[1]) / 2; gewohnt = gewohnt === null ? m : gewohnt + (m - gewohnt) * DT / 4; spur.push(p.map((x) => x / gewohnt)); const w = spur[Math.max(0, spur.length - 1 - Math.round(verzug / DT))]; if (t < ab || t > bis) { h[0] = h[1] = 0.08; return h; }
    for (const k of [0, 1]) { const soll = Math.min(0.6, Math.max(0, 0.08 + 1.1 * (1 - w[k]))); h[k] += Math.max(-2.5 * DT, Math.min(2.5 * DT, soll - h[k])); } return h; };
}
const RUHE = 8, ab = 60;      // s Anlauf; die Böe beginnt ab Meter 60 nach dem Anlauf
function flug(S, w0, L, mach) {
  const z = startZustand(S, { x: 0, y: 1500, z: 0 }, 0), steuer = mach(); let weg0 = 0, an = false, m = 0, tB = null, amin = 9;
  const luft = (p) => { const s = weg0 - p.z - ab; if (!an || s < 0 || s > L) return { x: 0, y: 0, z: 0 }; const quer = art === "ganz" ? 1 : 0.5 * (1 - Math.tanh((p.x - z.p.x) / 1)); return { x: 0, y: -w0 * 0.5 * (1 - Math.cos(2 * Math.PI * s / L)) * quer, z: 0 }; };
  for (let t = 0; t < RUHE + 16; t += DT) { if (!an && t >= RUHE) { an = true; weg0 = z.p.z; } const s = weg0 - z.p.z - ab; if (an && tB === null && s > 0) tB = t; const b = steuer(t, z, tB === null ? -1 : t - tB); schritt(S, z, { bremseL: b[0], bremseR: b[1] }, luft, DT); m = Math.max(m, z.geklappt); for (let i = 0; i < S.N; i++) amin = Math.min(amin, z.alpha[i] * 57.3); } return { m, amin };
}
const grenze = (S, L, mach) => { let u = 0.5, o = 16; if (flug(S, o, L, mach).m < 0.2) return NaN; for (let k = 0; k < 9; k++) { const q = (u + o) / 2; if (flug(S, q, L, mach).m > 0.2) o = q; else u = q; } return o; };
for (const id of arten.split(",")) { const S = baueSchirm(SCHIRME[id], pilotFuer(SCHIRME[id]), { stuecke: 24 }); const fest = (l, r = l) => () => () => [l, r], impuls = (b, von) => () => (t, z, s) => (s > von && s < 2.5 ? [b, art === "ganz" ? b : 0] : [0, 0]);
  const V = [["Hände oben", fest(0)], ["ständig 20 %", fest(0.2)], ["ständig 35 %", fest(0.35)], ["zieht 0,1 s nach Beginn 35 %", impuls(0.35, 0.1)], ["zieht 0,4 s nach Beginn 35 %", impuls(0.35, 0.4)], ["aktiv, überrascht (0,4 s)", () => aktiver(S, 0.4)], ["aktiv, vorgewarnt (0,1 s)", () => aktiver(S, 0.1)]];
  const G0 = new Map(laengen.split(",").map((l) => [l, grenze(S, +l, fest(0))])); console.log(`${id} (${art}), Grenze in m/s bei Böenlänge ${laengen.split(",").map((l) => `${l} m`.padStart(7)).join("")}`); for (const [n, f] of V) console.log(`  ${n.padEnd(32)}${laengen.split(",").map((l) => grenze(S, +l, f).toFixed(1).padStart(7)).join("")}   Klapper bei 15 % stärkerer Böe ${laengen.split(",").map((l) => `${(100 * flug(S, 1.15 * G0.get(l), +l, f).m).toFixed(0)} %`.padStart(6)).join("")}`); }
