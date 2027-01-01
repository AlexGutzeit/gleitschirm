// tagesgang.js – Aufbau der Luft an einem echten Tag: dieselben Größen wie luft/schichtung.js (baueTag), aber aus Messwerten. Ohne three.js.
//
// Messwerte: 1-km-Raster der GeoSphere Austria (messraster.js: Temperatur, Taupunkt, Wind, Sonne, Regen je Stunde) und Ballonaufstiege (sonden.js).
//
// Physik
// - Morgenprofil: im Tal das Raster (Kaltluftsee), ab gut 900 m darüber der Ballon. Zum Sonnenaufgang stimmen beide im Mittel auf 1 K überein (Innsbruck, Kössen).
// - Die gemessene Sonne heizt: gleiche Wärmebilanz wie im Monatsmodell. Daraus folgt, wie hoch die Luft durchmischt wird (zi). Zweite Schätzung: Wo trifft die am
//   Nachmittag gemessene Temperatur der Hänge auf die Temperatur der freien Luft? Das Mittel aus beiden gilt; so wirkt auch, was die Bilanz nicht kennt (Kaltluft, Bewölkung).
// - Zieht wärmere oder kältere Luft heran (Fronten), zeigt das der Vergleich der Aufstiege oberhalb von 2500 m: Das Profil wandert mit.
// - Kondensationsniveau: Temperatur und Taupunkt an den Messpunkten ringsum (125 m je Grad Unterschied).
// - Wind: unterhalb der Gipfel die freien Lagen im Raster, darüber die Ballone. Den Talwind liefert der Antrieb durch die Sonne, wo genug Messstellen stehen,
//   zur Hälfte der gemessene (talfaktor).
// ANNAHMEN sind mit [A] gekennzeichnet.
import { sonnenstand, einstrahlung, utcVersatz } from "../sonne.js";
import { klemme, glatt, mix } from "../mathe.js";
import { CP, RHO } from "../luft/schichtung.js";
import { regionalOrt } from "../luft/regional.js";
import { Messraster, NH, H0, T, TD, U, V, GL, RR } from "./messraster.js";
import { beiHoehe } from "./sonden.js";

const FLACH = { x: 0, y: 1, z: 0 }, KLAR = 0.88, WEIT = 30000;      // KLAR: gemessene Sonne an wolkenlosen Punkten gegenüber einstrahlung(); m: Umkreis des Profils
//             Jahreszeitfaktor der fühlbaren Wärme wie im Monatsmodell (schichtung.js, MONAT)
const JAHR_F = [0.75, 0.95, 1.2, 1.25, 1.1, 1.0, 1.0, 1.05, 1.05, 1.0, 0.85, 0.7];
const mitte = (L) => { if (!L.length) return NaN; const a = Float32Array.from(L).sort(); return a[a.length >> 1]; };

