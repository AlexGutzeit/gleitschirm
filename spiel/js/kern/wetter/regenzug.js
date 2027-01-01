// regenzug.js – Regenkarte eines Tages und wie die Front zwischen den Stundenkarten wandert. Ohne three.js (läuft auch in Node).
//
// Gemessen ist Regen nur als Stundensumme (INCA; Vorhersage ebenso). Blendet man zwei Karten einfach über, verblasst die Front an einem Ort und taucht am nächsten auf, und ein Platzregen von
// zwanzig Minuten wird zu einer Stunde Nieseln. Deshalb in zwei Schritten:
//  1. Zug: Wie weit ist das Muster von einer Karte zur nächsten gewandert? Beste Übereinstimmung im Umkreis von 24 km, wie bei der Radarvorhersage. Entlang einer geraden Front sagt das
//     Muster nichts über die Bewegung; dort entscheidet der Wind in 2,5–5 km Höhe (Ballon), der Regengebiete lenkt.
//  2. Schärfe: Ein Regenband, das mit v zieht, verschmiert in der Stundensumme auf v · 1 h (bei 40 km/h sind das 40 km). Gesucht ist das Muster zur vollen Stunde, das beim Weiterziehen
//     genau die Summen davor und danach ergibt – entlang der Zugrichtung schrittweise angenähert (Richardson 1972, Lucy 1974); es bleibt dabei überall ≥ 0.
// Dazwischen zieht das Muster weiter, das der vorigen vollen Stunde geht in das der nächsten über. So kommt die Front zuerst im Westen an und später im Osten, mit ihrer wirklichen Geschwindigkeit.
// Geprüft an 10-Minuten-Messungen von 17 Stationen im Umkreis von 60 km um Kössen (GeoSphere Austria, klima-v2-10min): An zwei Fronttagen (14.07. und 31.05.2026) lag der Regenbeginn mit bloßem
// Überblenden im Mittel 39 und 24 min daneben, so sind es 13 und 11 min. An Schauertagen bringt es wenig: Schauer entstehen und vergehen schneller, als sie ziehen.
// Alles hängt nur von Messwerten und einem festen Raster ab: In einer Runde zieht für alle dieselbe Front.
import { Hdf5 } from "./hdf5.js";
import { uZuLon, vZuLat } from "../gelaende-daten.js";
import { adressen, H0, NH } from "./messraster.js";
import { adresse, FRISCH } from "./vorhersage.js";

const STUFE = 7, N = 192, LEER = -1, HUNDERT = 100;             // Kacheln der Stufe 7 (≈ 212 km), Werte alle 1,1 km, in 1/100 mm
const FELD = 32000, GROB = 3000, HALB = 8, WEITE = 18;          // m: Abstand der Stützpunkte, Maschenweite beim Vergleich; Fenster ±24 km, gesuchte Wege bis ±54 km je Stunde
const VORGABE = 0.22;                                           // so stark zieht die Suche zum Höhenwind: je (10 m/s)² Abweichung so viel Übereinstimmung
const STUNDE = 3600, TEIL = 12, RUNDEN = 30;                    // Schärfe: Schritte je Stunde, Näherungsschritte

