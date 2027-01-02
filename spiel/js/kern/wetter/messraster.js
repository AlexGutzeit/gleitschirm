// messraster.js – gemessenes Wetter eines Tages im 1-km-Raster: Temperatur, Taupunkt, Wind, Sonnenstrahlung und Regen zu jeder vollen Stunde.
// Ohne three.js (läuft auch in Node).
//
// Quelle: INCA, GeoSphere Austria, CC BY 4.0 (https://data.hub.geosphere.at/dataset/inca-v1-1h-1km), Stationen, Radar, Satellit und Wettermodell zu einer
// Analyse vereint; ab 15.03.2011 bis zur laufenden Stunde, 45,77–49,48° N, 8,10–17,74° E; ab Oktober 2026 auch als Fassung 2 bis 45,50° N.
// Für heute ab der laufenden Stunde und für morgen gilt die Vorhersage (vorhersage.js).
// Das Spiel holt die Daten selbst dort ab (kein eigener Server nötig): Kacheln der Web-Mercator-Stufe 9 (≈ 53 km), je 48×48 Werte.
import { Hdf5 } from "./hdf5.js";
import { lonZuU, latZuV, uZuLon, vZuLat } from "../gelaende-daten.js";
import { tagesart, adresse, lesVorhersage, adresseBoden, lesBoden, verbinde, FRISCH, LAUF_ABSTAND, LAEUFE } from "./vorhersage.js";

export const Z = 9, N = 48, H0 = 2, NH = 19;                       // Kachelstufe, Werte je Kante, erste Stunde (UTC), Zahl der Stunden (2…20 Uhr UTC)
const WURZEL = "https://dataset.api.hub.geosphere.at/v1/grid/historical/";
const FASSUNG = {
  1: { satz: "inca-v1-1h-1km", namen: ["T2M", "TD2M", "UU", "VV", "GL", "RR"], sued: 45.775, ab: [2011, 2, 16] },
  2: { satz: "inca-v2-1h-1km", namen: ["2t", "2d", "10u", "10v", "ssrd", "tp"], sued: 45.505, ab: [2026, 9, 1] },
};
const NORD = 49.47, WEST = 8.1, OST = 17.7;
export const T = 0, TD = 1, U = 2, V = 3, GL = 4, RR = 5;           // Größen: °C, °C, m/s nach Osten, m/s nach Norden, W/m² (zur vollen Stunde), mm (Summe der Stunde davor)
const FAKTOR = [100, 100, 100, 100, 10, 100], LEER = -32768;

/** erster Tag mit Daten: [Jahr, Monat 0…11, Tag] */
export const ERSTER_TAG = FASSUNG[1].ab;
const tagText = (j, m, t) => `${j}-${String(m + 1).padStart(2, "0")}-${String(t).padStart(2, "0")}`;

/** Abruf-Adressen für eine Kachel (Stufe z), die beste zuerst; leer, wenn sie außerhalb der Daten liegt. nur: "regen" holt allein die Regensummen (regenzug.js) */
export function adressen(jahr, monat, tag, kx, ky, bis = H0 + NH - 1, { z = Z, nur = null } = {}) {
  const n = 2 ** z, rand = 0.02, w = Math.max(WEST, uZuLon(kx / n) - rand), o = Math.min(OST, uZuLon((kx + 1) / n) + rand), nord = Math.min(NORD, vZuLat(ky / n) + rand), L = [], heute = Date.UTC(jahr, monat, tag);
  for (const f of [2, 1]) { const F = FASSUNG[f]; if (heute < Date.UTC(...F.ab)) continue; const s = Math.max(F.sued, vZuLat((ky + 1) / n) - rand); if (nord - s < 0.05 || o - w < 0.05) continue;
    const d = tagText(jahr, monat, tag), zz = (h) => String(h).padStart(2, "0"); const namen = nur ? [F.namen[RR]] : F.namen; L.push({ f, regen: F.namen[RR], url: `${WURZEL}${F.satz}?parameters=${namen.join(",")}&start=${d}T${zz(H0)}:00&end=${d}T${zz(bis)}:00&bbox=${[s, w, nord, o].map((q) => q.toFixed(3)).join(",")}&output_format=netcdf` }); }
  return L;
}

