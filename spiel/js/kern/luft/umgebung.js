// umgebung.js – stellt die Eingabe für das Strömungsfeld (feld.js) zusammen: Geländehöhen, Bodenwärme, Talwind, Tagesgang der Luft.
// Lädt die nötigen Kacheln nach. Ohne three.js (läuft auch in Node).
import { baueTag, hypsometrie } from "./schichtung.js";
import { schneeGrenze } from "../jahreszeit.js";
import { klemme, glatt } from "../mathe.js";

const FELD = 64;                         // Felder je Bodenkachel (Stufe 12, ≈ 104 m)
const STD_BODEN = (5 << 4) | 4;          // ohne Daten: Wiese mit etwas Wald

const NAH = 25000, NOCHMAL = 8000;       // m: so früh wird die Talwindkarte eines Nachbargebiets geholt; ms: Pause nach einem Funkaussetzer

/** Talwind- und Bodenkarten; holen(pfad) → Promise<ArrayBuffer> (wie bei Hoehen). gebiete: je Gebiet des Verbunds eine solche Funktion
 *  (Vorgabe: nur eines). Alle Talwindkarten stammen aus demselben Relief der Alpen, wo sie sich überlappen, sind sie gleich – deshalb wird nur
 *  geholt, was in der Nähe liegt und noch nicht durch eine andere gedeckt ist. */
