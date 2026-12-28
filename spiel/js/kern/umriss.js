// umriss.js – Rechnen mit Gebäudeumrissen (Punkte [x, z] in m) und Dachformen, ohne three.js: gemeinsam für Häuser, Bauwerke und Hindernisse.

export const flaeche = (P) => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
export function huelle(P) {
  const S = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const kr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], hi = [];
  for (const p of S) { while (lo.length >= 2 && kr(lo.at(-2), lo.at(-1), p) <= 0) lo.pop(); lo.push(p); }
  for (let i = S.length - 1; i >= 0; i--) { const p = S[i]; while (hi.length >= 2 && kr(hi.at(-2), hi.at(-1), p) <= 0) hi.pop(); hi.push(p); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}
export const innen = (P, x, z) => {
  let ja = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [xi, zi] = P[i], [xj, zj] = P[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) ja = !ja;
  }
  return ja;
};
// kleinstes umschließendes Rechteck: Mitte, Einheitsachse (lange Seite), halbe Längen a ≥ b
export function rechteck(P) {
  const H = huelle(P);
  let best = null;
  for (let i = 0; i < H.length; i++) {
    const [x0, z0] = H[i], [x1, z1] = H[(i + 1) % H.length], l = Math.hypot(x1 - x0, z1 - z0);
    if (l < 1e-6) continue;
    const ux = (x1 - x0) / l, uz = (z1 - z0) / l;
    let s0 = 1e9, s1 = -1e9, t0 = 1e9, t1 = -1e9;
    for (const [x, z] of H) { const s = x * ux + z * uz, t = -x * uz + z * ux; s0 = Math.min(s0, s); s1 = Math.max(s1, s); t0 = Math.min(t0, t); t1 = Math.max(t1, t); }
    const A = (s1 - s0) * (t1 - t0);
    if (!best || A < best.A) best = { A, ux, uz, s0, s1, t0, t1 };
  }
  return best;
}
// Rechteck aus dem Achsensystem (ux, uz) und Grenzen s0..s1, t0..t1 → { cx, cz, ax, az, a, b } mit a längs (ax, az) ≥ b
export function alsTeil(ux, uz, s0, s1, t0, t1) {
  const sm = (s0 + s1) / 2, tm = (t0 + t1) / 2, cx = ux * sm - uz * tm, cz = uz * sm + ux * tm;
  const hs = (s1 - s0) / 2, ht = (t1 - t0) / 2;
  return hs >= ht ? { cx, cz, ax: ux, az: uz, a: hs, b: ht } : { cx, cz, ax: -uz, az: ux, a: ht, b: hs };
}
/** Dach als kleinste von mehreren Ebenen y = a·x + b·z + c: Satteldach 2, Walm 4, einseitiger Walm 3, Pult- und Flachdach 1 */
export function ebenen(t, P) {
  const R = rechteck(P), T = alsTeil(R.ux, R.uz, R.s0, R.s1, R.t0, R.t1), dh = t.f - t.o; let { cx, cz, ax, az, a, b } = T;
  if (dh < 0.05 || t.dach === "flat") return [[0, 0, t.f]];
  const e = (nx, nz, c0, steil) => [nx * steil, nz * steil, c0 - (nx * cx + nz * cz) * steil], w = (t.ri ?? 0) * Math.PI / 180, r = [Math.sin(w), -Math.cos(w)];      // Himmelsrichtung → (Ost, Süd)
  if (t.dach === "skillion") { const s = P.map((p) => (p[0] - cx) * r[0] + (p[1] - cz) * r[1]), s0 = Math.min(...s), s1 = Math.max(...s), k = dh / Math.max(0.5, s1 - s0); return [e(-r[0], -r[1], t.o + s1 * k, k)]; }
  if (t.dach === "side_hipped" && t.ri != null) {
    if (Math.abs(r[0] * ax + r[1] * az) < 0.7071) [ax, az, a, b] = [-az, ax, b, a];
    const s = r[0] * ax + r[1] * az < 0 ? -1 : 1, k = dh / b; return [e(-az, ax, t.f, k), e(az, -ax, t.f, k), e(-ax * s, -az * s, t.o + a * k, k)];
  }
  if (t.quer) [ax, az, a, b] = [-az, ax, b, a];
  const k = dh / b, E = [e(-az, ax, t.f, k), e(az, -ax, t.f, k)];
  if (t.dach === "hipped") E.push(e(ax, az, t.o + a * k, k), e(-ax, -az, t.o + a * k, k)); else if (t.dach === "pyramidal") E.push(e(ax, az, t.f, dh / a), e(-ax, -az, t.f, dh / a));
  return E;
}
/** Dachhöhe an einer Stelle */
export const hoch = (E, x, z) => { let y = Infinity; for (const [a, b, c] of E) y = Math.min(y, a * x + b * z + c); return y; };
