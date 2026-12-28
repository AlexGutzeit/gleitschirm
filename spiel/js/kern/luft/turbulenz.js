// turbulenz.js – vorgerechneter Würfel voll Turbulenz: drei Windkomponenten, quellenfrei, Wirbelgrößen nach Kolmogorow. Ohne three.js.
//
// Natürliche Turbulenz verteilt ihre Energie nach dem Gesetz E(k) ~ k^(−5/3): große Wirbel tragen am meisten, kleine zittern nur. Der
// Würfel entsteht im Wellenzahlraum (zufällige Phasen, jede Welle steht senkrecht auf ihrer Ausbreitung → keine Quellen und Senken) und
// wird mit einer schnellen Fourier-Rücktransformation in den Raum gebracht. Er ist nahtlos kachelbar; die mittlere Streuung je
// Komponente ist 1, die örtliche Stärke liefert atmosphaere.js. Der Wind trägt den Würfel mit (Taylors „eingefrorene“ Turbulenz).
import { zufall } from "../mathe.js";

const N = 64, L3 = N * N * N;

function fft(re, im, off, schritt, n) {       // Rücktransformation, Länge n (Zweierpotenz), an Ort und Stelle
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { const p = off + i * schritt, q = off + j * schritt; let t = re[p]; re[p] = re[q]; re[q] = t; t = im[p]; im[p] = im[q]; im[q] = t; } }
  for (let l = 2; l <= n; l <<= 1) {
    const w = 2 * Math.PI / l, cr = Math.cos(w), ci = Math.sin(w);
    for (let i = 0; i < n; i += l) { let ur = 1, ui = 0; for (let k = 0; k < l / 2; k++) {
      const p = off + (i + k) * schritt, q = p + l / 2 * schritt, vr = re[q] * ur - im[q] * ui, vi = re[q] * ui + im[q] * ur;
      re[q] = re[p] - vr; im[q] = im[p] - vi; re[p] += vr; im[p] += vi; const t = ur * cr - ui * ci; ui = ur * ci + ui * cr; ur = t; } }
  }
}

/** groesste: größte Wellenlänge im Würfel als Anteil der Kantenlänge; Rückgabe Float32Array [ux, uy, uz, …] */
export function turbulenzWuerfel(seed = 5) {
  const zz = zufall(seed), R = [0, 1, 2].map(() => new Float32Array(L3)), I = [0, 1, 2].map(() => new Float32Array(L3));
  const gauss = () => Math.sqrt(-2 * Math.log(1 - zz())) * Math.cos(2 * Math.PI * zz());
  for (let c = 0; c < N; c++) for (let b = 0; b < N; b++) for (let a = 0; a < N; a++) {
    const kx = a <= N / 2 ? a : a - N, ky = b <= N / 2 ? b : b - N, kz = c <= N / 2 ? c : c - N, k = Math.hypot(kx, ky, kz);
    if (k < 0.9 || k > N / 2 - 1) continue;
    // Energie je Welle ~ k^(−5/3) / (4πk²); unterhalb der größten Wirbel (k < 1,5) etwas weniger
    const amp = Math.pow(k, -11 / 6) * (k < 1.5 ? 0.8 : 1), q = (c * N + b) * N + a;
    for (let t = 0; t < 2; t++) {
      let v = [gauss(), gauss(), gauss()]; const p = (v[0] * kx + v[1] * ky + v[2] * kz) / (k * k);
      v = [v[0] - p * kx, v[1] - p * ky, v[2] - p * kz];             // senkrecht zur Wellenrichtung → quellenfrei
      for (let d = 0; d < 3; d++) (t ? I : R)[d][q] = v[d] * amp;
    }
  }
  const aus = new Float32Array(L3 * 3);
  for (let d = 0; d < 3; d++) {
    const r = R[d], i = I[d];
    for (let c = 0; c < N; c++) for (let b = 0; b < N; b++) fft(r, i, (c * N + b) * N, 1, N);
    for (let c = 0; c < N; c++) for (let a = 0; a < N; a++) fft(r, i, c * N * N + a, N, N);
    for (let b = 0; b < N; b++) for (let a = 0; a < N; a++) fft(r, i, b * N + a, N * N, N);
    let s = 0; for (let q = 0; q < L3; q++) s += r[q] * r[q]; s = 1 / Math.sqrt(s / L3);
    for (let q = 0; q < L3; q++) aus[q * 3 + d] = r[q] * s;
  }
  return aus;
}

/** Wert an der Stelle (x, y, z) in Zellen, wird zu ziel addiert (Gewicht g) */
export function lesTurbulenz(T, x, y, z, g, ziel) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), u = x - i, v = y - j, w = z - k, M = N - 1;
  const a0 = i & M, a1 = (i + 1) & M, b0 = (j & M) * N, b1 = ((j + 1) & M) * N, c0 = (k & M) * N * N, c1 = ((k + 1) & M) * N * N;
  const p = [c0 + b0 + a0, c0 + b0 + a1, c0 + b1 + a0, c0 + b1 + a1, c1 + b0 + a0, c1 + b0 + a1, c1 + b1 + a0, c1 + b1 + a1];
  const u1 = 1 - u, v1 = 1 - v, w1 = 1 - w, W = [u1 * v1 * w1, u * v1 * w1, u1 * v * w1, u * v * w1, u1 * v1 * w, u * v1 * w, u1 * v * w, u * v * w];
  let sx = 0, sy = 0, sz = 0;
  for (let q = 0; q < 8; q++) { const o = p[q] * 3, f = W[q]; sx += T[o] * f; sy += T[o + 1] * f; sz += T[o + 2] * f; }
  ziel.x += sx * g; ziel.y += sy * g; ziel.z += sz * g;
}
export const WUERFEL = N;