/** netCDF-Antwort (INCA oder Vorhersage) → Regensumme je Stunde auf dem Gitter der Kachel, Int16Array [Stunde][Zeile][Spalte] in 1/100 mm, LEER ohne Daten */
async function lesRegen(puffer, name, jahr, monat, tag, kx, ky) {
  const h = new Hdf5(puffer), la = (await h.lies("lat")).werte, F = await h.lies("lon"), lo = F.werte, D = await h.lies(name), w = D.werte, s = D.attribute.scale_factor ?? 1, plus = D.attribute.add_offset ?? 0, leer = D.attribute._FillValue, schief = F.form.length > 1, ny = schief ? F.form[0] : la.length, nx = schief ? F.form[1] : lo.length, n = 2 ** STUFE;
  const Z = await h.lies("time"), E = /^(\w+) since (\S+?)(?:[ T](\S+))?$/.exec(Z.attribute.units || "seconds since 1970-01-01"), ab = Date.parse(`${E[2]}T${(E[3] || "00:00:00").replace(/Z$/, "")}Z`), je = { s: 1000, m: 60000, h: 36e5, d: 864e5 }[E[1][0]], st = Array.from(Z.werte, (q) => Math.round((ab + Number(q) * je - Date.UTC(jahr, monat, tag)) / 36e5) - H0);
  const aus = new Int16Array(NH * N * N).fill(LEER); let a = nx / 2, b = ny / 2, a0 = a, b0 = b;
  for (let j = 0; j < N; j++) { a = a0; b = b0; for (let i = 0; i < N; i++) { const lon = uZuLon((kx + (i + 0.5) / N) / n), lat = vZuLat((ky + (j + 0.5) / N) / n);
    if (schief) for (let k = 0; k < (i ? 3 : 8); k++) { const p = Math.max(0, Math.min(nx - 2, Math.floor(a))), q = Math.max(0, Math.min(ny - 2, Math.floor(b))), o = q * nx + p, dlo = lon - lo[o], dla = lat - la[o], ax = lo[o + 1] - lo[o], ay = la[o + 1] - la[o], bx = lo[o + nx] - lo[o], by = la[o + nx] - la[o], d = ax * by - ay * bx; a = p + (dlo * by - dla * bx) / d; b = q + (dla * ax - dlo * ay) / d; }
    else { a = (lon - lo[0]) / (lo[nx - 1] - lo[0]) * (nx - 1); b = (lat - la[0]) / (la[ny - 1] - la[0]) * (ny - 1); } if (!i) { a0 = a; b0 = b; }
    if (a < -0.5 || b < -0.5 || a > nx - 0.5 || b > ny - 0.5) continue; const p = Math.max(0, Math.min(nx - 2, Math.floor(a))), q = Math.max(0, Math.min(ny - 2, Math.floor(b))), u = Math.max(0, Math.min(1, a - p)), v = Math.max(0, Math.min(1, b - q));
    for (let t = 0; t < st.length; t++) { if (st[t] < 0 || st[t] >= NH) continue; const o = (t * ny + q) * nx + p, l = (o) => { const x = w[o]; return x === leer || x !== x ? NaN : x * s + plus; }, e = (l(o) * (1 - u) + l(o + 1) * u) * (1 - v) + (l(o + nx) * (1 - u) + l(o + nx + 1) * u) * v; if (e === e) aus[(st[t] * N + j) * N + i] = Math.max(0, Math.min(32000, Math.round(e * HUNDERT))); } } }
  return aus;
}

export class Regenzug {
  /** M: Messraster (Tag, Abruf, Höhenraster), lenk(): { x, z } m/s, Wind, der Regengebiete lenkt */
  constructor(M, lenk) { this.M = M; this.lenkwind = lenk; this.H = M.H; this.kacheln = new Map(); this.zahl = 0; this.neu(); }
  neu() { this.felder = new Map(); this.grob = new Map(); this.einsaetze = new Map(); this.lenk = null; this.stand = (this.stand || 0) + 1; }

