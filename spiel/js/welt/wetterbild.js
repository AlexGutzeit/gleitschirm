// wetterbild.js – alles, was ein Schauer ins Bild bringt: Form der Schauerwolke (Turm und Amboss), Regenschleier darunter, Regen und Dunst am
// Piloten, Nebel in Wolken, Blitze. Wo und wann sie stehen, rechnet kern/luft/schauer.js; die Bauschen selbst zeichnet wolken.js mit.
//
// Regenschleier: Lichtweg durch eine Regensäule mit glockenförmigem Querschnitt, verteilt auf vier Scheiben quer zum Blick (so verschwindet er
//   weich hinter Graten). Mittlere Lichtabnahme bei kräftigem Schauer ≈ 1,2 je km (Sicht 2–3 km) [A]. Steht die Sonne im Rücken und bescheint
//   sie den Regen, erscheint der Regenbogen: 42° um den Gegenpunkt der Sonne, innen heller, außen der dunklere Streifen, Nebenbogen bei 51°.
// Wer im Regen fliegt, sieht keine Scheiben mehr, sondern fallende Tropfen und trübe Luft (Tropfen ≈ 2 mm fallen mit 7–8 m/s).
// In der Wolke reicht die Sicht einige zehn Meter: drei halbdurchsichtige Ebenen in 16, 45 und 140 m. Der eigene Schirm bleibt gerade noch sichtbar.
import * as THREE from "../../vendor/three.module.js";
import { dunstTonGLSL, wolkenSchattenGLSL } from "./himmel.js";
import { rauschGLSL } from "./rauschen.js";
import { Fernregen, fernregenVertGLSL, fernregenFragGLSL } from "./fernregen.js";
import { zufall, glatt, klemme } from "../kern/mathe.js";

const SCHEIBEN = 4, ZELLEN = 16, TROPFEN = 900, FALL = 7.5;
const BLITZTAKT = 40;      // s: im Mittel ein Blitz je hoher Zelle
/** fester Zufall 0 … 1 aus Zelle, Zeitfenster und Zweck */
const wuerfel = (a, b, c) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export const SCHAUER_AB = 1500;            // m Wolkenhöhe, ab der eine Wolke als Schauerwolke gilt (dunkle Unterseite, wolken.js)

/** Fester Wurf 0…1 zu Saat und Nummer. Bauschen würfeln nie der Reihe nach: Käme einer dazu, bekämen alle folgenden andere Werte und die ganze Wolke spränge um */
export const wurf = (saat, nr) => { let h = Math.imul(saat ^ Math.imul(nr + 1, 0x9E3779B1), 0x85EBCA6B); h ^= h >>> 13; h = Math.imul(h, 0xC2B2AE35); h ^= h >>> 16; return (h >>> 0) / 4294967296; };

/** Bauschen einer Schauerzelle setzen: lege(x, y, z, Größe, Hc, Deckkraft, Saum, Wolke x, y, z, R). fein: 0,1…1 (Dichte der Bauschen), anteil: Deckkraft dieser Fassung beim Überblenden.
 *  Alles hängt stetig an Höhe und Breite der Zelle: Jeder Bausch hat seinen festen Platz, neue wachsen am Rand oder oben hinein */
