// sonden.js – Ballonaufstiege (Radiosonden) rund um die Alpen: Temperatur, Feuchte und Wind nach oben. Ohne three.js (läuft auch in Node).
//
// Quelle: Integrated Global Radiosonde Archive (IGRA) Version 2, NOAA National Centers for Environmental Information, doi:10.7289/V5X63K0Q (Durre u. a. 2016).
// Lesen und Packen der Dateien: igra.js. Monatsdateien liegen in spiel/sonden/; was jünger ist, holt das Spiel selbst bei der NOAA.

import { adresseHoehe, lesHoehe, FRISCH } from "./vorhersage.js";
import { STATIONEN, HOEHEN, NL, lesIgra, aufHoehen, entpacke, ausZip } from "./igra.js";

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