  hol(kx, ky) {
    const key = kx * 256 + ky, da = this.kacheln.get(key); if (da && (da.w || da.lauf || da.ab > Date.now())) return da.lauf; const K = { kx, ky, w: null, lauf: null, ab: 0 }, { jahr, monat, tag, art, holen } = this.M; this.kacheln.set(key, K);
    return K.lauf = (async () => { try {
      const jetzt = new Date().getUTCHours(), frisch = art >= 0 ? { frisch: FRISCH } : undefined; let I = null, V = null;
      if (art < 1 && (art < 0 || jetzt >= H0)) for (const { url, regen } of adressen(jahr, monat, tag, kx, ky, art < 0 ? undefined : Math.min(H0 + NH - 1, jetzt), { z: STUFE, nur: "regen" })) { const d = await holen(url, frisch && { ...frisch, name: `heute/regen/${jahr}-${monat}-${tag}/${kx},${ky}/${regen}` }); if (!d) continue; I = await lesRegen(d, regen, jahr, monat, tag, kx, ky); break; }
      if (art >= 0) { const d = await holen(adresse(jahr, monat, tag, STUFE, kx, ky, H0, NH, 0, ["tp"]), { ...frisch, name: `vorhersage/regen/${jahr}-${monat}-${tag}/${kx},${ky}` }); if (d) V = await lesRegen(d, "tp", jahr, monat, tag, kx, ky); }
      if (I && V) for (let o = 0; o < I.length; o++) if (I[o] === LEER) I[o] = V[o]; K.w = I ?? V; if (!K.w) K.ab = Infinity; else { this.zahl++; this.neu(); }
    } catch (e) { K.ab = Date.now() + 20000; console.warn("Regenkarte:", e?.message || e); } finally { K.lauf = null; } })();
  }
  /** Regenkarte im Umkreis r (m) holen: ein bis vier Abrufe von je rund 0,3 MB */
  async ladeUm(x, z, r = 90000) { const a = this.H.weltZuKachel(x - r, z - r, STUFE), b = this.H.weltZuKachel(x + r, z + r, STUFE), L = []; for (let ky = Math.floor(a.fy); ky <= Math.floor(b.fy); ky++) for (let kx = Math.floor(a.fx); kx <= Math.floor(b.fx); kx++) L.push(this.hol(kx, ky)); await Promise.all(L); return this.gibt(x, z); }
  gibt(x, z) { return this.stunde(x, z, 8) >= 0; }

  /** gemessene Summe (mm) der Stunde s am Ort; NaN ohne Daten */
  stunde(x, z, s) {
    if (s < 0 || s >= NH) return NaN; const k = this.H.weltZuKachel(x, z, STUFE), X = k.fx * N - 0.5, Y = k.fy * N - 0.5, i = Math.floor(X), j = Math.floor(Y), u = X - i, v = Y - j; let q = 0, m = 0, K = null, kk = -1;
    for (let n = 0; n < 4; n++) { const a = i + (n & 1), b = j + (n >> 1), kx = Math.floor(a / N), ky = Math.floor(b / N), key = kx * 256 + ky; if (key !== kk) { K = this.kacheln.get(key); kk = key; } if (!K?.w) continue; const e = K.w[(s * N + b - ky * N) * N + a - kx * N]; if (e < 0) continue; const g = (n & 1 ? u : 1 - u) * (n >> 1 ? v : 1 - v); q += e * g; m += g; }
    return m > 0.2 ? q / m / HUNDERT : NaN;
  }

