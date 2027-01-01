// feld.js – Strömungsfeld um den Piloten: aus Gelände, Sonne, Schichtung und Höhenwind ein massetreues 3D-Windfeld samt Hangwindschicht,
// Ablösestellen der Thermik und Lee-Zonen. Reine Rechnung auf Zahlenfeldern (läuft im Hintergrund-Arbeiter und in Node).
//
// Gitter: n×n Säulen mit dx Metern, darüber Schichten mit dy Metern. Das Gelände schneidet die Zellen an (Flächenanteile je Zellwand),
// durch Fels geht nichts. x = Ost, z = Süd, y = oben; Zelle (i, k, j): i nach Osten, j nach Süden, k nach oben.
//
// Ablauf
//  1. Sonne je Zelle mit Bergschatten → fühlbare Wärme nach Bodenart, Hangneigung und Schnee; Wald und Fels speichern (Verzug 1,5 h).
//     Wolkenschatten liegen als bewegte Flecken in derselben Wärmekarte (wolkenflecken): Im Schatten bleibt fast keine fühlbare Wärme, der
//     Hangaufwind schläft ein. Wo der Schatten eben ankommt, reißt die aufgeheizte Luftschicht ab.
//  2. Hangwind: Die warme Luft gleitet den Hang hinauf und sammelt unterwegs Wärme. Von unten nach oben wird jeder Zelle der Wärmestrom
//     der darunterliegenden zugeschlagen. Geschwindigkeit nach dem Schichtmodell von Mahrt (1982), wie in CALMET/WindNinja:
//     S = (W·g·sinα / (ρ·cp·T·C))^⅓, W = Wärmestrom je Meter Hangbreite. Messwerte: 1–5 m/s, 20–200 m dick (Zardi & Whiteman 2013).
//     Im Schatten und abends dasselbe umgekehrt: Kaltluft fließt ab (dünner, wenig Reibung).
//  3. Ablösung: an Kanten, wo der Hang flacher wird, an Graten, Gipfeln und vor kalten Flächen (Wasser, Schnee) verlässt die warme Luft
//     den Hang; ebenso am unteren Rand eines Schattens, wo die kühle Luft von oben unter die warme läuft (Gelände- wie Wolkenschatten;
//     in den Alpen reißt die Thermik „fast immer am talseitigen Schattenrand“ ab, DHV-info 165). Benachbarte Ablösungen laufen zu einem Schlauch zusammen → Fußpunkte der Thermik mit ihrem Wärmestrom.
//  4. Anfangsfeld: Höhenwind (im Tal abgeschirmt, der Talrichtung nach geführt), Talwind, Lee-Zonen hinter Graten fast ohne Wind
//     (Ablösung, leichte Gegenströmung; Ansatz wie Röckles Nachlaufzonen).
//  5. Massenerhalt: kleinste Änderung des Anfangsfelds, sodass überall gleich viel Luft hinein- wie herausströmt (Sasaki-Verfahren wie
//     WindNinja): Potentialgleichung mit den Quellen und Senken der Hangwindschicht und der Schläuche. Stabile Luft weicht seitlich
//     aus statt hinüber (kleineres K senkrecht). Daraus folgen Hangaufwind, Düsen, Absinken über der Talmitte am Tag, Aufsteigen am Abend.
import { klemme, mix, glatt } from "../mathe.js";
import { einstrahlung, himmelslicht } from "../sonne.js";
import { schneeAnteil } from "../jahreszeit.js";
import { G, CP, RHO, hangOben, hangluft as hangluftBei } from "./schichtung.js";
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
    const voll = einstrahlung(nn, richtung, h), schatten = himmelslicht(nn, richtung, h) + 0.06 * einstrahlung({ x: 0, y: 1, z: 0 }, richtung, h);      // im Schatten: Himmelslicht und was die Gegenhänge zurückwerfen
    // auf die Grundfläche bezogen: der geneigte Hang ist um 1/n.y größer als seine Projektion
    I[k] = (frei * voll + (1 - frei) * Math.min(voll, schatten)) * klar * Math.min(2, nl);
  }
  return I;
}

/** Teil der Sonnenstrahlung, der die Luft heizt, aus der Bodenkarte (werkzeug/waerme.mjs) und dem Monat: [Bewuchs, der stark verdunstet; alles übrige].
 *  Wiesen und Felder stecken im Sommer das meiste in die Verdunstung: im Inntal und in Neustift kommen mittags nur 60–140 W/m² in der Luft an, am meisten im März und April,
 *  bevor das Gras steht (i-Box-Messnetz 2014–2020; Hammerle u. a. 2008). Kiefernwald gibt rund das Dreifache von Gras ab (LITFASS-2003). WorldCover trennt Laub- und Nadelwald nicht,
 *  darum 0,39. Über der Waldgrenze ist der Boden dünner und das Gras kürzer: etwas mehr Wärme [A]. Fels und Ort geschätzt [A] */
const GRAS = { 2: 0.90, 3: 0.90, 4: 0.83, 5: 0.65, 6: 0.60, 7: 0.62, 8: 0.68, 9: 0.80, 10: 0.85 };      // gegenüber den 0,24 der Karte (Wiese) und 0,28 (Acker)
export function waermeAnteil(b1, b2, b3, h, monat, jahrF, aus) {
  const w = (b1 >> 4) * 0.04, wald = (b1 & 15) / 15, nass = (b2 >> 4) / 15, ort = (b3 >> 4) / 15, fels = (b3 & 15) / 15, rest = Math.max(0, 1 - wald - nass - ort - fels), j = 1 + 0.3 * (jahrF - 1);
  const wr = rest > 0.05 ? klemme((w - 0.34 * wald - 0.03 * nass - 0.36 * ort - 0.42 * fels) / rest, 0, 0.5) : 0.24, gras = 1 - glatt(0.31, 0.38, wr);      // Karten ohne Lage 3: Fels und Orte verraten sich durch ihren hohen Wert
  aus[0] = rest * wr * gras * ((GRAS[monat] ?? 0.9) + 0.2 * glatt(1400, 2300, h)); aus[1] = (0.39 * wald + 0.36 * ort + 0.42 * fels + rest * wr * (1 - gras)) * j + 0.03 * nass; return aus;
}

/** Talwind über der Höhe h (0 Talboden … 1 Kamm), staerke in m/s: an gewöhnlichen Tagen füllt er nur das untere Viertel bis Drittel des Tals (bis ≈ 400 m), an starken
 *  die Hälfte und mehr (600–1000 m, DHV-info 170); darüber ein schwacher Gegenstrom */
const talprofil = (h, staerke) => { const s = klemme(staerke / 6, 0, 1); return (1 - glatt(0.12 + 0.28 * s, 0.50 + 0.42 * s, h)) - 0.14 * glatt(0.95, 1.15, h) * (1 - glatt(1.3, 1.7, h)); };

/** Wolkenschatten je Zelle. E.wolkenZeit: [[Sekunden vor (−) oder nach (+) dem Zeitpunkt, Float32Array [x, z, R, Dichte, Basis, …]], …]
 *  Rückgabe: { a: 0…1 Abschattung jetzt samt Nachwirkung, neu: 0…1 Anteil der Zelle, auf den der Schatten in diesem Zeitschritt frisch fällt und die
 *  vorher in der Sonne lag }. Der Boden kühlt in Minuten aus; bis nach dem Schatten wieder eine ablösbare Warmluftschicht liegt, vergehen nach langem Schatten 10–15 min (DHV-info 188). */
