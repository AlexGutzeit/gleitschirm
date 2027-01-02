// echt.js – das Wetter eines wirklichen Tages: hält Messraster, Ballonaufstiege und Schneelage zusammen. Ohne three.js (läuft auch in Node).
// Für heute und morgen tritt die Vorhersage an die Stelle der Messung (vorhersage.js).
// Wird als wahl.echt an die Atmosphäre gegeben; ohne Daten (kein Netz, Ort außerhalb) gilt das eingestellte Wetter.
import { Messraster, T, GL, RR, H0 } from "./messraster.js";
import { Hdf5 } from "./hdf5.js";
import { Regenzug } from "./regenzug.js";
import { Sonden } from "./sonden.js";
import { sonnenstand, einstrahlung, utcVersatz } from "../sonne.js";
import { klemme, glatt, mix } from "../mathe.js";
import { beiHoehe } from "./sonden.js";
import { bereiteProfile } from "./tagesgang.js";
import { schneeGrenze, schneeVersatz } from "../jahreszeit.js";

// Ohne Regenkarte geht es auch (dann gelten die Stundensummen des Rasters): Antwortet der Dienst schleppend, wartet niemand länger als acht Sekunden auf sie; sie kommt dann später dazu. Nur in Runden wird sie abgewartet, damit alle denselben Regen haben
const mitFrist = (p) => Promise.race([p.catch(() => false), new Promise((r) => setTimeout(r, 8000, false))]);