export class Luftdaten {
  constructor(hoehen, holen, gebiete = [holen]) {
    this.H = hoehen; this.holen = holen; this.boden = new Map(); this.karten = [];
    this.quellen = gebiete.map((h) => ({ holen: h, kopf: null, stand: "offen", ab: 0, lauf: null }));      // stand: offen → kopf → da, oder fehlt
  }
  /** nächster Schritt einer Quelle (erst der Kopf mit der Lage, dann die Karte). Fehlt die Datei, bleibt es dabei; bei Funkaussetzern später noch einmal */
  hol(q) {
    if (q.lauf || q.stand === "da" || q.stand === "fehlt" || q.ab > Date.now()) return q.lauf;
    const teil = q.stand === "offen" ? "json" : "bin";
    return q.lauf = q.holen(`luft/talwind.${teil}`).then((d) => {
      if (!d) q.stand = "fehlt"; else if (teil === "json") { q.kopf = JSON.parse(new TextDecoder().decode(d)); q.stand = "kopf"; } else { this.karten.push({ ...q.kopf, tal: new Uint8Array(d) }); q.stand = "da"; }
    }).catch((e) => { if (e?.gibtEsNicht || e?.code === "ENOENT") q.stand = "fehlt"; else { q.ab = Date.now() + NOCHMAL; console.warn("Talwindkarte", e?.message || e); } }).finally(() => { q.lauf = null; });
  }
  /** Liegt der Punkt in der Karte c, höchstens rand Meter außerhalb? */
  deckt(c, x, z, rand = 0) { const k = this.H.weltZuKachel(x, z, c.z), m = rand / this.H.kachelGroesse(c.z); return k.fx > c.x - m && k.fy > c.y - m && k.fx < c.x + c.nx / c.felder + m && k.fy < c.y + c.ny / c.felder + m; }
  async talwindUm(x, z) {
    await Promise.all(this.quellen.map((q) => (q.stand === "offen" ? this.hol(q) : null)));
    for (const q of this.quellen) {
      if (q.stand !== "kopf" || !this.deckt(q.kopf, x, z, NAH)) continue;
      const da = this.karten.some((c) => this.deckt(c, x, z)); if (da && this.deckt(q.kopf, x, z)) continue;       // hier schon gedeckt
      const l = this.hol(q); if (!da) await l;                       // worüber man gerade fliegt, darauf wird gewartet; der Rest läuft nebenher
    }
  }
  async ladeUm(x, z, r) {
    await this.talwindUm(x, z);
    const a = this.H.weltZuKachel(x - r, z - r, 12), b = this.H.weltZuKachel(x + r, z + r, 12), auf = [];
    for (let ky = Math.floor(a.fy); ky <= Math.floor(b.fy); ky++) for (let kx = Math.floor(a.fx); kx <= Math.floor(b.fx); kx++) {
      const key = kx * 4096 + ky; if (this.boden.has(key) || !this.H.gibt(12, kx, ky)) continue;
      this.boden.set(key, null);
      auf.push(this.holen(`luft/boden/12/${kx}/${ky}.u8`).then((d) => this.boden.set(key, new Uint8Array(d)), (e) => { if (!e?.gibtEsNicht && e?.code !== "ENOENT") this.boden.delete(key); }));      // Funkaussetzer: beim nächsten Mal noch einmal
    }
    await Promise.all(auf);
    for (const key of this.boden.keys()) { const g = this.H.kachelGroesse(12), e = this.H.kachelEcke(12, Math.floor(key / 4096), key % 4096); if (Math.hypot(e.x + g / 2 - x, e.z + g / 2 - z) > r + 30000) this.boden.delete(key); }
  }
  bodenBei(x, z) {
    const k = this.H.weltZuKachel(x, z, 12), kx = Math.floor(k.fx), ky = Math.floor(k.fy), d = this.boden.get(kx * 4096 + ky);
    return d ? d[Math.min(FELD - 1, Math.floor((k.fy - ky) * FELD)) * FELD + Math.min(FELD - 1, Math.floor((k.fx - kx) * FELD))] : STD_BODEN;
  }
  /** Talwindkarte weich abgelesen: aus = [Ost, Süd] in m/s bei vollem Talwind, Talboden (m), Taltiefe (m) */
  talBei(x, z, aus) {
    aus[0] = aus[1] = aus[2] = aus[3] = 0;
    let K = null, i = 0, j = 0, u = 0, v = 0, sw = 0;
    for (const c of this.karten) { const k = this.H.weltZuKachel(x, z, c.z), fx = (k.fx - c.x) * c.felder - 0.5, fy = (k.fy - c.y) * c.felder - 0.5; i = Math.floor(fx); j = Math.floor(fy);
      if (i >= 0 && j >= 0 && i < c.nx - 1 && j < c.ny - 1) { K = c; u = fx - i; v = fy - j; break; } }
    if (!K) return aus;
    const tal = K.tal;
    for (let q = 0; q < 4; q++) { const o = ((j + (q >> 1)) * K.nx + i + (q & 1)) * 4, w = (q & 1 ? u : 1 - u) * (q >> 1 ? v : 1 - v); if (!tal[o + 3]) continue;
      aus[0] += (tal[o] - 128) / 14 * w; aus[1] += (tal[o + 1] - 128) / 14 * w; aus[2] += tal[o + 2] * 16 * w; aus[3] += tal[o + 3] * 10 * w; sw += w; }
    if (sw > 0) { aus[2] /= sw; aus[3] /= sw; }           // Wind läuft zum Talrand aus, Höhe und Tiefe nicht
    return aus;
  }
}

/** Tagesgang der Luft um einen Ort: Talboden und Hypsometrie aus dem Gelände im Umkreis von 8 km (Kachelstufe und Schrittweite in m wählbar) */
export function tagUm(H, x, z, wahl, stufe = 12, schritt = 400) {
  const L = [], r = 8000; for (let b = -r; b <= r; b += schritt) for (let a = -r; a <= r; a += schritt) { const h = H.hoehe(x + a, z + b, stufe); if (h > -400) L.push(h); }
  L.sort((a, b) => a - b);
  const g = H.weltZuGeo(x, z);
  return baueTag({ lat: g.lat, lon: g.lon, talboden: L.length ? L[Math.floor(L.length * 0.04)] : 600, hypso: hypsometrie(L), ...wahl });
}

const tabelle = (f, y0, dy, n) => Float32Array.from({ length: n }, (_, i) => f(y0 + i * dy));