/** netCDF-Antwort → Werte auf dem Gitter der Kachel: Int16Array [Größe][Stunde][Zeile][Spalte], LEER wo nichts ist */
export async function lesKachel(puffer, fassung, kx, ky) {
  const h = new Hdf5(puffer), la = (await h.lies("lat")).werte, F = await h.lies("lon"), lo = F.werte, [ny, nx] = F.form, zeit = (await h.lies("time")).werte, aus = new Int16Array(6 * NH * N * N).fill(LEER), n = 2 ** Z;
  // Lage der Kachelpunkte im schiefen Gitter der Quelle (Lambert-Projektion): schrittweise angenähert, von Punkt zu Punkt weiter
  const ort = new Float32Array(N * N * 2); let a = nx / 2, b = ny / 2;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const lon = uZuLon((kx + (i + 0.5) / N) / n), lat = vZuLat((ky + (j + 0.5) / N) / n);
    for (let k = 0; k < 4; k++) { const p = Math.max(0, Math.min(nx - 2, Math.floor(a))), q = Math.max(0, Math.min(ny - 2, Math.floor(b))), o = q * nx + p, dlo = lon - lo[o], dla = lat - la[o], ax = lo[o + 1] - lo[o], ay = la[o + 1] - la[o], bx = lo[o + nx] - lo[o], by = la[o + nx] - la[o], D = ax * by - ay * bx; a = p + (dlo * by - dla * bx) / D; b = q + (dla * ax - dlo * ay) / D; }
    ort[(j * N + i) * 2] = a; ort[(j * N + i) * 2 + 1] = b; }
  const stunden = Array.from(zeit, (s) => Math.round((Number(s) % 86400) / 3600) - H0);
  for (let g = 0; g < 6; g++) { const D = await h.lies(FASSUNG[fassung].namen[g]), w = D.werte, s = D.attribute.scale_factor ?? 1, plus = D.attribute.add_offset ?? 0, leer = D.attribute._FillValue, lies = (o) => { const x = w[o]; return x === leer || x !== x ? NaN : x * s + plus; };
    for (let t = 0; t < stunden.length; t++) { const st = stunden[t]; if (st < 0 || st >= NH) continue;
      for (let k = 0; k < N * N; k++) { const x = ort[k * 2], y = ort[k * 2 + 1]; if (x < -0.5 || y < -0.5 || x > nx - 0.5 || y > ny - 0.5) continue; const p = Math.max(0, Math.min(nx - 2, Math.floor(x))), q = Math.max(0, Math.min(ny - 2, Math.floor(y))), u = Math.max(0, Math.min(1, x - p)), v = Math.max(0, Math.min(1, y - q)), o = (t * ny + q) * nx + p;
        const e = (lies(o) * (1 - u) + lies(o + 1) * u) * (1 - v) + (lies(o + nx) * (1 - u) + lies(o + nx + 1) * u) * v; if (e === e) aus[((g * NH + st) * N * N) + k] = Math.max(-32000, Math.min(32000, Math.round(e * FAKTOR[g]))); } } }
  return aus;
}

/** je Spalte die letzte Zeile mit Werten (−1: keine): Der Südrand der Daten läuft schräg durchs Gelände, südlich davon gilt der nächste Wert weiter */
const unten = (w) => Int8Array.from({ length: N }, (_, i) => { let j = N - 1; while (j >= 0 && w[(4 * N + j) * N + i] === LEER) j--; return j; });

