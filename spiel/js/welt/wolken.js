// wolken.js – Quellwolken (Cumulus) über den Thermikschläuchen: flache Basis auf der Wolkenbasis, Kuppel darüber.
// Je Wolke ein Haufen weicher Kugel-Bilder (Billboards, ein Zeichenaufruf für alle). Die Wolke bildet sich, wenn der Schlauch
// einige Minuten steht, und zerfällt mit ihm – wer sie liest, findet die Thermik (darunter, gegen den Wind versetzt).
//
// Licht (Claude 27.12.2026, vorher gleichmäßig helle „Wattebäusche“): Jede Teilkugel bekommt je Bildpunkt die Normale einer Kugel,
// beleuchtet mit weichem Umgreifen (Vielfachstreuung: die Schattenseite einer dichten Wolke bleibt hell, nicht schwarz).
// Tiefer in der Wolke wird es dunkler (mehr Wolke zur Sonne hin), die flache Basis liegt im Eigenschatten und ist grau.
// Gegen die Sonne leuchten die dünnen Ränder (Vorwärtsstreuung der Tröpfchen, „Silberrand“). Kuppel aus vielen kleineren Quellen
// mit recht scharfem Rand (Blumenkohl), innen wenige große. Flocken je Aufbau von hinten nach vorn sortiert.
// Dazu die Schattenliste für den Boden (wolkenSchatten: x, z, Radius, Dichte), die das Gelände nutzt.
import * as THREE from "../../vendor/three.module.js";
import { zufall } from "../kern/mathe.js";

const MAX = 2600, SCHATTEN = 16;