  // ------------------------------------------------------------------ 1. Zug
  /** Regen der Stunde s im groben Raster, gedämpft, damit einzelne Schauerkerne nicht alles bestimmen */
  grobwert(s, i, j) {
    const k = ((i + 4096) * 8192 + j + 4096) * 32 + s; let w = this.grob.get(k); if (w !== undefined) return w; let q = 0, n = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const r = this.stunde((i + a / 3) * GROB, (j + b / 3) * GROB, s); if (r === r) { q += r; n++; } }
    w = n > 4 ? Math.sqrt(q / n) : NaN; this.grob.set(k, w); return w;
  }
  /** Bewegung (m/s) am Stützpunkt (I, J) von der Stunde s zur nächsten; guete 0…1 */
  bestimme(I, J, s) {
    const ci = Math.round(I * FELD / GROB), cj = Math.round(J * FELD / GROB), L = this.lenk, nichts = { x: L.x, z: L.z, guete: 0 }; let best = null, da = 0, summe = 0;
    for (let b = -HALB; b <= HALB; b += 2) for (let a = -HALB; a <= HALB; a += 2) for (const q of [s, s + 1]) { const w = this.grobwert(q, ci + a, cj + b); if (w === w) { da++; summe += w * w; } }
    if (da < 40 || summe / da < 0.04) return nichts;            // kaum Regen: nichts zu vergleichen
    const ms = GROB / STUNDE, lx = L.x / ms, lz = L.z / ms, R = HALB + WEITE / 2 + 1, Q = 2 * R + 1, F = this._F ??= [new Float32Array(Q * Q), new Float32Array(Q * Q)]; for (let b = -R, o = 0; b <= R; b++) for (let a = -R; a <= R; a++, o++) for (let q = 0; q < 2; q++) F[q][o] = this.grobwert(s + q, ci + a, cj + b); const [F0, F1] = F;      // beide Karten im Ausschnitt
    for (let dz = -WEITE; dz <= WEITE; dz++) for (let dx = -WEITE; dx <= WEITE; dx++) {
      const ab = ((dx - lx) ** 2 + (dz - lz) ** 2) * (ms / 10) ** 2; if (ab > 6) continue;       // mehr als 25 m/s neben dem Höhenwind zieht kein Regen
      const ax = dx >> 1, az = dz >> 1, bx = dx - ax, bz = dz - az; let n = 0, A = 0, B = 0, AA = 0, BB = 0, AB = 0;
      for (let b = -HALB; b <= HALB; b += 2) for (let a = -HALB; a <= HALB; a += 2) { const p = F0[(b - az + R) * Q + a - ax + R], q = F1[(b + bz + R) * Q + a + bx + R]; if (p !== p || q !== q) continue; n++; A += p; B += q; AA += p * p; BB += q * q; AB += p * q; }
      if (n < 30) continue; const va = AA - A * A / n, vb = BB - B * B / n, r = va > 0.05 * n && vb > 0.05 * n ? (AB - A * B / n) / Math.sqrt(va * vb) : 0, wert = r - VORGABE * ab - 0.12 * (1 - n / 81); if (!best || wert > best.wert) best = { wert, r, dx, dz };
    }
    if (!best) return nichts; const g = Math.max(0, Math.min(1, (best.r - 0.2) / 0.4)); return { x: L.x + (best.dx * ms - L.x) * g, z: L.z + (best.dz * ms - L.z) * g, guete: g };
  }
  /** Bewegung am Ort zwischen den Stunden s und s + 1, weich zwischen den Stützpunkten */
  zug(x, z, s, aus = { x: 0, z: 0, guete: 0 }) {
    this.lenk ??= this.lenkwind(); const a = x / FELD, b = z / FELD, i = Math.floor(a), j = Math.floor(b); aus.x = aus.z = aus.guete = 0;
    for (let q = 0; q < 4; q++) { const I = i + (q & 1), J = j + (q >> 1), g = (q & 1 ? a - i : 1 - a + i) * (q >> 1 ? b - j : 1 - b + j), k = ((I + 512) * 1024 + J + 512) * 32 + s; let F = this.felder.get(k); if (!F) this.felder.set(k, F = this.bestimme(I, J, s)); aus.x += F.x * g; aus.z += F.z * g; aus.guete += F.guete * g; }
    return aus;
  }

  // ------------------------------------------------------------------ 2. Schärfe
  /** Regen (mm je Stunde) am Ort genau am Ende der Stunde s (die Summen s und s + 1 stoßen dort aneinander); v: Zug (m/s) */
  spitze(x, z, s, v) {
    const n = TEIL, P = this._P ??= new Float64Array(2 * n + 1), Q = this._Q ??= new Float64Array(2 * n + 1), A = this._A ??= new Float64Array(2 * n + 2), hx = v.x * STUNDE / n, hz = v.z * STUNDE / n; let m = 0, q = 0;
    // Messungen: die Stunde davor an Orten in Zugrichtung (−n…0), die Stunde danach (0…n); jede ist das Mittel über n Stützstellen des Musters
    for (let i = 0; i <= n; i++) { const a = A[i] = this.stunde(x + (i - n) * hx, z + (i - n) * hz, s), b = A[n + 1 + i] = this.stunde(x + i * hx, z + i * hz, s + 1); if (a === a) { m += a; q++; } if (b === b) { m += b; q++; } }
    if (!q) return NaN; if (m / q < 0.02) return 0; P.fill(m / q);
    for (let r = 0; r < RUNDEN; r++) { Q.fill(0); const G = this._G ??= new Float64Array(2 * n + 1); G.fill(0);
      for (let i = 0; i < 2 * n + 2; i++) { const e = A[i]; if (e !== e) continue; const o = i <= n ? i : i - n - 1; let c = 0; for (let k = 0; k <= n; k++) c += P[o + k] * (k === 0 || k === n ? 0.5 : 1); c = (e + 1e-3) / (c / n + 1e-3); for (let k = 0; k <= n; k++) { const g = k === 0 || k === n ? 0.5 : 1; Q[o + k] += c * g; G[o + k] += g; } }
      for (let k = 0; k <= 2 * n; k++) if (G[k] > 0) P[k] *= Q[k] / G[k]; }
    return P[n];
  }
  /** Regen (mm je Stunde) am Ort zur Uhrzeit utc; NaN ohne Daten */
  regen(x, z, utc) {
    const t = Math.max(0, Math.min(NH - 2.0001, utc - H0)), s = Math.floor(t), u = t - s, v = this._v ??= { x: 0, z: 0, guete: 0 }, w = this._w ??= { x: 0, z: 0, guete: 0 };
    this.zug(x, z, s, v); const a = this.spitze(x - v.x * u * STUNDE, z - v.z * u * STUNDE, s, v); if (s + 2 >= NH) return a; this.zug(x, z, s + 1, w); const b = this.spitze(x + w.x * (1 - u) * STUNDE, z + w.z * (1 - u) * STUNDE, s + 1, w);
    return a === a ? (b === b ? a * (1 - u) + b * u : a) : b;
  }
  /** Anteil des Regens, der zu einem größeren Gebiet gehört (einzelne Schauer zeichnet und rechnet schauer.js): nach den Stundensummen höchstens anderthalbmal so viel wie im Mittel der 10 km ringsum */
  flaechenanteil(x, z, utc) {
    const t = Math.max(0, Math.min(NH - 1.0001, utc + 0.5 - H0)), s = Math.floor(t), u = t - s, lin = (X, Z) => { const a = this.stunde(X, Z, s), b = this.stunde(X, Z, s + 1); return a === a ? (b === b ? a * (1 - u) + b * u : a) : b === b ? b : 0; };
    let m = 0; for (let k = 0; k < 8; k++) m += lin(x + 10000 * Math.cos(k * Math.PI / 4), z + 10000 * Math.sin(k * Math.PI / 4)) / 8; return m < 0.05 ? 0 : Math.min(1, 1.5 * m / Math.max(0.05, lin(x, z))) * Math.min(1, (m - 0.05) / 0.1);
  }
  /** Wann in der Stunde nach der vollen Stunde s setzt am Ort kräftiger Regen ein (Front)? { bei: 0…1, kraft: 0…1 }; kraft 0: kein Einsatz */
  einsatz(x, z, s) {
    const key = `${Math.round(x / 500)},${Math.round(z / 500)},${s}`; let E = this.einsaetze.get(key); if (E) return E; if (!(Math.max(this.stunde(x, z, s) || 0, this.stunde(x, z, s + 1) || 0, this.stunde(x, z, s + 2) || 0) > 0.5)) { this.einsaetze.set(key, E = { bei: 0, kraft: 0 }); return E; } const R = []; let max = 0; for (let k = -2; k <= 12; k++) { const r = this.regen(x, z, H0 + s + k / 12); R.push(r === r ? r : 0); if (k >= 0) max = Math.max(max, R[k + 2]); }
    const vor = Math.max(R[0], R[1], R[2]); let k = 2; while (k < 14 && R[k] < vor + 0.4 * (max - vor)) k++; this.einsaetze.set(key, E = { bei: (k - 2) / 12, kraft: Math.max(0, Math.min(1, (max - 1.6 * vor - 0.6) / 2.4)) }); return E;
  }
}
