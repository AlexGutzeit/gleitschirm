// bergschatten.js – Schatten der Berge und freier Himmel über jedem Ort, aus den Höhendaten gerechnet (für alle Grafikstufen).
//
// Schattenhöhe S(x, z): Wer tiefer liegt, hat einen Berg vor der Sonne. Sie wird Zeile für Zeile von der Sonne weg weitergereicht:
//   S(p) = max(h(q), S(q)) − Schritt · tan(Sonnenhöhe),   q = ein Schritt in Richtung Sonne
// Das kostet je Gitterpunkt nur einen Vergleich. Drei Gitter: fein 12 km mit 23 m Weite, nah 40 km mit 78 m, fern 160 km mit 312 m. Das feine (seit 29.12.2026) macht die
// Schattenkanten an Graten und Rippen scharf; mit 78 m Weite liefen sie in Treppen über den Hang.
// Himmelsanteil (nur nah): dieselbe Rechnung für 8 Richtungen und 2 Winkel sagt, wie viel Himmel ein Ort sieht. Talgründe, Schluchten
// und Wandfüße bekommen dadurch weniger Himmelslicht – im Schatten sähe das Gelände sonst flach aus.
// Gerechnet wird in Häppchen (Zeitvorgabe je Bild). Neu: Gitter nach 2,5 km Weg (fein: 0,9 km) oder wenn feinere Höhen da sind, Schatten mit der Sonne.
import * as THREE from "../../vendor/three.module.js";

const BEZUG = 1500, LEER = -9000;      // Höhen liegen um 1500 m verschoben in der Textur (16-Bit-Gleitkomma: dann auf 1 m genau)

export const bergLichtUniforms = () => {
  const leer = new THREE.DataTexture(new Uint16Array([THREE.DataUtils.toHalfFloat(LEER), THREE.DataUtils.toHalfFloat(1)]), 1, 1, THREE.RGFormat, THREE.HalfFloatType); leer.needsUpdate = true;
  return { bergFein: { value: leer }, bergNah: { value: leer }, bergFern: { value: leer }, bergLageFein: { value: new THREE.Vector4(0, 0, 0, 0) }, bergLageNah: { value: new THREE.Vector4(0, 0, 0, 0) }, bergLageFern: { value: new THREE.Vector4(0, 0, 0, 0) } };
};

// bergLicht(p): x = freie Sonne (1) … Bergschatten (0), y = Himmelsanteil. Übergang über 26 m Höhe: Halbschatten der Sonnenscheibe
// (0,5° ≈ 9 m je km Abstand zum Grat) und Unterschied zwischen dem 78-m-Gitter und dem feinen Gelände. Im feinen Gitter genügen 11 m.
export const bergLichtGLSL = /* glsl */`
uniform sampler2D bergFein;
uniform sampler2D bergNah;
uniform sampler2D bergFern;
uniform vec4 bergLageFein;    // Nordwestecke x, z, 1 / Kantenlänge, 1 = gerechnet
uniform vec4 bergLageNah;
uniform vec4 bergLageFern;
vec2 bergLicht(vec3 p) {
  vec2 a = (p.xz - bergLageNah.xy) * bergLageNah.z, ra = abs(a - 0.5);
  float na = bergLageNah.w * (1.0 - smoothstep(0.45, 0.495, max(ra.x, ra.y)));
  vec2 f = vec2(1.0), n = vec2(1.0);
  if (na < 1.0 && bergLageFern.w > 0.0) {
    vec2 b = (p.xz - bergLageFern.xy) * bergLageFern.z, rb = abs(b - 0.5);
    f.x = 1.0 - (1.0 - smoothstep(0.45, 0.495, max(rb.x, rb.y))) * smoothstep(10.0, 90.0, texture2D(bergFern, b).r + ${BEZUG}.0 - p.y);
  }
  if (na > 0.0) { vec2 t = texture2D(bergNah, a).rg; n = vec2(1.0 - smoothstep(2.0, 28.0, t.r + ${BEZUG}.0 - p.y), t.g); }
  vec2 c = (p.xz - bergLageFein.xy) * bergLageFein.z, rc = abs(c - 0.5);
  float fa = bergLageFein.w * (1.0 - smoothstep(0.42, 0.49, max(rc.x, rc.y)));
  if (fa > 0.0) n.x = mix(n.x, 1.0 - smoothstep(1.0, 12.0, texture2D(bergFein, c).r + ${BEZUG}.0 - p.y), fa);
  return mix(f, n, na);
}`;

