// feld.js – Strömungsfeld um den Piloten: aus Gelände, Sonne, Schichtung und Höhenwind ein massetreues 3D-Windfeld samt Hangwindschicht,
// Ablösestellen der Thermik und Lee-Zonen. Reine Rechnung auf Zahlenfeldern (läuft im Hintergrund-Arbeiter und in Node).
//
// Gitter: n×n Säulen mit dx Metern, darüber Schichten mit dy Metern. Das Gelände schneidet die Zellen an (Flächenanteile je Zellwand),
// durch Fels geht nichts. x = Ost, z = Süd, y = oben; Zelle (i, k, j): i nach Osten, j nach Süden, k nach oben.
//
// Ablauf
//  1. Sonne je Zelle mit Bergschatten → fühlbare Wärme nach Bodenart, Hangneigung und Schnee; Wald und Fels speichern (Verzug 1,5 h).
//  2. Hangwind: Die warme Luft gleitet den Hang hinauf und sammelt unterwegs Wärme. Von unten nach oben wird jeder Zelle der Wärmestrom
//     der darunterliegenden zugeschlagen. Geschwindigkeit nach dem Schichtmodell von Mahrt (1982), wie in CALMET/WindNinja:
//     S = (W·g·sinα / (ρ·cp·T·C))^⅓, W = Wärmestrom je Meter Hangbreite. Messwerte: 1–5 m/s, 20–200 m dick (Zardi & Whiteman 2013).
//     Im Schatten und abends dasselbe umgekehrt: Kaltluft fließt ab (dünner, wenig Reibung).
//  3. Ablösung: an Kanten, wo der Hang flacher wird, an Graten, Gipfeln und vor kalten Flächen (Wasser, Schnee) verlässt die warme Luft
//     den Hang. Benachbarte Ablösungen laufen zu einem Schlauch zusammen → Fußpunkte der Thermik mit ihrem Wärmestrom.
//  4. Anfangsfeld: Höhenwind (im Tal abgeschirmt, der Talrichtung nach geführt), Talwind, Lee-Zonen hinter Graten fast ohne Wind
//     (Ablösung, leichte Gegenströmung; Ansatz wie Röckles Nachlaufzonen).
//  5. Massenerhalt: kleinste Änderung des Anfangsfelds, sodass überall gleich viel Luft hinein- wie herausströmt (Sasaki-Verfahren wie
//     WindNinja): Potentialgleichung mit den Quellen und Senken der Hangwindschicht und der Schläuche. Stabile Luft weicht seitlich
//     aus statt hinüber (kleineres K senkrecht). Daraus folgen Hangaufwind, Düsen, Absinken über der Talmitte am Tag, Aufsteigen am Abend.
import { klemme, glatt } from "../mathe.js";
import { einstrahlung } from "../sonne.js";
import { schneeAnteil } from "../jahreszeit.js";
import { G, CP, RHO } from "./schichtung.js";
import { steige, umkehr, DZB } from "./bart.js";

const T0 = 288;
const MINDEST = 1.2e7;                           // W: weniger Wärme gibt keinen eigenen Schlauch
const NB = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

/** weiches, ortsfestes Rauschen −1…1 mit 700 m Maschenweite */
function ortsgunst(x, z) {
  const h = (a, b) => { let k = Math.imul(a, 374761393) ^ Math.imul(b, 668265263); k = Math.imul(k ^ (k >>> 13), 1103515245); return ((k ^ (k >>> 16)) >>> 0) / 2147483648 - 1; };
  const u = x / 700, v = z / 700, i = Math.floor(u), j = Math.floor(v), a = glatt(0, 1, u - i), b = glatt(0, 1, v - j);
  return ((h(i, j) * (1 - a) + h(i + 1, j) * a) * (1 - b) + (h(i, j + 1) * (1 - a) + h(i + 1, j + 1) * a) * b) * 1.25;
}

// ------------------------------------------------------------------ 1. Sonne, Schatten, Wärme
function sonneAuf(F, richtung, klar) {
  const { n, dx, hm, nx: gx, nz: gz } = F, I = new Float32Array(n * n);
  if (richtung.y <= 0.01) return I;
  const l = Math.hypot(richtung.x, richtung.z), sx = richtung.x / (l || 1), sz = richtung.z / (l || 1), tan = richtung.y / (l || 1e-3);
  let hMax = -1e9; for (let k = 0; k < n * n; k++) if (hm[k] > hMax) hMax = hm[k];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i, h = hm[k];
    // Strahl zur Sonne: liegt das Gelände darüber?
    let frei = 1;
    for (let s = 1.5; s < 1.5 * n; s += 1 + s * 0.03) {
      const y = h + s * dx * tan; if (y > hMax) break;
      const a = i + sx * s, b = j + sz * s; if (a < 0 || b < 0 || a > n - 1 || b > n - 1) break;
      const ia = Math.min(n - 2, a | 0), ib = Math.min(n - 2, b | 0), u = a - ia, v = b - ib, q = ib * n + ia;
      const hg = (hm[q] * (1 - u) + hm[q + 1] * u) * (1 - v) + (hm[q + n] * (1 - u) + hm[q + n + 1] * u) * v;
      frei = Math.min(frei, klemme(1 - (hg - y) / 40, 0, 1)); if (frei <= 0) break;
    }
    const nl = Math.hypot(gx[k], 1, gz[k]), nn = { x: -gx[k] / nl, y: 1 / nl, z: -gz[k] / nl };
    const voll = einstrahlung(nn, richtung, h), dif = einstrahlung({ x: -richtung.x, y: -richtung.y, z: -richtung.z }, richtung, h);
    // auf die Grundfläche bezogen: der geneigte Hang ist um 1/n.y größer als seine Projektion
    I[k] = (frei * voll + (1 - frei) * Math.min(voll, dif + 0.10 * voll)) * klar * Math.min(2, nl);
  }
  return I;
}

