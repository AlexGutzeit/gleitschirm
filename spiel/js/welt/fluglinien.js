// fluglinien.js – Flugspuren und geplante Strecken auf der 3D-Karte (welt/insel.js): Bänder mit fester Breite in Bildpunkten, auf Wunsch mit einem
// durchsichtigen Vorhang bis zum Boden (zeigt, wie hoch über Grund geflogen wurde). Was hinter einem Berg liegt, scheint blass durch.
import * as THREE from "../../vendor/three.module.js";
import { tiefeVertKopf, tiefeVert } from "./tiefe.js";

const BAND_V = /* glsl */`
attribute vec3 a; attribute vec3 b; attribute vec4 fa; attribute vec4 fb; uniform float ueb; uniform vec2 punkt; uniform float breite; uniform float vor; varying vec4 vFarbe; varying float vWeg;
#include <common>
${tiefeVertKopf}
void main() {                                                     // position: x 0 = Anfang, 1 = Ende des Stücks; y Seite
  mat4 M = projectionMatrix * viewMatrix * modelMatrix; vec4 A = M * vec4(a.x, a.y * ueb, a.z, 1.0), B = M * vec4(b.x, b.y * ueb, b.z, 1.0);
  const float NAH = 60.0; if (A.w < NAH && B.w >= NAH) A = mix(A, B, (NAH - A.w) / (B.w - A.w)); else if (B.w < NAH && A.w >= NAH) B = mix(B, A, (NAH - B.w) / (A.w - B.w));
  vec2 d = (B.xy / B.w - A.xy / A.w) / punkt; float l = length(d); d = l > 0.001 ? d / l : vec2(1.0, 0.0);
  vec4 o = position.x < 0.5 ? A : B; o.xy += (vec2(-d.y, d.x) * position.y * 0.5 + d * (position.x - 0.5) * 0.7) * breite * punkt * 2.0 * o.w;
  if (A.w < NAH && B.w < NAH) o = vec4(2.0, 2.0, 2.0, 1.0);
  vFarbe = position.x < 0.5 ? fa : fb; vWeg = position.y; gl_Position = o;
  ${tiefeVert}
  gl_Position.z -= vor * gl_Position.w;
}`;
const BAND_F = /* glsl */`
uniform float deck; uniform vec3 rand; varying vec4 vFarbe; varying float vWeg;
void main() { float s = abs(vWeg), saum = smoothstep(0.62, 0.74, s); vec3 c = mix(vFarbe.rgb, rand, saum * 0.75); gl_FragColor = vec4(c, vFarbe.a * deck * (1.0 - smoothstep(0.88, 1.0, s)));
  #include <colorspace_fragment>
}`;
const VORHANG_V = /* glsl */`
attribute vec3 a; attribute vec3 b; attribute vec4 fa; attribute vec4 fb; attribute vec2 grund; uniform float ueb; varying vec4 vFarbe;
#include <common>
${tiefeVertKopf}
void main() { vec3 p = position.x < 0.5 ? a : b; float g = position.x < 0.5 ? grund.x : grund.y; p.y = position.y > 0.0 ? p.y : min(p.y, g - 30.0); vFarbe = position.x < 0.5 ? fa : fb; vFarbe.a = position.y > 0.0 ? 0.42 : 0.10;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(p.x, p.y * ueb, p.z, 1.0);
  ${tiefeVert}
}`;
const VORHANG_F = /* glsl */`varying vec4 vFarbe; void main() { gl_FragColor = vFarbe;
  #include <colorspace_fragment>
}`;
const ECKE = new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3), VIER = new THREE.BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1);

export class Fluglinien {
  constructor(insel) { this.insel = insel; this.linien = new Map(); }
  /**
   * Linie setzen oder ersetzen. orte: [{ x, z, y }] in Karten-Metern (y echte Höhe), farbe: "#rrggbb" oder je Punkt (i) → [r, g, b] (0…1, wie auf dem
   * Bildschirm), breite in Bildpunkten, vorhang: bis zum Boden (boden: eigene Bodenhöhe (x, z) → m statt der Insel), strich: jedes zweite Stück auslassen, deck: Deckkraft
   */
  setze(id, orte, { farbe = "#ffffff", breite = 4, vorhang = false, strich = false, deck = 1, vor = 0.0006, boden = null } = {}) {
    this.weg(id); if (orte.length < 2) return;
    const I = this.insel, m = strich ? Math.floor(orte.length / 2) : orte.length - 1, a = new Float32Array(m * 3), b = new Float32Array(m * 3), fa = new Float32Array(m * 4), fb = new Float32Array(m * 4), g = vorhang ? new Float32Array(m * 2) : null, c = new THREE.Color();
    const ton = typeof farbe === "function" ? (i) => { const q = farbe(i); return c.setRGB(q[0], q[1], q[2], THREE.SRGBColorSpace); } : () => c.set(farbe);
    for (let k = 0; k < m; k++) {
      const i = strich ? k * 2 : k, p = orte[i], q = orte[i + 1]; a.set([p.x, p.y, p.z], k * 3); b.set([q.x, q.y, q.z], k * 3); ton(i); fa.set([c.r, c.g, c.b, 1], k * 4); ton(i + 1); fb.set([c.r, c.g, c.b, 1], k * 4);
      if (g) { g[k * 2] = boden ? boden(p.x, p.z) : I.hoehe(p.x, p.z); g[k * 2 + 1] = boden ? boden(q.x, q.z) : I.hoehe(q.x, q.z); }
    }
    const geo = new THREE.InstancedBufferGeometry(); geo.setAttribute("position", ECKE); geo.setIndex(VIER); geo.instanceCount = m;
    for (const [n, v, s] of [["a", a, 3], ["b", b, 3], ["fa", fa, 4], ["fb", fb, 4]]) geo.setAttribute(n, new THREE.InstancedBufferAttribute(v, s)); if (g) geo.setAttribute("grund", new THREE.InstancedBufferAttribute(g, 2));
    const netze = [], lege = (v, f, u, opt, nr) => { const n = new THREE.Mesh(geo, new THREE.ShaderMaterial({ vertexShader: v, fragmentShader: f, uniforms: { ...I.u, ...u }, defines: { TIEFE_ECKE: 1 }, transparent: true, side: THREE.DoubleSide, toneMapped: false, depthWrite: false, ...opt })); n.frustumCulled = false; n.renderOrder = nr; I.gruppe.add(n); netze.push(n); };
    if (g) lege(VORHANG_V, VORHANG_F, {}, {}, 2);
    const rand = { value: new THREE.Color(0.01, 0.015, 0.02) }, br = { value: breite }, v = { value: vor };
    lege(BAND_V, BAND_F, { breite: br, deck: { value: 0.28 * deck }, rand, vor: v }, { depthFunc: THREE.GreaterDepth }, 3); lege(BAND_V, BAND_F, { breite: br, deck: { value: deck }, rand, vor: v }, {}, 4);
    this.linien.set(id, { geo, netze, sicht: true });
  }
  zeige(id, an) { const l = this.linien.get(id); if (l) for (const n of l.netze) n.visible = an; }
  weg(id) { const l = this.linien.get(id); if (!l) return; for (const n of l.netze) { this.insel.gruppe.remove(n); n.material.dispose(); } l.geo.dispose(); this.linien.delete(id); }
  leere() { for (const id of [...this.linien.keys()]) this.weg(id); }
}