class Gitter {
  constructor(N, weite) {
    this.N = N; this.weite = weite; this.zelle = weite / N;
    this.h = new Float32Array(N * N); this.s = new Float32Array(N * N).fill(LEER); this.neu = new Float32Array(N * N); this.himmel = new Float32Array(N * N).fill(1);
    this.roh = new Uint16Array(2 * N * N);
    this.tex = new THREE.DataTexture(this.roh, N, N, THREE.RGFormat, THREE.HalfFloatType);
    this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter; this.tex.generateMipmaps = false;
    this.x0 = this.z0 = 0; this.da = false; this.mitte = null; this.sonne = new THREE.Vector3(); this.wann = 0;
  }
  probe(feld, x, z, sonst) {
    const N = this.N, a = (x - this.x0) / this.zelle - 0.5, b = (z - this.z0) / this.zelle - 0.5;
    if (!(a >= 0 && b >= 0 && a < N - 1 && b < N - 1)) return sonst;
    const i = a | 0, j = b | 0, u = a - i, v = b - j, k = j * N + i;
    return (feld[k] * (1 - u) + feld[k + 1] * u) * (1 - v) + (feld[k + N] * (1 - u) + feld[k + N + 1] * u) * v;
  }
}

export class Bergschatten {
  constructor(H, licht, { N = 512 } = {}) {
    this.H = H; this.licht = licht;
    this.fein = new Gitter(N, 12000); this.nah = new Gitter(N, 40000); this.fern = new Gitter(N, 160000);
    this.arbeit = null; this.zaehler = { laeufe: 0, ms: 0 };
  }

  // Schatten über das Gitter weiterreichen. r: Richtung zur Sonne (waagrecht), steigung = tan(Sonnenhöhe), rand(x, z): Schattenhöhe von außen
  *werfen(g, rx, rz, steigung, ziel, rand) {
    const { N, h, zelle } = g, l = Math.hypot(rx, rz) || 1; rx /= l; rz /= l;
    const quer = Math.abs(rx) > Math.abs(rz), haupt = quer ? rx : rz, neben = quer ? rz : rx, sg = haupt > 0 ? 1 : -1, versatz = neben / Math.abs(haupt);
    const sH = quer ? 1 : N, sN = quer ? N : 1, fall = zelle * Math.hypot(1, versatz) * steigung, M = new Float32Array(N);
    const aussen = (m, i) => (rand ? rand(g.x0 + ((quer ? m : i) + 0.5) * zelle, g.z0 + ((quer ? i : m) + 0.5) * zelle) : LEER);
    for (let n = 0, m = sg > 0 ? N - 1 : 0; n < N; n++, m -= sg) {
      const b = m * sH;
      if (n === 0) for (let i = 0; i < N; i++) ziel[b + i * sN] = aussen(m, i);
      else for (let i = 0; i < N; i++) {
        const q = i + versatz;
        if (q < 0 || q > N - 1) { ziel[b + i * sN] = aussen(m, i); continue; }
        const k = Math.min(N - 2, q | 0), u = q - k;
        ziel[b + i * sN] = M[k] * (1 - u) + M[k + 1] * u - fall;
      }
      for (let i = 0; i < N; i++) { const k = b + i * sN; M[i] = h[k] > ziel[k] ? h[k] : ziel[k]; }
      if ((n & 15) === 15) yield;
    }
  }
  *hoehen(g, pos) {
    const { N, zelle, h } = g, z0r = 8 * zelle, H = this.H;
    const x0 = Math.round(pos.x / z0r) * z0r - g.weite / 2, z0 = Math.round(pos.z / z0r) * z0r - g.weite / 2;
    const neu = new Float32Array(N * N);
    for (let j = 0; j < N; j++) {
      const z = z0 + (j + 0.5) * zelle;
      for (let i = 0; i < N; i++) { const v = H.hoehe(x0 + (i + 0.5) * zelle, z); neu[j * N + i] = v === v ? v : -500; }
      yield;
    }
    h.set(neu); g.neuX0 = x0; g.neuZ0 = z0; g.mitte = { x: pos.x, z: pos.z }; g.wann = performance.now(); g.menge = H.daten.size;
  }
  *himmelsanteil(g) {
    const { N, h, himmel } = g, S = g.puffer ||= new Float32Array(N * N), summe = new Float32Array(N * N);
    for (const [winkel, gewicht] of [[12, 0.45], [28, 0.55]]) for (let k = 0; k < 8; k++) {
      const w = (k + 0.5) * Math.PI / 4;
      yield* this.werfen(g, Math.cos(w), Math.sin(w), Math.tan(winkel * Math.PI / 180), S, null);
      for (let q = 0; q < N * N; q++) { const d = S[q] - h[q]; if (d > 0) summe[q] += gewicht / 8 * (d < 60 ? d / 60 : 1); if ((q & 65535) === 65535) yield; }
    }
    for (let q = 0; q < N * N; q++) himmel[q] = 1 - summe[q];
  }
  *schatten(g, sonne, rand) {
    const waag = Math.hypot(sonne.x, sonne.z);
    if (sonne.y < 0.005) g.neu.fill(9000);                       // Sonne unter dem Horizont: überall Schatten
    else if (waag < 0.02) g.neu.fill(LEER);
    else yield* this.werfen(g, sonne.x, sonne.z, sonne.y / waag, g.neu, rand);
    const { N, roh, neu, himmel } = g, F = THREE.DataUtils.toHalfFloat;
    for (let q = 0; q < N * N; q++) { roh[2 * q] = F(Math.max(LEER, Math.min(9000, neu[q] - BEZUG))); roh[2 * q + 1] = F(himmel[q]); if ((q & 16383) === 16383) yield; }
    [g.s, g.neu] = [g.neu, g.s]; g.sonne.copy(sonne); g.da = true; g.tex.needsUpdate = true;
  }
  *ganz(pos, sonne, fern, nah, fein) {
    const L = this.licht, F = this.fern, G = this.nah, E = this.fein, wechsel = (g) => { if (g.neuX0 !== undefined) { g.x0 = g.neuX0; g.z0 = g.neuZ0; } };
    if (fern) yield* this.hoehen(F, pos);
    wechsel(F); yield* this.schatten(F, sonne, null);
    L.bergFern.value = F.tex; L.bergLageFern.value.set(F.x0, F.z0, 1 / F.weite, 1);
    if (nah) { yield* this.hoehen(G, pos); yield* this.himmelsanteil(G); }
    wechsel(G); yield* this.schatten(G, sonne, (x, z) => F.probe(F.s, x, z, LEER));
    L.bergNah.value = G.tex; L.bergLageNah.value.set(G.x0, G.z0, 1 / G.weite, 1);
    if (fein) yield* this.hoehen(E, pos);
    wechsel(E); yield* this.schatten(E, sonne, (x, z) => G.probe(G.s, x, z, LEER));
    L.bergFein.value = E.tex; L.bergLageFein.value.set(E.x0, E.z0, 1 / E.weite, 1);
    this.zaehler.laeufe++;
  }