// ------------------------------------------------------------------ 2./3. Hangwindschicht und Ablösung
/** vz = +1: Aufwind der geheizten Hänge; −1: Kaltluftabfluss. waerme: W je Zelle (≥ 0) */
function hangschicht(F, waerme, vz) {
  const { n, dx, hm } = F, N = n * n;
  const ord = F.ordnung;                                       // Zellen nach Höhe aufsteigend
  const W = new Float64Array(N), Hu = new Float64Array(N);     // durchlaufender Wärmestrom (W), wärmegewichtete Fußhöhe
  const frei = new Float32Array(N), S = new Float32Array(N), D = new Float32Array(N), ex = new Float32Array(N), ez = new Float32Array(N);
  const C = vz > 0 ? 0.65 : 0.10;                              // Reibung + Einmischung: tags kräftige Durchmischung (ANNAHME), nachts gering
  const gew = new Float64Array(8);
  for (let m = 0; m < N; m++) {
    const k = vz > 0 ? ord[m] : ord[N - 1 - m], i = k % n, j = (k - i) / n, h = hm[k];
    const eigen = waerme[k]; let w = W[k] + eigen; if (!(w > 0)) continue;
    const fuss = W[k] > 0 ? (Hu[k] * W[k] + h * eigen) / w : h;
    // Nachbarn in Fließrichtung, Gewicht nach Gefälle
    let sum = 0, gx = 0, gz = 0, smax = 0, weiter = 0;
    for (let q = 0; q < 8; q++) {
      gew[q] = 0; const a = i + NB[q][0], b = j + NB[q][1]; if (a < 0 || b < 0 || a >= n || b >= n) continue;
      const l = q & 1 ? Math.SQRT2 : 1, s = vz * (hm[b * n + a] - h) / (l * dx); if (s <= 0) continue;
      const g = Math.pow(s, 1.5) * (q & 1 ? 0.71 : 1); gew[q] = g; sum += g; if (s > smax) smax = s; weiter++;
      gx += NB[q][0] / l * g; gz += NB[q][1] / l * g;
    }
    const gl = Math.hypot(gx, gz), steil = Math.min(1.6, Math.hypot(F.nx[k], F.nz[k])), sinA = steil / Math.hypot(1, steil);
    // Schicht: Geschwindigkeit und Dicke
    const jeM = w / dx, strecke = Math.abs(h - fuss) / Math.max(0.08, sinA) + dx * 0.5;
    S[k] = Math.min(vz > 0 ? 5 : 4, Math.cbrt(jeM * G * sinA / (RHO * CP * T0 * C)));
    D[k] = vz > 0 ? klemme(22 + 0.055 * strecke, 22, 160) : klemme(8 + 0.035 * strecke, 8, 70);
    if (gl > 0) { ex[k] = gx / gl; ez[k] = gz / gl; }
    // Ablösung (nur warme Luft): flacher werdender Hang, Grat, flaches Gelände, kalte Fläche voraus
    let f = 0;
    if (vz > 0) {
      f = 0.05;
      if (!sum) f = 1;
      else {
        // Neigung ein Stück weiter oben
        const a = klemme(Math.round(i + gx / (gl || 1) * 1.6), 0, n - 1), b = klemme(Math.round(j + gz / (gl || 1) * 1.6), 0, n - 1), o = b * n + a;
        const oben = Math.hypot(F.nx[o], F.nz[o]);
        f += 0.65 * glatt(0.06, 0.42, steil - oben) * glatt(0.12, 0.35, steil);
        f += 0.45 * (1 - glatt(1, 3, weiter)) + 0.18 * (1 - glatt(0.04, 0.16, steil));
        f += 0.45 * glatt(0.55, 0.95, 1 - F.waermeRoh[o] / Math.max(20, F.waermeRoh[k]));
        f = Math.min(1, f);
      }
      frei[k] = w * f; w *= 1 - f;
    }
    if (sum && w > 0) for (let q = 0; q < 8; q++) if (gew[q]) { const o = (j + NB[q][1]) * n + i + NB[q][0], t = w * gew[q] / sum; Hu[o] = (Hu[o] * W[o] + fuss * t) / (W[o] + t); W[o] += t; }
  }
  return { S, D, ex, ez, frei, W };
}

// ------------------------------------------------------------------ Fußpunkte der Schläuche
/** Benachbarte Ablösungen laufen zusammen: Abstand der Schläuche ≈ 0,42-mal die Tiefe der Konvektion über der Stelle (über Graten dicht,
 *  über dem Talboden weit; in der Ebene misst man rund 1,5·zi für die ganz großen Schläuche, viele kleinere dazwischen: nach Allen 2006 nimmt die aufsteigende Luft 10–13 % der Fläche ein). */
