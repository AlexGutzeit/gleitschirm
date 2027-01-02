// vorhersage.js – Wetter für heute und morgen: wo es noch keine Messwerte gibt, gilt die Vorhersage. Ohne three.js (läuft auch in Node).
//
// Boden: Vorhersagemodell von GeoSphere Austria im 1-km-Raster (https://data.hub.geosphere.at/dataset/nwp-v2-1h-1km, CC BY 4.0), alle drei Stunden neu, 60 h weit, 43–51,5° N, 5–22,5° E: der
//   ganze Alpenbogen. Für heute gelten bis zur laufenden Stunde die Messwerte (INCA, messraster.js); Temperatur und Feuchte der Vorhersage werden an die letzte Messung angeschlossen.
// Höhe: ICON-D2 und ICON-EU des Deutschen Wetterdiensts (CC BY 4.0), abgefragt über Open-Meteo.com (CC BY 4.0, frei für nicht kommerzielle Zwecke): gerechnete „Ballonaufstiege“ alle drei
//   Stunden an den Orten der echten (sonden.js) und am Startplatz.
// Ersatz für den Boden: Antwortet GeoSphere nicht (kommt vor, oft stundenlang), gelten dieselben Größen aus ICON-D2/ICON-EU, ebenfalls über Open-Meteo.com. Die Punkte liegen hier
//   13 km auseinander und werden mit der Höhe umgerechnet; die großen Züge stimmen, einzelne Täler nicht so genau. An gemessenen Tagen geprüft: test/ersatzwetter.mjs.
// Eine Vorhersage ist keine Messung: Wo ein Schauer fällt, weiß auch das beste Modell am Vortag nicht. Für echte Flüge gilt der amtliche Flugwetterbericht.
import { Hdf5 } from "./hdf5.js";
import { uZuLon, vZuLat } from "../gelaende-daten.js";
import { sonnenstand, einstrahlung, utcVersatz } from "../sonne.js";

const SATZ = "https://dataset.api.hub.geosphere.at/v1/grid/forecast/nwp-v2-1h-1km", NAMEN = ["2t", "2r", "10u", "10v", "ssrd", "tp"];
export const LAUF_ABSTAND = 3, LAEUFE = 6, FRISCH = 50 * 60000;      // h zwischen zwei Läufen, so viele bleiben abrufbar; ms, die ein Abruf als neu gilt

/** −1: vergangen (Messwerte), 0: heute, 1: morgen, mehr: zu weit weg. Maßgebend ist der Kalendertag in Mitteleuropa */
export function tagesart(jahr, monat, tag, jetzt = Date.now()) { const d = new Date(jetzt), h = new Date(jetzt + utcVersatz(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12) * 36e5); return Math.round((Date.UTC(jahr, monat, tag) - Date.UTC(h.getUTCFullYear(), h.getUTCMonth(), h.getUTCDate())) / 864e5); }

/** Abruf-Adresse einer Kachel (Stufe z) für die Stunden h0…h0 + nh − 1 (UTC); frueher: so viele Läufe zurück; namen: gewünschte Größen */
export function adresse(jahr, monat, tag, z, kx, ky, h0, nh, frueher = 0, namen = NAMEN) {
  const n = 2 ** z, r = 0.03, d = new Date(Date.UTC(jahr, monat, tag)).toISOString().slice(0, 10), zz = (h) => String(h).padStart(2, "0");
  return `${SATZ}?parameters=${namen.join(",")}&start=${d}T${zz(h0)}:00&end=${d}T${zz(h0 + nh - 1)}:00&bbox=${[vZuLat((ky + 1) / n) - r, uZuLon(kx / n) - r, vZuLat(ky / n) + r, uZuLon((kx + 1) / n) + r].map((q) => q.toFixed(3)).join(",")}&output_format=netcdf${frueher ? `&forecast_offset=${frueher}` : ""}`;
}
const taupunkt = (t, rf) => { const g = Math.log(Math.max(1, Math.min(100, rf)) / 100) + 17.67 * t / (243.5 + t); return 243.5 * g / (17.67 - g); };

