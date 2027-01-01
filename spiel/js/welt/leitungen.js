// leitungen.js – zeichnet Freileitungen, Seilbahnen und Zäune (Daten und Berührung: kern/leitungen.js). Masten je Kachel als ein Netz: Gittermasten für
// Hochspannung und Pendelbahnen (das Fachwerk malt der Shader), Rohrstützen für Lifte, Holz und Beton für kleine Leitungen. Seile sind Bänder von
// mindestens einem Bildpunkt, deren Deckkraft mit dem Abstand schwindet: Wie draußen sieht man sie erst spät, die Masten viel früher.
// Sessel und Gondeln laufen tagsüber mit. Zäune (Pfosten und Latten bzw. Draht) nur im Umkreis von 320 m.
import * as THREE from "../../vendor/three.module.js";
import { wolkenSchattenGLSL, dunstTonGLSL } from "./himmel.js";
import { bergLichtGLSL } from "./bergschatten.js";
import { ARTEN, massstab } from "../kern/leitungen.js";
const HOCH = 0, HOLZ = 1, SESSEL = 2, PENDEL = 3, MATERIAL = 4, SCHLEPP = 5, RUTSCHE = 6, MITTEL = 7, GONDEL = 8, GROSS = new Set([HOCH, SESSEL, PENDEL, GONDEL]);

const VERT = /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 farbe; attribute float boden; attribute vec2 fach;
uniform vec3 kamPos; uniform float weite;
${wolkenSchattenGLSL(true)}
${bergLichtGLSL}
varying float vWolke; varying float vHimmel; varying vec3 vOrt; varying vec3 vFarbe; varying vec3 vN; varying vec3 vSicht; varying vec2 vFach;
void main() {
  #ifdef USE_INSTANCING
    vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0); vN = normalize(mat3(instanceMatrix) * normal);
    #ifdef USE_INSTANCING_COLOR
      vFarbe = farbe * instanceColor;
    #else
      vFarbe = farbe;
    #endif
  #else
    vec4 w = modelMatrix * vec4(position, 1.0); vN = normal; vFarbe = farbe;
    float wuchs = 1.0 - smoothstep(weite * 0.82, weite, distance(w.xz, kamPos.xz)); w.y = boden + (w.y - boden) * wuchs - 3.0 * (1.0 - wuchs);
  #endif
  vFach = fach; vOrt = w.xyz; vec2 berg = bergLicht(w.xyz); vWolke = (1.0 - 0.88 * wolkenDeckung(w.xyz)) * (0.05 + 0.95 * berg.x); vHimmel = mix(0.5, 1.06, berg.y);
  vec4 mv = viewMatrix * w; vSicht = mv.xyz; gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;
