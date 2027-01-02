// Wind am Startplatz ohne Strömungsrechnung: liest eine Tafel, die werkzeug/startwind.mjs mit dem vollen Schichtmodell vorgerechnet hat
// (Hang- und Talwind unten, Höhenwind darüber, Lee, Durchmischung). Hier wird nur zwischen gerechneten Fällen gemittelt, nichts zusammengezählt,
// was nicht so gerechnet wurde. Gilt 25 m über dem Startplatz, gemittelt über zehn Minuten (ohne Böen und Ablösungen).
//
// Je Platz: RUHIG = ohne Höhenwind für 6 Monate × 6 Uhrzeiten (MEZ), WIND = 3 Lagen × 2 Stärken × 8 Richtungen. Ein Fall = [x, z] in m/s (x Ost, z Süd).
// misch = wie weit die Mischungsschicht über den Startplatz reicht (km, −1 … 1,5): Daran hängt, wie viel vom Höhenwind herunterkommt.
export const MONATE = [0, 2, 4, 6, 8, 10], STUNDEN = [8, 10, 12, 14, 16, 18], STAERKEN = [10, 22], RICHTUNGEN = 8;
/** Lagen für die Fälle mit Höhenwind: [Monat, Stunde MEZ] – Sommermittag, Sommermorgen, Wintermittag */
export const LAGEN = [[6, 13], [6, 8], [0, 12]];
export const FAELLE = MONATE.length * STUNDEN.length + LAGEN.length * STAERKEN.length * RICHTUNGEN;
const klemme = (x, a, b) => (x < a ? a : x > b ? b : x), R0 = MONATE.length * STUNDEN.length;

/** Ableser für einen Platz. w: Float32Array (FAELLE × 2), misch: Float32Array (R0 + LAGEN), ruheLage: Wind ohne Höhenwind in den drei Lagen */
export function startwind(P, { monat, mez, grad, kmh, waerme = 1 }, aus = { x: 0, z: 0 }) {
  // ohne Höhenwind: zwischen Monaten (im Kreis) und Uhrzeiten
  const m = ((monat % 12) + 12) % 12 / 2, m0 = Math.floor(m), fm = m - m0, s = klemme((mez - STUNDEN[0]) / 2, 0, STUNDEN.length - 1), s0 = Math.min(STUNDEN.length - 2, Math.floor(s)), fs = s - s0;
  let x = 0, z = 0, q = 0;
  for (const [a, ga] of [[m0 % 6, 1 - fm], [(m0 + 1) % 6, fm]]) for (const [b, gb] of [[s0, 1 - fs], [s0 + 1, fs]]) { const g = ga * gb, k = a * STUNDEN.length + b; if (!g) continue; x += g * P.w[k * 2]; z += g * P.w[k * 2 + 1]; q += g * P.misch[k]; }
  const f = Math.cbrt(Math.max(0, waerme)); x *= f; z *= f; aus.misch = q;
  if (!(kmh > 0)) { aus.x = x; aus.z = z; return aus; }
  // mit Höhenwind: die gerechneten Lagen nach der Durchmischung gewichtet (die nächsten zählen am meisten)
  let g0 = 0, dx = 0, dz = 0; const r = (((grad % 360) + 360) % 360) / 360 * RICHTUNGEN, r0 = Math.floor(r) % RICHTUNGEN, fr = r - Math.floor(r);
  const winter = Math.cos((monat - 0.5) / 6 * Math.PI) * 0.5 + 0.5;      // 1 im Januar, 0 im Juli
  for (let l = 0; l < LAGEN.length; l++) {
    const dq = (q - P.misch[R0 + l]) / 0.45, dj = (winter - (LAGEN[l][0] === 0 ? 1 : 0)) / 0.6, g = 1 / (0.02 + dq * dq + dj * dj); g0 += g;
    const bei = (st, c) => { const k = R0 + (l * STAERKEN.length + st) * RICHTUNGEN; return (P.w[(k + r0) * 2 + c] * (1 - fr) + P.w[(k + (r0 + 1) % RICHTUNGEN) * 2 + c] * fr) - P.ruhe[l * 2 + c]; };
    for (const c of [0, 1]) { const a = bei(0, c), b = bei(1, c), d = kmh <= STAERKEN[0] ? a * kmh / STAERKEN[0] : a + (b - a) * (Math.min(kmh, 45) - STAERKEN[0]) / (STAERKEN[1] - STAERKEN[0]); if (c) dz += g * d; else dx += g * d; }
  }
  aus.x = x + dx / g0; aus.z = z + dz / g0; return aus;
}
/** Kann man dort starten? 2 = gut, 1 = grenzwertig, 0 = nein. w in m/s, richtung = wohin der Hang schaut (Grad) */
export function startbar(w, richtung) {
  const U = Math.hypot(w.x, w.z) * 3.6, rel = Math.abs(((Math.atan2(-w.x, w.z) * 180 / Math.PI - richtung + 900) % 360) - 180);
  if (U > 34) return 0; if (U < 4) return 2; if (rel > 90) return U < 6 ? 1 : 0; return U > 28 || rel > 60 && U > 6 ? 1 : 2;
}

/** fertige Tafel (kacheln/uebersicht/startwind.json + .bin): platz(gebiet, name) → Fälle dieses Platzes oder null */
export class Startwindtafel {
  constructor(kopf, bin) { this.k = kopf; this.b = new Int8Array(bin); this.wo = new Map(kopf.plaetze.map((n, i) => [n, i])); this.da = new Map(); if (this.b.length < kopf.plaetze.length * kopf.bytes) throw new Error("Windtafel unvollständig"); }
  platz(gebiet, name) {
    const s = `${gebiet}|${name}`, i = this.wo.get(s); if (i === undefined) return null; let P = this.da.get(s); if (P) return P;
    const ab = i * this.k.bytes, nW = FAELLE * 2, nR = LAGEN.length * 2, nM = R0 + LAGEN.length, teil = (o, n, f) => Float32Array.from({ length: n }, (_, j) => this.b[ab + o + j] * f);
    P = { w: teil(0, nW, 0.25), ruhe: teil(nW, nR, 0.25), misch: teil(nW + nR, nM, 0.02) }; this.da.set(s, P); return P;
  }
}
/** Höhenwind, der in der Höhe „bezug“ eingestellt ist, umgerechnet auf die Höhe eines anderen Startplatzes: nach oben stärker und nach rechts gedreht (wie in luft/schichtung.js) */
export function aufHoehe(grad, kmh, von, nach) { const d = klemme((nach - von) / 1000, -2, 2); return { grad: grad + 4 * d, kmh: kmh * (d < 0 ? 1 + 0.2 * d : 1 + 0.27 * d) }; }