/** netCDF-Antwort → { w: Werte wie in messraster.js (Int16Array [Größe][Stunde][Zeile][Spalte]), lauf: Beginn der Rechnung (ms) } */
export async function lesVorhersage(puffer, { jahr, monat, tag, z, kx, ky, N, H0, NH, FAKTOR, LEER }) {
  const h = new Hdf5(puffer), la = (await h.lies("lat")).werte, lo = (await h.lies("lon")).werte, ny = la.length, nx = lo.length, Z = await h.lies("time"), T = Array.from(Z.werte, Number), V = Array.from((await h.lies("leadtime")).werte, Number), n = 2 ** z;
  const ab = Date.parse(`${/since (\S+ \S+)/.exec(Z.attribute.units)[1].replace(" ", "T")}Z`), lauf = ab + (T[0] - V[0]) * 36e5, tag0 = Date.UTC(jahr, monat, tag), st = T.map((q) => Math.round((ab + q * 36e5 - tag0) / 36e5) - H0);
  const G = []; for (const q of NAMEN) { const D = await h.lies(q), s = D.attribute.scale_factor ?? 1, plus = D.attribute.add_offset ?? 0, leer = D.attribute._FillValue, w = D.werte; G.push((o) => { const x = w[o]; return x === leer || x !== x ? NaN : x * s + plus; }); }
  const aus = new Int16Array(6 * NH * N * N).fill(LEER), sonne = new Float32Array(NH + 2).fill(NaN), dla = (la[ny - 1] - la[0]) / (ny - 1), dlo = (lo[nx - 1] - lo[0]) / (nx - 1), roh = Array.from({ length: 6 }, () => new Float32Array(NH).fill(NaN));
  // Die Strahlung ist das Mittel der Stunde davor; gebraucht wird sie zur vollen Stunde: Anteil am klaren Himmel in der halben Stunde davor und danach
  const mLa = vZuLat((ky + 0.5) / n), mLo = uZuLon((kx + 0.5) / n), fz = utcVersatz(jahr, monat, tag, 12), klar = (u) => { const s = sonnenstand(mLa, mLo, jahr, monat, tag, u + fz).richtung; return s.y > 0 ? einstrahlung({ x: 0, y: 1, z: 0 }, s, 800) : 0; }; for (let k = 0; k < NH + 2; k++) { let m = 0; for (const d of [0.1, 0.3, 0.5, 0.7, 0.9]) m += klar(H0 + k - d) / 5; sonne[k] = m; }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const X = (uZuLon((kx + (i + 0.5) / N) / n) - lo[0]) / dlo, Y = (vZuLat((ky + (j + 0.5) / N) / n) - la[0]) / dla; if (X < -0.5 || Y < -0.5 || X > nx - 0.5 || Y > ny - 0.5) continue;
    const p = Math.max(0, Math.min(nx - 2, Math.floor(X))), q = Math.max(0, Math.min(ny - 2, Math.floor(Y))), u = Math.max(0, Math.min(1, X - p)), v = Math.max(0, Math.min(1, Y - q));
    for (let g = 0; g < 6; g++) { roh[g].fill(NaN); for (let t = 0; t < st.length; t++) { if (st[t] < 0 || st[t] >= NH) continue; const o = (t * ny + q) * nx + p, l = G[g]; roh[g][st[t]] = (l(o) * (1 - u) + l(o + 1) * u) * (1 - v) + (l(o + nx) * (1 - u) + l(o + nx + 1) * u) * v; } }
    for (let s = 0; s < NH; s++) { const t = roh[0][s]; if (t !== t) continue; let a = NaN, m = 0; for (const k of [s, s + 1]) { const e = roh[4][k]; if (e === e && sonne[k] > 15) { a = (a === a ? a : 0) + Math.min(1.25, e / sonne[k]); m++; } }
      const wert = [t, taupunkt(t, roh[1][s]), roh[2][s], roh[3][s], m ? a / m * klar(H0 + s) : 0, roh[5][s]]; for (let g = 0; g < 6; g++) if (wert[g] === wert[g]) aus[(g * NH + s) * N * N + j * N + i] = Math.max(-32000, Math.min(32000, Math.round(wert[g] * FAKTOR[g]))); }
  }
  return { w: aus, lauf };
}