export function turmFlocken(Z, basis, zug, kam, fein, anteil, lege) {
  const saat = (Z.id * 7919 + Math.round(fein * 100) * 104729 + 5) | 0, R = Z.R * 1.55, Hc = Math.max(250, Z.hub), ym = basis + Hc * 0.35, deck = Z.dichte, aus = Z.aus, U = Math.hypot(zug.x, zug.z), wx = U > 0.3 ? zug.x / U : 0, wz = U > 0.3 ? zug.z / U : 0;
  // Was hinter der dichten Unterseite liegt, sieht man von unten nicht: gar nicht erst zeichnen (spart unter der Wolke fast alle Bauschen)
  const unten = kam.y < basis - 5 && deck > 0.9 && aus < 0.05, Rs = R * 0.72;
  const verdeckt = (x, y, zz) => { if (!unten) return false; const k = (basis - kam.y) / (y - kam.y); return Math.hypot(kam.x + (x - kam.x) * k - Z.x, kam.z + (zz - kam.z) * k - Z.z) < Rs; };
  const ferne = Math.hypot(kam.x - Z.x, kam.z - Z.z), draussen = ferne > R * 1.3 && deck > 0.75 && aus < 0.2;
  const weich = (1 - 0.8 * aus) * glatt(0.2, 0.9, deck * anteil);      // zerfallend oder im Übergang: ausgefranst
  const setze = (nr, x, h, zz, gr, d, saum, mx, my, mz, mr) => { d *= anteil; if (saum > 0) saum *= weich; if (d > 0.02 && !verdeckt(x, basis + h, zz)) lege(x, basis + h, zz, gr, Hc, d + 2 * ((nr * 7) & 15), saum, mx, my, mz, mr); };
  // Unterseite: große dunkle Fläche mit zerrissenem Umriss
  for (let i = 0; i < (fein < 0.2 ? 3 : 6); i++) { const a = i * (fein < 0.2 ? 3.1416 : 1.2566) + 6.283 * wurf(saat, i), r = i ? R * 0.62 : 0, gr = R * (i ? 0.95 + 0.25 * wurf(saat, 10 + i) : 1.5), d = deck * (1 - aus) * 0.97 * anteil; if (d > 0.02) lege(Z.x + Math.cos(a) * r, basis + 2 + i, Z.z + Math.sin(a) * r, gr, Hc, d, -1, Z.x, ym, Z.z, R); }
  // Turm: Ringe von Quellen übereinander in festen Höhen, unregelmäßig breit, oben schmäler; je weiter weg, desto weniger und größere
  const gr0 = R * 0.34 / Math.sqrt(fein), schritt = gr0 * 0.62, b0 = 6.283 * wurf(saat, 20), b1 = 6.283 * wurf(saat, 21), b2 = 6.283 * wurf(saat, 22), oben = Hc - gr0 * 0.6;
  for (let k = 0; k < 60; k++) {
    const h = gr0 * 0.35 + k * schritt, neu = k ? klemme((oben - h) / schritt, 0, 1) : 1; if (neu <= 0) break;                                  // der oberste Ring wächst mit dem Turm hinein
    const f = klemme(h / oben, 0, 1), welle = 1 + 0.16 * Math.sin(f * 9 + b0) + 0.1 * Math.sin(f * 21 + b1), rad = R * (1 - 0.42 * f ** 1.6 * (1 - 0.35 * Z.amboss)) * welle;
    const d = deck * (1 - aus * (1 - glatt(0.45, 0.85, f))) * Math.min(1, neu * 4); if (d < 0.03) continue; const nr = 100 + k * 400;
    setze(k, Z.x, h, Z.z, rad * 0.8 * (0.4 + 0.6 * neu), d, 0.1, Z.x, ym, Z.z, R);                                                                                  // Kern
    const n = Math.max(5, 2 * Math.PI * rad / (gr0 * 0.95)), versatz = k * 2.39996;                                                             // n ist krumm: Der letzte Bausch des Rings blendet auf
    for (let i = 0; i < n; i++) {
      const w = nr + i * 8, g = Math.min(1, n - i), da = d * Math.min(1, g * 4), a = versatz + i * 6.283 / n + (wurf(saat, w) - 0.5) * 0.35, gr = gr0 * (0.6 + 1.05 * wurf(saat, w + 1) ** 1.6) * (0.3 + 0.7 * g * neu), r = rad * (0.9 + 0.22 * wurf(saat, w + 2) + 0.12 * Math.sin(3 * a + b2 + f * 7)) * (0.4 + 0.6 * neu) - gr * 0.55, hh = Math.min(h + (wurf(saat, w + 3) - 0.5) * gr * 0.8, Hc + gr * 0.4), ca = Math.cos(a), sa = Math.sin(a), x = Z.x + ca * r, zz = Z.z + sa * r;
      if (draussen && ca * (kam.x - x) + sa * (kam.z - zz) < -0.35 * ferne) continue;                                                            // Rückseite
      setze(k * 5 + i, x, Math.max(gr * 0.3, hh), zz, gr, da * 0.97, 0.45 + 0.35 * f, Z.x, ym, Z.z, R);
      if (fein > 0.55) { const s = gr * (0.36 + 0.2 * wurf(saat, w + 4)), b = a + (wurf(saat, w + 5) - 0.5) * 1.3; setze(k * 5 + i + 3, x + Math.cos(b) * gr * 0.72, Math.max(s * 0.4, hh + gr * (wurf(saat, w + 6) - 0.35) * 0.9), zz + Math.sin(b) * gr * 0.72, s, da * 0.92, 0.85 + 0.15 * f, Z.x, ym, Z.z, R); }
    }
  }
  // Amboss: Eiswolke, die unter der Sperrschicht auseinanderläuft und mit dem Höhenwind vorauszieht – weich, faserig, ohne Quellen
  if (Z.amboss > 0.04) {
    const A = Z.amboss, Ra = R * (0.75 + 1.75 * A), ax = Z.x + wx * R * 1.1 * A, az = Z.z + wz * R * 1.1 * A, n = (50 + 110 * A) * Math.max(0.12, fein), dA = Math.min(1, deck * 1.15) * (0.55 + 0.35 * A) * (1 - 0.35 * aus) * glatt(0.04, 0.12, A), dick = Math.min(0.16 * Hc, 750);
    for (let i = 0; i < n; i++) { const w = 40000 + i * 4, a = i * 2.39996 + b0, r = Ra * Math.sqrt((i + 0.5) / n) * (0.9 + 0.2 * wurf(saat, w)), q = r / Ra, gr = (R * 0.42 + Ra * 0.16) * (1.15 - 0.45 * q) * (0.85 + 0.3 * wurf(saat, w + 1));
      setze(i, ax + Math.cos(a) * r, Hc - dick * (0.5 + 0.35 * wurf(saat, w + 2)) - 0.05 * Hc * (1 - q), az + Math.sin(a) * r, gr, dA * Math.min(1, n - i) * (1 - 0.6 * q ** 3), -0.25, ax, basis + Hc * 0.85, az, Ra); }
  }
}