function fusspunkte(F, frei, stand, vorher) {
  const { n, dx, hm, x0, z0 } = F, rest = Float32Array.from(frei), liste = [], N = n * n;
  const oben = Math.max(stand.zi, stand.lcl < stand.zi ? stand.zi : 0), abst = (h) => klemme(0.42 * (oben - h), 340, 1000);
  // Summen über Quadrate schnell aus einer laufenden Flächensumme
  const sat = new Float64Array((n + 1) * (n + 1));
  for (let j = 0; j < n; j++) { let z = 0; for (let i = 0; i < n; i++) { z += rest[j * n + i]; sat[(j + 1) * (n + 1) + i + 1] = sat[j * (n + 1) + i + 1] + z; } }
  const kasten = (i, j, r) => { const a = Math.max(0, i - r), b = Math.min(n, i + r + 1), c = Math.max(0, j - r), d = Math.min(n, j + r + 1), m = n + 1; return sat[d * m + b] - sat[c * m + b] - sat[d * m + a] + sat[c * m + a]; };
  const kand = []; for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { const k = j * n + i; if (hm[k] > oben - 150) continue; const r = Math.max(1, Math.round(0.35 * abst(hm[k]) / dx)), v = kasten(i, j, r) + 6 * rest[k]; if (v > 1e7) kand.push([v, k]); }
  kand.sort((a, b) => b[0] - a[0]);
  const summe = (k, r, tu) => { const i = k % n, j = (k - i) / n, m = Math.ceil(r / dx); let s = 0; for (let b = -m; b <= m; b++) for (let a = -m; a <= m; a++) { const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= n || y >= n || (a * a + b * b) * dx * dx > r * r) continue; const q = y * n + x; s += rest[q]; if (tu) tu(q); } return s; };
  // Schwerpunkt der Ablösung um die Zelle k, der höhere Teil zählt mehr (die Luft läuft hangauf zusammen)
  const mitte = (k, r) => {
    let hMax = -1e9, sx = 0, sz = 0, sw = 0; const Q = summe(k, r, (q) => { if (rest[q] > 0 && hm[q] > hMax) hMax = hm[q]; }); if (Q < 0.7 * MINDEST) return null;
    summe(k, r, (q) => { const w = rest[q] * Math.exp((hm[q] - hMax) / 90); sx += (q % n + 0.5) * w; sz += (Math.floor(q / n) + 0.5) * w; sw += w; });
    return { Q, x: x0 + sx / sw * dx, z: z0 + sz / sw * dx, h: hm[Math.min(n - 1, Math.floor(sz / sw)) * n + Math.min(n - 1, Math.floor(sx / sw))] };
  };
  // Bekannte Auslöser zuerst: Ein Bart bleibt an seinem Ort, solange dort noch 70 % der Mindestwärme ankommen; mit der Sonne wandert er
  // höchstens 30 m je Neuberechnung (zwei Minuten). Sonst spränge er dem Piloten beim Kurbeln weg. (weit: in gemeinsamen Runden, je nach verstrichener Zeit)
  for (const v of vorher || []) {
    const i = Math.floor((v.x - x0) / dx), j = Math.floor((v.z - z0) / dx); if (v.umkehr || i < 1 || j < 1 || i > n - 2 || j > n - 2) continue;
    const k = j * n + i, A = abst(hm[k]), r = 0.6 * A; if (v.weit != null && liste.some((o) => Math.hypot(o.x - v.x, o.z - v.z) < 0.35 * (A + o.A))) continue;      // zwei Rechner fanden dieselbe Stelle: die ältere gilt
    const m = mitte(k, r); if (!m) continue;
    const s = Math.min(1, (v.weit ?? 30) / Math.max(1, Math.hypot(m.x - v.x, m.z - v.z)));
    summe(k, r, (q) => { rest[q] = 0; });
    liste.push({ x: v.x + (m.x - v.x) * s, z: v.z + (m.z - v.z) * s, h: v.h + (m.h - v.h) * s, Q: m.Q, A, id: v.id });
  }
  for (const [, k] of kand) {
    const A = abst(hm[k]), r = 0.6 * A; if (!(rest[k] > 0)) continue;
    const m = mitte(k, r); if (!m || m.Q < MINDEST) continue; const { Q, x: px, z: pz } = m;
    if (liste.some((t) => Math.hypot(t.x - px, t.z - pz) < 0.5 * (A + t.A))) continue;
    summe(k, r, (q) => { rest[q] = 0; });
    liste.push({ x: px, z: pz, h: m.h, Q, A });
  }
  return liste;
}

// ------------------------------------------------------------------ 5. Massenerhalt
/** Flächenanteile frei von Fels: ax (Wand zwischen i−1 und i), az, ay (Boden der Zelle), dazu Anfangsfeld → löst ∇·(K∇λ) = Quelle − ∇·u₀ */
function gitterBauen(F, n, dx, dy, ny, y0, ecken) {
  const e = n + 1, ax = new Float32Array(e * ny * n), az = new Float32Array(n * ny * e), ay = new Float32Array(n * (ny + 1) * n);
  const wand = (h1, h2, u, o) => { const lo = Math.min(h1, h2), hi = Math.max(h1, h2) + 1e-3;     // Anteil der Wand [u, o] über der Linie h1–h2
    const G1 = (y) => (y <= lo ? 0 : y >= hi ? (hi - lo) / 2 + (y - hi) : (y - lo) ** 2 / (2 * (hi - lo))); return (G1(o) - G1(u)) / (o - u); };
  const zu = (a) => (a < 0.06 ? 0 : a);                            // winzige Spalte zwischen Fels und Zellwand schließen, sonst pfeift es hindurch
  for (let k = 0; k < ny; k++) { const u = y0 + k * dy, o = u + dy;
    for (let j = 0; j < n; j++) for (let i = 0; i <= n; i++) ax[(k * n + j) * e + i] = zu(wand(ecken[j * e + i], ecken[(j + 1) * e + i], u, o));
    for (let j = 0; j <= n; j++) for (let i = 0; i < n; i++) az[(k * e + j) * n + i] = zu(wand(ecken[j * e + i], ecken[j * e + i + 1], u, o));
  }
  for (let k = 0; k <= ny; k++) { const y = y0 + k * dy; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = ecken[j * e + i], b = ecken[j * e + i + 1], c = ecken[(j + 1) * e + i], d = ecken[(j + 1) * e + i + 1];
    const lo = Math.min(a, b, c, d), hi = Math.max(a, b, c, d) + 1; ay[(k * n + j) * n + i] = zu(klemme((y - lo) / (hi - lo), 0, 1));
  } }
  return { n, ny, dx, dy, y0, ax, az, ay };
}

function loese(g, rhs, Kv, lam, runden, om) {
  // Zebra-Verfahren: Säulen im Schachbrett, je Säule senkrecht exakt gelöst (Thomas), waagrecht überrelaxiert.
  // Seiten und Deckel offen (λ = 0), Boden dicht.
  const { n, ny, dx, dy, ax, az, ay } = g, e = n + 1, nn = n * n;
  const cx = dy * dx / dx, cy = dx * dx / dy;                      // Wandfläche / Abstand
  const c = new Float64Array(ny), d = new Float64Array(ny);
  let rest = 0;
  for (let r = 0; r < runden; r++) {
    rest = 0;
    for (let farbe = 0; farbe < 2; farbe++) for (let j = 0; j < n; j++) for (let i = (j + farbe) & 1; i < n; i += 2) {
      const s = j * n + i;
      let start = 0; while (start < ny && ay[(start + 1) * nn + s] <= 0 && ax[(start * n + j) * e + i] + ax[(start * n + j) * e + i + 1] + az[(start * e + j) * n + i] + az[(start * e + j + 1) * n + i] <= 0) start++;
      let cAlt = 0, dAlt = 0;
      for (let k = start; k < ny; k++) {
        const m = k * nn + s;
        const w = ax[(k * n + j) * e + i] * cx, o = ax[(k * n + j) * e + i + 1] * cx, nd = az[(k * e + j) * n + i] * cx, sd = az[(k * e + j + 1) * n + i] * cx;
        const u = k > start ? ay[k * nn + s] * cy * Kv[k] : 0, t = ay[(k + 1) * nn + s] * cy * Kv[k + 1];
        const diag = w + o + nd + sd + u + t + 1e-9;
        let q = -rhs[m];
        if (i > 0) q += w * lam[m - 1]; if (i < n - 1) q += o * lam[m + 1]; if (j > 0) q += nd * lam[m - n]; if (j < n - 1) q += sd * lam[m + n];
        // diag·λ_k − u·λ_{k−1} − t·λ_{k+1} = q
        const nenner = diag - u * cAlt; cAlt = c[k] = (k < ny - 1 ? t : 0) / nenner; dAlt = d[k] = (q + u * dAlt) / nenner;
      }
      let v = 0;
      for (let k = ny - 1; k >= start; k--) { v = d[k] + (k < ny - 1 ? c[k] * v : 0); const m = k * nn + s, dl = v - lam[m]; lam[m] += om * dl; if (dl > rest) rest = dl; else if (-dl > rest) rest = -dl; }
    }
  }
  return rest;
}