const VERT = /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 iMitte;
attribute vec4 iWerte;        // Größe, Wolkenhöhe über der Basis, Deckkraft, Saum (0 Kern … 1 äußere Quelle)
attribute vec4 iWolke;        // Mitte der ganzen Wolke (x, y, z) und ihr Radius
varying vec2 vUv;
varying vec4 vWerte;
varying vec4 vWolke;
varying vec3 vWelt;
void main() {
  vUv = uv;
  vWerte = iWerte; vWolke = iWolke;
  vec3 rechts = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 oben = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 p = iMitte + (rechts * position.x + oben * position.y) * iWerte.x;
  vWelt = p;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;
const FRAG = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D flocke;
uniform float basis;
uniform vec3 sonneRichtung;
uniform vec3 sonneFarbe;
uniform vec3 himmelFarbe;
uniform vec3 zenitFarbe;
uniform vec3 dunstFarbe;
uniform float dunstWeite;
varying vec2 vUv;
varying vec4 vWerte;
varying vec4 vWolke;
varying vec3 vWelt;
void main() {
  #include <logdepthbuf_fragment>
  if (vWelt.y < basis) discard;                         // flache Unterseite
  vec2 q = vUv * 2.0 - 1.0;
  float r2 = dot(q, q);
  float t = texture2D(flocke, vUv).r;
  // Rand: äußere Quellen scharf (dichte Wolke endet abrupt), innere weich
  float a = smoothstep(mix(0.10, 0.30, vWerte.w), mix(0.45, 0.42, vWerte.w), t) * vWerte.z;
  a *= smoothstep(basis, basis + 6.0, vWelt.y);
  if (a < 0.01) discard;
  // Kugelnormale je Bildpunkt (Billboard zeigt zur Kamera: Mitte = zur Kamera)
  vec3 rechts = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 oben = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 zurKam = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
  vec3 nQuelle = normalize(rechts * q.x + oben * q.y + zurKam * sqrt(max(0.0, 1.0 - min(r2, 1.0))));
  // Licht vor allem nach der Form der ganzen Wolke (flaches Ellipsoid), die einzelnen Quellen nur als Beulen darauf –
  // Vielfachstreuung gleicht zwischen benachbarten Quellen aus
  vec3 nWolke = normalize(vec3((vWelt.x - vWolke.x) / vWolke.w, (vWelt.y - vWolke.y) / max(vWerte.y * 0.7, 40.0), (vWelt.z - vWolke.z) / vWolke.w));
  vec3 n = normalize(nWolke * 0.7 + nQuelle * 0.3);
  float sonnig = clamp(0.5 + 0.5 * dot(n, sonneRichtung), 0.0, 1.0);
  // Höhe in der Wolke: unten mehr Wolke zur Sonne hin → dunkler; Basis grau
  float h = clamp((vWelt.y - basis) / max(vWerte.y, 50.0), 0.0, 1.0);
  float tiefe = mix(0.45, 1.0, smoothstep(0.0, 0.75, h));
  float direkt = mix(0.25, 1.0, sonnig * sonnig) * tiefe;
  // Vorwärtsstreuung am dünnen Rand, wenn man zur Sonne blickt
  vec3 sicht = normalize(vWelt - cameraPosition);
  float mu = max(dot(sicht, sonneRichtung), 0.0);
  float saum = smoothstep(0.35, 0.95, r2) * (1.0 - smoothstep(0.3, 0.7, t)) + 0.15;
  float vor = pow(mu, 10.0) * saum * 2.2;
  vec3 c = sonneFarbe * (direkt * 0.95 + vor) + mix(himmelFarbe, zenitFarbe, 0.35) * mix(0.55, 0.9, h) + vec3(0.03, 0.03, 0.025);
  c = mix(c, dunstFarbe, 1.0 - exp(-length(vWelt - cameraPosition) / (dunstWeite * 1.6)));
  gl_FragColor = vec4(c, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// weiche Flocke mit Fraktalrauschen (im Browser gezeichnet): Mitte dicht, Rand zerfasert
function flockenTextur() {
  const n = 128, c = document.createElement("canvas"); c.width = c.height = n;
  const g = c.getContext("2d"), bild = g.createImageData(n, n), z = zufall(11);
  const gitter = (s) => { const w = []; for (let i = 0; i < (s + 1) * (s + 1); i++) w.push(z()); return w; };
  const lagen = [[4, gitter(4)], [8, gitter(8)], [16, gitter(16)], [32, gitter(32)]];
  const wert = (x, y, s, w) => { const fx = x * s, fy = y * s, ix = Math.floor(fx), iy = Math.floor(fy), u = fx - ix, v = fy - iy, k = (a, b) => w[Math.min(s, b) * (s + 1) + Math.min(s, a)];
    return (k(ix, iy) * (1 - u) + k(ix + 1, iy) * u) * (1 - v) + (k(ix, iy + 1) * (1 - u) + k(ix + 1, iy + 1) * u) * v; };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = (x + 0.5) / n * 2 - 1, dy = (y + 0.5) / n * 2 - 1, r = Math.hypot(dx, dy);
    let r2 = 0, amp = 0.5; for (const [s, w] of lagen) { r2 += (wert((x + 0.5) / n, (y + 0.5) / n, s, w) - 0.5) * amp; amp *= 0.55; }
    const a = Math.max(0, Math.min(1, (1 - r) * 1.5 + r2 * 1.7 * (0.4 + 0.6 * r)));   // Rand stärker ausgefranst als die Mitte
    const i = (y * n + x) * 4; bild.data[i] = bild.data[i + 1] = bild.data[i + 2] = Math.round(a * 255); bild.data[i + 3] = 255;
  }
  g.putImageData(bild, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace;
  return t;
}

export class Wolken {
  constructor(szene, licht) {
    const geo = new THREE.InstancedBufferGeometry();
    const ebene = new THREE.PlaneGeometry(2, 2);
    geo.index = ebene.index; geo.setAttribute("position", ebene.attributes.position); geo.setAttribute("uv", ebene.attributes.uv);
    this.mitte = new Float32Array(MAX * 3); this.werte = new Float32Array(MAX * 4); this.wolke = new Float32Array(MAX * 4);
    geo.setAttribute("iMitte", new THREE.InstancedBufferAttribute(this.mitte, 3));
    geo.setAttribute("iWolke", new THREE.InstancedBufferAttribute(this.wolke, 4));
    geo.setAttribute("iWerte", new THREE.InstancedBufferAttribute(this.werte, 4));
    geo.instanceCount = 0;
    this.uniforms = { flocke: { value: flockenTextur() }, basis: { value: 2500 }, sonneRichtung: licht.sonneRichtung, sonneFarbe: licht.sonneFarbe,
      himmelFarbe: licht.himmelFarbe, zenitFarbe: licht.zenitFarbe, dunstFarbe: licht.dunstFarbe, dunstWeite: licht.dunstWeite };
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms, transparent: true, depthWrite: false }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
    szene.add(this.mesh);
    this.geo = geo; this.naechste = 0; this.licht = licht;
    // Schatten am Boden: die nächsten Wolken (x, z, Radius, Dichte) und die Höhe, aus der sie werfen; gemeinsame Uniforms fürs Gelände
    this.schattenU = { wolkenSchatten: licht.wolkenSchatten, wolkenSchattenHoehe: licht.wolkenSchattenHoehe };
    this._fl = []; this._ord = []; this._dist = new Float32Array(MAX);
  }

  // Deckung an einem Weltpunkt (wie wolkenDeckung im Shader, ohne ausgefransten Rand): für Licht auf Schirm und Pilot
  deckungBei(p) {
    const sr = this.licht.sonneRichtung.value;
    if (sr.y < 0.03) return 0;
    const k = (this.schattenU.wolkenSchattenHoehe.value - p.y) / sr.y, qx = p.x + sr.x * k, qz = p.z + sr.z * k;
    let s = 0;
    for (const w of this.schattenU.wolkenSchatten.value) {
      if (w.w <= 0) continue;
      const d = Math.hypot(qx - w.x, qz - w.y) / Math.max(1, w.z), t = Math.min(1, Math.max(0, (d - 0.82) / 0.18));
      s = Math.max(s, w.w * (1 - t * t * (3 - 2 * t)));
    }
    return s;
  }

  leeren() { this.geo.instanceCount = 0; for (const s of this.schattenU.wolkenSchatten.value) s.set(0, 0, 0, 0); }

  // alle 0,25 s neu aufbauen (die Wolken ziehen mit dem Wind und wachsen)
  aktualisiere(atmo, t, kamPos) {
    if (t < this.naechste && t >= this.naechste - 1) return;
    this.naechste = t + 0.25;
    const W = atmo.wetter, basis = W.basis;
    this.uniforms.basis.value = basis;
    if (W.thermik < 0.3) { this.leeren(); return; }   // Blauthermik: zu schwach für Wolken
    const liste = [];
    for (const th of atmo.thermiken) {
      const reife = Math.min(1, Math.max(0, (t - th.t0 - 150) / 240)) * (1 - Math.min(1, Math.max(0, (t - (th.t1 - 60)) / 120)));
      if (reife <= 0.02) continue;
      // Wolke über dem versetzten Schlauchende, mit dem Wind weiterziehend
      const vs = (basis - th.h) / Math.max(1, 0.6 * th.wPeak) + Math.max(0, t - th.t0 - 150) * 0.15;
      const cx = th.x + atmo.windDir.x * W.wind * vs, cz = th.z + atmo.windDir.z * W.wind * vs;
      const R = (180 + 90 * th.wPeak) * (0.6 + 0.4 * reife), Hc = Math.max(60, (150 + 130 * th.wPeak) * reife);
      liste.push({ th, cx, cz, reife, R, Hc, d: Math.hypot(cx - kamPos.x, cz - kamPos.z) });
    }
    liste.sort((a, b) => a.d - b.d);
    // Bodenschatten der nächsten Wolken
    const schatten = this.schattenU.wolkenSchatten.value;
    let hc = 0, nh = 0;
    for (let s = 0; s < SCHATTEN; s++) {
      const w = liste[s];
      if (!w) { schatten[s].set(0, 0, 0, 0); continue; }
      schatten[s].set(w.cx, w.cz, w.R * 0.85, Math.min(1, 0.3 + 0.7 * w.reife));
      hc += w.Hc; nh++;
    }
    this.schattenU.wolkenSchattenHoehe.value = basis + 0.3 * (nh ? hc / nh : 0);
    // Flocken: x, y, z, Größe, Hc, Deckkraft, Saum, Wolke (x, y, z, R)
    const fl = this._fl; fl.length = 0;
    for (const w of liste) {
      if (fl.length >= MAX * 11) break;
      const z = zufall(w.th.id * 7919 + 13), R = w.R, Hc = w.Hc;
      // Kern: wenige große Flocken knapp über der Basis (füllen das Innere)
      const kern = Math.round(5 + 1.5 * w.th.wPeak);
      for (let i = 0; i < kern; i++) {
        const a = z() * Math.PI * 2, r = R * Math.sqrt(z()) * 0.55, gr = R * (0.42 + 0.15 * z());
        fl.push(w.cx + Math.cos(a) * r, basis + gr * 0.45 + Hc * 0.25 * z() * (1 - r / R), w.cz + Math.sin(a) * r, gr, Hc, 0.95 * w.reife, 0.15, w.cx, basis + Hc * 0.3, w.cz, R);
      }
      // Kuppel: Quellen auf der Oberfläche eines flachen Halbellipsoids, oben kleiner (Blumenkohl)
      const quellen = Math.round(14 + 5 * w.th.wPeak);
      for (let i = 0; i < quellen; i++) {
        const a = z() * Math.PI * 2, u = Math.sqrt(z()) * 0.92, hoch = Math.sqrt(Math.max(0, 1 - u * u));
        const gr = R * (0.18 + 0.14 * z()) * (1 - 0.35 * hoch);
        fl.push(w.cx + Math.cos(a) * u * R * 0.9, basis + gr * 0.4 + hoch * Hc * (0.75 + 0.25 * z()), w.cz + Math.sin(a) * u * R * 0.9, gr, Hc, 0.9 * w.reife, 0.6 + 0.4 * hoch, w.cx, basis + Hc * 0.3, w.cz, R);
      }
    }
    // von hinten nach vorn (Mischen der Durchsichtigkeit)
    const n = Math.min(MAX, Math.floor(fl.length / 11)), ord = this._ord, dist = this._dist;
    ord.length = n;
    for (let i = 0; i < n; i++) { ord[i] = i; dist[i] = (fl[i * 11] - kamPos.x) ** 2 + (fl[i * 11 + 1] - kamPos.y) ** 2 + (fl[i * 11 + 2] - kamPos.z) ** 2; }
    ord.sort((a, b) => dist[b] - dist[a]);
    for (let k = 0; k < n; k++) {
      const i = ord[k] * 11;
      this.mitte[k * 3] = fl[i]; this.mitte[k * 3 + 1] = fl[i + 1]; this.mitte[k * 3 + 2] = fl[i + 2];
      this.werte[k * 4] = fl[i + 3]; this.werte[k * 4 + 1] = fl[i + 4]; this.werte[k * 4 + 2] = fl[i + 5]; this.werte[k * 4 + 3] = fl[i + 6];
      this.wolke[k * 4] = fl[i + 7]; this.wolke[k * 4 + 1] = fl[i + 8]; this.wolke[k * 4 + 2] = fl[i + 9]; this.wolke[k * 4 + 3] = fl[i + 10];
    }
    this.geo.instanceCount = n;
    this.geo.attributes.iMitte.needsUpdate = true; this.geo.attributes.iWerte.needsUpdate = true; this.geo.attributes.iWolke.needsUpdate = true;
  }
}
