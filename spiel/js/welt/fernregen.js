// fernregen.js – Regenfront in der Ferne (echtes Wetter eines Tages): dunkle Wolkenwand, graue Regenschleier vor den Bergen, Sonne und Schatten über dem Land.
//
// Woher: Regen aus dem wandernden Regenband (kern/wetter/regenzug.js), Sonne aus dem Messraster (echt.js). Daraus entsteht rund um den Piloten eine Karte (96 km, alle 1,5 km, jede Minute neu,
// dazwischen überblendet). Einzelne Schauer fehlen darin, die zeichnet wetterbild.js.
// Wie: Für 128 Himmelsrichtungen läuft ein Strahl 50 km weit durch die Karte und zählt zusammen, wie viel Regen unterwegs liegt (Lichtabnahme wie am Piloten selbst, himmel.trueb). Das Ergebnis
// steht in einem kleinen Bild (regenBild), aus dem sich Gelände, Wald, Häuser, Wolken und Himmel mit einem einzigen Zugriff bedienen: drei Streifen zu je 32 Zeilen –
//   0  Gelände in der Entfernung d:  R Deckkraft des Regens davor, G seine Helligkeit, B Anteil Dunst bis zu ihm, A Sonne dort gegenüber der Sonne am Piloten (/ 1,5)
//   1  Himmel in der Höhe e:         R, G, B ebenso bis zur Wolkendecke, A Bedeckung an der Stelle, wo der Blick die Decke trifft
//   2  Himmel in der Höhe e:         R Helligkeit der Decke dort (/ 1,2), G Anteil Dunst bis zu ihr
// Die Decke liegt im Regen tief (gut über dem Kondensationsniveau), sonst als Schichtwolken hoch: Deshalb steht die Front als Wand am Horizont und schiebt sich langsam über einen.
import * as THREE from "../../vendor/three.module.js";
import { klemme, glatt, mix } from "../kern/mathe.js";

const N = 64, DX = 1500, AZ = 128, RI = 32, WEIT = 50000, SCHRITTE = 48, TAKT = 60;      // Karte; Richtungen, Zeilen je Streifen; m; Schritte je Strahl; s zwischen zwei Karten
const ENTF = Float32Array.from({ length: SCHRITTE + 1 }, (_, k) => WEIT * (k / SCHRITTE) ** 1.7), HOCH = Float32Array.from({ length: RI }, (_, j) => (j / (RI - 1)) ** 2);      // Entfernung je Schritt; Sinus der Höhe je Zeile

export const fernregenUniforms = () => { const t = new THREE.DataTexture(new Uint8Array(AZ * RI * 3 * 4), AZ, RI * 3, THREE.RGBAFormat); t.wrapS = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return { regenBild: { value: t }, regenAn: { value: 0 }, regenTon: { value: new THREE.Color(0.6, 0.63, 0.66) } }; };

/** für Eckenschattierer: Regen zwischen Kamera und Weltpunkt (Deckkraft, Helligkeit, Dunstanteil, Sonne dort) */
export const fernregenVertGLSL = /* glsl */`
uniform sampler2D regenBild; uniform float regenAn;
vec4 regenBis(vec3 ort) {
  if (regenAn < 0.5) return vec4(0.0, 1.0, 0.0, 1.0);
  vec2 d = ort.xz - cameraPosition.xz;
  vec4 q = textureLod(regenBild, vec2(atan(d.y, d.x) / 6.2831853, (0.5 + 31.0 * pow(min(length(d) / ${WEIT.toFixed(1)}, 1.0), 0.58824)) / 96.0), 0.0); q.a *= 1.5; return q;
}`;
/** für Bildpunktschattierer: c hinter dem Regen r (aus regenBis) */
export const fernregenFragGLSL = /* glsl */`
uniform vec3 regenTon;
vec3 hinterRegen(vec3 c, vec4 r) { return mix(c, mix(regenTon * r.g, dunstFarbe, r.b), r.r); }`;
/** für den Himmel: Blickrichtung r → Regen davor (q) und Wolkendecke (d: Helligkeit, Dunst), q.a = Bedeckung */
export const fernregenHimmelGLSL = /* glsl */`
uniform sampler2D regenBild; uniform float regenAn; uniform vec3 regenTon;
vec4 regenHimmel(vec3 r, out vec2 d) {
  float az = atan(r.z, r.x) / 6.2831853, z = 0.5 + 31.0 * sqrt(clamp(r.y, 0.0, 1.0)); d = textureLod(regenBild, vec2(az, (64.0 + z) / 96.0), 0.0).rg * vec2(1.2, 1.0); return textureLod(regenBild, vec2(az, (32.0 + z) / 96.0), 0.0);
}`;