/** Messung I (oder null) und Vorhersage V (oder null) zu einem Tag verbinden; die Temperatur schließt an die letzte Messung an, der Unterschied klingt mit 3 h ab. bis: letzte Stunde mit Messwerten (−1: keine) */
export function verbinde(I, V, { N, NH, LEER }) {
  const q = N * N; let bis = -1; if (I) for (let s = 0; s < NH; s++) for (let k = 0; k < q; k += 7) if (I[s * q + k] !== LEER) { bis = s; break; }
  if (!V) return { w: I, bis }; if (!I || bis < 0) return { w: V, bis: -1 }; const w = Int16Array.from(V);
  for (let g = 0; g < 6; g++) for (let s = 0; s < NH; s++) for (let k = 0; k < q; k++) { const o = (g * NH + s) * q + k; if (I[o] !== LEER) { w[o] = I[o]; continue; } if (g > 1 || s <= bis || w[o] === LEER) continue; const a = I[(g * NH + bis) * q + k], b = V[(g * NH + bis) * q + k]; if (a !== LEER && b !== LEER) w[o] += Math.round((a - b) * Math.exp((bis - s) / 3)); }
  for (let o = 0; o < NH * q; o++) if (w[NH * q + o] !== LEER && w[NH * q + o] > w[o]) w[NH * q + o] = w[o];      // der Taupunkt liegt nie über der Temperatur
  return { w, bis };
}

// ------------------------------------------------------------------ Boden, Ersatz
const P = 5;      // Punkte je Kachelkante, die äußeren auf dem Rand: So schließen Nachbarkacheln ohne Sprung an. Mehr geht nicht: Open-Meteo zählt jeden Punkt und erlaubt 600 je Minute; zu einem Tag gehören bis zu neun Kacheln
/** Adresse der Bodenwerte über Open-Meteo.com für eine Kachel */
export function adresseBoden(jahr, monat, tag, z, kx, ky) {
  const n = 2 ** z, d = new Date(Date.UTC(jahr, monat, tag)).toISOString().slice(0, 10), la = [], lo = []; for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) { la.push(vZuLat((ky + j / (P - 1)) / n).toFixed(3)); lo.push(uZuLon((kx + i / (P - 1)) / n).toFixed(3)); }
  return `https://api.open-meteo.com/v1/forecast?latitude=${la.join(",")}&longitude=${lo.join(",")}&models=icon_seamless&hourly=temperature_2m,dew_point_2m,wind_speed_10m,wind_direction_10m,shortwave_radiation_instant,precipitation&wind_speed_unit=ms&timezone=GMT&start_date=${d}&end_date=${d}`;
}
/** Antwort → Werte wie in messraster.js. hoehe(k): mittlere Geländehöhe am Rasterpunkt k (m) oder NaN. Temperatur und Taupunkt gelten in der Höhe ihres Punkts: Aus allen Punkten der Kachel
 *  ergibt sich je Stunde, wie sie sich mit der Höhe ändern (auch eine Inversion); damit werden sie auf die Höhe des Rasterpunkts gebracht */