function wolkenflecken(F, E, hMin, hMax) {
  const { n, dx, x0, z0, hm } = F, N = n * n, so = E.sonne, zeiten = E.wolkenZeit; if (!zeiten || so.y < 0.08) return null;
  const decke = (L) => { const S = new Float32Array(N);
    for (let q = 0; q < L.length; q += 5) {
      const x = L[q], z = L[q + 1], R = Math.max(60, L[q + 2]), d = L[q + 3], b = L[q + 4], lo = Math.max(0, (b - hMax) / so.y), hi = (b - hMin) / so.y; if (hi <= 0 || d < 0.03) continue;
      const xs = [x - so.x * lo, x - so.x * hi], zs = [z - so.z * lo, z - so.z * hi], r = R * 1.25;
      const i0 = Math.max(0, Math.floor((Math.min(...xs) - r - x0) / dx)), i1 = Math.min(n - 1, Math.floor((Math.max(...xs) + r - x0) / dx)), j0 = Math.max(0, Math.floor((Math.min(...zs) - r - z0) / dx)), j1 = Math.min(n - 1, Math.floor((Math.max(...zs) + r - z0) / dx));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * n + i, l = (b - hm[k]) / so.y; if (l <= 0) continue; const s = d * (1 - glatt(0.75, 1.25, Math.hypot(x0 + (i + 0.5) * dx - x + so.x * l, z0 + (j + 0.5) * dx - z + so.z * l) / R)); if (s > S[k]) S[k] = s; }
    } return S; };
  const karten = zeiten.map(([t, L]) => [t, decke(L)]), a = new Float32Array(N), neu = new Float32Array(N), jetzt = karten.find(([t]) => t === 0)[1], ende = karten[karten.length - 1][1];
  // vorher: was vor 10 min war, zählt wenig, was eben war, viel
  const alt = karten.filter(([t]) => t <= 0).map(([t, S]) => [Math.exp(t / 600), S]), sum = alt.reduce((s, x) => s + x[0], 0), kommt = karten.filter(([t]) => t >= 0);
  for (let k = 0; k < N; k++) { let v = 0, m = 0; for (const [g, S] of alt) v += g * S[k]; v /= sum; for (const [, S] of kommt) m += S[k]; a[k] = Math.max(m / kommt.length, 0.8 * v); neu[k] = Math.max(0, ende[k] - jetzt[k]) * (1 - v); }
  return { a, neu };
}

