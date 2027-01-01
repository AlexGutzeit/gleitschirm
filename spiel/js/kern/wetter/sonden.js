// sonden.js – Ballonaufstiege (Radiosonden) rund um die Alpen: Temperatur, Feuchte und Wind nach oben. Ohne three.js (läuft auch in Node).
//
// Quelle: Integrated Global Radiosonde Archive (IGRA) Version 2, NOAA National Centers for Environmental Information, doi:10.7289/V5X63K0Q (Durre u. a. 2016).
// werkzeug/sonden.mjs presst die Archive in kleine Monatsdateien (spiel/sonden/JJJJ-MM.bin); was jünger ist, holt das Spiel selbst bei der NOAA.
// Monatsdatei: je Aufstieg 4 + 5·NL Byte: Station, Tag, Startminute (Uint16, UTC), dann je Höhe Temperatur (Int16, 0,01 °C), Taupunktabstand (Uint8, 0,2 K),
// Wind nach Osten und nach Norden (Int8, 0,5 m/s). Fehlt etwas: −32768, 255, −128.

import { adresseHoehe, lesHoehe, FRISCH } from "./vorhersage.js";

export const STATIONEN = [
  { id: "AUM00011120", name: "Innsbruck", lat: 47.26, lon: 11.34, hoehe: 579 }, { id: "GMM00010868", name: "München", lat: 48.24, lon: 11.55, hoehe: 484 },
  { id: "ITM00016045", name: "Udine-Rivolto", lat: 45.98, lon: 13.05, hoehe: 53 }, { id: "ITM00016044", name: "Udine-Campoformido", lat: 46.03, lon: 13.18, hoehe: 94 },
  { id: "SZM00006610", name: "Payerne", lat: 46.81, lon: 6.94, hoehe: 491 }, { id: "ITM00016064", name: "Novara", lat: 45.53, lon: 8.67, hoehe: 178 },
  { id: "ITM00016080", name: "Mailand", lat: 45.46, lon: 9.28, hoehe: 104 }, { id: "AUM00011240", name: "Graz", lat: 46.99, lon: 15.45, hoehe: 340 },
  { id: "GMM00010739", name: "Stuttgart", lat: 48.83, lon: 9.2, hoehe: 315 },
];
export const HOEHEN = [...Array.from({ length: 17 }, (_, i) => i * 250), 4500, 5000, 5500, 6000, 7000, 8000], NL = HOEHEN.length, SATZ = 4 + 5 * NL;