/** Eingabe für rechneFeld rund um (x, z); wahl: { monat, thermik, wind (m/s), windRichtung, bezugHoehe, schneePlus }, uhr: Ortszeit in Stunden;
 *  vorher: Schläuche des letzten Felds (bleiben, wo sie sind, solange sie genug Wärme bekommen), wolken: Quellwolken (werfen Schatten auf die Auslöser) */
export async function eingabe({ H, daten, x, z, uhr, wahl, vorher = null, wolken = null, n = 96, dx = 125, dy = 75, runden = 60 }) {
  const raster = 8 * dx, x0 = Math.round((x - n * dx / 2) / raster) * raster, z0 = Math.round((z - n * dx / 2) / raster) * raster, r = n * dx / 2 + 400;
  await Promise.all([H.ladeUm(x0 + n * dx / 2, z0 + n * dx / 2, Math.max(r, 8200), 12), daten.ladeUm(x0 + n * dx / 2, z0 + n * dx / 2, r)]);
  const e = n + 1, ecken = new Float32Array(e * e), boden = new Uint8Array(n * n), tal = new Uint8Array(n * n * 4), t = [0, 0, 0, 0];
  // läuft im Vordergrund: alle paar Zeilen kurz abgeben, sonst ruckelt das Bild (am Handy ≈ 0,2 s am Stück)
  const luftholen = typeof window === "undefined" ? null : () => new Promise((r) => setTimeout(r));
  let letzte = 500;
  // Zellecken als Mittel über die Umgebung, damit das Gitter keine Einzelspitzen aufspießt
  for (let j = 0; j < e; j++) { if (luftholen && j % 6 === 5) await luftholen(); for (let i = 0; i < e; i++) {
    const X = x0 + i * dx, Z = z0 + j * dx, q = dx / 4; let s = 0, m = 0;
    for (const [a, b, w] of [[0, 0, 2], [q, 0, 1], [-q, 0, 1], [0, q, 1], [0, -q, 1]]) { const h = H.hoehe(X + a, Z + b, 12); if (h > -400) { s += h * w; m += w; } }
    ecken[j * e + i] = letzte = m ? s / m : letzte;       // außerhalb der Daten: letzte bekannte Höhe
  } }
  for (let j = 0; j < n; j++) { if (luftholen && j % 12 === 11) await luftholen(); for (let i = 0; i < n; i++) {
    const X = x0 + (i + 0.5) * dx, Z = z0 + (j + 0.5) * dx, k = j * n + i; boden[k] = daten.bodenBei(X, Z); daten.talBei(X, Z, t);
    tal[k * 4] = klemme(Math.round(128 + t[0] * 14), 0, 255); tal[k * 4 + 1] = klemme(Math.round(128 + t[1] * 14), 0, 255); tal[k * 4 + 2] = Math.round(t[2] / 16); tal[k * 4 + 3] = Math.min(255, Math.round(t[3] / 10));
  } }
  if (luftholen) await luftholen();
  const tag = tagUm(H, x0 + n * dx / 2, z0 + n * dx / 2, wahl), st = tag.stand(uhr);
  const { theta, temperatur, ...rest } = st;
  const E = {
    n, dx, dy, x0, z0, ecken, boden, tal, runden, ring: 0.65, sonne: tag.sonne(uhr).richtung, sonneFrueher: tag.sonne(uhr - 1.5).richtung, schnee: schneeGrenze(wahl.monat, wahl.schneePlus || 0),
    stand: { ...rest, thetaTab: { y0: 0, dy: 25, v: tabelle(theta, 0, 25, 240) } }, talwind: st.talwind,
    wind: { x: { y0: 0, dy: 100, v: tabelle((y) => tag.hoehenwind(y, st.zi).x, 0, 100, 60) }, z: { y0: 0, dy: 100, v: tabelle((y) => tag.hoehenwind(y, st.zi).z, 0, 100, 60) } },
    bewoelkung: 0.45 * glatt(-100, 900, st.zi - st.lcl), vorher, wolken,
  };
  Object.defineProperty(E, "tag", { value: tag, enumerable: false });      // nur hier im Vordergrund brauchbar (Funktionen gehen nicht zum Arbeiter)
  return E;
}