/**
 * Eingabe E: { n, dx, x0, z0, ecken: Float32Array((n+1)²) Geländehöhen, boden: Uint8Array(n²) (Wärme/Wald), tal: Uint8Array(n²·4) (wie talwind.bin),
 *   sonne, sonneFrueher: {x,y,z}, schnee, stand: { zb, zi, thm, lcl, …, thetaTab: { y0, dy, v } }, wind: { tab: [[x, z], …], y0, dy }, talwind: Faktor, dy, vorher: [{ x, z, h, id, umkehr }], wolken: [{ x, z, R, voll, basis }] }
 */
export function rechneFeld(E) {
  const t0 = Date.now();
  const { n, dx, x0, z0, ecken } = E, e = n + 1, N = n * n;
  const F = { n, dx, x0, z0, hm: new Float32Array(N), nx: new Float32Array(N), nz: new Float32Array(N) };
  let hMin = 1e9, hMax = -1e9;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = ecken[j * e + i], b = ecken[j * e + i + 1], c = ecken[(j + 1) * e + i], d = ecken[(j + 1) * e + i + 1], k = j * n + i;
    F.hm[k] = (a + b + c + d) / 4; F.nx[k] = (b + d - a - c) / (2 * dx); F.nz[k] = (c + d - a - b) / (2 * dx);
    if (F.hm[k] < hMin) hMin = F.hm[k]; if (F.hm[k] > hMax) hMax = F.hm[k];
  }
  F.ordnung = Uint32Array.from({ length: N }, (_, k) => k).sort((a, b) => F.hm[a] - F.hm[b]);
  // Schichtung und Höhenwind aus Tabellen
  const tab = (T) => (y) => { const x = klemme((y - T.y0) / T.dy, 0, T.v.length - 1.001), i = x | 0; return T.v[i] + (T.v[i + 1] - T.v[i]) * (x - i); };
  const stand = { ...E.stand, theta: tab(E.stand.thetaTab) }, wx = tab(E.wind.x), wz = tab(E.wind.z);

  // --- Wärme
  const I1 = sonneAuf(F, E.sonne, E.stand.klar), I0 = sonneAuf(F, E.sonneFrueher, E.stand.klar);
  const warm = new Float32Array(N), kalt = new Float32Array(N); F.waermeRoh = new Float32Array(N);
  let hSumme = 0; const nm = E.stand.nachmittag || 0;               // nachmittags mehr Verdunstung, siehe schichtung.js
  for (let k = 0; k < N; k++) {
    const w = (E.boden[k] >> 4) * 0.04, wald = (E.boden[k] & 15) / 15, nl = Math.hypot(F.nx[k], 1, F.nz[k]);
    const schnee = schneeAnteil(F.hm[k], { x: -F.nx[k] / nl, y: 1 / nl, z: -F.nz[k] / nl }, E.schnee);
    const speicher = klemme(0.10 + 0.28 * wald + 0.35 * glatt(0.36, 0.42, w), 0, 0.4);     // Wald und Fels geben Wärme verzögert ab
    const H = (I1[k] * (1 - speicher) + I0[k] * speicher) * w * E.stand.jahrF * (1 - 0.9 * schnee) * (1 - (E.bewoelkung || 0) * 0.6) * (1 - 0.18 * nm) - 32 - 30 * nm;
    F.waermeRoh[k] = Math.max(0, H); hSumme += H;
    if (H > 0) warm[k] = H * dx * dx; else kalt[k] = -H * dx * dx * (w < 0.06 ? 0.3 : 1);
  }
  const auf = hangschicht(F, warm, 1), ab = hangschicht(F, kalt, -1);

  // --- Hangwindschicht: Vektor (Spitzenwert) und Dicke; Volumenstrom je Meter Breite q = S·e·n_m mit n_m = 0,3·Dicke
  const hx = new Float32Array(N), hz = new Float32Array(N), hd = new Float32Array(N), qx = new Float32Array(N), qz = new Float32Array(N);
  for (let k = 0; k < N; k++) {
    const a = auf.S[k], b = ab.S[k], da = auf.D[k], db = ab.D[k];
    // ab zeigt mit (ex, ez) hangab
    let vx = auf.ex[k] * a + ab.ex[k] * b, vz = auf.ez[k] * a + ab.ez[k] * b;
    hx[k] = vx; hz[k] = vz; hd[k] = a + b > 0 ? (da * a + db * b) / (a + b) : 30;
  }
  // Richtung und Stärke leicht glätten (3×3), sonst springt der Volumenstrom von Zelle zu Zelle
  const glaette = (A) => { const B = new Float32Array(N); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let s = 0, w = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= n || y >= n) continue; const g = (2 - Math.abs(a)) * (2 - Math.abs(b)); s += A[y * n + x] * g; w += g; } B[j * n + i] = s / w; } return B; };
  const HX = glaette(hx), HZ = glaette(hz), HD = glaette(hd);
  for (let k = 0; k < N; k++) { const q = Math.E * 0.3 * HD[k]; qx[k] = HX[k] * q; qz[k] = HZ[k] * q; }

  // --- Fußpunkte und Schläuche (Mittel über Pulse und Pausen; die Pulse macht atmosphaere.js)
  const punkte = fusspunkte(F, auf.frei, stand, E.vorher), windBetrag = (y) => Math.hypot(wx(y), wz(y));
  // Was am Schlauch zerrt: Windunterschied über 200 m Höhe und die Unruhe des Windes selbst
  const zerren = (y) => Math.hypot(wx(y + 100) - wx(y - 100), wz(y + 100) - wz(y - 100)) + 0.1 * windBetrag(y);
  // Verhältnis von Auftrieb zu Windreibung: −zi/L = 0,4·(w*/u*)³. Unter ≈ 30 zerreißt der Wind die Thermik in kürzere Schübe, unter 4 fast ganz [A]
  const tiefe = Math.max(200, stand.zi - stand.zb), wStern = Math.cbrt(Math.max(0, G / T0 * hSumme / N * tiefe / (RHO * CP))), uStern = 0.074 * windBetrag(stand.zb + 0.5 * tiefe);
  const ruhig = glatt(4, 30, 0.4 * (wStern / Math.max(0.05, uStern)) ** 3);
  // Schatten der Quellwolken auf den Auslösern: Der Bart stellt sich mit seiner eigenen Wolke selbst das Licht ab (bis −65 % [A], der Rest kommt
  // aus Himmelslicht und gespeicherter Wärme). Nur die Stärke, nicht der Ort.
  const schatten = (x, z, h) => { let s = 0; if (E.sonne.y > 0.08) for (const w of E.wolken || []) { const l = (w.basis - h) / E.sonne.y; if (l > 0) s = Math.max(s, w.voll * (1 - glatt(0.7, 1.3, Math.hypot(x - w.x + E.sonne.x * l, z - w.z + E.sonne.z * l) / Math.max(60, w.R)))); } return s; };
  const baerte = [];
  for (const p of punkte) {
    // Teil der Wärme, der im geordneten Kern aufsteigt; der größere Rest hebt sich als Durcheinander kleiner Blasen (ANNAHME, geeicht an Steigwerten)
    // Manche Stellen gehen besser als andere (Bewuchs, Trockenheit, Geländekanten, die das 125-m-Gitter nicht kennt): ortsfest gestreut
    const Qm = p.Q * 0.50 * Math.exp(0.75 * ortsgunst(p.x, p.z)) * (1 - 0.55 * nm) * (1 - 0.65 * schatten(p.x, p.z, p.h));      // abends weich und schwach
    const anteil = klemme(0.50 + 0.32 * glatt(8e6, 7e7, Qm), 0.5, 0.82);     // Anteil der Zeit mit Ablösung: große Flächen fast ständig
    const Q = Qm / anteil, b = steige(Q, p.h, 105, stand, zerren, 0.8, Math.max(3.5, 2.5 * wStern));
    if (b.top - p.h < 120) continue;
    baerte.push({ x: p.x, z: p.z, h: p.h, Q, anteil: anteil * (0.6 + 0.4 * ruhig), bart: b, id: p.id });
  }

  // --- 3D-Gitter
  const dy = E.dy, y0 = Math.floor((hMin - dy) / dy) * dy, ny = Math.min(64, Math.ceil((Math.max(hMax + 700, Math.min(stand.zi + 300, hMax + 1500)) - y0) / dy));
  const g = gitterBauen(F, n, dx, dy, ny, y0, ecken);
  // Kamm- und Talhöhe der Umgebung (≈ 2,5 km) für die Abschirmung des Höhenwinds
  const rad = Math.max(3, Math.round(2400 / dx));
  const zug = (A, f) => { const B = new Float32Array(N), C = new Float32Array(N); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let v = A[j * n + i]; for (let a = -rad; a <= rad; a += 2) { const x = klemme(i + a, 0, n - 1); v = f(v, A[j * n + x]); } B[j * n + i] = v; } for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let v = B[j * n + i]; for (let a = -rad; a <= rad; a += 2) v = f(v, B[klemme(j + a, 0, n - 1) * n + i]); C[j * n + i] = v; } return C; };
  let kamm = zug(F.hm, Math.max), tal = zug(F.hm, Math.min);
  const kasten = (A, m) => {                                     // gleitendes Mittel über ±m Zellen, erst Ost–West, dann Nord–Süd
    const B = new Float32Array(N), C = new Float32Array(N), w = 2 * m + 1;
    for (let j = 0; j < n; j++) { let s = 0; for (let a = -m; a <= m; a++) s += A[j * n + klemme(a, 0, n - 1)]; for (let i = 0; i < n; i++) { B[j * n + i] = s / w; s += A[j * n + Math.min(n - 1, i + m + 1)] - A[j * n + Math.max(0, i - m)]; } }
    for (let i = 0; i < n; i++) { let s = 0; for (let a = -m; a <= m; a++) s += B[klemme(a, 0, n - 1) * n + i]; for (let j = 0; j < n; j++) { C[j * n + i] = s / w; s += B[Math.min(n - 1, j + m + 1) * n + i] - B[Math.max(0, j - m) * n + i]; } }
    return C;
  };
  const weich = (A) => { const m = Math.max(1, Math.round(700 / dx)); return kasten(kasten(A, m), m); };
  // Umkehrthermik: wenn die Hänge abends auskühlen, aber der Tag gut geheizt hat, über dem Talgrund mit dem stärksten Kaltluftzufluss
  const Hf = E.stand.H ?? 100, um = nm * (1 - glatt(10, 60, Hf)) * glatt(-58, -35, Hf) * glatt(500, 1200, stand.zi - stand.zb) * (1 - glatt(4, 8, windBetrag(stand.zb + 600)));
  if (um > 0.05) {
    const orte = [], passt = (c, mind) => { const i = c % n, j = (c - i) / n; return i > 3 && j > 3 && i < n - 4 && j < n - 4 && F.hm[c] < tal[c] + 90 && kamm[c] - tal[c] > 500 && ab.W[c] > mind; };
    const setze = (x, z, c, id) => { const kern = 1.1 * um * glatt(8e6, 5e7, ab.W[c]); if (kern < 0.15 || orte.some((o) => Math.hypot(o.x - x, o.z - z) < 2000)) return; orte.push({ x, z }); const h = F.hm[c] + 120; baerte.push({ x, z, h, Q: ab.W[c], anteil: 0.98, bart: umkehr(h, kern), id, umkehr: true }); };
    for (const v of E.vorher || []) if (v.umkehr) { const i = Math.floor((v.x - x0) / dx), j = Math.floor((v.z - z0) / dx); if (i > 0 && j > 0 && i < n && j < n) setze(v.x, v.z, j * n + i, v.id); }
    const k2 = []; for (let c = 0; c < N; c++) if (passt(c, 1e7)) k2.push(c);
    for (const c of k2.sort((a, b) => ab.W[b] - ab.W[a])) setze(x0 + (c % n + 0.5) * dx, z0 + (Math.floor(c / n) + 0.5) * dx, c);
  }
  kamm = weich(kamm); tal = weich(tal);
  // Lee: für jede Säule der Horizontwinkel gegen den Wind in mehreren Höhen (wie weit ragt der Grat luvwärts auf?)
  const leeF = new Float32Array(ny * N);
  { const s = Math.round(1800 / dx);
    for (let k = 0; k < ny; k++) { const y = y0 + (k + 0.5) * dy, ux = wx(y), uz = wz(y), U = Math.hypot(ux, uz); if (U < 0.3) continue; const lx = -ux / U, lz = -uz / U;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const c = j * n + i; if (y < F.hm[c] - dy) continue; let m = -1, abstand = 1;
        for (let d = 1; d <= s; d += d < 6 ? 1 : 2) { const a = Math.round(i + lx * d), b = Math.round(j + lz * d); if (a < 0 || b < 0 || a >= n || b >= n) break; const t = (F.hm[b * n + a] - y) / (d * dx); if (t > m) { m = t; abstand = d * dx; } }
        // Scherschicht hinter dem Grat sinkt mit rund 8° ab; darunter liegt die abgelöste Zone. Nur hinter steilen Leehängen löst die Strömung ab.
        const an = glatt(-0.14, 0.12, m) * (1 - glatt(1100, 1800, abstand)); if (an <= 0) continue;
        const steilLee = glatt(0.22, 0.50, Math.max(0, (F.nx[c] * lx + F.nz[c] * lz)) + 0.6 * Math.max(0, m));
        leeF[k * N + c] = an * steilLee * glatt(1, 4, U); }
    } }
  // Anfangsfeld in Zellmitten
  const u0 = new Float32Array(ny * N), w0 = new Float32Array(ny * N), T = E.tal, ft = E.talwind;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const c = j * n + i, tief = T[c * 4 + 3] * 10, zf = T[c * 4 + 2] * 16, tx = (T[c * 4] - 128) / 14, tz = (T[c * 4 + 1] - 128) / 14, tl = Math.hypot(tx, tz), relief = kamm[c] - tal[c];
    for (let k = 0; k < ny; k++) {
      const y = y0 + (k + 0.5) * dy; if (y < F.hm[c] - dy) continue;
      const rel = relief > 50 ? (y - tal[c]) / relief : 1, offen = 1 - glatt(150, 600, relief);
      const d = Math.max(offen * 0.85, 0.30 + 0.70 * glatt(0.35, 1.05, rel)), da = Math.min(1, d + 0.25);     // quer zum Tal abgeschirmt, längs geführt
      const lee = 1 - 1.18 * leeF[k * N + c];
      let ux = wx(y), uz = wz(y);
      if (tl > 0.2) { const ax = tx / tl, az = tz / tl, l = ux * ax + uz * az; ux = (ux - l * ax) * d + l * ax * da; uz = (uz - l * az) * d + l * az * da; } else { ux *= d; uz *= d; }
      ux *= lee; uz *= lee;
      if (tl > 0.05 && tief > 0) {                                 // Talwind: kräftig vom Boden bis zur halben Taltiefe, darüber auslaufend, oben schwacher Gegenstrom
        const h = (y - zf) / Math.max(200, tief), p = (1 - glatt(0.45, 0.95, h)) - 0.14 * glatt(0.95, 1.15, h) * (1 - glatt(1.3, 1.7, h));
        ux += tx * ft * p; uz += tz * ft * p;
      }
      u0[k * N + c] = ux; w0[k * N + c] = uz;
    }
  }
  // Quellen und Senken: Die Hangwindschicht holt sich Luft aus der Umgebung (wo sie anwächst) und gibt sie ab (wo sie zusammenläuft)
    const quelle = new Float64Array(ny * N), kBoden = new Int16Array(N);      // kBoden: unterste Zelle, die überwiegend Luft ist
  for (let c = 0; c < N; c++) { let k = 0; while (k < ny - 1 && g.ay[(k + 1) * N + c] < 0.6) k++; kBoden[c] = k; }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const c = j * n + i, l = i > 0 ? (qx[c - 1] + qx[c]) / 2 : qx[c], r = i < n - 1 ? (qx[c] + qx[c + 1]) / 2 : qx[c], o = j > 0 ? (qz[c - n] + qz[c]) / 2 : qz[c], u = j < n - 1 ? (qz[c] + qz[c + n]) / 2 : qz[c];
    const zuwachs = (r - l + u - o) * dx;                          // m³/s, die die Schicht hier dazugewinnt
    const k = kBoden[c]; quelle[k * N + c] -= 0.6 * zuwachs; if (k + 1 < ny) quelle[(k + 1) * N + c] -= 0.4 * zuwachs;
  }
  // Schlauchachsen: neigen sich mit dem Wind, den die Luft unterwegs trifft (örtliches Feld, nicht der Höhenwind)
  const lesen = (A, nx, nz, ox, oz, oy, x, y, z) => { const fx = klemme((x - x0) / dx - ox, 0, nx - 1.001), fz = klemme((z - z0) / dx - oz, 0, nz - 1.001), nk = A.length / (nx * nz), fy = klemme((y - y0) / dy - oy, 0, nk - 1.001); const i = fx | 0, j = fz | 0, k = fy | 0, a = fx - i, b = fz - j, c = fy - k; const p = (k * nz + j) * nx + i, s = nx, t = nx * nz;
    return ((A[p] * (1 - a) + A[p + 1] * a) * (1 - b) + (A[p + s] * (1 - a) + A[p + s + 1] * a) * b) * (1 - c) + ((A[p + t] * (1 - a) + A[p + t + 1] * a) * (1 - b) + (A[p + t + s] * (1 - a) + A[p + t + s + 1] * a) * b) * c; };
  const achse = (b, windX, windZ) => {
    const B = b.bart, cx = new Float32Array(B.n), cz = new Float32Array(B.n); let x = b.x, z = b.z;
    for (let m = 0; m < B.n; m++) {
      cx[m] = x; cz[m] = z; const y = b.h + m * DZB, w = Math.max(0.8, 0.55 * B.wk[m]), am = Math.min(1, (m * DZB + 15) / 120);
      let ux = windX(x, y + 20, z) * am, uz = windZ(x, y + 20, z) * am; const l = Math.hypot(ux, uz), lm = 2.2 * w; if (l > lm) { ux *= lm / l; uz *= lm / l; }
      x += ux * DZB / w; z += uz * DZB / w;
    }
    b.cx = cx; b.cz = cz;
  };
  // Schläuche im Mittel: saugen auf ganzer Höhe an, geben oben ab (ein Teil schließt sich örtlich im Abwindring, siehe atmosphaere.js).
  // Die Senken sitzen an der geneigten Achse, nicht über dem Fuß; die Achse folgt hier erst dem Anfangsfeld, unten dann dem fertigen.
  for (const b of baerte) {
    achse(b, (x, y, z) => lesen(u0, n, n, 0.5, 0.5, 0.5, x, y, z), (x, y, z) => lesen(w0, n, n, 0.5, 0.5, 0.5, x, y, z));
    const B = b.bart; let alt = 0;
    for (let m = 1; m < B.n; m++) {
      const V = B.V[m] * b.anteil * (1 - E.ring), k = Math.floor((b.h + (m - 0.5) * DZB - y0) / dy), i = Math.floor((b.cx[m] - x0) / dx), j = Math.floor((b.cz[m] - z0) / dx);
      if (k < ny && i > 0 && j > 0 && i < n - 1 && j < n - 1) for (const [a, q, s] of [[0, 0, 0.4], [1, 0, 0.15], [-1, 0, 0.15], [0, 1, 0.15], [0, -1, 0.15]]) { const c = (j + q) * n + i + a; quelle[Math.max(k, kBoden[c]) * N + c] -= (V - alt) * s; }
      alt = V;
    }
    b.vor = [b.cx, b.cz];
  }
  // Durchlässigkeit senkrecht nach Schichtung (stabil → Luft weicht seitlich aus)
  const Kv = new Float32Array(ny + 1);
  for (let k = 0; k <= ny; k++) { const y = y0 + k * dy, N2 = Math.max(0, G / T0 * (stand.theta(y + 100) - stand.theta(y - 100)) / 200), U = Math.max(2.5, Math.hypot(wx(y), wz(y))); Kv[k] = Math.max(0.15, 1 / (1 + 0.5 * N2 * (350 / U) ** 2)); }

  // rechte Seite: Quelle − ∇·u₀ (Volumenströme durch die Zellwände)
  const wandU = (k, j, i) => (i <= 0 ? u0[(k * n + j) * n] : i >= n ? u0[(k * n + j) * n + n - 1] : 0.5 * (u0[(k * n + j) * n + i - 1] + u0[(k * n + j) * n + i]));
  const wandW = (k, j, i) => (j <= 0 ? w0[k * N + i] : j >= n ? w0[k * N + (n - 1) * n + i] : 0.5 * (w0[k * N + (j - 1) * n + i] + w0[k * N + j * n + i]));
  const rhs = new Float64Array(ny * N), fl = dx * dy;
  for (let k = 0; k < ny; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const m = (k * n + j) * n + i;
    rhs[m] = quelle[m] - fl * (g.ax[(k * n + j) * e + i + 1] * wandU(k, j, i + 1) - g.ax[(k * n + j) * e + i] * wandU(k, j, i) + g.az[(k * e + j + 1) * n + i] * wandW(k, j + 1, i) - g.az[(k * e + j) * n + i] * wandW(k, j, i));
  }
  const lam = new Float64Array(ny * N);
  const warmstart = E.lam && E.lam.length === lam.length;
  if (warmstart) lam.set(E.lam); else grob(F, E, g, rhs, Kv, lam, ecken);
  const rest = loese(g, rhs, Kv, lam, warmstart ? E.rundenWarm || 24 : E.runden || 60, 1.75);

  // --- Ergebnis: Geschwindigkeiten auf den Zellwänden, im Fels aus den Nachbarn fortgesetzt (damit das Ablesen am Hang nicht gegen null zieht)
  const U = new Float32Array(e * ny * n), V = new Float32Array(n * (ny + 1) * n), Wz = new Float32Array(n * ny * e);
  let divMax = 0, divSum = 0, zellen = 0;
  for (let k = 0; k < ny; k++) for (let j = 0; j < n; j++) for (let i = 0; i <= n; i++) { const q = (k * n + j) * e + i; if (g.ax[q] <= 0) { U[q] = NaN; continue; } const l = i > 0 ? lam[(k * n + j) * n + i - 1] : 0, r = i < n ? lam[(k * n + j) * n + i] : 0; U[q] = wandU(k, j, i) + (r - l) / dx; }
  for (let k = 0; k < ny; k++) for (let j = 0; j <= n; j++) for (let i = 0; i < n; i++) { const q = (k * e + j) * n + i; if (g.az[q] <= 0) { Wz[q] = NaN; continue; } const l = j > 0 ? lam[k * N + (j - 1) * n + i] : 0, r = j < n ? lam[k * N + j * n + i] : 0; Wz[q] = wandW(k, j, i) + (r - l) / dx; }
  for (let k = 0; k <= ny; k++) for (let c = 0; c < N; c++) { const q = k * N + c; if (g.ay[q] <= 0 || k === 0) { V[q] = NaN; continue; } const u = lam[(k - 1) * N + c], o = k < ny ? lam[k * N + c] : 0; V[q] = Kv[k] * (o - u) / dy; }
  for (let k = 0; k < ny; k++) for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
    const m = (k * n + j) * n + i, z = (x) => (x === x ? x : 0);
    const div = fl * (g.ax[(k * n + j) * e + i + 1] * z(U[(k * n + j) * e + i + 1]) - g.ax[(k * n + j) * e + i] * z(U[(k * n + j) * e + i]) + g.az[(k * e + j + 1) * n + i] * z(Wz[(k * e + j + 1) * n + i]) - g.az[(k * e + j) * n + i] * z(Wz[(k * e + j) * n + i]))
      + dx * dx * (g.ay[(k + 1) * N + j * n + i] * z(V[(k + 1) * N + j * n + i]) - g.ay[k * N + j * n + i] * z(V[k * N + j * n + i])) - quelle[m];
    const v = Math.abs(div) / (dx * dx * dy) * 100; if (g.ay[(k + 1) * N + j * n + i] > 0.3) { divSum += v; zellen++; if (v > divMax) divMax = v; }
  }
  fortsetzen(U, e, n, ny, 4); fortsetzen(Wz, n, e, ny, 4); fortsetzen(V, n, n, ny + 1, 4);

  // --- endgültige Schlauchachsen im fertigen Feld
  const abw = [];
  for (const b of baerte) { achse(b, (x, y, z) => lesen(U, e, n, 0, 0.5, 0.5, x, y, z), (x, y, z) => lesen(Wz, n, e, 0.5, 0, 0.5, x, y, z)); const m = b.bart.n >> 1; abw.push(Math.hypot(b.cx[m] - b.vor[0][m], b.cz[m] - b.vor[1][m])); }
  abw.sort((a, b) => a - b);
  const lee2 = new Uint8Array(ny * N); for (let q = 0; q < lee2.length; q++) lee2[q] = Math.round(255 * klemme(leeF[q], 0, 1));
  return {
    n, ny, dx, dy, x0, z0, y0, U, V, W: Wz, HX, HZ, HD, hm: F.hm, lee: lee2, lam,
    ruhig, baerte: baerte.map((b) => ({ x: b.x, z: b.z, h: b.h, id: b.id, umkehr: !!b.umkehr, Q: b.Q, anteil: b.anteil, n: b.bart.n, top: b.bart.top, V: Float32Array.from(b.bart.V), R: Float32Array.from(b.bart.R), wk: Float32Array.from(b.bart.wk), cx: b.cx, cz: b.cz, wolke: b.bart.wolke })),
    waerme: F.waermeRoh, sonnig: I1, mittelH: hSumme / N, info: { ms: Date.now() - t0, rest, divMittel: divSum / Math.max(1, zellen), divMax, punkte: punkte.length, achse: abw[abw.length >> 1] || 0 },
  };
}