// Regen fällt nie gleichmäßig: Körnung von einigen Kilometern, die mit dem Band zieht
const wuerfel = (i, j) => { let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const koernung = (x, z) => { const i = Math.floor(x), j = Math.floor(z), u = glatt(0, 1, x - i), v = glatt(0, 1, z - j); return (wuerfel(i, j) * (1 - u) + wuerfel(i + 1, j) * u) * (1 - v) + (wuerfel(i, j + 1) * (1 - u) + wuerfel(i + 1, j + 1) * u) * v; };

export class Fernregen {
  constructor(himmel) { this.himmel = himmel; this.u = himmel.licht; this.leeren(); }
  leeren() { this.alt = this.neu = this.bau = null; this.E = null; this.spalte = 0; this.hier = 0; this.sonne = 1; this.an = false; this.seit = 0; this.u.regenAn.value = 0; }

  /** neue Karte für die Zeit T (s Ortszeit) anlegen; gefüllt wird sie nach und nach */
  beginne(k, T) { const ox = Math.round(k.x / 6000) * 6000 - N * DX / 2, oz = Math.round(k.z / 6000) * 6000 - N * DX / 2; return { T, ox, oz, nass: new Float32Array(N * N), licht: new Float32Array(N * N), grob: new Float32Array(17 * 17), n: 0, fertig: false, leer: true }; }
  /** bis zu ms Millisekunden an der Karte weiterrechnen */
  fuelle(B, atmo, ms) {
    const E = this.E, h = B.T / 3600, ende = performance.now() + ms, G = 17, dg = N * DX / (G - 1), v = this.zug;
    while (B.n < G * G + N * N) { if (performance.now() > ende) return false; const n = B.n++;
      if (n < G * G) { const x = B.ox + (n % G) * dg, z = B.oz + Math.floor(n / G) * dg; B.grob[n] = E.M.gibt(x, z) ? E.sonnig(x, z, h) : NaN; continue; }      // Sonne: alle 6 km reichen
      const q = n - G * G, i = q % N, j = (q - i) / N, x = B.ox + (i + 0.5) * DX, z = B.oz + (j + 0.5) * DX; let w = E.R.gibt(x, z) ? E.flaechenregen(x, z, h) : 0;
      if (w > 0) { const a = (x - v.x * B.T) / 4200, b = (z - v.z * B.T) / 4200; w = Math.min(1, w * (0.55 + 0.9 * (0.65 * koernung(a, b) + 0.35 * koernung(a * 2.3 + 7, b * 2.3)))); B.leer = false; }
      const a = (i + 0.5) * DX / dg, b = (j + 0.5) * DX / dg, p = Math.min(G - 2, Math.floor(a)), r = Math.min(G - 2, Math.floor(b)); let s = 0, m = 0; for (let c = 0; c < 4; c++) { const e = B.grob[(r + (c >> 1)) * G + p + (c & 1)], g = (c & 1 ? a - p : 1 - a + p) * (c >> 1 ? b - r : 1 - b + r); if (e === e) { s += e * g; m += g; } }
      const l = m > 0.1 ? s / m : 1; B.nass[q] = w; B.licht[q] = Math.min(1, mix(l, Math.max(l, 1), this.quell * glatt(0.35, 0.7, l)), 1 - 0.85 * glatt(0, 0.25, w)); }
    return B.fertig = true;
  }
  /** Karte an der Stelle x, z lesen (nass und licht); außerhalb gilt der Rand */
  lies(x, z, aus) {
    const A = this.alt, B = this.neu, g = this.anteil; let n = 0, l = 0;
    for (const [K, w] of [[A, 1 - g], [B, g]]) { if (!K || w <= 0) continue; const a = klemme((x - K.ox) / DX - 0.5, 0, N - 1.001), b = klemme((z - K.oz) / DX - 0.5, 0, N - 1.001), i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j, o = j * N + i, p = (1 - u) * (1 - v), q = u * (1 - v), r = (1 - u) * v, s = u * v; n += w * (K.nass[o] * p + K.nass[o + 1] * q + K.nass[o + N] * r + K.nass[o + N + 1] * s); l += w * (K.licht[o] * p + K.licht[o + 1] * q + K.licht[o + N] * r + K.licht[o + N + 1] * s); }
    aus.nass = n; aus.licht = l; return aus;
  }

  /** je Bild. k: Kamera (Ort), t: Flugzeit; oben: Ergebnis von atmo.himmelBei (Höhe der Decke, Zug); hier: Licht am Piloten 0…1 (himmel.bedecke); schnee 0…1 */
  aktualisiere(dt, atmo, t, k, oben, hier, schnee) {
    const E = atmo.wetter?.echt, tag = atmo.tag; if (!E?.R || !oben?.zug || !tag?.echt || !E.R.gibt(k.x, k.z)) { if (this.an) this.leeren(); return; }
    const jetzt = atmo.uhrBei(t) * 3600, st = tag.stand(jetzt / 3600); if (this.E !== E) { this.leeren(); this.E = E; } this.an = true; this.zug = oben.zug; this.quell = 0.6 * glatt(-150, 250, st.zi - st.lcl); this.basis = st.lcl + 500; this.dach = Math.max(st.lcl + 2200, 4800);
    // Karten: eine gilt, die nächste (für eine Minute später) entsteht nebenher
    if (this.neu && Math.abs(jetzt - this.neu.T) > 4 * TAKT) this.alt = this.neu = this.bau = null;                                                        // Zeitsprung
    if (!this.bau && (!this.neu || jetzt > this.neu.T - TAKT * 0.5)) this.bau = this.beginne(k, this.neu ? this.neu.T + TAKT : Math.floor(jetzt / TAKT) * TAKT);
    if (this.bau && this.fuelle(this.bau, atmo, this.neu ? 1.2 : 7)) { this.alt = this.neu ?? this.bau; this.neu = this.bau; this.bau = null; }
    if (!this.neu) return; this.anteil = this.alt === this.neu ? 1 : klemme((jetzt - this.alt.T) / Math.max(1, this.neu.T - this.alt.T), 0, 1);
    const q = this.lies(k.x, k.z, this._q ??= { nass: 0, licht: 1 }); this.hier = q.nass; this.male(k, this.u.regenAn.value ? 16 : AZ, hier, 1 + 1.2 * schnee); this.u.regenAn.value = 1;
  }
  /** einige Himmelsrichtungen neu zeichnen, reihum */
  male(k, zahl, hier, mehr) {
    const bild = this.u.regenBild.value, D = bild.image.data, S = this._s ??= { nass: 0, licht: 1 }, tau = this._tau ??= new Float32Array(SCHRITTE + 1), weg = this._weg ??= new Float32Array(SCHRITTE + 1), hell = this._hell ??= new Float32Array(SCHRITTE + 1), nass = this._nass ??= new Float32Array(SCHRITTE + 1), licht = this._licht ??= new Float32Array(SCHRITTE + 1), decke = this._decke ??= new Float32Array(SCHRITTE + 1);
    const luft = Math.max(0.05, Math.exp(-(k.y - this.u.dunstBoden.value) / this.u.dunstSkala.value)) / 42000, byte = (x) => klemme(Math.round(x * 255), 0, 255), sonne = (l) => klemme((l - 0.22) / 0.66, 0, 1), frei = sonne(hier);
    // Wie hell wirkt das Grau unter dicken Wolken? Wer selbst in der Sonne fliegt, sieht es dunkel (es kommt dort nur noch ein Achtel des Lichts an); wer darunter steckt, dessen Auge hat sich
    // angepasst, und es gilt dieselbe Helligkeit wie in himmel.bedecke
    const blende = glatt(0.15, 0.6, hier), ton = (l, n) => mix((0.5 + 0.42 * Math.min(1, l / 0.45)) * (1 - 0.16 * n), (0.1 + 0.82 * Math.min(1, l / 0.6)) * (1 - 0.25 * n), blende), dach = (l, n) => mix((0.42 + 0.75 * Math.min(1, l / 0.45)) * (1 - 0.12 * n), (0.08 + 1.09 * Math.min(1, l / 0.6)) * (1 - 0.25 * n), blende);
    const setze = (o, a, b) => { const T = tau[a] + (tau[a + 1] - tau[a]) * b, w = T > 1e-4 ? (weg[a] + (weg[a + 1] - weg[a]) * b) / T : 0, l = T > 1e-4 ? (hell[a] + (hell[a + 1] - hell[a]) * b) / T : 1; D[o] = byte(1 - Math.exp(-T)); D[o + 1] = byte(l); D[o + 2] = byte(1 - Math.exp(-w * luft)); };
    for (let c = 0; c < zahl; c++) { const i = this.spalte; this.spalte = (i + 1) % AZ; const w = (i + 0.5) / AZ * 2 * Math.PI, ca = Math.cos(w), sa = Math.sin(w); tau[0] = weg[0] = hell[0] = 0;
      for (let s = 0; s <= SCHRITTE; s++) { const d = ENTF[s]; this.lies(k.x + ca * d, k.z + sa * d, S); nass[s] = S.nass; licht[s] = S.licht; decke[s] = mix(this.dach, this.basis, glatt(0, 0.3, S.nass)); if (s) { const m = (nass[s] + nass[s - 1]) / 2, x = m * mehr * (d - ENTF[s - 1]) / 1400, l = ton((licht[s] + licht[s - 1]) / 2, m); tau[s] = tau[s - 1] + x; weg[s] = weg[s - 1] + x * (d + ENTF[s - 1]) / 2; hell[s] = hell[s - 1] + x * l; } }
      for (let j = 0; j < RI; j++) {
        // Streifen 0: Gelände. Zeile j steht für die Entfernung WEIT · (j / 31)^1,7
        const f = j / (RI - 1) * SCHRITTE, a = Math.min(SCHRITTE - 1, Math.floor(f)), b = f - a; let o = (j * AZ + i) * 4; setze(o, a, b); const l = licht[a] + (licht[a + 1] - licht[a]) * b, nah = glatt(800, 3500, ENTF[a]); D[o + 3] = byte(mix(1, klemme(sonne(l) / Math.max(0.05, frei), 0, 1.5), nah) / 1.5);
        // Streifen 1 und 2: Himmel. Wo trifft der Blick die Wolkendecke?
        const sin = HOCH[j], tan = sin / Math.sqrt(Math.max(1e-6, 1 - sin * sin)); let s = 0; while (s < SCHRITTE && k.y + ENTF[s] * tan < decke[s]) s++; let p = Math.max(0, s - 1), u = 1;
        if (s > 0 && s < SCHRITTE) { const v0 = decke[s - 1] - k.y - ENTF[s - 1] * tan, v1 = decke[s] - k.y - ENTF[s] * tan; u = klemme(v0 / Math.max(1e-3, v0 - v1), 0, 1); } else if (!s) u = 0;
        o = ((RI + j) * AZ + i) * 4; setze(o, p, u); const ld = licht[p] + (licht[p + 1] - licht[p]) * u, nd = nass[p] + (nass[p + 1] - nass[p]) * u; D[o + 3] = byte(1 - sonne(ld)); o += RI * AZ * 4; D[o] = byte(dach(ld, nd) / 1.2); D[o + 1] = byte(1 - Math.exp(-(ENTF[p] + (ENTF[p + 1] - ENTF[p]) * u) * luft * 0.7)); D[o + 3] = 255; }
    }
    bild.needsUpdate = true;
  }
}