export class EchtesWetter {
  /** jahr, monat (0…11), tag, uhr (Ortszeit beim Start); hoehen; holen(url) fremde Adresse, holenEigen(pfad) Datei des Spiels: ArrayBuffer oder null;
   *  neben(url): wie holen, für das, was fehlen darf (Ballone, Schneelage, Regenkarte); jetzt (ms): in Runden der Beginn der Runde, damit für alle dieselben Stunden gemessen und dieselben vorhergesagt sind */
  constructor({ jahr, monat, tag, uhr = 12, hoehen, holen, holenEigen, neben = holen, jetzt = null }) { Object.assign(this, { jahr, monat, tag, uhr, H: hoehen, holen: neben, holenEigen }); this.M = new Messraster({ jahr, monat, tag, hoehen, holen, neben, jetzt }); this.S = new Sonden(); this.sg = null; this.R = new Regenzug(this.M, () => this.zugwind()); }
  /** Daten um den Ort holen; true, wenn es dort Messwerte gibt */
  async bereite(x, z, gemeinsam = false) {
    // Ballone und (in Runden) Schneelage gelten für das ganze Gebiet, damit alle in derselben Luft fliegen, wo immer sie starten
    const m = this.H.weltZuGeo(0, 0), s = gemeinsam ? { x: 0, z: 0 } : { x, z }, neu = !this.start || Math.hypot(this.start.x - s.x, this.start.z - s.z) > 8000; if (neu) this.start = { ...this.H.weltZuGeo(s.x, s.z), ...s };
    this.gemeinsam = gemeinsam; const erst = this.M.ladeUm(x, z, 45000); const [da] = await Promise.all([erst.then(async (da) => { if (da && neu) await this.ladeSchnee(s.x, s.z).catch((e) => { this.start = null; console.warn("Schneelage:", e?.message || e); }); this.start ??= { ...this.H.weltZuGeo(s.x, s.z), ...s }; return da; }),
      this.sonden ??= (this.M.art >= 0 ? this.ladeHoehe(s) : this.S.lade({ jahr: this.jahr, monat: this.monat, tag: this.tag, lat: m.lat, lon: m.lon, holenEigen: this.holenEigen, holen: this.holen })).catch((e) => { this.sonden = null; console.warn("Ballonaufstiege:", e?.message || e); }), this.regenkarte(erst, x, z)]);
    if (this.sonden) this.R.neu(); if (da) this.letzter = { x, z }; return this.da = da;      // der Höhenwind lenkt auch das Regenband
  }
  /** heute und morgen: Höhenprofile aus der Vorhersage. Im Modell sind die Berge geglättet; was unter 600 m über dem mittleren Gelände liegt, steckt dort im Boden */
  async ladeHoehe(s) {
    const { H } = this, R = 12000; await H.ladeUm(s.x, s.z, R, Math.max(11, H.zMin)); let q = 0, n = 0; for (let b = -R; b <= R; b += 1500) for (let a = -R; a <= R; a += 1500) { const h = H.hoehe(s.x + a, s.z + b, 11); if (h > -400) { q += h; n++; } }
    return this.S.ladeVorhersage({ jahr: this.jahr, monat: this.monat, tag: this.tag, hier: { ...H.weltZuGeo(s.x, s.z), ab: (n ? q / n : 1000) + 600 }, holen: this.holen });
  }
  /** Gilt zur Ortszeit h noch die Vorhersage (statt einer Messung)? */
  vorhergesagt(h) { return this.M.art >= 0 && this.utc(h) > this.M.bis + H0 + 0.5; }
  /** Fehlen die Höhenprofile, weil der Dienst nicht antwortete? Dann ist der Höhenwind nur aus dem Bodenwind geschätzt */
  get ohneHoehe() { return !this.sonden || this.M.art >= 0 && !this.S.L.length; }
  /** Kommen die Bodenwerte ganz oder teilweise vom Ersatz (Open-Meteo), weil GeoSphere nicht antwortete? */
  get ersatz() { return this.M.ersatz; }
  /** Beginn der Modellrechnung als Datum, null an gemessenen Tagen */
  get lauf() { return this.M.lauf ? new Date(this.M.lauf) : null; }
  /** Ort, dessen Messwerte hier gelten: meist der Ort selbst; außerhalb der Daten (oder wenn das Netz weg ist) der letzte mit Messwerten; null, wenn es noch keine gab */
  ort(x, z) { if (this.M.gibt(x, z)) return this.letzter = { x, z }; return this.letzter ?? null; }
  /** Regenkarte für das wandernde Band: erst nach dem Raster fragen, ohne das gar nichts geht */
  async regenkarte(erst, x, z, r) { if (!await erst.catch(() => false)) return false; const p = this.R.ladeUm(x, z, r); return this.gemeinsam ? p.catch(() => false) : mitFrist(p); }
  async ladeUm(x, z, r) { const erst = this.M.ladeUm(x, z, r), [da] = await Promise.all([erst, this.regenkarte(erst, x, z, r + 55000)]); if (da) await bereiteProfile(this.M, x, z); return da; }
  /** Schneegrenze dieses Tages; vom Startgebiet aus verschiebt sie sich wie im Monatsmittel */
  schnee(lat, lon, monat) { const v = schneeVersatz(lat, lon, monat); if (!this.sg) return schneeGrenze(monat, v); const d = v - schneeVersatz(this.start.lat, this.start.lon, monat); return { nord: this.sg.nord + d, sued: this.sg.sued + d, halt: this.sg.halt }; }
  /** Schneehöhen aus SNOWGRID (GeoSphere Austria, CC BY 4.0, 1 km, täglich seit 1961): Welche Höhe trennt verschneite und schneefreie Punkte im Umkreis am besten? */
  async ladeSchnee(x, z) {
    const { H } = this, R = 40000, a = H.weltZuGeo(x - R, z + R), b = H.weltZuGeo(x + R, z - R), s = Math.max(46.17, a.lat), n = Math.min(49.1, b.lat), w = Math.max(9.6, a.lon), o = Math.min(17.2, b.lon); if (n - s < 0.15 || o - w < 0.2) return;
    const vor = Math.max(0, this.M.art + 1), tag = (d) => new Date(Date.UTC(this.jahr, this.monat, this.tag) + (d - vor) * 864e5).toISOString().slice(0, 10), d = await this.holen(`https://dataset.api.hub.geosphere.at/v1/grid/historical/snowgrid_cl-v2-1d-1km?parameters=snow_depth&start=${tag(-2)}T00:00&end=${tag(0)}T00:00&bbox=${[s, w, n, o].map((q) => q.toFixed(3)).join(",")}&output_format=netcdf`, { frist: 15000 }); if (!d) return;      // heute und morgen: die Schneelage von gestern
    const h = new Hdf5(d), D = await h.lies("snow_depth"), la = (await h.lies("lat")).werte, lo = (await h.lies("lon")).werte, k0 = D.attribute.scale_factor ?? 1, leer = D.attribute._FillValue, N = la.length, t = D.form[0] - 1, L = []; let neu = 0, m = 0;
    for (let k = 0; k < N; k++) { const r = D.werte[t * N + k]; if (r === leer || r !== r) continue; const p = H.geoZuWelt(la[k], lo[k]), y = H.hoehe(p.x, p.z, 11); if (!(y > -400)) continue; const v = r * k0; L.push([y, v >= 0.05 ? 1 : 0]); if (v >= 0.05) { m++; const alt = D.werte[k]; if (t > 0 && alt !== leer) neu += v - alt * k0; } }
    if (L.length < 200) return; L.sort((p, q) => p[0] - q[0]); let falsch = L.length - m, best = falsch, grenze = L[0][0] - 200; for (let k = 0; k < L.length; k++) { falsch += L[k][1] ? 1 : -1; if (falsch < best) { best = falsch; grenze = k + 1 < L.length ? L[k][0] : L[k][0] + 300; } }
    const g = schneeGrenze(this.monat, 0), halb = (g.sued - g.nord) / 2; if (m < 25) { const hoch = Math.max(g.nord + schneeVersatz(this.start.lat, this.start.lon, this.monat), L[L.length - 1][0] + 200); this.sg = { nord: hoch, sued: hoch + 2 * halb, halt: g.halt }; } else this.sg = { nord: grenze - halb, sued: grenze + halb, halt: g.halt };
    this.neuschnee = m ? neu / m : 0;      // m, Mittel der verschneiten Punkte in zwei Tagen: frisch verschneite Bäume
  }
  /** Lufttemperatur über dem Boden (2 m) an einem Ort der Höhe y zur Ortszeit h: Mitte der Messpunkte im Umkreis von 3 km, auf diese Höhe umgerechnet. Im Winter liegen Hänge in der Sonne oft
   *  mehrere Grad über der freien Luft daneben, mit der die Atmosphäre rechnet. null, wenn es keine passenden Punkte gibt */
  amBoden(x, z, y, h) {
    const o = this.ort(x, z), L = []; if (!o) return null;
    this.M.punkte(o.x, o.z, 3000, (K, k, d, X, Z) => { const a = K.h?.[k]; if (!(Math.abs(a - y) < 300)) return; const t = this.M.wert(T, X, Z, this.utc(h)); if (t === t) L.push(t + 0.0065 * (a - y)); });
    return L.length > 2 ? L.sort((a, b) => a - b)[L.length >> 1] : null;
  }
  /** Ortszeit h → Stunde UTC */
  utc(h) { return h - utcVersatz(this.jahr, this.monat, this.tag, 12); }
  /** Anteil der Sonne (0…1,1) am Ort zur Ortszeit h gegenüber wolkenlosem Himmel, gemittelt über gut 5 km; bei tiefer Sonne der letzte brauchbare Wert */
  sonnig(x, z, h) {
    const o = this.ort(x, z); if (!o) return 1; ({ x, z } = o); const g = this.H.weltZuGeo(x, z); let q = h; for (let n = 0; n < 8; n++) { const s = sonnenstand(g.lat, g.lon, this.jahr, this.monat, this.tag, q).richtung; if (s.y > 0.17) { const k = 0.88 * einstrahlung({ x: 0, y: 1, z: 0 }, s, 1000), u = this.utc(q); let w = 0, m = 0; for (const [a, b] of [[0, 0], [2300, 0], [-2300, 0], [0, 2300], [0, -2300]]) { const e = this.M.wert(GL, x + a, z + b, u); if (e === e) { w += e; m++; } } return m ? klemme(w / m / k, 0.03, 1.12) : 1; } q += q > 12 ? -0.5 : 0.5; } return 0.9;
  }
  /** Sonnenanteil je Zelle des Strömungsfelds (auf 0,88 bezogen: so viel lässt die Luft an klaren Tagen durch). Hier stehende Quellwolken wirft das Feld selbst als Schatten, ihr Anteil
   *  steckt auch in der Messung: Bei Quellbewölkung zählt ein sonniges Gebiet deshalb nur mit der halben Abschwächung [A] */
  lichtfeld(x0, z0, n, dx, h, st) {
    const q = 8, m = n / q + 1, G = new Float32Array(m * m), quell = 0.5 * glatt(-150, 250, st.zi - st.lcl); for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { const l = this.sonnig(x0 + i * q * dx, z0 + j * q * dx, h); G[j * m + i] = 0.88 * mix(l, Math.max(l, 1), quell * glatt(0.4, 0.7, l)); }
    const L = new Float32Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = (i + 0.5) / q, b = (j + 0.5) / q, p = Math.floor(a), r = Math.floor(b), u = a - p, v = b - r, o = r * m + p; L[j * n + i] = (G[o] * (1 - u) + G[o + 1] * u) * (1 - v) + (G[o + m] * (1 - u) + G[o + m + 1] * u) * v; } return L;
  }
  /** Regen (mm je Stunde) am Ort zur Ortszeit h, mit der Front gewandert (regenzug.js). Ohne Regenkarte der Rasterwert: die Summe der Stunde davor, gilt also für deren Mitte */
  regen(x, z, h) {
    const b = this.R.regen(x, z, this.utc(h)); if (b === b) return b;
    const o = this.M.gibt(x, z) ? null : this.letzter, r = this.M.wert(RR, o?.x ?? x, o?.z ?? z, this.utc(h) + 0.5); return r === r ? r : 0;
  }
  /** Regen, der über der Fläche fällt (0…1; 0,5 ≈ 2 mm je Stunde), ohne einzelne Schauer: höchstens anderthalbmal so viel wie im Mittel der 10 km ringsum */
  flaechenregen(x, z, h) {
    if (this.R.gibt(x, z)) { const u = this.utc(h), g = this.R.flaechenanteil(x, z, u); return g > 0 ? 1 - Math.exp(-Math.max(0, this.regen(x, z, h) * g - 0.12) / 2.9) : 0; }
    let m = 0; for (let k = 0; k < 8; k++) m += this.regen(x + 10000 * Math.cos(k * Math.PI / 4), z + 10000 * Math.sin(k * Math.PI / 4), h) / 8; if (m < 0.12) return 0; const r = Math.min(this.regen(x, z, h), 1.5 * m); return r < 0.2 ? 0 : 1 - Math.exp(-r / 2.9);
  }
  /** Stunden seit 2 Uhr UTC (Kommazahl q) → so weit, wie das Wetter am Ort zwischen den beiden vollen Stunden schon umgeschlagen ist. Ohne Front gleichmäßig. Zieht eine durch (kräftiger Regen
   *  setzt ein und es wird um mehr als 3–5 K kälter), springen Temperatur, Wind und Licht mit ihr statt über die ganze Stunde verteilt: von zehn Minuten vor bis eine Viertelstunde nach dem ersten
   *  kräftigen Regen. Gemessen ist nur zur vollen Stunde; wann dazwischen, sagt das Regenband, an Stationen um Kössen auf etwa eine Viertelstunde genau (fünf Regentage 2026) */
  uebergang(x, z, q) {
    const s = Math.floor(q), u = q - s; if (u < 1e-4) return q; const E = this.R.einsatz(x, z, s); if (E.kraft <= 0) return q; if (E.sturz === undefined) { const d = this.M.wert(T, x, z, H0 + s) - this.M.wert(T, x, z, H0 + s + 1); if (d !== d) return q; E.sturz = glatt(3, 5, d); } const kraft = E.kraft * E.sturz; if (kraft <= 0) return q; const a = E.bei - 0.17, f = (v) => glatt(a, a + 0.42, v), f0 = f(0), f1 = f(1);
    return s + mix(u, f1 > f0 + 0.05 ? (f(u) - f0) / (f1 - f0) : u, kraft);
  }
  /** Höhenwind an irgendeinem Ort der Alpen zur Ortszeit h, nur aus den Höhenprofilen (die gelten für das ganze Gebiet, das Bodenraster nur ringsum): { grad, kmh } oder null. Für den Filter „Heute startbar“; frei: genau in dieser Höhe, für die Windpfeile der 3D-Karte */
  windAn(lat, lon, hoehe, h, frei = false) { const B = this.S.L.length ? this.S.profil(lat, lon, this.utc(h)) : null; if (!B) return null; const y = frei ? hoehe : Math.max(hoehe + 200, 1500), teil = frei ? Math.min(1, Math.max(0.77, 0.77 + (hoehe - 1500) / 1700 * 0.23)) : 0.77, u = beiHoehe(B.u, y), v = beiHoehe(B.v, y); return u === u && v === v ? { grad: (Math.atan2(-u, -v) * 180 / Math.PI + 360) % 360, kmh: Math.hypot(u, v) * 3.6 * teil } : null; }      // 0,77: So viel davon kommt zwischen den Bergen an (test/filterwind.mjs: 11 Fälle, Richtung im Mittel auf 5° gleich)
  /** Zugbahn der Schauer (m/s nach Osten und Süden): Wind in 3–4 km Höhe am Nachmittag, etwas gebremst; ohne Ballon aus Westen */
  zugwind() {
    const g = this.H.weltZuGeo(0, 0), B = this.S.profil(g.lat, g.lon, 13); if (!B) return { x: 4, z: 0 }; let u = 0, v = 0, n = 0; for (const y of [2500, 3000, 3500, 4000, 5000]) { const a = beiHoehe(B.u, y), b = beiHoehe(B.v, y); if (a === a && b === b) { u += a; v += b; n++; } } return n ? { x: 0.8 * u / n, z: -0.8 * v / n } : { x: 4, z: 0 };
  }
}