export function lesBoden(puffer, { N, H0, NH, FAKTOR, LEER }, hoehe) {
  const A = JSON.parse(new TextDecoder().decode(puffer)); if (!Array.isArray(A) || A.length !== P * P || !A[0].hourly) throw new Error("Bodenvorhersage unlesbar"); const aus = new Int16Array(6 * NH * N * N).fill(LEER), h = A.map((o) => o.elevation), W = new Float64Array(P * P);
  for (let s = 0; s < NH; s++) { const u = H0 + s, lies = (q) => A.map((o) => o.hourly[q]?.[u] ?? NaN), U = lies("wind_speed_10m"), r = lies("wind_direction_10m").map((q) => q * Math.PI / 180);
    const G = [lies("temperature_2m"), lies("dew_point_2m"), U.map((q, k) => -q * Math.sin(r[k])), U.map((q, k) => -q * Math.cos(r[k])), lies("shortwave_radiation_instant"), lies("precipitation")];
    for (let g = 0; g < 6; g++) { const w = G[g]; let je = 0, mh = 0;
      if (g < 2) { let m = 0, mw = 0, hh = 0, hw = 0; for (let k = 0; k < P * P; k++) if (w[k] === w[k]) { m++; mh += h[k]; mw += w[k]; } if (!m) continue; mh /= m; mw /= m; for (let k = 0; k < P * P; k++) if (w[k] === w[k]) { hh += (h[k] - mh) ** 2; hw += (h[k] - mh) * (w[k] - mw); }
        je = Math.max(-0.0098, Math.min(0.004, (hw - 0.006 * 2e5) / (hh + 2e5))); }      // im Flachland zu wenig Höhenunterschied zum Messen: dann zieht der Zuschlag zum üblichen Wert (6 °C je 1000 m)
      for (let k = 0; k < P * P; k++) W[k] = w[k] - je * (h[k] - mh);
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const X = (i + 0.5) / N * (P - 1), Y = (j + 0.5) / N * (P - 1), p = Math.floor(X), q = Math.floor(Y), a = X - p, b = Y - q, o = q * P + p, misch = (L) => (L[o] * (1 - a) + L[o + 1] * a) * (1 - b) + (L[o + P] * (1 - a) + L[o + P + 1] * a) * b, k = j * N + i; let x = misch(W);
        if (je) { const y = hoehe(k); x += je * ((y === y ? y : misch(h)) - mh); } if (x === x) aus[(g * NH + s) * N * N + k] = Math.max(-32000, Math.min(32000, Math.round(x * FAKTOR[g]))); } } }
  for (let o = 0; o < NH * N * N; o++) if (aus[NH * N * N + o] !== LEER && aus[NH * N * N + o] > aus[o]) aus[NH * N * N + o] = aus[o];      // der Taupunkt liegt nie über der Temperatur
  return aus;
}

// ------------------------------------------------------------------ Höhe
const FLAECHEN = [1000, 975, 950, 925, 900, 850, 800, 700, 600, 500, 400], GROESSEN = ["geopotential_height", "temperature", "relative_humidity", "wind_speed", "wind_direction"];
/** Adresse für Höhenprofile eines Tages an mehreren Orten [{ lat, lon }, …] */
export const adresseHoehe = (jahr, monat, tag, orte) => { const d = new Date(Date.UTC(jahr, monat, tag)).toISOString().slice(0, 10); return `https://api.open-meteo.com/v1/forecast?latitude=${orte.map((o) => o.lat.toFixed(2)).join(",")}&longitude=${orte.map((o) => o.lon.toFixed(2)).join(",")}&models=icon_seamless&hourly=${GROESSEN.flatMap((g) => FLAECHEN.map((f) => `${g}_${f}hPa`)).join(",")}&wind_speed_unit=ms&timezone=GMT&start_date=${d}&end_date=${d}`; };
/** Antwort → je Ort und drei Stunden ein „Aufstieg“: { ort, minute, L: [{ p, h, t, rf, dd, u, v }] }; Flächen unter orte[i].ab (m) liegen im Modell unter oder dicht über dem Boden und fallen weg */
export function lesHoehe(puffer, orte) {
  let A = JSON.parse(new TextDecoder().decode(puffer)); if (!Array.isArray(A)) A = [A]; const aus = [];
  A.forEach((O, n) => { const S = O.hourly, ort = orte[n]; if (!S || !ort) return; for (let i = 0; i < S.time.length; i += LAUF_ABSTAND) { const L = []; for (const f of FLAECHEN) { const [h, t, rf, U, r] = GROESSEN.map((g) => S[`${g}_${f}hPa`]?.[i] ?? NaN); if (!(h >= (ort.ab ?? 0)) || t !== t) continue; L.push({ p: f * 100, h, t, rf, dd: NaN, u: -U * Math.sin(r * Math.PI / 180), v: -U * Math.cos(r * Math.PI / 180) }); } if (L.length >= 4) aus.push({ ort, minute: i * 60, L }); } });
  return aus;
}