// ------------------------------------------------------------------ 2./3. Hangwindschicht und Ablösung
/** vz = +1: Aufwind der geheizten Hänge; −1: Kaltluftabfluss. waerme: W je Zelle (≥ 0); gegen: Kälte, die von oben herabfließt (W, nur für vz = +1) */
function hangschicht(F, waerme, vz, gegen = null) {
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
    D[k] = vz > 0 ? klemme(22 + 0.055 * strecke, 22, 160) : klemme(8 + 0.035 * strecke * Math.min(1, 0.15 / Math.max(0.03, sinA)), 8, 70);      // Kaltluft: an Steilhängen dünn (4–8 m bei 21°), an flachen bis 50 m (Zardi & Whiteman 2013)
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
        // Schatten, Wasser oder Schnee weiter oben: Dort endet der Hangaufwind, und fließt von dort kühle Luft herab, schiebt sie sich unter die warme
        // (gemittelt über die Zellen, in die der Hangwind wirklich strömt, und eine Stelle ein Stück voraus)
        let voraus = 0, kuehl = 0; for (let q = 0; q < 8; q++) if (gew[q]) { const c = (j + NB[q][1]) * n + i + NB[q][0]; voraus += gew[q] / sum * F.waermeRoh[c]; if (gegen) kuehl += gew[q] / sum * gegen[c]; }
        f += 0.45 * glatt(0.55, 0.95, 1 - Math.min(voraus, F.waermeRoh[o]) / Math.max(20, F.waermeRoh[k]));
        if (gegen) f += 0.35 * glatt(0.1, 0.7, Math.max(kuehl, gegen[o]) / w);
        // ohne Heizung von unten bildet sich ein kühler Film am Boden, die warme Luft von weiter unten verliert den Hang
        if (W[k] > 0) f += 0.35 * (1 - glatt(10, 60, F.waermeRoh[k]));
        if (F.frisch) f += 0.5 * F.frisch[k];                  // hier kommt eben ein Wolkenschatten an
        if (F.ausloeser) f += 0.35 * F.ausloeser[k];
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
function fusspunkte(F, frei, stand, vorher, obenBei) {
  const { n, dx, hm, x0, z0 } = F, rest = Float32Array.from(frei), liste = [], N = n * n;
  const abst = (h) => klemme(0.42 * (obenBei(h) - h), 340, 1000);
  // Summen über Quadrate schnell aus einer laufenden Flächensumme
  const sat = new Float64Array((n + 1) * (n + 1));
  for (let j = 0; j < n; j++) { let z = 0; for (let i = 0; i < n; i++) { z += rest[j * n + i]; sat[(j + 1) * (n + 1) + i + 1] = sat[j * (n + 1) + i + 1] + z; } }
  const kasten = (i, j, r) => { const a = Math.max(0, i - r), b = Math.min(n, i + r + 1), c = Math.max(0, j - r), d = Math.min(n, j + r + 1), m = n + 1; return sat[d * m + b] - sat[c * m + b] - sat[d * m + a] + sat[c * m + a]; };
  const kand = []; for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { const k = j * n + i; if (obenBei(hm[k]) - hm[k] < 150) continue; const r = Math.max(1, Math.round(0.35 * abst(hm[k]) / dx)), v = kasten(i, j, r) + 6 * rest[k]; if (v > 1e7) kand.push([v, k]); }
  kand.sort((a, b) => b[0] - a[0]);
  const summe = (k, r, tu) => { const i = k % n, j = (k - i) / n, m = Math.ceil(r / dx); let s = 0; for (let b = -m; b <= m; b++) for (let a = -m; a <= m; a++) { const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= n || y >= n || (a * a + b * b) * dx * dx > r * r) continue; const q = y * n + x; s += rest[q]; if (tu) tu(q); } return s; };
  // Schwerpunkt der Ablösung um die Zelle k, der höhere Teil zählt mehr (die Luft läuft hangauf zusammen)
  const mitte = (k, r) => {
    let hMax = -1e9, sx = 0, sz = 0, sw = 0; const Q = summe(k, r, (q) => { if (rest[q] > 0 && hm[q] > hMax) hMax = hm[q]; }); if (Q < 0.7 * MINDEST) return null;
    summe(k, r, (q) => { const w = rest[q] * Math.exp((hm[q] - hMax) / 90) * (F.ausloeser ? 1 + 3 * F.ausloeser[q] : 1); sx += (q % n + 0.5) * w; sz += (Math.floor(q / n) + 0.5) * w; sw += w; });
    let c = Math.min(n - 1, Math.floor(sz / sw)) * n + Math.min(n - 1, Math.floor(sx / sw)); if (F.nass?.[c] > 0.5) { let g = 0; summe(k, r, (q) => { if (rest[q] > g) { g = rest[q]; c = q; } }); sx = (c % n + 0.5) * sw; sz = (Math.floor(c / n) + 0.5) * sw; }      // zwischen zwei Ufern läge der Schwerpunkt im See
    return { Q, x: x0 + sx / sw * dx, z: z0 + sz / sw * dx, h: hm[c] };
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

// Wandanteile mal Nachgiebigkeit der Luft: 1 in freier Strömung, 0,1 in der Totluft hinter einem Grat
function leitwerte(g, lee) {
  const { n, ny } = g, e = n + 1, ax = Float32Array.from(g.ax), az = Float32Array.from(g.az), ay = Float32Array.from(g.ay), f = (a, b) => 1 - 0.9 * Math.max(lee[a], lee[b]), N = n * n;
  for (let k = 0; k < ny; k++) for (let j = 0; j < n; j++) for (let i = 0; i <= n; i++) ax[(k * n + j) * e + i] *= f((k * n + j) * n + Math.max(0, i - 1), (k * n + j) * n + Math.min(n - 1, i));
  for (let k = 0; k < ny; k++) for (let j = 0; j <= n; j++) for (let i = 0; i < n; i++) az[(k * e + j) * n + i] *= f((k * n + Math.max(0, j - 1)) * n + i, (k * n + Math.min(n - 1, j)) * n + i);
  for (let k = 0; k <= ny; k++) for (let c = 0; c < N; c++) ay[k * N + c] *= f(Math.max(0, k - 1) * N + c, Math.min(ny - 1, k) * N + c);
  return { ...g, ax, az, ay };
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
 * Fernfeld, die erste von zwei Stufen: Wie strömt der Höhenwind um die großen Berge im Umkreis (48 km, 750-m-Raster)? Nur Wind und Gelände, keine Wärme. Stabile Luft weicht seitlich aus und
 * fließt durch die Lücken, durchmischte steigt eher darüber. Eingabe wie rechneFeld (n, dx, dy, x0, z0, ecken, stand.thetaTab, wind).
 * Rückgabe: { nx, nz, ny, dx, dy, x0, z0, y0, U, W: freier Wind in Zellmitten (m/s), S: Abschirmung durch höhere Berge luvwärts 0…1 }
 */
export function rechneFern(E) {
  const { n, dx, dy, x0, z0, ecken } = E, e = n + 1, N = n * n, hm = new Float32Array(N); let lo = 1e9, hi = -1e9;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const h = hm[j * n + i] = (ecken[j * e + i] + ecken[j * e + i + 1] + ecken[(j + 1) * e + i] + ecken[(j + 1) * e + i + 1]) / 4; if (h < lo) lo = h; if (h > hi) hi = h; }
  const tab = (T) => (y) => { const x = klemme((y - T.y0) / T.dy, 0, T.v.length - 1.001), i = x | 0; return T.v[i] + (T.v[i + 1] - T.v[i]) * (x - i); }, theta = tab(E.stand.thetaTab), wx = tab(E.wind.x), wz = tab(E.wind.z);
  const y0 = Math.floor((lo - dy) / dy) * dy, ny = Math.min(40, Math.ceil((hi + 1200 - y0) / dy)), g = gitterBauen(null, n, dx, dy, ny, y0, ecken), S = new Float32Array(ny * N), u0 = new Float32Array(ny * N), w0 = new Float32Array(ny * N);
  for (let k = 0; k < ny; k++) { const y = y0 + (k + 0.5) * dy, ux = wx(y), uz = wz(y), U = Math.hypot(ux, uz) || 1;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const c = k * N + j * n + i; let m = 0; for (let d = 2; d * dx <= 16000; d++) { const a = Math.round(i - ux / U * d), b = Math.round(j - uz / U * d); if (a < 0 || b < 0 || a >= n || b >= n) break; const t = (hm[b * n + a] - y) / (d * dx) * (1 - glatt(8000, 16000, d * dx)); if (t > m) m = t; }
      S[c] = glatt(0.02, 0.12, m); const f = 1 - 0.6 * S[c]; u0[c] = ux * f; w0[c] = uz * f; } }
  const Kv = new Float32Array(ny + 1); for (let k = 0; k <= ny; k++) { const y = y0 + k * dy, N2 = Math.max(0, G / T0 * (theta(y + 150) - theta(y - 150)) / 300), U = Math.max(2.5, Math.hypot(wx(y), wz(y))); Kv[k] = Math.max(0.15, 1 / (1 + 0.5 * N2 * (350 / U) ** 2)); }
  const wand = (A, k, j, i, dj, di) => { const p = k * N + klemme(j - dj, 0, n - 1) * n + klemme(i - di, 0, n - 1), q = k * N + klemme(j, 0, n - 1) * n + klemme(i, 0, n - 1); return 0.5 * (A[p] + A[q]); }, rhs = new Float64Array(ny * N), lam = new Float64Array(ny * N), fl = dx * dy;
  for (let k = 0; k < ny; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) rhs[(k * n + j) * n + i] = -fl * (g.ax[(k * n + j) * e + i + 1] * wand(u0, k, j, i + 1, 0, 1) - g.ax[(k * n + j) * e + i] * wand(u0, k, j, i, 0, 1) + g.az[(k * e + j + 1) * n + i] * wand(w0, k, j + 1, i, 1, 0) - g.az[(k * e + j) * n + i] * wand(w0, k, j, i, 1, 0));
  grob(null, E, g, rhs, Kv, lam, ecken, new Float32Array(ny * N)); const rest = loese(g, rhs, Kv, lam, 40, 1.75);
  // Zellmitten; im Fels gilt die erste freie Zelle darüber. Die Abschirmung wieder herausgerechnet: Die feine Stufe schirmt mit ihrem genaueren Gelände selbst ab
  const Ux = new Float32Array(ny * N), Uz = new Float32Array(ny * N);
  for (let c = 0; c < N; c++) { const i = c % n, j = (c - i) / n; let fx = NaN, fz = NaN; for (let k = ny - 1; k >= 0; k--) { const q = k * N + c, y = y0 + (k + 0.5) * dy;
      if (y > hm[c] || fx !== fx) { const L = (d, r) => (r ? lam[q + d] : 0), f = 1 - 0.6 * S[q]; fx = (u0[q] + (L(1, i < n - 1) - L(-1, i > 0)) / (2 * dx)) / f; fz = (w0[q] + (L(n, j < n - 1) - L(-n, j > 0)) / (2 * dx)) / f; const U = Math.hypot(wx(y), wz(y)), V = Math.hypot(fx, fz), m = klemme(V, 0.35 * U, 1.7 * U) / Math.max(0.01, V); fx *= m; fz *= m; }
      Ux[q] = fx; Uz[q] = fz; } }
  return { nx: n, nz: n, ny, dx, dy, x0, z0, y0, U: Ux, W: Uz, S, rest };
}

/**
 * Eingabe E: { n, dx, x0, z0, ecken: Float32Array((n+1)²) Geländehöhen, boden: Uint8Array(n²) (Wärme/Wald), tal: Uint8Array(n²·4) (wie talwind.bin),
 *   sonne, sonneFrueher: {x,y,z}, schnee, stand: { zb, zi, thm, lcl, …, thetaTab: { y0, dy, v } }, wind: { tab: [[x, z], …], y0, dy }, talwind: Faktor, dy, vorher: [{ x, z, h, id, umkehr }], wolkenZeit: siehe wolkenflecken }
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
  const warm = new Float32Array(N), kalt = new Float32Array(N); F.waermeRoh = new Float32Array(N); if (E.boden2) F.nass = Float32Array.from(E.boden2, (b) => (b >> 4) / 15);
  // Wolken: einzeln als Schattenflecken; der Rest der mittleren Bewölkung (außerhalb, nicht einzeln gerechnet) wirkt weiter überall gleich
  const flecken = wolkenflecken(F, E, hMin, hMax); let deckung = 0; if (flecken) for (let k = 0; k < N; k++) deckung += flecken.a[k] / N;
  const truebe = Math.max(0, (E.bewoelkung || 0) * 0.6 - 0.8 * deckung); if (flecken) F.frisch = new Float32Array(N);
  let hSumme = 0; const WA = [0, 0], nm = E.stand.nachmittag || 0, einsatz = E.stand.talwindNeu || 0;               // nachmittags mehr Verdunstung, siehe schichtung.js
  for (let k = 0; k < N; k++) {
    const w = (E.boden[k] >> 4) * 0.04, wald = (E.boden[k] & 15) / 15, nl = Math.hypot(F.nx[k], 1, F.nz[k]);
    const schnee = schneeAnteil(F.hm[k], { x: -F.nx[k] / nl, y: 1 / nl, z: -F.nz[k] / nl }, E.schnee);
    const speicher = klemme(0.10 + 0.28 * wald + 0.35 * glatt(0.36, 0.42, w), 0, 0.4);     // Wald und Fels geben Wärme verzögert ab
    waermeAnteil(E.boden[k], E.boden2?.[k] || 0, E.boden3?.[k] || 0, F.hm[k], E.monat ?? 6, E.stand.jahrF, WA);
    // nachmittags verdunstet der Bewuchs immer mehr: Über Talwiesen kippt der Wärmestrom schon gegen 17 Uhr, über Wald, Fels und an Südhängen erst gegen 19–20 Uhr (i-Box; Riviera-Projekt)
    const voll = (I1[k] * (1 - speicher) + I0[k] * speicher) * (WA[0] * (1 - 0.6 * nm) + WA[1] * (1 - 0.18 * nm)) * (1 - schnee * (0.9 - 0.55 * wald)) * (1 - truebe) * (E.licht ? E.licht[k] : 1); let H = voll - (32 + 30 * nm) * (E.licht ? 0.4 + 0.6 * Math.min(1, E.licht[k]) : 1);
    // Setzt der Talwind ein, bringt er kühlere Luft über den Talboden: Mittagsflaute bis zu einer Stunde (DHV-info 170, 192)
    if (einsatz > 0 && H > 0 && E.tal[k * 4 + 3]) H *= 1 - 0.55 * einsatz * glatt(1, 3, Math.hypot(E.tal[k * 4] - 128, E.tal[k * 4 + 1] - 128) / 14) * (1 - glatt(60, 220, F.hm[k] - E.tal[k * 4 + 2] * 16));
    if (flecken) {
      // Unter einer Quellwolke bleibt ein Fünftel der Strahlung (Himmelslicht); die Verdunstung geht weiter und nimmt sich davon mehr als in der Sonne
      // (Lohou & Patton 2014: bis +30 %) → die fühlbare Wärme fällt auf etwa null. Nur Fels und dichter Wald zehren noch etwas vom Vorrat. Zahlen [A]
      const a = flecken.a[k] * (1 - 0.3 * speicher); H -= a * (0.85 * voll + 25);
      // Kommt der Schatten eben an, löst sich ein Teil der warmen Bodenschicht (Vorrat ≈ 5 min Heizung, davon die Hälfte in einem Schub binnen 2 min [A])
      const vorrat = flecken.neu[k] * Math.max(0, voll - 32 - 30 * nm) * 1.25; if (vorrat > 0) { H = Math.max(0, H) + vorrat; F.frisch[k] = flecken.neu[k] * glatt(20, 90, vorrat); }
    }
    F.waermeRoh[k] = Math.max(0, H); hSumme += H;
    if (H > 0) warm[k] = H * dx * dx; else kalt[k] = -H * dx * dx * (w < 0.06 ? 0.3 : 1);
  }
  const ab = hangschicht(F, kalt, -1);
  // Auslöser am Boden: Waldrand, Ufer, Ortsrand. Bei Windstille entscheidet, wo es am wärmsten ist; schon mäßiger Wind hebt die warme Bodenluft an Hindernissen
  // 10–30 m an, das genügt zum Ablösen (KIT, „Thermik von A bis Z“; Reichmann 1975). Eine Kante zählt umso mehr, je größer die offene, warme Fläche im Luv ist. Zahlen [A]
  if (E.boden2) { F.ausloeser = new Float32Array(N);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i, kante = (E.boden2[k] & 15) / 15; if (!kante || !(warm[k] > 0)) continue; const T = E.tal, y = F.hm[k] + 60, h = (y - T[k * 4 + 2] * 16) / Math.max(200, T[k * 4 + 3] * 10), t = T[k * 4 + 3] && h < 0.9 ? E.talwind / 14 : 0;
      const ux = 0.6 * wx(y) + (T[k * 4] - 128) * t, uz = 0.6 * wz(y) + (T[k * 4 + 1] - 128) * t, U = Math.hypot(ux, uz); let offen = 0;
      for (let d = 1; d <= 4; d++) { const a = klemme(Math.round(i - ux / Math.max(0.5, U) * d), 0, n - 1), b = klemme(Math.round(j - uz / Math.max(0.5, U) * d), 0, n - 1), q = b * n + a; offen += (1 - (E.boden[q] & 15) / 15) * (1 - (E.boden2[q] >> 4) / 15) / 4; }
      F.ausloeser[k] = kante * (0.3 + 0.7 * offen) * (0.35 + 0.65 * glatt(1, 4.5, U));
    } }
  const auf = hangschicht(F, warm, 1, ab.W);

  // Talwind (m/s, talauf > 0) über der Zelle c in der Höhe y
  const talwindAn = (c, y) => { const T = E.tal, tl = Math.hypot(T[c * 4] - 128, T[c * 4 + 1] - 128) / 14 * E.talwind, h = (y - T[c * 4 + 2] * 16) / Math.max(200, T[c * 4 + 3] * 10); return tl < 0.05 || !T[c * 4 + 3] ? 0 : tl * talprofil(h, tl); };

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
  // Kräftiger Talwind zehrt den Hangwind am unteren Hang weitgehend auf (Goger & Dipankar, Inntal am Nachmittag)
  for (let k = 0; k < N; k++) { const f = 1 - 0.6 * glatt(3, 8, Math.max(0, talwindAn(k, F.hm[k] + 50))); HX[k] *= f; HZ[k] *= f; }
  for (let k = 0; k < N; k++) { const q = Math.E * 0.3 * HD[k]; qx[k] = HX[k] * q; qz[k] = HZ[k] * q; }

  // Hänge und Gipfel, die über die Mischungsschicht des Tals hinausragen, bauen sich in der Sonne ihre eigene, dünnere: So trägt es vormittags an hohen Südosthängen schon, während
  // das Tal noch unter seiner Kaltluft liegt (Riviera-Projekt: Hänge heizen kräftig, die Talluft bleibt stabil). Siehe hangOben in schichtung.js.
  const obenBei = (h) => hangOben(stand, h), hangluft = (h) => hangluftBei(stand, h);

  // Kamm- und Talhöhe der Umgebung (≈ 2,5 km) für die Talatmosphäre und die Abschirmung des Höhenwinds
  const rad = Math.max(3, Math.round(2400 / dx));
  const zug = (A, f) => { const B = new Float32Array(N), C = new Float32Array(N); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let v = A[j * n + i]; for (let a = -rad; a <= rad; a += 2) { const x = klemme(i + a, 0, n - 1); v = f(v, A[j * n + x]); } B[j * n + i] = v; } for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let v = B[j * n + i]; for (let a = -rad; a <= rad; a += 2) v = f(v, B[klemme(j + a, 0, n - 1) * n + i]); C[j * n + i] = v; } return C; };
  let kamm = zug(F.hm, Math.max), tal = zug(F.hm, Math.min);
  // Talatmosphäre: Was an den Hängen aufsteigt, sinkt über der Talmitte ab und wärmt dort die Luft von oben. Über dem Talboden wächst darum keine tiefe
  // Mischungsschicht: Im Riviera-Tal (Tessin) blieb die Luft an allen Sonnentagen leicht stabil, durchmischt war nur etwa die untere Hälfte des Tals
  // (Weigel & Rotach 2004, Weigel u. a. 2006). Bärte vom Talboden laufen sich dort tot, vormittags im Rest der nächtlichen Inversion fast sofort; tragen tun
  // die Hänge. Ragt die Mischungsschicht weit über die Kämme, wird das Tal zunehmend mit durchspült; in weiten Becken gibt es den Effekt nicht. Zahlen [A]
  const talluft = (x, z, h) => {
    const i = klemme(Math.floor((x - x0) / dx), 0, n - 1), j = klemme(Math.floor((z - z0) / dx), 0, n - 1), c = j * n + i, T = kamm[c] - tal[c], tief = 1 - glatt(0.12, 0.45, (h - tal[c]) / Math.max(1, T)), eng = glatt(350, 900, T), luft = hangluft(h); if (tief * eng < 0.02) return luft;
    const hoch = (stand.zi - tal[c]) / T, d = 2.4 * (1 - 0.75 * glatt(0.9, 2.3, hoch)) * tief * eng, zm = tal[c] + T * (0.15 + 0.35 * glatt(0.6, 1.4, hoch)), zk = Math.max(zm + 200, kamm[c]);
    return { ...luft, theta: (y) => luft.theta(y) - d * (1 - glatt(zm, zk, y)) };
  };

  // --- Fußpunkte und Schläuche (Mittel über Pulse und Pausen; die Pulse macht atmosphaere.js)
  const punkte = fusspunkte(F, auf.frei, stand, E.vorher, obenBei), windBetrag = (y) => Math.hypot(wx(y), wz(y));
  // Was am Schlauch zerrt: Windunterschied über 200 m Höhe und die Unruhe des Windes selbst
  const zerren = (y) => Math.hypot(wx(y + 100) - wx(y - 100), wz(y + 100) - wz(y - 100)) + 0.1 * windBetrag(y);
  // Verhältnis von Auftrieb zu Windreibung: −zi/L = 0,4·(w*/u*)³. Unter ≈ 30 zerreißt der Wind die Thermik in kürzere Schübe, unter 4 fast ganz [A]
  const tiefe = Math.max(200, stand.zi - stand.zb), wStern = Math.cbrt(Math.max(0, G / T0 * hSumme / N * tiefe / (RHO * CP))), uStern = 0.074 * windBetrag(stand.zb + 0.5 * tiefe);
  const ruhig = glatt(4, 30, 0.4 * (wStern / Math.max(0.05, uStern)) ** 3);
  // Dasselbe im Tal: Dort zerrt der Talwind (kräftig bis zur halben Taltiefe, darüber läuft er aus, siehe Anfangsfeld), und die durchmischte Schicht ist flacher
  const imTal = (x, z, h) => {
    const c = klemme(Math.floor((z - z0) / dx), 0, n - 1) * n + klemme(Math.floor((x - x0) / dx), 0, n - 1), U = Math.abs(talwindAn(c, h + 100)), zieh = (y) => zerren(y) + Math.abs(talwindAn(c, y + 100) - talwindAn(c, y - 100)) + 0.1 * Math.abs(talwindAn(c, y)); if (U < 0.3) return { zieh: zerren, ruhig };
    const ws = Math.cbrt(Math.max(0, G / T0 * Math.max(20, hSumme / N) * Math.min(tiefe, Math.max(300, E.tal[c * 4 + 3] * 5)) / (RHO * CP))); return { zieh, ruhig: Math.min(ruhig, glatt(4, 30, 0.4 * (ws / Math.max(0.05, 0.074 * U)) ** 3)) };
  };
  // 0 flach … 1 Hang: mittlere Neigung im Umkreis von 300 m um den Fußpunkt
  const hangAnteil = (x, z) => { const i = Math.floor((x - x0) / dx), j = Math.floor((z - z0) / dx), m = Math.max(1, Math.round(300 / dx)); let s = 0, c = 0; for (let b = -m; b <= m; b++) for (let a = -m; a <= m; a++) { const u = i + a, v = j + b; if (u < 0 || v < 0 || u >= n || v >= n) continue; const k = v * n + u; s += Math.hypot(F.nx[k], F.nz[k]); c++; } return c ? glatt(0.07, 0.32, s / c) : 0; };
  // Anteil frisch beschatteter Zellen an der Ablösung: Dort beginnt der erste Schub jetzt
  const frischBei = (x, z) => { if (!F.frisch) return 0; const i = Math.floor((x - x0) / dx), j = Math.floor((z - z0) / dx), m = Math.max(1, Math.round(250 / dx)); let s = 0, c = 0; for (let b = -m; b <= m; b++) for (let a = -m; a <= m; a++) { const u = i + a, v = j + b; if (u < 0 || v < 0 || u >= n || v >= n) continue; const k = v * n + u; s += auf.frei[k] * F.frisch[k]; c += auf.frei[k]; } return c > 0 ? s / c : 0; };
  const baerte = [];
  for (const p of punkte) {
    // Teil der Wärme, der im geordneten Kern aufsteigt; der größere Rest hebt sich als Durcheinander kleiner Blasen (ANNAHME, geeicht an Steigwerten)
    // Manche Stellen gehen besser als andere (Bewuchs, Trockenheit, Geländekanten, die das 125-m-Gitter nicht kennt): ortsfest gestreut
    const Qm = p.Q * 0.50 * Math.exp(0.75 * ortsgunst(p.x, p.z)) * (1 - 0.55 * nm);      // abends weich und schwach
    // Anteil der Zeit mit Ablösung: Lange geheizte Hänge liefern ständig nach, dort steht fast ein durchgehender Schlauch. Im Flachen und am Talboden muss
    // sich nach jeder Blase erst eine neue Warmluftschicht bilden: kürzere Schübe, längere Pausen, dafür kräftiger (gleiche Wärme) [A]
    const hang = hangAnteil(p.x, p.z), anteil = klemme(0.34 + 0.18 * hang + (0.24 + 0.09 * hang) * glatt(8e6, 7e7, Qm), 0.34, 0.85);
    const Q = Qm / anteil, L = imTal(p.x, p.z, p.h), b = steige(Q, p.h, 105, talluft(p.x, p.z, p.h), L.zieh, 0.8, Math.max(3.5, 2.5 * wStern));
    if (b.top - p.h < 120) continue;
    baerte.push({ x: p.x, z: p.z, h: p.h, Q, anteil: anteil * (0.6 + 0.4 * L.ruhig), bart: b, id: p.id, frisch: frischBei(p.x, p.z) });
  }

  // --- 3D-Gitter
  const dy = E.dy, y0 = Math.floor((hMin - dy) / dy) * dy, ny = Math.min(64, Math.ceil((Math.max(hMax + 700, Math.min(stand.zi + 300, hMax + 1500)) - y0) / dy));
  const g = gitterBauen(F, n, dx, dy, ny, y0, ecken);
  const kasten = (A, m) => {                                     // gleitendes Mittel über ±m Zellen, erst Ost–West, dann Nord–Süd
    const B = new Float32Array(N), C = new Float32Array(N), w = 2 * m + 1;
    for (let j = 0; j < n; j++) { let s = 0; for (let a = -m; a <= m; a++) s += A[j * n + klemme(a, 0, n - 1)]; for (let i = 0; i < n; i++) { B[j * n + i] = s / w; s += A[j * n + Math.min(n - 1, i + m + 1)] - A[j * n + Math.max(0, i - m)]; } }
    for (let i = 0; i < n; i++) { let s = 0; for (let a = -m; a <= m; a++) s += B[klemme(a, 0, n - 1) * n + i]; for (let j = 0; j < n; j++) { C[j * n + i] = s / w; s += B[Math.min(n - 1, j + m + 1) * n + i] - B[Math.max(0, j - m) * n + i]; } }
    return C;
  };
  const weich = (A) => { const m = Math.max(1, Math.round(700 / dx)); return kasten(kasten(A, m), m); };
  // Umkehrthermik: wenn die Hänge abends auskühlen, aber der Tag gut geheizt hat, über dem Talgrund. Wie stark, entscheidet die Kaltluft der Hänge im Umkreis von 1,5 km:
  // enge, tiefe Täler mehr, weite Talböden kaum. Maßstab ist das Vario: Wer ruhig kreist, steigt typisch mit 0,4 m/s (Erfahrungswert Alex, 01.01.2027), nach Tagen mit hoher
  // Durchmischung auch mit 0,8 m/s. Die Luft selbst steigt um das Eigensinken schneller, also 1 bis 1,5 m/s, selten 2. Dafür reicht die Kaltluft nur, wenn sich das Steigen auf einen
  // gut 300 m breiten Streifen über der Talmitte sammelt (bart.js). Sie reicht bis knapp unter Kammhöhe, höher hebt die einfließende Luft die Talluft nicht
  const Hf = E.stand.H ?? 100, um = nm * (1 - glatt(10, 60, Hf)) * glatt(-58, -35, Hf) * glatt(500, 1200, stand.zi - stand.zb) * (1 - glatt(4, 8, windBetrag(stand.zb + 600)));
  if (um > 0.05) {
    const haenge = new Float32Array(N), gut = mix(0.7, 1.3, glatt(1000, 2800, stand.zi - stand.zb)); for (let k = 0; k < N; k++) if (F.hm[k] > tal[k] + 60) haenge[k] = kalt[k] / (dx * dx);
    const zufluss = kasten(haenge, Math.round(1500 / dx)), orte = [], passt = (c, mind) => { const i = c % n, j = (c - i) / n; return i > 3 && j > 3 && i < n - 4 && j < n - 4 && F.hm[c] < tal[c] + 90 && kamm[c] - tal[c] > 500 && ab.W[c] > mind; };
    const setze = (x, z, c, id) => { const kern = 2.1 * Math.tanh(0.07 * um * gut * zufluss[c]); if (kern < 0.5 || orte.some((o) => Math.hypot(o.x - x, o.z - z) < 2000)) return; orte.push({ x, z }); const h = F.hm[c] + 120; baerte.push({ x, z, h, Q: ab.W[c], anteil: 0.98, bart: umkehr(h, kern, klemme(0.9 * (kamm[c] - tal[c]), 450, 1200)), id, umkehr: true }); };
    for (const v of E.vorher || []) if (v.umkehr) { const i = Math.floor((v.x - x0) / dx), j = Math.floor((v.z - z0) / dx); if (i > 0 && j > 0 && i < n && j < n) setze(v.x, v.z, j * n + i, v.id); }
    const k2 = []; for (let c = 0; c < N; c++) if (passt(c, 1e7)) k2.push(c);
    for (const c of k2.sort((a, b) => ab.W[b] - ab.W[a])) setze(x0 + (c % n + 0.5) * dx, z0 + (Math.floor(c / n) + 0.5) * dx, c);
  }
  kamm = weich(kamm); tal = weich(tal);
  // Freier Wind je Zelle: aus dem groben Fernfeld (rechneFern: So strömt es um die Berge im Umkreis von 24 km hierher), sonst überall gleich
  const fu = new Float32Array(ny * N), fw = new Float32Array(ny * N), fs = new Float32Array(ny * N);
  { const V = E.fern; for (let k = 0; k < ny; k++) { const y = y0 + (k + 0.5) * dy, ax = wx(y), az = wz(y); if (!V) { fu.fill(ax, k * N, k * N + N); fw.fill(az, k * N, k * N + N); fs.fill(-1, k * N, k * N + N); continue; }
      const fy = klemme((y - V.y0) / V.dy - 0.5, 0, V.ny - 1.001), p = fy | 0, w = fy - p, L = V.nx * V.nz;
      for (let j = 0; j < n; j++) { const b = klemme((z0 + (j + 0.5) * dx - V.z0) / V.dx - 0.5, 0, V.nz - 1.001), q = b | 0, v = b - q; for (let i = 0; i < n; i++) { const a = klemme((x0 + (i + 0.5) * dx - V.x0) / V.dx - 0.5, 0, V.nx - 1.001), r = a | 0, u = a - r, o = (p * V.nz + q) * V.nx + r;
          const lies = (A) => ((A[o] * (1 - u) + A[o + 1] * u) * (1 - v) + (A[o + V.nx] * (1 - u) + A[o + V.nx + 1] * u) * v) * (1 - w) + ((A[o + L] * (1 - u) + A[o + L + 1] * u) * (1 - v) + (A[o + L + V.nx] * (1 - u) + A[o + L + V.nx + 1] * u) * v) * w, c = k * N + j * n + i; fu[c] = lies(V.U); fw[c] = lies(V.W); fs[c] = lies(V.S); } } } }
  // Lee: für jede Säule der Horizontwinkel gegen den Wind in mehreren Höhen (wie weit ragt der Grat luvwärts auf?). Zweimal: für den Höhenwind und für den
  // Talwind, der hinter Rippen und Nasen genauso Rotor und Kehrwasser macht (DHV-info 170, 190).
  // leeF/leeT: abgelöste Zone 0…1 · leeU: Wind, der sie antreibt (m/s) · leeN: Streuung der Luft im Nachlauf dahinter (m/s)
  const leeF = new Float32Array(ny * N), leeT = new Float32Array(ny * N), leeU = new Float32Array(ny * N), leeN = new Float32Array(ny * N);
  { const s = Math.round(5000 / dx); let nachlauf = 0;
    const abgeloest = (c, i, j, y, lx, lz, U, N1) => { let m = -1, D = 1, grat = 0, steil = 0; nachlauf = 0;
      for (let d = 1; d <= s; d += d < 6 ? 1 : d < 14 ? 2 : 3) { const a = Math.round(i + lx * d), b = Math.round(j + lz * d); if (a < 0 || b < 0 || a >= n || b >= n) break; const g = F.hm[b * n + a], t = (g - y) / (d * dx); if (t > m) { m = t; D = d; grat = g; } }
      if (m < -0.16) return 0;
      // Ablösung hinter Leehängen über 15°, ab 18–20° immer (Finnigan 1988). Reichweite 2–3½ Grathöhen (Menke u. a. 2019). Stabile Luft schmiegt sich an: ab N·A/U > 2 weniger, ab 4 nicht mehr
      // (A: halbe Breite des Bergs, hier zweimal die Höhe). Scherschicht hinter dem Grat sinkt mit rund 4° ab
      const v = Math.min(3, D), q = Math.round(j + lz * (D - v)) * n + Math.round(i + lx * (D - v)), hoch = Math.max(1, grat - tal[c]), ab = D * dx; steil = glatt(0.24, 0.36, Math.max((grat - F.hm[q]) / (v * dx), F.nx[c] * lx + F.nz[c] * lz)); if (steil <= 0) return 0;
      const f = steil * glatt(1, 4, U) * (1 - glatt(2, 4, N1 * 2 * hoch / U)); if (f <= 0) return 0;
      // Dahinter bleibt es unruhig, bis zum 9-Fachen der Höhe und gut 200 m über Grathöhe (Menke: am nächsten Kamm Turbulenzgrad 31 statt 12 %)
      nachlauf = 0.12 * U * f * glatt(-0.16, 0.02, m) * (1 - glatt(4 * hoch, 9 * hoch, ab)) * glatt(80, 250, hoch);
      return f * glatt(-0.07, 0.21, m) * (1 - glatt(klemme(2.2 * hoch, 400, 2400), klemme(3.6 * hoch, 800, 3600), ab)); };
    for (let k = 0; k < ny; k++) { const y = y0 + (k + 0.5) * dy, N1 = Math.sqrt(Math.max(0, G / T0 * (stand.theta(y + 100) - stand.theta(y - 100)) / 200));
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const c = j * n + i, q = k * N + c; if (y < F.hm[c] - dy) continue; const ux = fu[q], uz = fw[q], U = Math.hypot(ux, uz);
        const h = U < 0.3 ? 0 : abgeloest(c, i, j, y, -ux / U, -uz / U, U, N1), hn = U < 0.3 ? 0 : nachlauf, tw = Math.max(0, talwindAn(c, y)); let t = 0; nachlauf = 0; if (tw > 1) { const tx = E.tal[c * 4] - 128, tz = E.tal[c * 4 + 1] - 128, l = Math.hypot(tx, tz) * Math.sign(E.talwind); t = abgeloest(c, i, j, y, -tx / l, -tz / l, tw, N1); }
        leeF[q] = h; leeT[q] = t; leeU[q] = h * U >= t * tw ? 0.85 * U : tw; leeN[q] = Math.max(hn, nachlauf); }
    } }
  // Seewind: Über dem kühlen Wasser ist die Luft dichter und fließt tagsüber zum warmen Ufer, darüber zurück; über dem See sinkt es. Erst ab etwa 2 km Breite
  // deutlich (ab ≈ 10 km/h Wind bildet er sich nicht mehr aus: KIT, „Thermik von A bis Z“), am Bodensee oder Chiemsee 2–4 m/s, wenige hundert Meter hoch. Nachts kehrt er schwach um. Zahlen [A]
  let sx = null, sz = null;
  if (F.nass && F.nass.some((w) => w > 0.9)) { const m = Math.max(2, Math.round(600 / dx)), W = kasten(kasten(F.nass, m), m), L = (2 * m + 1) * dx, antrieb = hSumme / N > 0 ? 3 * glatt(20, 160, hSumme / N) * (1 - glatt(2, 5, 0.7 * windBetrag(stand.zb + 500))) : -0.8 * glatt(0, 30, -hSumme / N); sx = new Float32Array(N); sz = new Float32Array(N);
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { const k = j * n + i, g = antrieb * L / (2 * dx) * glatt(0.12, 0.42, W[k]) * (F.hm[k] - tal[k] < 220 ? 1 : 0.3); sx[k] = -g * (W[k + 1] - W[k - 1]); sz[k] = -g * (W[k + n] - W[k - n]); } }
  // Schirmt gegen den Wind ein Berg ab? Tiefe Lagen sind nur dann windgeschützt, wenn luvwärts höheres Gelände steht (flacher als etwa 1 : 14 darüber hinweg wirkt nicht
  // mehr); ein Hang über offenem Land bekommt den Wind schon unten ab. Auf jeder zweiten Zelle gerechnet, Blick 6 km weit; was weiter weg liegt, steckt im Fernfeld (ohne Fernfeld am Gebietsrand ein Mittelwert)
  const nh = Math.ceil(n / 2), schirm = new Float32Array(ny * nh * nh);
  for (let k = 0; k < ny; k++) { const y = y0 + (k + 0.5) * dy;
    for (let b = 0; b < nh; b++) for (let a = 0; a < nh; a++) { const i = 2 * a, j = 2 * b, c = k * N + j * n + i, W = Math.hypot(fu[c], fw[c]) || 1, lx = -fu[c] / W, lz = -fw[c] / W; let m = 0, weit = 0;
      for (let d = 4; d * dx <= 6000; d += d < 12 ? 2 : 4) { const p = Math.round(i + lx * d), q = Math.round(j + lz * d); if (p < 0 || q < 0 || p >= n || q >= n) break; weit = d * dx; const t = (F.hm[q * n + p] - y) / weit; if (t > m) m = t; }
      schirm[(k * nh + b) * nh + a] = Math.max(glatt(0.02, 0.12, m), fs[c] < 0 ? 0.7 * (1 - glatt(1000, 5000, weit)) : fs[c]); } }
  // Anfangsfeld in Zellmitten
  const u0 = new Float32Array(ny * N), w0 = new Float32Array(ny * N), T = E.tal, ft = E.talwind;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const c = j * n + i, tief = T[c * 4 + 3] * 10, zf = T[c * 4 + 2] * 16, tx = (T[c * 4] - 128) / 14, tz = (T[c * 4 + 1] - 128) / 14, tl = Math.hypot(tx, tz), relief = kamm[c] - tal[c];
    for (let k = 0; k < ny; k++) {
      const y = y0 + (k + 0.5) * dy; if (y < F.hm[c] - dy) continue;
      const rel = relief > 50 ? (y - tal[c]) / relief : 1, offen = 1 - glatt(150, 600, relief);
      const hinter = Math.max(0.2, schirm[(k * nh + (j >> 1)) * nh + (i >> 1)]), d = 1 - (1 - Math.max(offen * 0.85, 0.30 + 0.70 * glatt(0.35, 1.05, rel))) * hinter, da = Math.min(1, d + 0.25);     // quer zum Tal abgeschirmt, längs geführt
      const lee = 1 - 1.18 * leeF[k * N + c], leeTal = 1 - 1.18 * leeT[k * N + c];
      let ux = fu[k * N + c], uz = fw[k * N + c];
      if (tl > 0.2) { const ax = tx / tl, az = tz / tl, l = ux * ax + uz * az; ux = (ux - l * ax) * d + l * ax * da; uz = (uz - l * az) * d + l * az * da; } else { ux *= d; uz *= d; }
      ux *= lee; uz *= lee;
      if (tl > 0.05 && tief > 0) { const p = talprofil((y - zf) / Math.max(200, tief), tl * ft) * ft * leeTal; ux += tx * p; uz += tz * p; }
      if (sx) { const h = y - F.hm[c], p = 1 - glatt(120, 420, h) - 0.35 * glatt(420, 600, h) * (1 - glatt(700, 950, h)); ux += sx[c] * p; uz += sz[c] * p; }
      u0[k * N + c] = ux; w0[k * N + c] = uz; if (leeT[k * N + c] > leeF[k * N + c]) leeF[k * N + c] = leeT[k * N + c];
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
  // Totluft im Lee gibt kaum nach: Die ausgleichende Strömung geht darüber hinweg wie über einen verlängerten Berg, statt gleich hinter dem Grat hineinzusacken. Erst dadurch
  // steigt es auch über und in der Höhe noch hinter dem Grat (Windband, verglichen mit der Potentialströmung samt abgelöstem Lee: test/gratband.mjs)
  const zaeh = (a, b) => 1 - 0.9 * Math.max(leeF[a], leeF[b]), gl = leitwerte(g, leeF);
  const lam = new Float64Array(ny * N);
  const warmstart = E.lam && E.lam.length === lam.length;
  if (warmstart) lam.set(E.lam); else grob(F, E, g, rhs, Kv, lam, ecken, leeF);
  const rest = loese(gl, rhs, Kv, lam, warmstart ? E.rundenWarm || 24 : E.runden || 60, 1.75);

  // --- Ergebnis: Geschwindigkeiten auf den Zellwänden, im Fels aus den Nachbarn fortgesetzt (damit das Ablesen am Hang nicht gegen null zieht)
  const U = new Float32Array(e * ny * n), V = new Float32Array(n * (ny + 1) * n), Wz = new Float32Array(n * ny * e);
  let divMax = 0, divSum = 0, zellen = 0;
  for (let k = 0; k < ny; k++) for (let j = 0; j < n; j++) for (let i = 0; i <= n; i++) { const q = (k * n + j) * e + i; if (g.ax[q] <= 0) { U[q] = NaN; continue; } const l = i > 0 ? lam[(k * n + j) * n + i - 1] : 0, r = i < n ? lam[(k * n + j) * n + i] : 0; U[q] = wandU(k, j, i) + zaeh((k * n + j) * n + Math.max(0, i - 1), (k * n + j) * n + Math.min(n - 1, i)) * (r - l) / dx; }
  for (let k = 0; k < ny; k++) for (let j = 0; j <= n; j++) for (let i = 0; i < n; i++) { const q = (k * e + j) * n + i; if (g.az[q] <= 0) { Wz[q] = NaN; continue; } const l = j > 0 ? lam[k * N + (j - 1) * n + i] : 0, r = j < n ? lam[k * N + j * n + i] : 0; Wz[q] = wandW(k, j, i) + zaeh((k * n + Math.max(0, j - 1)) * n + i, (k * n + Math.min(n - 1, j)) * n + i) * (r - l) / dx; }
  for (let k = 0; k <= ny; k++) for (let c = 0; c < N; c++) { const q = k * N + c; if (g.ay[q] <= 0 || k === 0) { V[q] = NaN; continue; } const u = lam[(k - 1) * N + c], o = k < ny ? lam[k * N + c] : 0; V[q] = Kv[k] * zaeh((k - 1) * N + c, Math.min(ny - 1, k) * N + c) * (o - u) / dy; }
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
  const lee2 = new Uint8Array(ny * N), leeV = new Uint8Array(ny * N), leeS = new Uint8Array(ny * N); for (let q = 0; q < lee2.length; q++) { lee2[q] = Math.round(255 * klemme(leeF[q], 0, 1)); leeV[q] = Math.min(255, Math.round(8 * leeU[q])); leeS[q] = Math.min(255, Math.round(80 * leeN[q])); }
  return {
    n, ny, dx, dy, x0, z0, y0, U, V, W: Wz, HX, HZ, HD, hm: F.hm, lee: lee2, leeV, leeS, lam, schatten: flecken?.a || null, ...(E.pruefen ? { frei: auf.frei, stromAuf: auf.W, stromAb: ab.W } : null),
    ruhig, baerte: baerte.map((b) => ({ x: b.x, z: b.z, h: b.h, id: b.id, umkehr: !!b.umkehr, frisch: b.frisch || 0, Q: b.Q, anteil: b.anteil, n: b.bart.n, top: b.bart.top, V: Float32Array.from(b.bart.V), R: Float32Array.from(b.bart.R), wk: Float32Array.from(b.bart.wk), cx: b.cx, cz: b.cz, wolke: b.bart.wolke })),
    waerme: F.waermeRoh, sonnig: I1, mittelH: hSumme / N, info: { ms: Date.now() - t0, rest, divMittel: divSum / Math.max(1, zellen), divMax, punkte: punkte.length, achse: abw[abw.length >> 1] || 0 },
  };
}