const REGEN_VERT = /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 iOrt;       // Mitte x, z, Radius, Scheibe (Abstand von der Mitte in Radien, + = zur Kamera)
attribute vec4 iMass;      // unten, oben, Lichtweg dieser Scheibe, Zufallswert
attribute vec2 iSchraeg;   // Versatz am Boden gegenüber der Basis (m)
varying vec3 vWelt; varying vec3 vSpalte; varying vec4 vMass; varying vec4 vRegen;
${fernregenVertGLSL}
void main() {
  vRegen = regenBis(vec3(iOrt.x, 0.0, iOrt.y));
  vec2 zu = normalize(cameraPosition.xz - iOrt.xy), quer = vec2(-zu.y, zu.x);
  float u = position.x * 2.1, y = mix(iMass.x, iMass.y, position.y);
  vec2 m = iOrt.xy + zu * iOrt.w * iOrt.z + quer * u * iOrt.z + iSchraeg * (0.5 - position.y);
  vWelt = vec3(m.x, y, m.y); vSpalte = vec3(u, iOrt.w, iOrt.z); vMass = iMass;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWelt, 1.0);
  #include <logdepthbuf_vertex>
}`;
const REGEN_FRAG = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 sonneFarbe; uniform vec3 himmelFarbe; uniform vec3 dunstFarbe; uniform float dunstWeite; uniform float zeit; uniform vec4 blitz;
varying vec3 vWelt; varying vec3 vSpalte; varying vec4 vMass; varying vec4 vRegen;
${fernregenFragGLSL}
${dunstTonGLSL.replace("uniform float sonneFrei;", "uniform float sonneFrei; uniform vec3 sonneRichtung;")}
${rauschGLSL}
${wolkenSchattenGLSL()}
vec3 bogen(float g, float a, float b) {                    // a = violetter, b = roter Rand (Grad)
  float x = (g - a) / (b - a);
  return vec3(smoothstep(0.38, 0.8, x) * (1.0 - smoothstep(0.95, 1.3, x)), smoothstep(0.12, 0.5, x) * (1.0 - smoothstep(0.62, 0.95, x)), smoothstep(-0.3, 0.1, x) * (1.0 - smoothstep(0.25, 0.6, x)));
}
void main() {
  #include <logdepthbuf_fragment>
  float u = vSpalte.x, m = u * vSpalte.z + vMass.w * 700.0, hoch = vMass.y - vWelt.y;
  // Fallstreifen: senkrecht gestreckt, langsam nach unten laufend; unten zerrissen, solange der Regen den Boden noch nicht erreicht
  float n1 = rausch(vec2(m / 210.0, (vWelt.y + zeit * 7.5) / 2400.0 + vSpalte.y * 3.0)), n2 = rausch(vec2(m / 64.0 + 9.0, (vWelt.y + zeit * 7.5) / 1300.0 + vSpalte.y * 5.0)), n3 = rausch(vec2(m / 22.0 + 31.0, (vWelt.y + zeit * 7.5) / 700.0));
  float glocke = exp(-u * u * 1.15) * (1.0 - smoothstep(1.55, 2.1, abs(u) + (n1 - 0.5) * 0.5));
  float unten = smoothstep(0.0, 260.0 + 340.0 * n2, vWelt.y - vMass.x);
  float tau = vMass.z * glocke * (0.25 + 1.5 * n1 * (0.55 + 0.6 * n2) + 0.22 * (n3 - 0.5)) * unten * smoothstep(-90.0, 130.0, hoch);
  float a = 1.0 - exp(-max(0.0, tau)); if (a < 0.004) discard;
  vec3 sicht = normalize(vWelt - cameraPosition);
  float hellS = 1.0 - wolkenDeckung(vWelt), mu = max(dot(sicht, sonneRichtung), 0.0);
  vec3 c = himmelFarbe * 0.46 + dunstFarbe * 0.10 + sonneFarbe * hellS * (0.20 + 0.55 * pow(mu, 10.0));
  float g = degrees(acos(clamp(dot(sicht, -sonneRichtung), -1.0, 1.0)));
  c += sonneFarbe * hellS * (bogen(g, 40.4, 42.4) * 0.34 + 0.07 * (1.0 - smoothstep(39.0, 41.5, g)) + bogen(g, 54.0, 50.4) * 0.10);
  c += vec3(0.75, 0.82, 1.0) * blitz.w * 0.5 * exp(-dot(vWelt - blitz.xyz, vWelt - blitz.xyz) / 9.0e6);
  c = hinterRegen(mix(c, dunstTon(sicht), 1.0 - exp(-length(vWelt - cameraPosition) / (dunstWeite * 1.6))), vRegen);
  gl_FragColor = vec4(c, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Tropfen als kurze Striche in einem Kasten um die Kamera, der mitläuft
const TROPFEN_VERT = /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 iSaat;
uniform vec3 weg; uniform vec3 strich; uniform vec2 punkt; uniform float dichte;
varying float vA;
void main() {
  const vec3 L = vec3(17.0, 13.0, 17.0);
  vec3 p = cameraPosition + mod(iSaat * L + weg, L) - 0.5 * L;
  vec4 a = projectionMatrix * viewMatrix * vec4(p, 1.0), b = projectionMatrix * viewMatrix * vec4(p + strich, 1.0);
  float d = length(p - cameraPosition);
  vA = dichte * smoothstep(0.5, 1.4, d) * (1.0 - smoothstep(5.5, 8.3, d));
  vec2 r = b.xy / max(b.w, 0.05) - a.xy / max(a.w, 0.05); r = length(r) > 1e-5 ? normalize(r / punkt) : vec2(0.0, 1.0);
  vec4 q = position.y > 0.5 ? b : a;
  q.xy += vec2(-r.y, r.x) * punkt * position.x * q.w;
  gl_Position = a.w < 0.2 || b.w < 0.2 ? vec4(2.0, 2.0, 2.0, 1.0) : q;
  #include <logdepthbuf_vertex>
}`;
const TROPFEN_FRAG = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 himmelFarbe; uniform vec3 dunstFarbe; uniform float weiss; varying float vA;
void main() {
  #include <logdepthbuf_fragment>
  gl_FragColor = vec4((himmelFarbe * 0.9 + dunstFarbe * 0.95) * (1.0 + 0.5 * weiss), vA);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const NEBEL_VERT = /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec2 iEbene;     // Entfernung (m), Deckkraft bei dichtem Nebel
uniform vec2 weite; uniform float nebel;
varying float vA; varying vec3 vR;
void main() {
  vec3 v = vec3(position.xy * weite * iEbene.x * 1.05, -iEbene.x);
  vR = (vec4(v, 0.0) * viewMatrix).xyz; vA = iEbene.y * nebel;
  gl_Position = projectionMatrix * vec4(v, 1.0);
  #include <logdepthbuf_vertex>
}`;
const NEBEL_FRAG = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 sonneFarbe; uniform vec3 himmelFarbe; uniform vec3 sonneRichtung; uniform float licht; uniform vec4 blitz;
varying float vA; varying vec3 vR;
void main() {
  #include <logdepthbuf_fragment>
  vec3 r = normalize(vR); float mu = max(dot(r, sonneRichtung), 0.0);
  float w = dot(sonneFarbe, vec3(0.33)) * (0.44 + 0.10 * r.y + 0.16 * mu * mu * licht) + dot(himmelFarbe, vec3(0.33)) * (0.62 + 0.12 * r.y);
  gl_FragColor = vec4(w * licht * vec3(0.985, 1.0, 1.02) + vec3(0.7, 0.75, 0.9) * blitz.w * 0.35, vA);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 170.0;
}`;

const instanz = (geo, name, feld, n, dyn = true) => { const a = new THREE.InstancedBufferAttribute(feld, n); if (dyn) a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); return a; };

