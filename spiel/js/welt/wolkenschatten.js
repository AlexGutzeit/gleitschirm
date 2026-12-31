// wolkenschatten.js – Karte der Wolkenschatten: Draufsicht auf die Höhe, aus der die Quellwolken werfen, 24 km Kantenlänge, 23 m je Bildpunkt.
// Jede Wolke ist ein weicher Fleck mit ausgefranstem Rand (Wolken sind nicht rund); wo sich zwei überdecken, gilt die dichtere. Gezeichnet
// wird nur, wenn die Wolken sich ändern (alle 0,3 s). Gelände, Bäume, Häuser und Schirm lesen darin mit einem Griff nach (himmel.js).
// Die Mitte der Karte liegt dort, wo der Strahl vom Boden unter der Kamera zur Sonne die Wolkenhöhe trifft: Bei 10° Sonne sind das 8 km daneben.
import * as THREE from "../../vendor/three.module.js";
import { rauschGLSL, rauschTextur } from "./rauschen.js";

const WEITE = 24000, PUNKTE = 1024, HOECHST = 128;

export class WolkenSchatten {
  // licht: gemeinsame Uniforms (wolkenKarte, wolkenLage, sonneRichtung)
  constructor(renderer, licht) {
    this.renderer = renderer; this.licht = licht; this.flecken = []; this.hoehe = 2500;
    this.ziel = new THREE.WebGLRenderTarget(PUNKTE, PUNKTE, { format: THREE.RedFormat, type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: false });
    licht.wolkenKarte.value = this.ziel.texture;
    const geo = this.geo = new THREE.InstancedBufferGeometry(), e = new THREE.PlaneGeometry(2, 2); geo.index = e.index; geo.setAttribute("position", e.attributes.position);
    this.werte = new THREE.InstancedBufferAttribute(new Float32Array(HOECHST * 4), 4); this.werte.setUsage(THREE.DynamicDrawUsage); geo.setAttribute("fleck", this.werte); geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      uniforms: { rauschTex: { value: rauschTextur() }, lage: { value: new THREE.Vector3() } }, depthTest: false, depthWrite: false, toneMapped: false, transparent: true,
      blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      vertexShader: /* glsl */`
attribute vec4 fleck;        // Mitte x, z, Radius, Dichte
uniform vec3 lage;           // Mitte der Karte, 1 / Kantenlänge
varying vec2 vOrt; varying vec2 vKarte; varying vec4 vFleck;
void main() { vFleck = fleck; vOrt = fleck.xy + position.xy * fleck.z * 1.32; vKarte = (vOrt - lage.xy) * lage.z * 2.0; gl_Position = vec4(vKarte, 0.0, 1.0); }`,
      fragmentShader: /* glsl */`
varying vec2 vOrt; varying vec2 vKarte; varying vec4 vFleck;
${rauschGLSL}
void main() {
  // drei gegeneinander verdrehte Stufen: ein einzelnes, am Gitternetz ausgerichtetes Muster gab eckige Schatten (200-m-Kästen, 31.12.2026)
  float d = length(vOrt - vFleck.xy) / vFleck.z + (rausch(mat2(0.8, 0.6, -0.6, 0.8) * vOrt * 0.0047) - 0.5) * 0.28 + (rausch(mat2(0.39, 0.92, -0.92, 0.39) * vOrt * 0.0091 + 3.0) - 0.5) * 0.22 + (rausch(vOrt * 0.019 + 7.0) - 0.5) * 0.14;
  float s = vFleck.w * (1.0 - smoothstep(0.82, 1.0, d));                                             // Halbschatten schmal (Sonnenscheibe 0,5°), Rand der Wolke etwas dünner
  gl_FragColor = vec4(s * (1.0 - smoothstep(0.84, 0.98, max(abs(vKarte.x), abs(vKarte.y)))), 0.0, 0.0, 1.0);      // zum Kartenrand auslaufen
}` });
    this.mesh = new THREE.Mesh(geo, mat); this.mesh.frustumCulled = false; this.szene = new THREE.Scene(); this.szene.add(this.mesh); this.kam = new THREE.Camera();
    this._farbe = new THREE.Color(); this.zaehler = { gezeichnet: 0, flecken: 0 };
    renderer.domElement.addEventListener("webglcontextrestored", () => { this.leeren(); });
  }

  leeren() { this.flecken.length = 0; this.licht.wolkenLage.value.z = 0; }

  // flecken: { x, z, r, dicht } auf der Höhe hoehe; kam: Kamera, boden: Geländehöhe darunter
  zeichne(flecken, hoehe, kam, boden) {
    const L = this.licht.wolkenLage.value, so = this.licht.sonneRichtung.value; this.flecken = flecken; this.hoehe = hoehe;
    if (!flecken.length || so.y < 0.03) { L.z = 0; return; }
    const k = Math.max(0, hoehe - boden) / so.y, raster = WEITE / PUNKTE, mx = Math.round((kam.x + so.x * k) / raster) * raster, mz = Math.round((kam.z + so.z * k) / raster) * raster;
    const w = this.werte.array; let n = 0;
    const da = flecken.filter((f) => f.dicht > 0.01 && Math.max(Math.abs(f.x - mx), Math.abs(f.z - mz)) < WEITE / 2 + f.r * 1.32);
    if (da.length > HOECHST) da.sort((a, b) => Math.hypot(a.x - mx, a.z - mz) - Math.hypot(b.x - mx, b.z - mz));
    for (const f of da) { if (n >= HOECHST) break; w[4 * n] = f.x; w[4 * n + 1] = f.z; w[4 * n + 2] = Math.max(1, f.r); w[4 * n + 3] = f.dicht; n++; }
    this.geo.instanceCount = n; this.werte.needsUpdate = true; this.mesh.material.uniforms.lage.value.set(mx, mz, 1 / WEITE);
    const r = this.renderer, ziel = r.getRenderTarget(), alpha = r.getClearAlpha(), auto = r.autoClear; r.getClearColor(this._farbe);
    r.setClearColor(0x000000, 0); r.autoClear = true; r.setRenderTarget(this.ziel);
    try { r.render(this.szene, this.kam); } finally { r.setRenderTarget(ziel); r.setClearColor(this._farbe, alpha); r.autoClear = auto; }
    L.set(mx, mz, n ? 1 / WEITE : 0, hoehe); this.zaehler.gezeichnet++; this.zaehler.flecken = n;
  }

  // Deckung an einem Weltpunkt (wie im Schattierer, ohne ausgefransten Rand): für Licht auf Schirm und Pilot
  deckungBei(p) {
    const so = this.licht.sonneRichtung.value; if (so.y < 0.03 || p.y > this.hoehe) return 0;
    const k = (this.hoehe - p.y) / so.y, x = p.x + so.x * k, z = p.z + so.z * k; let s = 0;
    for (const f of this.flecken) { const d = Math.hypot(x - f.x, z - f.z) / Math.max(1, f.r); if (d >= 1) continue; const t = Math.max(0, (d - 0.82) / 0.18); s = Math.max(s, f.dicht * (1 - t * t * (3 - 2 * t))); }
    return s;
  }
}