  // je Bild: höchstens ms Millisekunden rechnen
  aktualisiere(pos, sonne, ms = 1.5) {
    if (!this.arbeit) {
      const G = this.nah, F = this.fern, E = this.fein, weg = (g) => (g.mitte ? Math.hypot(g.mitte.x - pos.x, g.mitte.z - pos.z) : 1e9), t = performance.now();
      const nah = weg(G) > 2500 || (t - G.wann > 12000 && this.H.daten.size !== G.menge), fern = weg(F) > 15000, dreht = G.sonne.dot(sonne) < 0.9999994;   // 0,063° ≈ alle 15 s
      const fein = nah || weg(E) > 900 || (t - E.wann > 5000 && this.H.daten.size !== E.menge);
      if (!nah && !fern && !fein && !dreht) return;
      this.arbeit = this.ganz({ x: pos.x, z: pos.z }, sonne.clone(), fern, nah || !G.mitte, fein || !E.mitte);
    }
    const t0 = performance.now();
    do { if (this.arbeit.next().done) { this.arbeit = null; break; } } while (performance.now() - t0 < ms);
    this.zaehler.ms = performance.now() - t0;
  }
  get fertig() { return this.nah.da && !this.arbeit; }

  // freie Sonne an einem Weltpunkt (1 … 0), wie im Shader
  sonneBei(x, y, z) {
    const f = this.fein.da ? this.fein.probe(this.fein.s, x, z, NaN) : NaN, s = f === f ? f : this.nah.da ? this.nah.probe(this.nah.s, x, z, LEER) : LEER;
    const t = Math.min(1, Math.max(0, f === f ? (s - y - 1) / 11 : (s - y - 2) / 26));
    return 1 - t * t * (3 - 2 * t);
  }
}