// grobe Vorlösung auf halber Auflösung (waagrecht und senkrecht), rekursiv; gibt dem feinen Gitter die großräumige Lösung
function grob(F, E, g, rhs, Kv, lam, ecken) {
  const { n, ny, dx, dy } = g; if (n < 24 || n % 2 || ny < 8) return;
  const m = n / 2, my = Math.ceil(ny / 2), e = n + 1, em = m + 1, E2 = new Float32Array(em * em);
  for (let j = 0; j <= m; j++) for (let i = 0; i <= m; i++) E2[j * em + i] = ecken[2 * j * e + 2 * i];
  const g2 = gitterBauen(null, m, 2 * dx, 2 * dy, my, g.y0, E2), r2 = new Float64Array(my * m * m), l2 = new Float64Array(my * m * m), K2 = new Float32Array(my + 1);
  for (let k = 0; k < ny; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) r2[((k >> 1) * m + (j >> 1)) * m + (i >> 1)] += rhs[(k * n + j) * n + i];
  // Quellen in Zellen, die grob ganz im Fels liegen, in die nächste freie Zelle darüber
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) for (let k = 0; k < my - 1; k++) { const c = (k * m + j) * m + i; if (g2.ay[((k + 1) * m + j) * m + i] < 0.02 && r2[c]) { r2[c + m * m] += r2[c]; r2[c] = 0; } }
  for (let k = 0; k <= my; k++) K2[k] = Kv[Math.min(ny, 2 * k)];
  grob(null, null, g2, r2, K2, l2, E2);
  loese(g2, r2, K2, l2, n > 48 ? 70 : 60, 1.7);
  for (let k = 0; k < ny; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const fx = klemme((i + 0.5) / 2 - 0.5, 0, m - 1.001), fz = klemme((j + 0.5) / 2 - 0.5, 0, m - 1.001), fy = klemme((k + 0.5) / 2 - 0.5, 0, my - 1.001), a = fx | 0, b = fz | 0, c = fy | 0, u = fx - a, v = fz - b, w = fy - c;
    let s = 0; for (let q = 0; q < 8; q++) s += l2[((c + (q >> 2)) * m + b + ((q >> 1) & 1)) * m + a + (q & 1)] * (q & 1 ? u : 1 - u) * ((q >> 1) & 1 ? v : 1 - v) * (q >> 2 ? w : 1 - w);
    lam[(k * n + j) * n + i] = s;
  }
}

function fortsetzen(A, nx, nz, ny, mal) {
  const L = nx * nz;
  for (let r = 0; r < mal; r++) {
    const neu = [];
    for (let k = ny - 1; k >= 0; k--) for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const q = k * L + j * nx + i; if (A[q] === A[q]) continue;
      let s = 0, w = 0; const nimm = (o, g) => { const v = A[o]; if (v === v) { s += v * g; w += g; } };
      if (k < ny - 1) nimm(q + L, 2); if (i > 0) nimm(q - 1, 1); if (i < nx - 1) nimm(q + 1, 1); if (j > 0) nimm(q - nx, 1); if (j < nz - 1) nimm(q + nx, 1);
      if (w) neu.push(q, s / w);
    }
    if (!neu.length) break;
    for (let x = 0; x < neu.length; x += 2) A[neu[x]] = neu[x + 1];
  }
  for (let q = 0; q < A.length; q++) if (!(A[q] === A[q])) A[q] = 0;
}