export class Wetterbild {
  /** himmel: Himmel (Licht und Dunst), wolken: Wolken (Nebel in Quellwolken), H: Höhen */
  constructor(szene, himmel, wolken, H) {
    this.himmel = himmel; this.wolken = wolken; this.H = H; this.gruppe = new THREE.Group(); szene.add(this.gruppe);
    const L = himmel.licht, blitz = this.blitz = wolken.uniforms.blitz, gemeinsam = { sonneFarbe: L.sonneFarbe, himmelFarbe: L.himmelFarbe, dunstFarbe: L.dunstFarbe, sonneRichtung: L.sonneRichtung, blitz };
    const netz = (geo, vertexShader, fragmentShader, uniforms, renderOrder) => { const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide })); m.frustumCulled = false; m.renderOrder = renderOrder; m.visible = false; this.gruppe.add(m); return m; };
    // Regenschleier: Rechteck −1…1 × 0…1
    const g = new THREE.InstancedBufferGeometry(), N = ZELLEN * SCHEIBEN; g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute("position", new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    this.ort = instanz(g, "iOrt", new Float32Array(N * 4), 4); this.mass = instanz(g, "iMass", new Float32Array(N * 4), 4); this.schraeg = instanz(g, "iSchraeg", new Float32Array(N * 2), 2); g.instanceCount = 0;
    this.schleier = netz(g, REGEN_VERT, REGEN_FRAG, { ...gemeinsam, dunstWeite: L.dunstWeite, regenBild: L.regenBild, regenAn: L.regenAn, regenTon: L.regenTon, sonneFrei: L.sonneFrei, rauschTex: L.rauschTex, wolkenKarte: L.wolkenKarte, wolkenLage: L.wolkenLage, zeit: { value: 0 } }, 6);
    // Tropfen
    const t = new THREE.InstancedBufferGeometry(), z = zufall(99); t.setIndex([0, 1, 2, 0, 2, 3]); t.setAttribute("position", g.attributes.position);
    instanz(t, "iSaat", Float32Array.from({ length: TROPFEN * 3 }, z), 3, false); t.instanceCount = 0;
    this.tropfen = netz(t, TROPFEN_VERT, TROPFEN_FRAG, { himmelFarbe: L.himmelFarbe, dunstFarbe: L.dunstFarbe, weg: { value: new THREE.Vector3() }, strich: { value: new THREE.Vector3(0, -0.1, 0) }, punkt: { value: new THREE.Vector2() }, dichte: { value: 0.3 }, weiss: { value: 0 } }, 8);
    // Nebel
    const e = new THREE.InstancedBufferGeometry(), p = new THREE.PlaneGeometry(2, 2); e.index = p.index; e.setAttribute("position", p.attributes.position);
    instanz(e, "iEbene", new Float32Array([140, 1, 45, 0.55, 16, 0.2]), 2, false); e.instanceCount = 3;
    this.dunst = netz(e, NEBEL_VERT, NEBEL_FRAG, { ...gemeinsam, weite: { value: new THREE.Vector2(1, 1) }, nebel: { value: 0 }, licht: { value: 1 } }, 7);
    this.kam = new THREE.Vector3(); this.fern = new Fernregen(himmel); this.leeren();
  }

  leeren() {
    this.regen = this.nebel = this.duester = this.schnee = this.prasseln = 0; this.licht = 1; this.ueber = 3; this.weg = { x: 0, z: 0 }; this.oben = null; this.himmelT = 0; this.bedeckt = false; this.neu = true; this.blitz.value.w = 0; this.blitzT = -1; this.blitzNr = new Map(); this.donner = null; this.fern.leeren();
    for (const m of [this.schleier, this.tropfen, this.dunst]) m.visible = false; this.wolken.mesh.visible = true; this.himmel.bedecke(1); this.himmel.trueb(0, 0);
  }

  /** je Bild. atmo, t: Luft und Flugzeit; kam: Kamera; wind: Wind am Piloten; breite: Bildpunkte { b, h } */
  aktualisiere(dt, atmo, t, kam, wind, groesse) {
    const Z = atmo.zellen(t), k = kam.position, basis = this.wolken.basis > 0 ? this.wolken.basis : 2500, L = this.himmel.licht;
    const nah = 1 - Math.exp(-dt / 0.8), W = atmo.schauer ? atmo.wetterBei(k, t) : null;
    this.regen += ((W ? W.regen : 0) - this.regen) * (this.neu ? 1 : nah);
    // unter und neben einer Schauerwolke fehlt auch viel Himmelslicht
    let dunkel = 0; for (const c of Z) dunkel = Math.max(dunkel, c.dichte * (1 - 0.8 * c.aus) * glatt(600, 3000, c.hub) * (1 - glatt(1.0 * c.R, 4.5 * c.R, Math.hypot(k.x - c.x, k.z - c.z)))); if (k.y > basis) dunkel *= 1 - glatt(basis, basis + 2500, k.y);
    this.duester += (dunkel - this.duester) * (this.neu ? 1 : nah);
    // Schichtwolken, dazu Schnee statt Regen, wo es kalt genug ist (Übergang um 1 °C)
    const jetzt = performance.now(); if (this.neu || jetzt - this.himmelT > 1500) { this.himmelT = jetzt; this.oben = atmo.himmelBei?.(k, t) ?? null; }
    const B = this.oben, licht = B ? B.licht : 1; this.licht += (licht - this.licht) * (this.neu ? 1 : 1 - Math.exp(-dt / 6)); if (Math.abs(this.licht - licht) < 0.002) this.licht = licht;
    if (B?.zug) { this.weg.x += B.zug.x * dt / 1000; this.weg.z += B.zug.z * dt / 1000; } this.ueber += ((B ? B.ueber : 3000) / 1000 - this.ueber) * (this.neu ? 1 : 1 - Math.exp(-dt / 6));
    this.schnee += ((B ? 1 - glatt(0.2, 1.8, B.grad) : 0) - this.schnee) * (this.neu ? 1 : 1 - Math.exp(-dt / 4)); this.prasseln = this.regen * (1 - this.schnee);
    this.fern.aktualisiere(dt, atmo, t, k, B, this.licht, this.schnee);      // Regenfront und Wolkendecke ringsum
    if (this.licht < 1 || this.bedeckt) { this.bedeckt = this.licht < 1; this.himmel.bedecke(this.licht, { ueber: this.ueber, wegX: this.weg.x - k.x / 1000, wegZ: this.weg.z - k.z / 1000 }); }
    this.himmel.trueb(Math.min(1.6, this.regen * (1 + 1.2 * this.schnee)), this.duester, this.regen * (1 - 0.6 * this.schnee) * (B?.zug ? 0.4 : 1), this.fern.an ? this.fern.hier * (1 + 1.2 * this.schnee) : 0);      // Schneefall nimmt mehr Sicht als Regen
    // Nebel: Lage der Kamera in Quell- und Schauerwolken
    // Schichtregen: Über der zerfransten Untergrenze steckt man in den Wolken
    const N = this.wolken.nebelBei(k); if (B?.zug && W && 0.93 * W.wolke > N.dicht) { N.dicht = 0.93 * W.wolke; N.licht = 0.75; } const nb = N.dicht; this.nebel += (nb - this.nebel) * (this.neu ? 1 : 1 - Math.exp(-dt / 0.35)); const u = this.dunst.material.uniforms;
    this.dunst.visible = this.nebel > 0.01; u.nebel.value = this.nebel; u.licht.value += (N.licht - u.licht.value) * (this.neu ? 1 : nah);
    const hy = Math.tan(kam.fov * Math.PI / 360); u.weite.value.set(hy * kam.aspect, hy); this.wolken.mesh.visible = this.nebel < 0.985;
    // Regenschleier (die Kamera selbst steckt nicht drin: dort Tropfen und Dunst)
    const s = this.schleier; s.material.uniforms.zeit.value = t % 100000; let n = 0; const o = this.ort.array, m = this.mass.array, q = this.schraeg.array;
    const mit = Z.filter((c) => c.regen > 0.02).map((c) => ({ c, d: Math.hypot(k.x - c.rx, k.z - c.rz) })).sort((a, b) => b.d - a.d).slice(-ZELLEN);
    for (const { c, d } of mit) {
      const aussen = glatt(0.75 * c.Rr, 1.7 * c.Rr, d), y1 = basis + 90, y0 = Math.max(c.tief - 60, basis - Math.max(0, c.regenSeit) * 9), tau = 2.4 * c.regen * c.s * aussen; if (tau < 0.02 || y1 - y0 < 50) continue;
      const U = Math.hypot(wind?.x || 0, wind?.z || 0) || 1, neig = Math.min(0.28, U / 45) / U;
      for (let i = 0; i < SCHEIBEN; i++) { const lage = -0.9 + 1.8 * i / (SCHEIBEN - 1); if (d - lage * c.Rr < 60) continue; o.set([c.rx, c.rz, c.Rr, lage], n * 4); m.set([y0, y1, tau * Math.exp(-lage * lage * 0.8) / 2.6, (c.id % 97) / 97 + i * 0.31], n * 4); q.set([-(wind?.x || 0) * neig * (y1 - y0), -(wind?.z || 0) * neig * (y1 - y0)], n * 2); n++; }
    }
    s.geometry.instanceCount = n; s.visible = n > 0; if (n) this.ort.needsUpdate = this.mass.needsUpdate = this.schraeg.needsUpdate = true;
    // Tropfen am Piloten
    const T = this.tropfen, v = T.material.uniforms; T.visible = this.regen > 0.03;
    if (T.visible) {
      const h = Math.max(dt, 1e-3), sprung = this.neu || k.distanceTo(this.kam) > 40, vx = (wind?.x || 0) - (sprung ? 0 : (k.x - this.kam.x) / h), vy = -(FALL + (1.2 - FALL) * this.schnee) - (sprung ? 0 : (k.y - this.kam.y) / h), vz = (wind?.z || 0) - (sprung ? 0 : (k.z - this.kam.z) / h), w = v.weg.value;
      this.vRel = this.vRel || new THREE.Vector3(vx, vy, vz); this.vRel.lerp(new THREE.Vector3(vx, vy, vz), Math.min(1, dt * 5));
      w.x = ((w.x + vx * dt) % 17 + 17) % 17; w.y = ((w.y + vy * dt) % 13 + 13) % 13; w.z = ((w.z + vz * dt) % 17 + 17) % 17;
      v.strich.value.copy(this.vRel).multiplyScalar(1 / (55 + 90 * this.schnee)); v.punkt.value.set(1.1 / groesse.b, 1.1 / groesse.h).multiplyScalar(Math.max(1, groesse.h / 900) * (1 + 1.3 * this.schnee)); v.dichte.value = (0.2 + 0.24 * this.regen) * (1 + 0.9 * this.schnee); v.weiss.value = this.schnee; T.geometry.instanceCount = Math.round(TROPFEN * Math.min(1, 0.15 + this.regen));
    }
    this.kam.copy(k);
    // Blitze: nur in hohen Zellen mit Regen, je Zelle im Mittel alle 40 s; ein bis drei kurze Aufhellungen, der Donner kommt mit dem Schall nach. Wann und wo, folgt aus Zelle und Alter:
    // In einer gemeinsamen Runde sehen alle denselben Blitz
    for (const c of Z) {
      if (!(c.hub > 4600 && c.regen > 0.35 && c.auf > 0.05)) continue; const n = Math.floor(c.a / BLITZTAKT), seit = c.a - (n + 0.05 + 0.9 * wuerfel(c.id, n, 1)) * BLITZTAKT; if (seit < 0 || this.blitzNr.get(c.id) === n) continue;
      this.blitzNr.set(c.id, n); if (seit > 1.5 || this.neu) continue;      // eben erst dazugekommen: nichts nachholen
      const a = 6.283 * wuerfel(c.id, n, 2), r = c.R * wuerfel(c.id, n, 3), y = basis + c.hub * (0.15 + 0.35 * wuerfel(c.id, n, 4)); this.blitz.value.set(c.x + Math.cos(a) * r, y, c.z + Math.sin(a) * r, 0); this.blitzT = 0; this.schlaege = 1 + Math.floor(3 * wuerfel(c.id, n, 5));
      const d = Math.hypot(k.x - this.blitz.value.x, k.y - y, k.z - this.blitz.value.z); this.donner = { d, x: this.blitz.value.x, z: this.blitz.value.z };
    }
    if (this.blitzT >= 0) { this.blitzT += dt; const x = this.blitzT / 0.13, i = Math.floor(x); this.blitz.value.w = i >= this.schlaege ? 0 : Math.exp(-(x - i) * 3.2) * (1 - 0.25 * i) * (2.2 - 1.7 * Math.min(1, this.himmel.sonne.intensity / 1.6));      /* bei Tageslicht hellt ein Blitz die besonnte Wolke kaum auf */ if (i >= this.schlaege) this.blitzT = -1; }
    this.neu = false;
  }
}