/** Text einer IGRA-Datei → Aufstiege ab dem Datum ab (Zahl JJJJMMTT): [{ jahr, monat 0…11, tag, minute, t, dd, u, v (je Höhe, NaN = fehlt) }] */
export function lesIgra(text, ab = 0, bis = 99999999, boden = 0) {
  const aus = []; let A = null, i = 0; const fertig = () => { const s = A && aufHoehen(A, boden); if (s) aus.push(s); A = null; };
  while (i < text.length) { let e = text.indexOf("\n", i); if (e < 0) e = text.length; if (text.charCodeAt(i) === 35) { fertig();
      const j = +text.slice(i + 13, i + 17), m = +text.slice(i + 18, i + 20), t = +text.slice(i + 21, i + 23), d = j * 10000 + m * 100 + t; if (d >= ab && d <= bis) { const std = +text.slice(i + 24, i + 26), lh = +text.slice(i + 27, i + 29), lm = +text.slice(i + 29, i + 31); let min = lh < 24 ? lh * 60 + (lm < 60 ? lm : 0) : std < 24 ? std * 60 - 60 : null;
        if (min !== null) { if (min < 0) min = 0; let D = new Date(Date.UTC(j, m - 1, t)); if (std < 24 && min - std * 60 > 720) D = new Date(D - 864e5);      // Start vor Mitternacht gehört zum Vortag
          A = { jahr: D.getUTCFullYear(), monat: D.getUTCMonth(), tag: D.getUTCDate(), minute: min, L: [] }; } } }
    else if (A) { const z = (a, b) => { const w = parseInt(text.slice(i + a, i + b), 10); return w <= -8888 ? NaN : w; }, r = z(40, 45), w = z(46, 51) / 10; A.L.push({ p: z(9, 15), h: z(16, 21), t: z(22, 27) / 10, rf: z(28, 33) / 10, dd: z(34, 39) / 10, u: -w * Math.sin(r * Math.PI / 180), v: -w * Math.cos(r * Math.PI / 180) }); }
    i = e + 1; }
  fertig(); return aus;
}
/** Messpunkte eines Aufstiegs auf feste Höhen; fehlende Höhen aus dem Druck (zwischen zwei bekannten Druckflächen linear in ln p) */
function aufHoehen(A, boden) {
  const L = A.L.filter((q) => q.p === q.p || q.h === q.h), H = L.filter((q) => q.h === q.h && q.p === q.p).sort((a, b) => b.p - a.p); if (H.length < 3) return null;
  for (const q of L) if (q.h !== q.h) { let k = H.findIndex((m) => m.p <= q.p); if (k < 0) k = H.length - 1; k = Math.max(1, k); const a = H[k - 1], b = H[k]; q.h = a.h + (b.h - a.h) * Math.log(q.p / a.p) / Math.log(b.p / a.p); }
  L.sort((a, b) => a.h - b.h);
  for (const q of L) if (q.dd !== q.dd && q.t === q.t && q.rf > 0) { const g = Math.log(q.rf / 100) + 17.67 * q.t / (243.5 + q.t); q.dd = Math.max(0, q.t - 243.5 * g / (17.67 - g)); }
  const reihe = (n, weit) => { const M = L.filter((q) => q[n] === q[n] && q.h > -200), aus = new Float32Array(NL).fill(NaN); let j = 0; if (M.length < 3) return aus;
    for (let k = 0; k < NL; k++) { const h = HOEHEN[k]; if (h < M[0].h - 260 || h > M[M.length - 1].h) continue; if (h <= M[0].h) { aus[k] = n === "t" ? M[0].t + 0.0065 * (M[0].h - h) : M[0][n]; continue; } while (j < M.length - 2 && M[j + 1].h < h) j++; const a = M[j], b = M[j + 1]; if (b.h - a.h > weit) continue; aus[k] = a[n] + (b[n] - a[n]) * (h - a.h) / Math.max(1, b.h - a.h); } return aus; };
  const t = reihe("t", 1700), s = { jahr: A.jahr, monat: A.monat, tag: A.tag, minute: A.minute, t, dd: reihe("dd", 1700), u: reihe("u", 1700), v: reihe("v", 1700) }; let n = 0; for (let k = 0; k < NL && HOEHEN[k] <= 5000; k++) if (t[k] === t[k] && HOEHEN[k] >= boden) n++; return n >= 9 ? s : null;
}
export function packe(L) {
  const b = new Uint8Array(L.length * SATZ), v = new DataView(b.buffer); L.forEach((s, i) => { const o = i * SATZ; b[o] = s.station; b[o + 1] = s.tag; v.setUint16(o + 2, s.minute, true);
    for (let k = 0; k < NL; k++) { const q = o + 4 + 5 * k; v.setInt16(q, s.t[k] === s.t[k] ? Math.round(s.t[k] * 100) : -32768, true); b[q + 2] = s.dd[k] === s.dd[k] ? Math.max(0, Math.min(254, Math.round(s.dd[k] * 5))) : 255; for (const [d, n] of [[3, "u"], [4, "v"]]) v.setInt8(q + d, s[n][k] === s[n][k] ? Math.max(-127, Math.min(127, Math.round(s[n][k] * 2))) : -128); } }); return b;
}
export function entpacke(puffer, jahr, monat) {
  const b = new Uint8Array(puffer), v = new DataView(b.buffer, b.byteOffset, b.byteLength), L = []; for (let o = 0; o + SATZ <= b.length; o += SATZ) { const s = { station: b[o], jahr, monat, tag: b[o + 1], minute: v.getUint16(o + 2, true), t: new Float32Array(NL), dd: new Float32Array(NL), u: new Float32Array(NL), v: new Float32Array(NL) };
    for (let k = 0; k < NL; k++) { const q = o + 4 + 5 * k, t = v.getInt16(q, true), x = v.getInt8(q + 3), y = v.getInt8(q + 4); s.t[k] = t === -32768 ? NaN : t / 100; s.dd[k] = b[q + 2] === 255 ? NaN : b[q + 2] / 5; s.u[k] = x === -128 ? NaN : x / 2; s.v[k] = y === -128 ? NaN : y / 2; } L.push(s); } return L;
}
/** erste Datei eines ZIP-Archivs als Text (Größe aus dem Verzeichnis am Ende) */
export async function ausZip(puffer) {
  const v = new DataView(puffer); let e = puffer.byteLength - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error("kein ZIP-Archiv"); const c = v.getUint32(e + 16, true), n = v.getUint32(c + 20, true), o = v.getUint32(c + 42, true), a = o + 30 + v.getUint16(o + 26, true) + v.getUint16(o + 28, true);
  return new TextDecoder("latin1").decode(await new Response(new Blob([new Uint8Array(puffer, a, n)]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
}

const NOAA = "https://www.ncei.noaa.gov/pub/data/igra/data/data-y2d/";
/** Aufstiege eines Tages (samt Vorabend und Folgenacht). holenEigen(pfad): Monatsdateien des Spiels, holen(url): fremde Adresse; beide → ArrayBuffer oder null */
export class Sonden {
  constructor() { this.L = []; }
  async lade({ jahr, monat, tag, lat, lon, holenEigen, holen }) {
    const mitte = Date.UTC(jahr, monat, tag), index = await holenEigen("sonden/index.json").then((d) => d && JSON.parse(new TextDecoder().decode(d))).catch(() => null), bis = index?.bis ? Date.parse(index.bis) : 0, L = [];
    const monate = new Set([-1, 0, 1].map((d) => { const D = new Date(mitte + d * 864e5); return D.getUTCFullYear() * 12 + D.getUTCMonth(); }));
    if (mitte <= bis) for (const m of monate) { const j = Math.floor(m / 12), k = m % 12, d = await holenEigen(`sonden/${j}-${String(k + 1).padStart(2, "0")}.bin`).catch(() => null); if (d) L.push(...entpacke(d, j, k)); }
    else {      // jünger als die mitgelieferten Dateien: die zwei nächsten Stationen direkt
      const nah = STATIONEN.map((s, i) => ({ s, i, d: weite(lat, lon, s) })).sort((a, b) => a.d - b.d).slice(0, 4), D = (t) => { const x = new Date(mitte + t * 864e5); return x.getUTCFullYear() * 10000 + (x.getUTCMonth() + 1) * 100 + x.getUTCDate(); }; let n = 0;
      // Die Dateien wachsen täglich: Der Anhang hinter # (geht nicht mit hinaus) sorgt dafür, dass das Gerät je Tag eine eigene Fassung merkt, in den ersten Tagen danach täglich neu. Um den Jahreswechsel heißt die Datei noch wie im Vorjahr
      const frisch = Date.now() - mitte < 4 * 864e5 ? `-${new Date().toISOString().slice(0, 10)}` : "";
      for (const { s, i } of nah) { if (n >= 2) break; let d = null; for (const j of [jahr, jahr - 1]) d ??= await holen(`${NOAA}${s.id}-data-beg${j}.txt.zip#${D(0)}${frisch}`).catch(() => null); if (!d) continue; const A = lesIgra(await ausZip(d), D(-1), D(1), s.hoehe); if (A.length) n++; for (const a of A) L.push({ ...a, station: i }); } }
    this.L = L.map((s) => ({ ...s, stunde: (Date.UTC(s.jahr, s.monat, s.tag) - mitte) / 36e5 + s.minute / 60 })).filter((s) => s.stunde > -14 && s.stunde < 32).sort((a, b) => a.stunde - b.stunde); return this;
  }
  /** heute und morgen: gerechnete Aufstiege aus der Vorhersage, an den nächsten vier Ballonorten und hier. hier: { lat, lon, ab (m, darunter liegt im Modell der Berg) } */
  async ladeVorhersage({ jahr, monat, tag, hier, holen }) {
    const orte = [{ ...hier }, ...STATIONEN.filter((s) => weite(hier.lat, hier.lon, s) < 330).sort((a, b) => weite(hier.lat, hier.lon, a) - weite(hier.lat, hier.lon, b)).slice(0, 4).map((s) => ({ lat: s.lat, lon: s.lon, ab: s.hoehe }))];
    const d = await holen(adresseHoehe(jahr, monat, tag, orte), { frisch: FRISCH, name: `hoehe/${jahr}-${monat + 1}-${tag}/${hier.lat.toFixed(1)},${hier.lon.toFixed(1)}` }); if (!d) return this;
    this.L = lesHoehe(d, orte).map(({ ort, minute, L }) => { const s = aufHoehen({ jahr, monat, tag, minute, L }, ort.ab); return s && { ...s, station: ort, stunde: minute / 60 }; }).filter(Boolean).sort((a, b) => a.stunde - b.stunde); return this;
  }
  /** Gewichtetes Profil am Ort zur Stunde utc: { t, dd, u, v (je Höhe in HOEHEN), n: Zahl der Stationen, alter: h bis zum nächsten Aufstieg } oder null */
  profil(lat, lon, utc) {
    const S = new Map(); for (const s of this.L) { if (!S.has(s.station)) S.set(s.station, []); S.get(s.station).push(s); } const G = []; let alter = 99;
    for (const [i, L] of S) { const d = weite(lat, lon, STATIONEN[i] ?? i); if (d > 330) continue; let a = null, b = null; for (const s of L) { if (s.stunde <= utc) a = s; else { b ??= s; } } const da = a ? utc - a.stunde : 99, db = b ? b.stunde - utc : 99, dt = Math.min(da, db); if (dt > 13) continue; alter = Math.min(alter, dt);
      const w = Math.exp(-((d / 140) ** 2)) * Math.exp(-dt / 7); if (a && b && da + db < 26) { G.push([a, w * db / (da + db)], [b, w * da / (da + db)]); } else G.push([da < db ? a : b, w]); }
    if (!G.length) return null; const aus = { t: new Float32Array(NL), dd: new Float32Array(NL), u: new Float32Array(NL), v: new Float32Array(NL), n: S.size, alter };
    for (const n of ["t", "dd", "u", "v"]) for (let k = 0; k < NL; k++) { let s = 0, m = 0; for (const [q, w] of G) if (q[n][k] === q[n][k]) { s += q[n][k] * w; m += w; } aus[n][k] = m > 0 ? s / m : NaN; } return aus;
  }
}
const weite = (lat, lon, s) => Math.hypot((s.lat - lat) * 111.2, (s.lon - lon) * 111.2 * Math.cos(lat * Math.PI / 180));
/** Wert eines Profils in der Höhe z, linear zwischen den festen Höhen; NaN, wo nichts gemessen ist */
export function beiHoehe(A, z) { let k = 0; while (k < NL - 2 && HOEHEN[k + 1] < z) k++; const u = Math.max(0, Math.min(1, (z - HOEHEN[k]) / (HOEHEN[k + 1] - HOEHEN[k]))), a = A[k], b = A[k + 1]; return a !== a ? b : b !== b ? a : a + (b - a) * u; }
