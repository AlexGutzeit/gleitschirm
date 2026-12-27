// atmosphaere.js – Luftbewegung über echtem Gelände: Grundwind mit Bodenreibung, Hangaufwind und Lee, Thermik nach Sonnenstand,
// Turbulenz. Ohne three.js (läuft auch in Node). Erste Fassung: alles, was nicht belegt ist, steht als ANNAHME im Text.
//
// luft(p, t) liefert den Wind in Weltachsen (x = Ost, y = oben, z = Süd) am Punkt p. Das Flugmodell ruft sie je Rechenschritt
// für jedes Flügelstück auf (≈ 7500-mal je Sekunde) → alles, was sich über Meter nicht ändert (Boden, Hang), wird je Zeitpunkt
// nur einmal gerechnet; Thermik und Turbulenz gelten je Punkt, damit sie über die Spannweite verschieden wirken (Klapper).
//
// Physik in Kürze
// - Grundwind: logarithmisches Profil über Grund (Rauigkeit z0 = 0,3 m, Wald/Wiese gemischt), ab ~100 m über Grund frei.
// - Hangaufwind: Potentialströmung folgt dem Gelände, am Boden w = U·∇h; nimmt mit der Höhe über Grund ab (Maßstab ≈ Breite
//   der Geländeform, hier 250 m, ANNAHME). Gefälle über ±120 m geglättet, damit einzelne Rinnen nicht zählen.
// - Lee: dieselbe Formel ergibt Abwind; die Strömung reißt aber ab → Abwind gedämpft (×0,6), dafür Turbulenz (Rotor).
// - Thermik: Auslöser auf sonnigen, konvexen Geländeformen (Grate, Kuppen, Sporne). Stärke aus dem fühlbaren Wärmestrom
//   (≈ ⅓ der Einstrahlung auf den Hang) über die Konvektionsgeschwindigkeit w* = (g/T·H·zi/(ρ·cp))^⅓ (Deardorff).
//   Querschnitt: Gaußkern mit Radius nach Allen (2006) r = 0,102·(z/zi)^⅓·(1 − 0,25·z/zi)·zi, darum ein Abwindring.
//   Senkrecht: kräftig ab 10 % der Schichthöhe, oben (ab 75 %) abklingend (ANNAHME; Allens Mittelprofil gilt fürs Flachland
//   und unterschätzt den Kern). Der Schlauch neigt sich mit dem Wind; zwischen den Schläuchen sinkt die Luft (Massenerhalt).
//   Über Schnee (Frühjahr, kern/jahreszeit.js) heizt die Sonne kaum: dort lösen fast keine Schläuche aus.
// - Turbulenz: Wertrauschen in zwei Größen (40 m und 14 m), mit dem Wind verfrachtet. Stärke aus Grundwert, Bodenreibung,
//   Lee und Schlauchrand.

import { einstrahlung } from "./sonne.js";
import { schneeAnteil, KEIN_SCHNEE } from "./jahreszeit.js";
import { zufall } from "./mathe.js";

const G = 9.81;

function glatt(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

// Gitterzufall −1…1 und weiches Wertrauschen
function hash3(ix, iy, iz, s) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(iz, 1440662683) ^ Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245); h ^= h >>> 16;
  return (h & 0xffff) / 32767.5 - 1;
}
function rauschen(x, y, z, s) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let fx = x - ix, fy = y - iy, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
  const l = (a, b, t) => a + (b - a) * t;
  return l(
    l(l(hash3(ix, iy, iz, s), hash3(ix + 1, iy, iz, s), fx), l(hash3(ix, iy + 1, iz, s), hash3(ix + 1, iy + 1, iz, s), fx), fy),
    l(l(hash3(ix, iy, iz + 1, s), hash3(ix + 1, iy, iz + 1, s), fx), l(hash3(ix, iy + 1, iz + 1, s), hash3(ix + 1, iy + 1, iz + 1, s), fx), fy),
    fz);
}
const RAUSCH_NORM = 2.7;   // Wertrauschen hat eine Streuung von ≈ 0,37 → auf 1 bringen (in Node nachgemessen)