/** Messwerte eines Tages rund um den Piloten. hoehen: Gelände (Hoehen); holen(url) → ArrayBuffer, null = gibt es nicht; Fehler = Netz weg */
export class Messraster {
  constructor({ jahr, monat, tag, hoehen, holen, neben = holen, jetzt = null }) { Object.assign(this, { jahr, monat, tag, H: hoehen, holen, neben, jetzt }); this.kacheln = new Map(); this.fehler = null; this.zahl = 0; this.profile = new Map(); this.art = tagesart(jahr, monat, tag, jetzt ?? undefined); this.bis = this.art < 0 ? NH - 1 : -1; this.lauf = null; this.ersatz = false; }      // zahl: gelesene Kacheln; profile: Höhenprofile je Feld (tagesgang.js); art: −1 gemessener Tag, 0 heute, 1 morgen; bis: letzte Stunde mit Messwerten; lauf: Beginn der Vorhersagerechnung (ms); ersatz: Bodenwerte von Open-Meteo, weil GeoSphere nicht antwortete
  /** laufende Stunde (UTC), bis zu der es heute Messwerte gibt */
  stunde() { return new Date(this.jetzt ?? Date.now()).getUTCHours(); }
  static schluessel = (kx, ky) => kx * 1024 + ky;
  hol(kx, ky) {
    const key = Messraster.schluessel(kx, ky), da = this.kacheln.get(key); if (da && (da.w || da.lauf || da.ab > Date.now())) return da.lauf;
    const K = { kx, ky, w: null, h: null, leer: false, lauf: null, ab: 0 }; this.kacheln.set(key, K);
    return K.lauf = (async () => { try { if (this.art >= 0) { await this.holeVorhersage(K, kx, ky); return; } for (const { f, url } of adressen(this.jahr, this.monat, this.tag, kx, ky)) { const d = await this.holen(url); if (!d) continue; K.w = await lesKachel(d, f, kx, ky); K.unten = unten(K.w); this.zahl++; this.fehler = null; return; } K.leer = true; K.ab = Infinity; } catch (e) { this.fehler = e; K.ab = Date.now() + 15000; console.warn("Wetterdaten:", e?.message || e); } finally { K.lauf = null; } })();
  }
  /** heute und morgen: Messwerte bis zur laufenden Stunde, dann die Vorhersage */
  async holeVorhersage(K, kx, ky) {
    const { jahr, monat, tag } = this, M = { jahr, monat, tag, z: Z, kx, ky, N, H0, NH, FAKTOR, LEER }, name = `${tagText(jahr, monat, tag)}/${kx},${ky}`, jetzt = this.stunde(); let I = null, V = null;
    // Antwortet GeoSphere nicht, geht es mit dem Ersatz weiter. In Runden (jetzt ist gesetzt) entscheidet das Gerät, das die Runde führt: Hat es die Datei nicht, kommt für alle null zurück;
    // fehlt sie nur diesem Gerät, kommt der Fehler, und es wartet auf die Datei, statt mit anderem Wetter zu fliegen
    const probiere = async (url, o) => { try { return await this.neben(url, { frisch: FRISCH, frist: 15000, ...o }); } catch (e) { if (this.jetzt !== null) throw e; console.warn("Wetterdienst:", e?.message || e); return null; } };
    let B = null; const boden = async () => { if (B) return B; const d = await this.holen(adresseBoden(jahr, monat, tag, Z, kx, ky), { frisch: FRISCH, name: `boden/${name}` }); if (!d) return null; const g = this.H.kachelGroesse(Z), e = this.H.kachelEcke(Z, kx, ky); await this.H.ladeUm(e.x + g / 2, e.z + g / 2, 0.75 * g, Math.max(11, this.H.zMin)); this.setzeHoehen(K); this.ersatz = true; return B = lesBoden(d, M, (k) => K.h[k]); };
    const vorher = async () => { const d = await probiere(adresse(jahr, monat, tag, Z, kx, ky, H0, NH), { name: `vorhersage/${name}` }); if (d) { const q = await lesVorhersage(d, M); V = q.w; this.lauf = Math.max(this.lauf ?? 0, q.lauf); } else V = await boden(); };
    const messung = async () => { if (this.art === 0 && jetzt >= H0) for (const { f, url } of adressen(jahr, monat, tag, kx, ky, Math.min(H0 + NH - 1, jetzt))) { const d = await probiere(url, { frisch: FRISCH, name: `heute/${name}/${f}` }); if (!d) continue; const w = await lesKachel(d, f, kx, ky); if (w.some((q) => q !== LEER)) { I = w; break; } } };
    await Promise.all([vorher(), messung()]);
    // Wo es keine Messwerte gibt (Schweiz im Westen, Süden), fehlen heute die Stunden vor dem jüngsten Lauf: aus einem früheren
    const frueh = 4 * N * N, fehlt = (w) => { for (let k = 0; k < N * N; k++) if (w[frueh + k] === LEER) return true; return false; };
    if (this.art === 0 && V) { const q = verbinde(I, V, M).w; if (fehlt(q)) { const n = Math.min(LAEUFE - 1, Math.ceil((this.lauf - Date.UTC(jahr, monat, tag, H0)) / 36e5 / LAUF_ABSTAND)), d = n > 0 && await probiere(adresse(jahr, monat, tag, Z, kx, ky, H0, NH, n), { name: `vorhersage/${name}/frueher` }), a = d ? (await lesVorhersage(d, M)).w : n > 0 ? await boden() : null; if (a) { for (let o = 0; o < V.length; o++) if (V[o] === LEER) V[o] = a[o]; } } }
    if (!V && !I) { K.leer = true; K.ab = Infinity; return; } const { w, bis } = verbinde(I, V, M); K.w = w; K.unten = unten(w); this.bis = Math.max(this.bis, bis); this.zahl++; this.fehler = null;
  }
  /** alle Kacheln im Umkreis r (m) holen, samt Geländehöhe unter jedem Messpunkt; true, wenn am Ort selbst Daten liegen */
  async ladeUm(x, z, r) {
    const a = this.H.weltZuKachel(x - r, z - r, Z), b = this.H.weltZuKachel(x + r, z + r, Z), auf = []; for (let ky = Math.floor(a.fy); ky <= Math.floor(b.fy); ky++) for (let kx = Math.floor(a.fx); kx <= Math.floor(b.fx); kx++) auf.push(this.hol(kx, ky));
    await Promise.all([...auf, this.H.ladeUm(x, z, r + 2000, Math.max(11, this.H.zMin))]); for (const K of this.kacheln.values()) if (K.w && !K.h?.voll) this.setzeHoehen(K);
    return this.gibt(x, z);
  }
  /** mittlere Geländehöhe je Messpunkt (das Raster der Quelle ist 1 km weit) */
  setzeHoehen(K) {
    const g = this.H.kachelGroesse(Z), e = this.H.kachelEcke(Z, K.kx, K.ky), h = K.h ?? new Float32Array(N * N).fill(NaN), s = g / N; let voll = true;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i; if (h[k] === h[k]) continue; let q = 0, m = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const y = this.H.hoehe(e.x + (i + 0.5 + a / 3) * s, e.z + (j + 0.5 + b / 3) * s, 11); if (y > -400) { q += y; m++; } } if (m === 9) h[k] = q / 9; else voll = false; }
    h.voll = voll; K.h = h;
  }
  /** Lage im Raster (Punkte), am Südrand auf die letzte Zeile mit Werten gerückt (höchstens gut 50 km); null, wo es nichts gibt */
  lage(x, z) {
    const k = this.H.weltZuKachel(x, z, Z), X = k.fx * N - 0.5, Y = k.fy * N - 0.5, a = Math.round(X), b = Math.round(Y), i = ((a % N) + N) % N, kx = Math.floor(a / N), ky = Math.floor(b / N);
    const K = this.kacheln.get(Messraster.schluessel(kx, ky)); if (!K || K.lauf || (!K.w && !K.leer)) return null; if (K.w && K.unten[i] >= 0) return { X, Y: Math.min(Y, ky * N + K.unten[i]) };
    const O = this.kacheln.get(Messraster.schluessel(kx, ky - 1)); return O?.w && O.unten[i] >= 0 && Y - (ky - 1) * N - O.unten[i] < N ? { X, Y: (ky - 1) * N + O.unten[i] } : null;
  }
  gibt(x, z) { return this.lage(x, z) !== null; }
  /** nächster Ort mit Messwerten (meist der Ort selbst) */
  naechst(x, z) { const l = this.lage(x, z); if (!l) return { x, z }; const g = this.H.kachelGroesse(Z), e = this.H.kachelEcke(Z, Math.floor(l.X / N), Math.floor(l.Y / N)); return { x, z: Math.min(z, e.z + ((l.Y - Math.floor(l.Y / N) * N) + 0.5) / N * g) }; }

  /** Wert der Größe g am Ort zur Stunde utc, weich zwischen Punkten und Stunden; NaN ohne Daten */
  wert(g, x, z, utc) {
    const t = Math.max(0, Math.min(NH - 1.0001, utc - H0)), i = Math.floor(t), u = t - i, k = this.lage(x, z); if (!k) return NaN; return (this.punkt(g, k, i) * (1 - u) + this.punkt(g, k, i + 1) * u) / FAKTOR[g];
  }
  punkt(g, k, st) {
    const { X, Y } = k, i = Math.floor(X), j = Math.floor(Y), u = X - i, v = Y - j; let s = 0, m = 0;
    for (let q = 0; q < 4; q++) { const a = i + (q & 1), b = j + (q >> 1), w = (q & 1 ? u : 1 - u) * (q >> 1 ? v : 1 - v), K = this.kacheln.get(Messraster.schluessel(Math.floor(a / N), Math.floor(b / N))); if (!K?.w || w <= 0) continue; const e = K.w[((g * NH + st) * N + (b % N)) * N + (a % N)]; if (e === LEER) continue; s += e * w; m += w; }
    return m > 0.2 ? s / m : NaN;
  }
  /** alle Messpunkte im Umkreis r: tu(Kachel, Index im Gitter, Abstand m, Welt-x, Welt-z) */
  punkte(x, z, r, tu) {
    const g = this.H.kachelGroesse(Z), s = g / N; for (const K of this.kacheln.values()) { if (!K.w) continue; const e = this.H.kachelEcke(Z, K.kx, K.ky); if (e.x > x + r || e.z > z + r || e.x + g < x - r || e.z + g < z - r) continue;
      for (let j = Math.max(0, Math.floor((z - r - e.z) / s)); j < N && e.z + j * s < z + r; j++) for (let i = Math.max(0, Math.floor((x - r - e.x) / s)); i < N && e.x + i * s < x + r; i++) { const X = e.x + (i + 0.5) * s, Y = e.z + (j + 0.5) * s, d = Math.hypot(X - x, Y - z); if (d <= r) tu(K, j * N + i, d, X, Y); } }
  }
  /** Rohwert eines Messpunkts zur vollen Stunde st (0 = 2 Uhr UTC); NaN ohne Daten */
  static roh(K, g, st, k) { const e = K.w[(g * NH + st) * N * N + k]; return e === LEER ? NaN : e / FAKTOR[g]; }
}