const KOPF_F = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 sonneRichtung; uniform vec3 sonneFarbe; uniform vec3 himmelFarbe; uniform vec3 dunstFarbe; uniform float dunstWeiteNah; uniform float dunstSkala; uniform float dunstBoden; uniform float kameraHoehe; uniform float hell;
${dunstTonGLSL}
varying float vWolke; varying float vHimmel; varying vec3 vOrt; varying vec3 vSicht;
vec3 fertig(vec3 c) {
  float d = length(vSicht), x = (vOrt.y - kameraHoehe) / dunstSkala, k = abs(x) > 1e-3 ? (1.0 - exp(-x)) / x : 1.0;
  return mix(c * hell, dunstTon((vOrt - cameraPosition) / max(d, 0.01)), 1.0 - exp(-d / dunstWeiteNah * exp(-(kameraHoehe - dunstBoden) / dunstSkala) * k));
}`;
const FRAG = /* glsl */`
${KOPF_F}
varying vec3 vFarbe; varying vec3 vN; varying vec2 vFach;
void main() {
  #include <logdepthbuf_fragment>
  float deck = 1.0;
  #ifdef GITTER
    // Fachwerk: Eckstiele, Kreuz und Riegel je Fach; Kanten so weich, wie ein Bildpunkt breit ist (fern bleibt ein grauer Schleier)
    vec2 q = vec2(vFach.x, fract(vFach.y)), b = fwidth(vFach) * 0.75 + 1e-4; float s = 0.045;
    float stiel = 1.0 - smoothstep(0.075 - b.x, 0.075 + b.x, min(q.x, 1.0 - q.x)), e = b.x + b.y, kreuz = 1.0 - smoothstep(s - e, s + e, min(abs(q.x - q.y), abs(1.0 - q.x - q.y))), riegel = 1.0 - smoothstep(0.03 - b.y, 0.03 + b.y, min(q.y, 1.0 - q.y));
    deck = mix(max(stiel, max(kreuz, riegel)), 0.36, smoothstep(0.25, 0.8, max(b.x, b.y))); if (deck < 0.03) discard;
  #endif
  vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
  vec3 c = vFarbe * (himmelFarbe * (0.6 + 0.2 * n.y) * vHimmel + sonneFarbe * max(dot(n, sonneRichtung), 0.0) * vWolke);
  gl_FragColor = vec4(fertig(c), deck);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const SEIL_V = /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 a; attribute vec3 b; attribute vec2 seil; uniform vec2 punkt; uniform float weite;
${wolkenSchattenGLSL(true)}
${bergLichtGLSL}
varying float vWolke; varying float vHimmel; varying vec3 vOrt; varying vec3 vSicht; varying float vDeck;
void main() {                                                      // position.x: Anteil des Felds, position.y: Seite; seil: Durchhang (m), Dicke (m)
  float t = position.x; vec3 p = mix(a, b, t), r = b - a; p.y -= 4.0 * seil.x * t * (1.0 - t); r.y -= 4.0 * seil.x * (1.0 - 2.0 * t);
  vec4 w = modelMatrix * vec4(p, 1.0), mv = viewMatrix * w; vOrt = w.xyz; vSicht = mv.xyz; vec4 o = projectionMatrix * mv, v = projectionMatrix * viewMatrix * modelMatrix * vec4(p + normalize(r) * max(0.05, -mv.z * 0.01), 1.0);
  vec2 d = (v.xy / max(v.w, 0.01) - o.xy / max(o.w, 0.01)) / punkt; float l = length(d); d = l > 1e-5 ? d / l : vec2(1.0, 0.0);
  float echt = seil.y * projectionMatrix[1][1] / (max(o.w, 0.1) * punkt.y * 2.0), breit = max(1.3, echt); vDeck = min(1.0, 3.2 * echt / breit) * (1.0 - smoothstep(weite * 0.6, weite, length(mv.xyz)));
  o.xy += vec2(-d.y, d.x) * position.y * breit * punkt * o.w; gl_Position = o;
  vec2 berg = bergLicht(w.xyz); vWolke = (1.0 - 0.88 * wolkenDeckung(w.xyz)) * (0.05 + 0.95 * berg.x); vHimmel = mix(0.5, 1.06, berg.y);
  #include <logdepthbuf_vertex>
}`;
const SEIL_F = /* glsl */`
${KOPF_F}
varying float vDeck;
void main() {
  #include <logdepthbuf_fragment>
  if (vDeck < 0.02) discard; gl_FragColor = vec4(fertig(vec3(0.17) * (himmelFarbe * 0.5 * vHimmel + sonneFarbe * 0.3 * vWolke)), vDeck);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// ---- Bauteile: alles im Mast-System x quer, y hoch, z längs; der Puffer dreht es an seinen Platz
class Puffer {
  constructor() { this.p = []; this.n = []; this.f = []; this.b = []; this.g = []; }
  an(x, z, boden, dx, dz) { this.o = { x, z, boden, dx, dz }; return this; }                              // (dx, dz): Richtung der Leitung
  ecke(q, n, f, g) { const o = this.o; this.p.push(o.x - o.dz * q[0] + o.dx * q[2], o.boden + q[1], o.z + o.dx * q[0] + o.dz * q[2]); this.n.push(-o.dz * n[0] + o.dx * n[2], n[1], o.dx * n[0] + o.dz * n[2]); this.f.push(f[0], f[1], f[2]); this.b.push(o.boden); this.g.push(g[0], g[1]); }
  viereck(a, b, c, d, f, ga = [0.5, 0.5], gb = ga, gc = ga, gd = ga) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1; n[0] /= l; n[1] /= l; n[2] /= l;
    for (const [q, g] of [[a, ga], [b, gb], [c, gc], [a, ga], [c, gc], [d, gd]]) this.ecke(q, n, f, g);
  }
  /** Balken von p nach q, halbe Dicke r (am Ende r2) */
  balken(p, q, r, f, r2 = r) {
    const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], l = Math.hypot(...d) || 1, e = d.map((v) => v / l), h = Math.abs(e[1]) > 0.8 ? [1, 0, 0] : [0, 1, 0]; let s = [e[1] * h[2] - e[2] * h[1], e[2] * h[0] - e[0] * h[2], e[0] * h[1] - e[1] * h[0]]; const ls = Math.hypot(...s); s = s.map((v) => v / ls); const t = [e[1] * s[2] - e[2] * s[1], e[2] * s[0] - e[0] * s[2], e[0] * s[1] - e[1] * s[0]];
    const E = (o, rr, i) => { const w = (i + 0.5) * Math.PI / 2, c = Math.cos(w) * rr * 1.414, m = Math.sin(w) * rr * 1.414; return [o[0] + s[0] * c + t[0] * m, o[1] + s[1] * c + t[1] * m, o[2] + s[2] * c + t[2] * m]; };
    for (let i = 0; i < 4; i++) this.viereck(E(p, r, i), E(p, r, i + 1), E(q, r2, i + 1), E(q, r2, i), f);
  }
  /** Gitterschaft: vier Fachwerkwände von halber Breite w0 bei y0 auf w1 bei y1 */
  schaft(y0, w0, y1, w1, f, tief = 1) { const k = (y1 - y0) / (w0 + w1); for (const [ax, az, bx, bz] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) this.viereck([ax * w0, y0, az * w0 * tief], [bx * w0, y0, bz * w0 * tief], [bx * w1, y1, bz * w1 * tief], [ax * w1, y1, az * w1 * tief], f, [0, 0], [1, 0], [1, k], [0, k]); }
  /** Ausleger: zwei Fachwerkdreiecke von der Mitte (halbe Höhe h) zur Spitze */
  arm(y, x0, x1, h, w, f) { const k = Math.abs(x1 - x0) / (2 * h); for (const z of [-w, w]) this.viereck([x0, y, z], [x1, y, 0], [x1, y + 0.12, 0], [x0, y + 2 * h, z], f, [0, 0], [0, k], [1, k], [1, 0]); this.viereck([x0, y, -w], [x1, y, 0], [x1, y, 0], [x0, y, w], f, [0, 0], [0, k], [1, k], [1, 0]); }
  netz() { if (!this.p.length) return null; const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute("normal", new THREE.BufferAttribute(Int8Array.from(this.n, (v) => Math.round(v * 127)), 3, true)); g.setAttribute("farbe", new THREE.Float32BufferAttribute(this.f, 3)); g.setAttribute("boden", new THREE.Float32BufferAttribute(this.b, 1)); g.setAttribute("fach", new THREE.Float32BufferAttribute(this.g, 2)); g.computeBoundingSphere(); g.boundingSphere.radius += 40; return g; }
}
const STAHL = [0.33, 0.33, 0.315], VERZINKT = [0.46, 0.455, 0.43], HOLZF = [0.13, 0.085, 0.055], BETON = [0.4, 0.39, 0.36], ZAUNF = [0.27, 0.22, 0.17], DUNKEL = [0.08, 0.085, 0.09], ISO = [0.16, 0.1, 0.07];
/** Mast in die Puffer fest (volle Flächen) und gitter (Fachwerk) bauen */
function mast(m, fest, gitter) {
  const { art, h } = m, k = massstab(art, h), T = -2; fest.an(m.x, m.z, m.b, m.dx, m.dz); gitter.an(m.x, m.z, m.b, m.dx, m.dz);
  if (art === HOCH) {
    const w = Math.max(1.5, h * 0.1), t = 0.75 * k, o = h + 10.5 * k; gitter.schaft(T - w, w * 1.13, h * 0.55, (w + t) / 2 * 0.92, STAHL); gitter.schaft(h * 0.55, (w + t) / 2 * 0.92, h + 1.4, t, STAHL); gitter.schaft(h + 1.4, t, o, 0.18, STAHL);
    for (const [y, b] of [[h + 1.5 * k, 7.6 * k], [h + 7 * k, 5.6 * k]]) for (const s of [-1, 1]) {
      gitter.arm(y, s * t * 0.8, s * b, 0.7 * k, t * 0.8, STAHL); fest.balken([s * t * 0.8, y + 1.4 * k, 0], [s * b, y + 0.06, 0], 0.07, STAHL, 0.05); for (const z of [-t * 0.7, t * 0.7]) fest.balken([s * t * 0.8, y, z], [s * b, y, 0], 0.08, STAHL, 0.06);
    }
    for (const [x, y] of ARTEN[HOCH].seile.slice(0, 6)) fest.balken([x * k, h + y * k, 0], [x * k, h + (y + 1.5) * k, 0], 0.07, ISO);
  } else if (art === HOLZ) { fest.balken([0, T, 0], [0, h + 0.5, 0], 0.13, HOLZF, 0.09); fest.balken([-0.95, h - 0.05, 0], [0.95, h - 0.05, 0], 0.05, DUNKEL); }
  else if (art === MITTEL) { fest.balken([0, T, 0], [0, h + 1.1, 0], 0.2, BETON, 0.12); fest.balken([-1.25, h - 0.1, 0], [1.25, h - 0.1, 0], 0.06, STAHL); for (const [x, y] of ARTEN[MITTEL].seile) fest.balken([x, h + y - 0.25, 0], [x, h + y, 0], 0.05, ISO); }
  else if (art === PENDEL) { const w = m.ende ? 0 : Math.max(2.2, h * 0.09); if (w) { gitter.schaft(T - w * 1.2, w * 1.15, h + 0.6, 1.5, STAHL); fest.balken([-4.4, h + 0.7, 0], [4.4, h + 0.7, 0], 0.35, STAHL); } for (const s of [-3.6, 3.6]) fest.balken([s, h - 0.15, -3.2], [s, h - 0.15, 3.2], 0.16, DUNKEL); if (!w) { fest.balken([-4.6, h + 0.25, 0], [4.6, h + 0.25, 0], 0.4, BETON); for (const s of [-4.2, 4.2]) fest.balken([s, T - 3, 0], [s, h, 0], 0.55, BETON); } }
  else if (art === SESSEL || art === GONDEL) { const x = ARTEN[art].seile[1][0], r = h > 14 ? 0.55 : 0.4; fest.balken([0, T, 0], [0, h + 0.9, 0], r, VERZINKT, r * 0.8); fest.balken([-x - 0.6, h + 0.75, 0], [x + 0.6, h + 0.75, 0], 0.2, VERZINKT); for (const s of [-x, x]) { fest.balken([s, h - 0.2, -2.3], [s, h - 0.2, 2.3], 0.13, DUNKEL); fest.balken([s, h, 0], [s, h + 0.7, 0], 0.1, VERZINKT); fest.balken([s + 0.5, h - 0.2, -2.4], [s + 0.5, h - 0.2, 2.4], 0.05, VERZINKT); } }
  else if (art === SCHLEPP) { fest.balken([0, T, 0], [0, h + 0.3, 0], 0.17, VERZINKT, 0.13); fest.balken([-1.35, h + 0.2, 0], [1.35, h + 0.2, 0], 0.08, VERZINKT); for (const s of [-1.2, 1.2]) fest.balken([s, h, -0.7], [s, h, 0.7], 0.07, DUNKEL); }
  else { fest.balken([-1.2, T, 0], [-0.15, h + 0.3, 0], 0.13, HOLZF, 0.1); fest.balken([1.2, T, 0], [0.15, h + 0.3, 0], 0.13, HOLZF, 0.1); fest.balken([-0.8, h * 0.45, 0], [0.8, h * 0.45, 0], 0.07, HOLZF); }
}
/** Bauteile für bewegte Gehänge: Ursprung am Seil, z in Fahrtrichtung */
function gehaenge(art) {
  const P = new Puffer().an(0, 0, 0, 0, 1), F = [0.5, 0.5, 0.52], kasten = (x, y0, y1, z, f) => { for (const [ax, az, bx, bz] of [[-x, -z, x, -z], [x, -z, x, z], [x, z, -x, z], [-x, z, -x, -z]]) P.viereck([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], f); P.viereck([-x, y1, -z], [x, y1, -z], [x, y1, z], [-x, y1, z], f); P.viereck([-x, y0, z], [x, y0, z], [x, y0, -z], [-x, y0, -z], f); };
  if (art === "sessel") { P.balken([0, 0, 0], [0, -2.1, -0.15], 0.045, F); P.balken([-1.0, -2.1, -0.2], [1.0, -2.1, -0.2], 0.045, F); for (const s of [-1, 1]) P.balken([s, -2.1, -0.2], [s, -2.95, 0.1], 0.035, F); kasten(1.0, -3.02, -2.92, 0.26, DUNKEL); P.viereck([-1, -2.95, -0.24], [1, -2.95, -0.24], [1, -2.35, -0.34], [-1, -2.35, -0.34], DUNKEL); }
  else { const g = art === "pendel", x = g ? 1.4 : 0.95, z = g ? 2.6 : 1.1, o = g ? -3.4 : -1.7, u = o - (g ? 2.5 : 2.0), m = (o + u) / 2; P.balken([0, 0, 0], [0, o, 0], g ? 0.12 : 0.06, F); kasten(x, u, m - 0.15, z, [1, 1, 1]); kasten(x * 0.97, m - 0.15, o - 0.25, z * 0.97, [0.05, 0.07, 0.09]); kasten(x, o - 0.25, o, z, [1, 1, 1]); }
  return P.netz();
}