/** Messpunkte im Umkreis nach Höhenstufen von 200 m: [[Stufe, [[Kachel, Index, Höhe], …]], …] von unten nach oben */
function stufen(M, x, z) { const B = new Map(); M.punkte(x, z, WEIT, (K, k) => { const h = K.h?.[k]; if (!(h > -400)) return; const b = Math.round(h / 200); let C = B.get(b); if (!C) B.set(b, C = []); C.push([K, k, h]); }); return [...B].sort((a, c) => a[0] - c[0]); }
/** Höhenprofil aus dem Raster zur Stunde st (0 = 2 Uhr UTC): je Stufe Median von Temperatur und Taupunkt, dazu der Wind der freien Lagen */
function rasterProfil(B, st) {
  const L = []; for (const [b, C] of B) {
    const n = C.length, t = new Float32Array(n), td = new Float32Array(n), u = new Float32Array(n), v = new Float32Array(n), q = new Float32Array(n); let m = 0;
    for (const [K, k, h] of C) { const w = Messraster.roh(K, T, st, k); if (w !== w) continue; t[m] = w + 0.0098 * (h - b * 200); td[m] = Messraster.roh(K, TD, st, k); u[m] = Messraster.roh(K, U, st, k); v[m] = Messraster.roh(K, V, st, k); q[m] = u[m] * u[m] + v[m] * v[m]; m++; }
    if (m < 4) continue; const ab = q.slice(0, m).sort()[m - Math.max(3, Math.round(m * 0.35))]; let su = 0, sv = 0, a = 0; for (let i = 0; i < m; i++) if (q[i] >= ab) { su += u[i]; sv += v[i]; a++; }      // die windigsten 35 %: Kuppen und Grate, nicht die geschützten Mulden
    L.push({ z: b * 200, n: m, th: t.subarray(0, m).sort()[m >> 1] + 0.0098 * b * 200, td: td.subarray(0, m).sort()[m >> 1], u: su / (a || 1), v: sv / (a || 1) });
  }
  return L;
}
// Die Profile gelten für Felder von 6 km (so rechnet in einer Runde jeder mit denselben) und bleiben gemerkt: Das Strömungsfeld braucht sie alle zwei Minuten
const FELD = 6000, feldMitte = (M, x, z) => M.naechst(Math.round(x / FELD) * FELD, Math.round(z / FELD) * FELD), feldKey = (M, x, z) => `${Math.round(x / FELD)},${Math.round(z / FELD)},${M.zahl}`;
function profile(M, x, z) { const key = feldKey(M, x, z); let P = M.profile.get(key); if (!P) { const o = feldMitte(M, x, z), B = stufen(M, o.x, o.z); P = []; for (let s = 0; s < NH; s++) P.push(rasterProfil(B, s)); M.profile.set(key, P); } return P; }
/** dasselbe vorab, mit Pausen (das Bild läuft weiter) */
export async function bereiteProfile(M, x, z) {
  const key = feldKey(M, x, z); if (M.profile.has(key)) return; const pause = () => new Promise((r) => setTimeout(r, 0)), o = feldMitte(M, x, z), B = stufen(M, o.x, o.z), P = []; for (let s = 0; s < NH; s++) { await pause(); P.push(rasterProfil(B, s)); } if (feldKey(M, x, z) === key) M.profile.set(key, P);
}
const linie = (L, n, z) => { if (z <= L[0].z) return L[0][n]; for (let i = 1; i < L.length; i++) if (z <= L[i].z) return L[i - 1][n] + (L[i][n] - L[i - 1][n]) * (z - L[i - 1].z) / (L[i].z - L[i - 1].z); return L[L.length - 1][n]; };

/** gemessener Wind auf den Talböden, ausgedrückt in Stärken der Talwindkarte: { a: Faktor, g: Verlass 0…1 }. daten: Luftdaten; utc: Stunde */
export function talfaktor(M, daten, x, z, utc) {
  let a = 0, b = 0, q = 0, n = 0; const t = [0, 0, 0, 0]; M.punkte(x, z, 16000, (K, k, d, X, Y) => { const h = K.h?.[k]; daten.talBei(X, Y, t); const s = Math.hypot(t[0], t[1]); if (t[3] < 400 || s < 1.8 || !(h < t[2] + 130)) return; const u = M.wert(U, X, Y, utc), v = -M.wert(V, X, Y, utc); if (u !== u) return; a += u * t[0] + v * t[1]; b += s * s; q += u * u + v * v; n++; });
  if (n < 12 || !(q > 0)) return { a: 0, g: 0 }; const r = Math.abs(a) / Math.sqrt(b * q); const west = glatt(9.3, 10.2, M.H.weltZuGeo(x, z).lon); return { a: klemme(a / b / 0.6, -1.2, 2), g: 0.5 * west * glatt(0.12, 0.45, r) * glatt(10, 40, n) };      // 0,6: In 10 m Höhe weht gut die Hälfte des Winds im Kern der Talluft; westlich von Vorarlberg stützen zu wenige Messstellen das Raster
}