// grobe Vorlösung auf halber Auflösung (waagrecht und senkrecht), rekursiv; gibt dem feinen Gitter die großräumige Lösung
function grob(F, E, g, rhs, Kv, lam, ecken, lee) {
  const { n, ny, dx, dy } = g; if (n < 24 || n % 2 || ny < 8) return;
  const m = n / 2, my = Math.ceil(ny / 2), e = n + 1, em = m + 1, E2 = new Float32Array(em * em);
  for (let j = 0; j <= m; j++) for (let i = 0; i <= m; i++) E2[j * em + i] = ecken[2 * j * e + 2 * i];
  const g2 = gitterBauen(null, m, 2 * dx, 2 * dy, my, g.y0, E2), r2 = new Float64Array(my * m * m), l2 = new Float64Array(my * m * m), K2 = new Float32Array(my + 1), lee2 = new Float32Array(my * m * m);
  for (let k = 0; k < ny; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) lee2[((k >> 1) * m + (j >> 1)) * m + (i >> 1)] += lee[(k * n + j) * n + i] / 8;
  for (let k = 0; k < ny; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) r2[((k >> 1) * m + (j >> 1)) * m + (i >> 1)] += rhs[(k * n + j) * n + i];
  // Quellen in Zellen, die grob ganz im Fels liegen, in die nächste freie Zelle darüber
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) for (let k = 0; k < my - 1; k++) { const c = (k * m + j) * m + i; if (g2.ay[((k + 1) * m + j) * m + i] < 0.02 && r2[c]) { r2[c + m * m] += r2[c]; r2[c] = 0; } }
  for (let k = 0; k <= my; k++) K2[k] = Kv[Math.min(ny, 2 * k)];
  grob(null, null, g2, r2, K2, l2, E2, lee2);
  loese(leitwerte(g2, lee2), r2, K2, l2, n > 48 ? 70 : 60, 1.7);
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