export class Leitungsbild {
  /** licht: gemeinsame Uniforms des Himmels, L: Leitungen (kern/leitungen.js) */
  constructor(szene, H, licht, L, { weite = 3600 } = {}) {
    Object.assign(this, { H, L, weite }); this.gruppe = new THREE.Group(); szene.add(this.gruppe); this.kacheln = new Map(); this.zaehler = { masten: 0 };
    const u = this.u = { ...licht, kamPos: { value: new THREE.Vector3() }, punkt: { value: new THREE.Vector2(1 / 1280, 1 / 720) } }, mat = (w, mehr) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...u, weite: w }, side: THREE.DoubleSide, ...mehr });
    this.wGross = { value: weite }; this.wKlein = { value: 1300 }; this.fest = mat(this.wGross); this.klein = mat(this.wKlein); this.gitter = mat(this.wGross, { defines: { GITTER: 1 }, transparent: true, depthWrite: false });
    const seil = (w) => new THREE.ShaderMaterial({ vertexShader: SEIL_V, fragmentShader: SEIL_F, uniforms: { ...u, weite: w }, side: THREE.DoubleSide, transparent: true, depthWrite: false }); this.seilGross = seil({ value: 2600 }); this.seilKlein = seil({ value: 900 });
    const N = 16, p = [], idx = []; for (let i = 0; i <= N; i++) { p.push(i / N, -1, 0, i / N, 1, 0); if (i < N) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3); } this.band = new THREE.Float32BufferAttribute(p, 3); this.bandIdx = new THREE.BufferAttribute(new Uint16Array(idx), 1);
    // bewegte Gehänge und Zäune: feste Vorräte
    const vorrat = (g, n) => { const m = new THREE.InstancedMesh(g, this.fest, n); m.count = 0; m.frustumCulled = false; this.gruppe.add(m); return m; }; this.sessel = vorrat(gehaenge("sessel"), 420); this.gondel = vorrat(gehaenge("gondel"), 160); this.kabine = vorrat(gehaenge("pendel"), 16); for (const m of [this.sessel, this.gondel, this.kabine]) m.setColorAt(0, new THREE.Color(1, 1, 1));
    const latte = new Puffer().an(0, 0, 0, 0, 1); latte.balken([0, 0, 0], [0, 0, 1], 0.5, [1, 1, 1]); this.zaun = vorrat(latte.netz(), 6000); this.zaun.setColorAt(0, new THREE.Color(1, 1, 1)); this.zaunOrt = null; this._m = new THREE.Matrix4(); this._f = new THREE.Color();
  }
  baue(k) {
    const fest = [new Puffer(), new Puffer()], gitter = [new Puffer(), new Puffer()], g = new THREE.Group(), netze = { gross: [], klein: [] }; g.position.set(k.x, 0, k.z);
    for (const m of k.masten) { const kl = GROSS.has(m.art) ? 0 : 1; mast({ ...m, x: m.x - k.x, z: m.z - k.z }, fest[kl], gitter[kl]); }
    const nimm = (geo, mat, wo) => { if (!geo) return; const n = new THREE.Mesh(geo, mat); g.add(n); netze[wo].push(n); return n; }; nimm(fest[0].netz(), this.fest, "gross"); nimm(fest[1].netz(), this.klein, "klein"); const gi = nimm(gitter[0].netz(), this.gitter, "gross"); if (gi) gi.renderOrder = 4;
    for (const kl of [0, 1]) {
      const a = [], b = [], s = []; for (const F of k.felder) { if ((GROSS.has(F.art) ? 0 : 1) !== kl) continue; for (const [q, y] of ARTEN[F.art].seile) { const x = F.qx * q * F.m, z = F.qz * q * F.m; a.push(F.ax - k.x + x, F.ay + y * F.m, F.az - k.z + z); b.push(F.bx - k.x + x, F.by + y * F.m, F.bz - k.z + z); s.push(F.sack, ARTEN[F.art].dick); } } if (!a.length) continue;
      const geo = new THREE.InstancedBufferGeometry(); geo.setAttribute("position", this.band); geo.setIndex(this.bandIdx); geo.instanceCount = a.length / 3; geo.setAttribute("a", new THREE.InstancedBufferAttribute(new Float32Array(a), 3)); geo.setAttribute("b", new THREE.InstancedBufferAttribute(new Float32Array(b), 3)); geo.setAttribute("seil", new THREE.InstancedBufferAttribute(new Float32Array(s), 2));
      const box = new THREE.Box3().setFromArray(a); box.union(new THREE.Box3().setFromArray(b)); geo.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); geo.boundingSphere.radius += 60; const n = nimm(geo, kl ? this.seilKlein : this.seilGross, kl ? "klein" : "gross"); n.renderOrder = 5;
    }
    this.gruppe.add(g); return { k, g, netze };
  }
  weg(q) { this.gruppe.remove(q.g); for (const n of [...q.netze.gross, ...q.netze.klein]) { for (const a of Object.values(n.geometry.attributes)) if (a === this.band) n.geometry.deleteAttribute("position"); n.geometry.dispose(); } this.kacheln.delete(q.k.s); }
  /** kam: Kameraort, t: Zeit (s), stunde: Uhrzeit, bild: { b, h } in Bildpunkten */
  aktualisiere(kam, t, stunde, bild) {
    this.u.kamPos.value.copy(kam); this.u.punkt.value.set(1 / bild.b, 1 / bild.h); const G = this.L.g; let gebaut = false; this.zaehler.masten = 0;
    for (const k of this.L.kacheln.values()) {
      if (!k.fertig || !k.felder.length && !k.masten.length) continue; const d = Math.hypot(Math.max(k.x - kam.x, 0, kam.x - k.x - G), Math.max(k.z - kam.z, 0, kam.z - k.z - G)); let q = this.kacheln.get(k.s); if (q && q.k !== k) { this.weg(q); q = null; }
      if (!q) { if (d > this.weite || gebaut) continue; gebaut = true; this.kacheln.set(k.s, q = this.baue(k)); }                      // höchstens eine Kachel je Bild
      for (const n of q.netze.gross) n.visible = d < this.weite; for (const n of q.netze.klein) n.visible = d < 1300; if (d < this.weite) this.zaehler.masten += k.masten.length;
    }
    for (const q of [...this.kacheln.values()]) if (this.L.kacheln.get(q.k.s) !== q.k) this.weg(q);
    this.fahre(kam, t, stunde > 8.8 && stunde < 17.2); if (!this.zaunOrt || Math.hypot(kam.x - this.zaunOrt.x, kam.z - this.zaunOrt.z) > 60 || t > this.zaunZeit + 4) this.zaeune(kam, t);
  }
  /** Sessel, Gondeln und Kabinen an ihren Platz setzen */
  fahre(kam, t, an) {
    if (an) this.fahrt = (this.fahrt || 0) + Math.min(0.5, Math.max(0, t - (this.tAlt ?? t))); this.tAlt = t; const T = this.fahrt || 0, zahl = { sessel: 0, gondel: 0, kabine: 0 }, M = this._m, e = M.elements;
    const setze = (n, F, s, seite, hin, farbe) => {                               // s: Meter im Feld, seite: seitlicher Abstand, hin: Fahrtrichtung ±1
      const N = this[n]; if (zahl[n] >= N.instanceMatrix.count) return; const u = s / F.l, x = F.ax + (F.bx - F.ax) * u + F.qx * seite, z = F.az + (F.bz - F.az) * u + F.qz * seite, y = F.ay + (F.by - F.ay) * u - 4 * F.sack * u * (1 - u), dx = (F.bx - F.ax) / F.l * hin, dz = (F.bz - F.az) / F.l * hin; M.identity(); e[0] = dz; e[2] = -dx; e[8] = dx; e[10] = dz; e[12] = x; e[13] = y - 0.05; e[14] = z; N.setMatrixAt(zahl[n], M); N.setColorAt(zahl[n]++, this._f.setHex(farbe));
    };
    for (const k of this.L.kacheln.values()) for (const S of k.straenge) {
      const art = S.art; if (art !== SESSEL && art !== GONDEL && art !== PENDEL) continue; const mitte = S.felder[S.felder.length >> 1]; S.lang ??= S.felder.reduce((s, F) => s + F.l, 0); if (Math.hypot(mitte.ax - kam.x, mitte.az - kam.z) > S.lang / 2 + 1500) continue; const x = ARTEN[art].seile.at(-1)[0], grenze = art === SESSEL ? 900 : 1800; S.farbe ??= [0xb02a22, 0xd9d9d6, 0x2a5a9a, 0xe0a020, 0x3a7a4a][Math.abs(Math.round(S.P[0].x * 7 + S.P[0].z * 3)) % 5];
      if (art === PENDEL) { const p = 0.5 - 0.5 * Math.cos(T * 9 / S.lang * Math.PI); for (const [q, hin] of [[p, 1], [1 - p, -1]]) { let s = q * S.lang; for (const F of S.felder) { if (s <= F.l) { setze("kabine", F, s, hin * 3.6, 1, S.farbe); break; } s -= F.l; } } continue; }
      const ab = art === SESSEL ? 20 : 85, v = art === SESSEL ? 2.6 : 5.5, n = Math.max(1, Math.round(S.lang / ab)); for (const hin of [1, -1]) for (let i = 0; i < n; i++) { let s = ((i + T * v / (S.lang / n)) % n) / n * S.lang; if (hin < 0) s = S.lang - s; for (const F of S.felder) { if (s <= F.l) { const u = s / F.l; if (Math.hypot(F.ax + (F.bx - F.ax) * u - kam.x, F.az + (F.bz - F.az) * u - kam.z) < grenze) setze(art === SESSEL ? "sessel" : "gondel", F, s, hin * x, hin, art === SESSEL ? 0xffffff : S.farbe); break; } s -= F.l; } }
    }
    for (const n of ["sessel", "gondel", "kabine"]) { const N = this[n]; N.count = zahl[n]; N.visible = N.count > 0; if (N.count) { N.instanceMatrix.needsUpdate = true; N.instanceColor.needsUpdate = true; } }
  }
  zaeune(kam, t) {
    this.zaunOrt = { x: kam.x, z: kam.z }; this.zaunZeit = t; const N = this.zaun, M = this._m, e = M.elements, H = this.H, R = 320; let n = 0;
    const stab = (ax, ay, az, bx, by, bz, d, farbe) => { if (n >= N.instanceMatrix.count) return; const x = bx - ax, y = by - ay, z = bz - az, l = Math.hypot(x, y, z) || 1, w = Math.hypot(x, z), sx = w > 1e-4 ? z / w : 1, sz = w > 1e-4 ? -x / w : 0; M.identity(); e[0] = sx * d; e[1] = 0; e[2] = sz * d; const ux = (y * sz) / l, uy = (z * sx - x * sz) / l, uz = (-y * sx) / l; e[4] = ux * d; e[5] = uy * d; e[6] = uz * d; e[8] = x; e[9] = y; e[10] = z; e[12] = ax; e[13] = ay; e[14] = az; N.setMatrixAt(n, M); N.setColorAt(n++, this._f.setRGB(...farbe)); };
    for (const k of this.L.kacheln.values()) for (const { holz, P } of k.zaeune) for (let i = 1; i < P.length; i++) {
      const a = P[i - 1], b = P[i], l = Math.hypot(b.x - a.x, b.z - a.z), u = Math.min(1, Math.max(0, ((kam.x - a.x) * (b.x - a.x) + (kam.z - a.z) * (b.z - a.z)) / (l * l || 1))); if (Math.hypot(a.x + (b.x - a.x) * u - kam.x, a.z + (b.z - a.z) * u - kam.z) > R) continue; const m = Math.max(1, Math.round(l / 2.6)); let vor = null;
      for (let j = 0; j <= m; j++) { const x = a.x + (b.x - a.x) * j / m, z = a.z + (b.z - a.z) * j / m; if (Math.hypot(x - kam.x, z - kam.z) > R) { vor = null; continue; } const y = H.hoehe(x, z); if (!(y > -400)) { vor = null; continue; } stab(x, y - 0.3, z, x + 0.001, y + 1.1, z, holz ? 0.1 : 0.07, ZAUNF); if (vor) for (const h of holz ? [0.5, 0.95] : [0.35, 0.65, 0.95]) stab(vor.x, vor.y + h, vor.z, x, y + h, z, holz ? 0.07 : 0.012, holz ? ZAUNF : STAHL); vor = { x, y, z }; }
    }
    N.count = n; N.visible = n > 0; if (n) { N.instanceMatrix.needsUpdate = true; N.instanceColor.needsUpdate = true; }
  }
  leere() { for (const q of [...this.kacheln.values()]) this.weg(q); this.zaunOrt = null; }
}