export function baueAtmosphaere({ hoehen, wetter, sonne, seed = 7 }) {
  const W = { windRichtung: 315, wind: 3, basis: 2600, thermik: 1, turbulenz: 1, schnee: KEIN_SCHNEE, ...wetter };
  const zz = zufall(seed);
  const rw = W.windRichtung * Math.PI / 180;
  const windDir = { x: -Math.sin(rw), z: Math.cos(rw) };     // wohin der Wind weht (woher = windRichtung)
  const z0 = 0.3, logNorm = Math.log((100 + z0) / z0);
  const sRichtung = sonne.richtung;
  const flachI = einstrahlung({ x: 0, y: 1, z: 0 }, sRichtung, 1000);

  // Konvektionsgeschwindigkeit aus der Einstrahlung (W/m²) und der Schichthöhe über Grund (m)
  function wStern(I, zi) {
    const H = 0.33 * I;
    return Math.cbrt(Math.max(0, G / 290 * H * zi / (1.0 * 1005)));
  }
  const wSternFlach = wStern(flachI, Math.max(200, W.basis - 900));

  // ------------------------------------------------------------------ Thermikschläuche
  const thermiken = [];
  let letzteVerwaltung = -1, naechsteId = 1;
  function heizung(x, z) {
    const h = hoehen.hoehe(x, z);
    if (!(h > -100) || h > W.basis - 250) return null;
    const g = hoehen.gefaelle(x, z, 100);
    const nl = Math.hypot(g.x, 1, g.z), n = { x: -g.x / nl, y: 1 / nl, z: -g.z / nl };
    // über Schnee: der größte Teil wird zurückgestrahlt, der Rest schmilzt Schnee statt die Luft zu heizen (ANNAHME: 85 % weniger)
    const I = einstrahlung(n, sRichtung, h) * (1 - 0.85 * schneeAnteil(h, n, W.schnee));
    // Krümmung über ±300 m: negativ = konvex (Grat, Kuppe)
    const r = 300, lap = (hoehen.hoehe(x + r, z) + hoehen.hoehe(x - r, z) + hoehen.hoehe(x, z + r) + hoehen.hoehe(x, z - r) - 4 * h) / (r * r);
    const konvex = 1 + 2.5 * glatt(0, 0.004, -lap) - 0.6 * glatt(0, 0.004, lap);
    return { h, I, konvex };
  }
  function neueThermik(x, z, t, mitten) {
    const q = heizung(x, z);
    if (!q || q.I < 150) return false;
    // Annahmewahrscheinlichkeit: viel Sonne auf dem Hang und konvexe Form bevorzugt
    const p = Math.pow(q.I / Math.max(300, flachI), 2) * q.konvex * 0.5;
    if (zz() > p) return false;
    const zi = W.basis - q.h;
    const dauer = 360 + zz() * 600;
    const t0 = mitten ? t - zz() * dauer * 0.8 : t;
    thermiken.push({ id: naechsteId++, x, z, h: q.h, zi, wPeak: 1.8 * wStern(q.I, zi) * W.thermik * (0.7 + 0.6 * zz()), t0, t1: t0 + dauer });
    return true;
  }
  // je Bild einmal: Schläuche im Umkreis halten (Dichte ≈ 0,3 je km² auf gut geheiztem Gelände, ANNAHME)
  function verwalten(p, t) {
    if (t - letzteVerwaltung < 0.5) return;
    const erst = letzteVerwaltung < 0;
    letzteVerwaltung = t;
    const R = 6000;
    for (let i = thermiken.length - 1; i >= 0; i--) {
      const th = thermiken[i];
      if (t > th.t1 || Math.hypot(th.x - p.x, th.z - p.z) > R * 1.2) thermiken.splice(i, 1);
    }
    const ziel = Math.round(0.3 * Math.PI * (R / 1000) ** 2 * Math.min(1.2, flachI / 800) * Math.min(1.5, W.thermik));
    let versuche = erst ? 4000 : 40;
    while (thermiken.length < ziel && versuche-- > 0) {
      const a = zz() * 2 * Math.PI, r = R * Math.sqrt(erst ? zz() : 0.5 + 0.5 * zz());
      const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      // Mindestabstand zwischen Schläuchen ≈ 600 m
      if (thermiken.some((th) => Math.hypot(th.x - x, th.z - z) < 600)) continue;
      neueThermik(x, z, t, erst);
    }
  }

  // Schläuche in der Nähe eines Punkts (je Zeitpunkt einmal): Kernlage in dieser Höhe, Radius, Stärke
  function nahe(p, t, U, liste) {
    liste.length = 0;
    for (const th of thermiken) {
      const dz = p.y - th.h;
      if (dz < 0 || p.y > W.basis + 30) continue;
      const huelle = glatt(th.t0, th.t0 + 120, t) * (1 - glatt(th.t1 - 180, th.t1, t));
      if (huelle <= 0) continue;
      const zr = dz / th.zi;
      // Schlauchneigung: der Kern wird mit dem Wind versetzt, Steiggeschwindigkeit ≈ 0,6·wPeak
      const versatz = dz / Math.max(1, 0.6 * th.wPeak);
      const cx = th.x + U.x * versatz, cz = th.z + U.z * versatz;
      const rc = Math.max(30, 0.102 * Math.cbrt(Math.max(0.01, zr)) * (1 - 0.25 * zr) * th.zi);
      if (Math.hypot(p.x - cx, p.z - cz) > 3 * rc + 40) continue;
      const staerke = th.wPeak * glatt(0, 0.1, zr) * (1 - glatt(0.75, 1.02, zr)) * huelle;
      liste.push({ cx, cz, rc, staerke });
    }
    return liste;
  }
  // Beitrag der nahen Schläuche am Punkt: Aufwind und Randturbulenz
  const thermErg = { w: 0, rand: 0 };
  function thermik(p, liste) {
    let w = 0, rand = 0;
    for (const n of liste) {
      const q = Math.hypot(p.x - n.cx, p.z - n.cz) / n.rc;
      if (q > 3) continue;
      w += n.staerke * (Math.exp(-q * q) - 0.25 * Math.exp(-(((q - 1.8) / 0.6) ** 2)));
      rand += n.staerke * Math.exp(-(((q - 1) / 0.5) ** 2));
    }
    thermErg.w = w; thermErg.rand = rand;
    return thermErg;
  }

  // ------------------------------------------------------------------ je Zeitpunkt: Boden, Wind, Hang
  let ctxT = NaN;
  const ctx = { hg: 0, U: { x: 0, z: 0 }, wHang: 0, lee: 0, sigma: 0, wUmgebung: 0, nah: [] };
  function kontext(p, t) {
    ctxT = t;
    const hg = hoehen.hoehe(p.x, p.z);
    const hag = Math.max(1, p.y - (hg > -100 ? hg : 0));
    const prof = Math.min(1, Math.log((hag + z0) / z0) / logNorm);
    const Ub = W.wind * prof;
    ctx.hg = hg; ctx.U.x = windDir.x * Ub; ctx.U.z = windDir.z * Ub;
    // Hang: Gefälle grob (±120 m) aus Stufe 14, damit Rinnen und Einzelbäume nicht zählen
    const g = hoehen.gefaelle(p.x, p.z, 120, 14);
    const gl = Math.hypot(g.x, g.z), gk = gl > 1.2 ? 1.2 / gl : 1;
    const anstroemung = (windDir.x * g.x + windDir.z * g.z) * gk * W.wind;    // > 0: Luv
    const abkling = Math.exp(-hag / 250);
    ctx.wHang = (anstroemung > 0 ? Math.min(anstroemung, 0.8 * W.wind) : 0.6 * Math.max(anstroemung, -0.8 * W.wind)) * abkling;
    ctx.lee = Math.max(0, -anstroemung) * Math.exp(-hag / 300);
    // Sinken der Umgebungsluft in der Konvektionsschicht (Ausgleich der Schläuche)
    ctx.wUmgebung = p.y < W.basis ? -0.12 * wSternFlach * W.thermik * glatt(0, 150, hag) : 0;
    ctx.sigma = W.turbulenz * (0.12 + 0.08 * W.wind * Math.exp(-hag / 150) + 0.35 * ctx.lee);
    nahe(p, t, ctx.U, ctx.nah);
  }

  const aus = { x: 0, y: 0, z: 0 };
  function luft(p, t) {
    if (t !== ctxT) kontext(p, t);
    const th = thermik(p, ctx.nah);
    const s = ctx.sigma + W.turbulenz * 0.12 * th.rand;
    // Turbulenz: mit dem Wind verfrachtet, ändert sich zusätzlich langsam mit der Zeit
    const ax = p.x - ctx.U.x * t, az = p.z - ctx.U.z * t, ay = p.y;
    let tx = 0, ty = 0, tz = 0;
    if (s > 0.01) {
      const k1 = 1 / 40, k2 = 1 / 14, tt = t * 0.15;
      tx = rauschen(ax * k1, ay * k1 + tt, az * k1, 1) + 0.5 * rauschen(ax * k2, ay * k2 + tt, az * k2, 4);
      ty = rauschen(ax * k1, ay * k1 + tt, az * k1, 2) + 0.5 * rauschen(ax * k2, ay * k2 + tt, az * k2, 5);
      tz = rauschen(ax * k1, ay * k1 + tt, az * k1, 3) + 0.5 * rauschen(ax * k2, ay * k2 + tt, az * k2, 6);
      const f = s * RAUSCH_NORM / 1.118;   // zwei Lagen: Streuung √(1 + 0,25)
      tx *= f; ty *= f * 0.7; tz *= f;      // senkrecht etwas schwächer (Bodennähe, ANNAHME)
    }
    aus.x = ctx.U.x + tx; aus.z = ctx.U.z + tz;
    aus.y = ctx.wHang + ctx.wUmgebung + th.w + ty;
    return { x: aus.x, y: aus.y, z: aus.z };
  }

  // zur Anzeige und Prüfung
  function teile(p, t) {
    kontext(p, t);
    const th = thermik(p, ctx.nah);
    ctxT = NaN;   // der Zwischenstand gehört zu diesem Punkt, nicht zum Schirm: beim nächsten luft() neu rechnen
    return { boden: ctx.hg, wind: { ...ctx.U }, hang: ctx.wHang, umgebung: ctx.wUmgebung, thermik: th.w, rand: th.rand, sigma: ctx.sigma, lee: ctx.lee };
  }

  return { luft, verwalten, thermiken, teile, wetter: W, windDir, wSternFlach, flachI };
}