export function baueEchtTag({ echt, lat, lon, x, z, monat, talboden: zb, hypso = () => 1, bezugHoehe = 1500, talgross = 0.4, gemessen = null }) {
  const { M, S, jahr, tag } = echt, fz = utcVersatz(jahr, monat, tag, 12), jahrF = JAHR_F[monat], sonne = (h) => sonnenstand(lat, lon, jahr, monat, tag, h), region = { ...regionalOrt(lat, lon), nord: 0, sued: 0 };
  const sg = echt.schnee(lat, lon, monat), schneefrei = klemme((hypso(sg.nord) + hypso(sg.sued)) / 2, 0, 1), schneeF = 1 - 0.45 * glatt(0.6, 1, 1 - schneefrei);
  const stu = (h) => echt.uebergang(x, z, klemme(h - fz - H0, 0, NH - 1.001)), inZeit = (a, h) => { const q = stu(h), i = Math.floor(q); return a[i] + (a[i + 1] - a[i]) * (q - i); };

  // ---- Stundenwerte des Gebiets: Sonne (Anteil am klaren Himmel), Regen, Temperatur und Taupunkt im Tal, Kondensationsniveau
  const gl = new Float32Array(NH), rr = new Float32Array(NH), tTal = new Float32Array(NH), tdTal = new Float32Array(NH), basis = new Float32Array(NH), P = profile(M, x, z); const nah = [], mess = M.naechst(x, z); M.punkte(mess.x, mess.z, 12000, (K, k) => { if (K.h?.[k] > -400) nah.push([K, k, K.h[k]]); });
  const zM = Math.max(zb, nah.map((q) => q[2]).sort((a, b) => a - b)[Math.floor(nah.length * 0.04)] ?? zb);      // Talboden bei den Messpunkten (am Südrand der Daten liegen sie höher als der Ort selbst)
  // Basis: Kondensationsniveau, gemittelt über Tal und Hänge bis 1300 m darüber. Gegen die gemessene Untergrenze an Flugplätzen (Innsbruck, Salzburg, 14 Tage 2026): im Mittel ±40 m, Streuung 60 bis 240 m
  for (let s = 0; s < NH; s++) { const A = [], B = [], C = []; let g = 0, r = 0, ng = 0, nr = 0; for (const [K, k, h] of nah) { const t = Messraster.roh(K, T, s, k), d = Messraster.roh(K, TD, s, k); if (t !== t) continue; const gk = Messraster.roh(K, GL, s, k), rk = Messraster.roh(K, RR, s, k); if (gk === gk) { g += gk; ng++; } if (rk === rk) { r += rk; nr++; } if (h < zM + 200) { A.push(t + 0.0098 * (h - zb)); B.push(d); } if (h < zM + 1300) C.push(h + 125 * Math.max(0, t - d)); }
    gl[s] = ng ? g / ng : NaN; rr[s] = nr ? r / nr : 0; tTal[s] = mitte(A); tdTal[s] = mitte(B); basis[s] = mitte(C); }
  const klarSonne = (h) => { const s = sonne(h).richtung; return s.y > 0 ? KLAR * einstrahlung(FLACH, s, zb + 400) : 0; };
  const anteil = new Float32Array(NH); { let letzter = 0.8, summe = 0, voll = 0; for (let s = 0; s < NH; s++) { const k = klarSonne(s + H0 + fz); if (k > 90 && gl[s] === gl[s]) letzter = klemme(gl[s] / k, 0.05, 1.12); anteil[s] = letzter; } }
  const licht = (h) => inZeit(anteil, h), strahlung = (h) => klarSonne(h) * licht(h), nachmittag = (h) => glatt(195, 285, sonne(h).azimut);
  const nassBis = new Float32Array(NH); for (let s = 1; s < NH; s++) nassBis[s] = nassBis[s - 1] * 0.8 + rr[s];                              // mm, trocknet mit gut vier Stunden ab [A]
  const nass = (h) => 1 - 0.4 * glatt(0.5, 6, inZeit(nassBis, h));                                                                      // nasser Boden verdunstet, statt die Luft zu heizen [A]
  const waermeFlach = (h) => { const nm = nachmittag(h); return 0.30 * jahrF * schneeF * nass(h) * (1 - 0.18 * nm) * strahlung(h) - (28 + 30 * nm) * (0.4 + 0.6 * Math.min(1, licht(h))); };      // unter Wolken strahlt der Boden weniger ab

  // ---- Morgenprofil und freie Luft
  let auf = 4; while (auf < 9 && sonne(auf).richtung.y < 0.02) auf += 0.25; const sAuf = Math.round(stu(auf)), PM = P[sAuf]?.length > 1 ? P[sAuf] : [{ z: zb, th: 12 + 0.0098 * zb }, { z: zb + 2000, th: 20 + 0.0098 * zb }], oben = PM[PM.length - 1].z;
  const ballon = (h) => S?.profil(lat, lon, h - fz) ?? null, B0 = ballon(auf), thB = (A, y) => beiHoehe(A.t, y) + 0.0098 * y;
  // Ohne Ballon: über den höchsten Messpunkten nimmt die potentielle Temperatur mit 3,5 K/km zu (Mittel sonniger Tage)
  const versatz = 0.5, raster0 = (y) => (y <= oben ? linie(PM, "th", y) : PM[PM.length - 1].th + 0.0035 * (y - oben)) + versatz;            // Hänge sind morgens etwas kälter als die freie Luft daneben
  const th0 = (y) => { if (!B0) return raster0(y); const b = thB(B0, y); if (b !== b) return raster0(y); return mix(raster0(y), b, glatt(zb + 500, zb + 1300, y)); };
  const DZ = 25, NZ = 240, th0T = new Float64Array(NZ + 1); let hoch = -1e9; for (let k = 0; k <= NZ; k++) { const v = th0(zb + k * DZ); hoch = Math.max(hoch - 0.02, v); th0T[k] = hoch; }      // nie überadiabatisch
  const profil0 = (y) => { const q = klemme((y - zb) / DZ, 0, NZ - 0.001), i = Math.floor(q); return y > zb + NZ * DZ ? th0T[NZ] + 0.004 * (y - zb - NZ * DZ) : th0T[i] + (th0T[i + 1] - th0T[i]) * (q - i); };
  // Was der Wind heranbringt: Änderung der freien Luft seit dem Morgen (2500–4500 m, vom Tagesgang kaum berührt)
  const wandel = new Float32Array(NH); if (B0) for (let s = 0; s < NH; s++) { const B = ballon(s + H0 + fz); let q = 0, n = 0; for (const y of [2500, 3000, 3500, 4000, 4500]) { const d = beiHoehe(B.t, y) - beiHoehe(B0.t, y); if (d === d) { q += d; n++; } } wandel[s] = n ? klemme(q / n, -8, 8) : 0; }
  const frei = (y, h) => profil0(y) + inZeit(wandel, h);

  // ---- Mischungsschicht: Wärmebilanz und Messung
  const noetig = new Float64Array(NZ + 1); for (let k = 1; k <= NZ; k++) { const thm = th0T[k]; let e = 0; for (let i = 0; i < k; i++) e += Math.max(0, thm - 0.5 * (th0T[i] + th0T[i + 1])) * Math.max(0.12, hypso(zb + (i + 0.5) * DZ)) * DZ; noetig[k] = Math.max(noetig[k - 1] + 1, e * RHO * CP); }
  const ziAus = (en) => { let k = 1; while (k < NZ && noetig[k] < en) k++; return zb + (k - 1 + klemme((en - noetig[k - 1]) / (noetig[k] - noetig[k - 1]), 0, 1)) * DZ; }, enAus = (zi) => { const q = klemme((zi - zb) / DZ, 0, NZ - 0.001), i = Math.floor(q); return noetig[i] + (noetig[i + 1] - noetig[i]) * (q - i); };
  const DT = 1 / 6, NT = 24 * 6 + 1, energie = new Float64Array(NT), ziT = new Float32Array(NT), talw = new Float64Array(NT), traege = 4 + 2.4 * talgross, kraft = 1.15 + 0.30 * talgross, antrieb = 1 - 0.45 * (1 - schneefrei); let e = 0, tw = -0.21, spitze = zb;
  // Messung, wie in der Segelflug-Wetterberatung: Luft mit der Temperatur in 2 m Höhe (Tal und Hänge) steigt, bis sie so warm ist wie ihre Umgebung; 0,5 K dazu, weil sie feuchter und damit leichter ist. Geeicht an
  // Flugplatzmeldungen aus Innsbruck und Salzburg 2026: An 12 Tagen mit Quellwolken endet die Thermik im Mittel 130 m über deren Untergrenze, an 10 wolkenlosen Tagen meist deutlich darunter (85 % der Stunden)
  const ziMess = (h) => { const q = Math.round(stu(h)), L = P[q]?.filter((c) => c.z >= zb && c.z <= zb + 1500); if (!L?.length) return null; let s = 0, n = 0; for (const c of L) { s += c.th * c.n; n += c.n; } const thm = s / n + 0.5; let y = zb; while (y < zb + NZ * DZ && frei(y, h) < thm) y += DZ; return y; };
  for (let i = 0; i < NT; i++) {
    const h = i * DT, H = waermeFlach(h); if (H > 0 && h > auf - 0.5) e += H * 0.80 * 1.25 * DT * 3600; energie[i] = e; const zE = e > 0 ? ziAus(e) : zb, zM = H > 5 && h > auf + 1.5 ? ziMess(h) : null;
    const soll = zM === null ? zE : mix(zE, zM, 0.8); if (H > 0) spitze += (Math.max(zb, soll) - spitze) * Math.min(1, DT / 0.5); ziT[i] = spitze;                    // abends bleibt die durchmischte Schicht stehen
    const los = glatt(250 + 350 * talgross, 700 + 600 * talgross, spitze - zb), ziel = H > 0 ? kraft * H * antrieb / 215 * los : -0.21 * (0.3 + 0.7 * licht(h)); tw += (ziel - tw) * DT / (H > 0 ? traege : 1.8 + 2.4 * talgross); talw[i] = tw;
  }
  const lies = (a, h) => { const q = klemme(h / DT, 0, NT - 1.001), i = Math.floor(q); return a[i] + (a[i + 1] - a[i]) * (q - i); };
  const talwindBei = (h) => { const m = lies(talw, h), g = gemessen?.(H0 + stu(h)); return g ? mix(m, g.a, g.g) : m; };

  function stand(h) {
    const H = waermeFlach(h), zi = lies(ziT, h), dW = inZeit(wandel, h), abend = h > 12 ? glatt(0, 1, -H / 28) : 0;
    const thm = Math.max(profil0(zb), profil0(zi)) + dW, tGem = inZeit(tTal, h), tdGem = inZeit(tdTal, h), lclG = inZeit(basis, h), taupunkt = tdGem === tdGem ? tdGem : thm - 0.0098 * zb - 10;
    const E = Math.max(1, enAus(zi));
    const theta = (y) => (y < zi ? thm : Math.max(thm, frei(y, h))) - abend * 3 * Math.exp(-Math.max(0, y - zb) / 120);
    // Am Talboden gilt die gemessene Temperatur; bis einige hundert Meter darüber geht sie in das Profil der durchmischten und freien Luft über (dessen Schichtung bleibt)
    const zug = tGem === tGem ? klemme(tGem - (theta(zb) - 0.0098 * zb), -8, 8) : 0;
    const lcl = lclG === lclG ? lclG : zb + 125 * Math.max(0, thm - 0.0098 * zb + 0.7 - taupunkt), nm = nachmittag(h), tv = talwindBei(h), tv0 = talwindBei(h - 0.75), kalt = Math.max(0, profil0(zb + 1200) - 0.0042 * 1200 - profil0(zb));
    return { stunde: h, zb, zi, thm, lcl, decke: 99999, theta, H, talwind: tv, talwindNeu: glatt(0.12, 0.3, tv - tv0) * glatt(0.05, 0.35, tv) * (h < 16 ? 1 : 0), temperatur: (y) => theta(y) - 0.0098 * y + zug * Math.exp(-Math.max(0, y - zb) / 350), taupunkt, feuchte: 0, waermeAnteil: 0.30, jahrF, klar: 1, gamma: 0.0036, energie: E, kalt, hKalt: 400, nachmittag: nm, licht: licht(h), regen: inZeit(rr, h), nass: nass(h), gemessen: true };
  }

  // ---- Wind: { x, z } nach Osten und Süden. Raster (freie Lagen) bis zu den Gipfeln, Ballon darüber
  const windMerk = new Map();
  function windTabelle(h) {
    const key = Math.round(h * 12); let W = windMerk.get(key); if (W) return W; const q = stu(h), i = Math.floor(q), f = q - i, A = P[i], C = P[Math.min(NH - 1, i + 1)], B = ballon(h), n = 81; W = { x: new Float32Array(n), z: new Float32Array(n) };
    const ras = (y, k) => { if (!A?.length) return NaN; const a = linie(A, k, y), c = C?.length ? linie(C, k, y) : a; return a + (c - a) * f; }, oberst = A?.length ? A[A.length - 1].z : 0, unten = zb + 700;
    for (let k = 0; k < n; k++) { const y = Math.max(k * 100, Math.min(unten, oberst)), bu = B ? beiHoehe(B.u, y) : NaN, bv = B ? beiHoehe(B.v, y) : NaN, ru = ras(y, "u"), rv = ras(y, "v"); let g = bu === bu ? mix(0.35, 0.85, glatt(1500, 2600, y)) * Math.exp(-(B.alter / 9)) : 0; if (y > oberst) g = bu === bu ? Math.max(g, glatt(oberst - 200, oberst + 500, y)) : 0; if (ru !== ru) g = 1;
      const u = (g < 1 ? ru * (1 - g) : 0) + (g > 0 ? bu * g : 0), v = (g < 1 ? rv * (1 - g) : 0) + (g > 0 ? bv * g : 0), s = k * 100 < y ? 1 - 0.25 * Math.min(2, (y - k * 100) / 1000) : 1; W.x[k] = (u === u ? u : 0) * s; W.z[k] = -(v === v ? v : 0) * s; }
    windMerk.set(key, W); return W;
  }
  function hoehenwind(y, zi = zb, h = null) { const W = windTabelle(h ?? 14), q = klemme(y / 100, 0, 79.999), i = Math.floor(q), u = q - i, X = W.x[i] + (W.x[i + 1] - W.x[i]) * u, Z = W.z[i] + (W.z[i + 1] - W.z[i]) * u; return { x: X, z: Z, U: Math.hypot(X, Z), aus: (Math.atan2(-X, Z) * 180 / Math.PI + 360) % 360 }; }
  const w0 = hoehenwind(bezugHoehe, zb, 14);      // fester Wert für den ganzen Tag (in Runden bei allen derselbe)
  return { stand, sonne, schnee: sg, hoehenwind, region, pumpe: () => 0, strahlung, waermeFlach, zb, gamma: 0.0036, klar: 1, jahrF, monat, wind: w0.U, windRichtung: w0.aus, echt: true, licht, regen: (h) => inZeit(rr, h), pruef: { ziAus, energie, DT, ziMess, ballon, P, tTal, tdTal } };
}
