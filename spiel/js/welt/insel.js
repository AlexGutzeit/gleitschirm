// insel.js – alle Fluggebiete als frei schwebende Insel (3D-Karte im Menü, Bedienung in karte3d.js).
//
// Daten: kacheln/uebersicht/ (werkzeug/uebersicht.mjs, uebersicht_bild.py): Höhen im Raster der z11-Kacheln (≈ 208 m) und ein Luftbild mit
// ≈ 104 m je Bildpunkt. Rückt die Kamera näher, legen sich feine Kacheln der Gebiete (z12, z13) darüber; eine kleine Maskentextur sagt dem
// groben Netz, wo es Platz machen muss. Der Umriss ist frei erfunden (rundes Rechteck mit Buchten), alles innerhalb ist echt.
// Maße in Metern; Höhen werden im Shader überhöht (ueb), sonst wären die Alpen bei 340 km Breite nur eine raue Platte.
import * as THREE from "../../vendor/three.module.js";
import { UMFANG, vZuLat, latZuV, lonZuU } from "../kern/gelaende-daten.js";
import { jahresfarbeGLSL } from "./jahresfarbe.js";
import { tiefeVertKopf, tiefeVert, tiefeFragKopf, tiefeFrag } from "./tiefe.js";
import { abruf, PAUSE_NACH_FEHLER } from "./abruf.js";

const ORT = "kacheln/uebersicht/", STEIL = 1.6, RANDWEITE = 3000;      // Hangneigung bzw. Randabstand (m), die ein Byte voll ausschöpfen
const wellig = (t, k) => Math.sin(t * 3 + 1.3 * k) * 0.4 + Math.sin(t * 7 + 2.1 * k) * 0.28 + Math.sin(t * 17 + 0.7 * k) * 0.16 + Math.sin(t * 41 + 3.3 * k) * 0.1 + Math.sin(t * 97 + 5.1 * k) * 0.06;
const pause = () => new Promise((r) => setTimeout(r));

export async function entpacke(buf) {
  const k = new Uint8Array(buf, 0, 2); if (k[0] !== 0x1f || k[1] !== 0x8b) return buf;              // der Server hat schon entpackt
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

const LICHT = /* glsl */`
uniform vec3 sonne; uniform vec3 sonneTon; uniform vec3 dunstTon; uniform float dunstWeite; uniform vec3 kamera;
vec3 mitLuft(vec3 c, vec3 ort) { float d = distance(ort, kamera); return mix(c, dunstTon, 0.6 * (1.0 - exp(-max(0.0, d - dunstWeite * 1.15) / (dunstWeite * 3.4)))); }
float rausch(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1, 0), vec2(127.1, 311.7)), dot(i + vec2(0, 1), vec2(127.1, 311.7)), dot(i + vec2(1, 1), vec2(127.1, 311.7)))) * 43758.5453);
  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y); }
float fbm(vec2 p) { return rausch(p) * 0.5 + rausch(p * 2.13 + 7.1) * 0.27 + rausch(p * 4.41 + 3.7) * 0.15 + rausch(p * 9.2 + 1.9) * 0.08; }`;

const LAND_V = /* glsl */`
uniform float ueb; uniform vec4 rahmen; varying vec2 vUv;
#ifdef FEIN
attribute vec2 saum; uniform vec4 nachbar; varying float vSaum;                     // saum: x Seite (1–4, 0 = Fläche), y Höhe des Rands
#endif
varying vec2 vKarte; varying vec3 vOrt; varying float vH;
#include <common>
${tiefeVertKopf}
void main() {
  float h = position.y;
#ifdef FEIN
  vSaum = saum.x;
  if (saum.x > 0.5 && dot(nachbar, vec4(equal(vec4(saum.x), vec4(1.0, 2.0, 3.0, 4.0)))) > 0.5) h = saum.y;      // daneben liegt auch eine feine Kachel: kein Saum
#endif
  vUv = uv; vKarte = (position.xz - rahmen.xy) * rahmen.zw; vH = h;
  vOrt = (modelMatrix * vec4(position.x, h * ueb, position.z, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vOrt, 1.0);
  ${tiefeVert}
}`;
// karte: r, g Gefälle nach Ost und Süd · b Lage (dunkel = Talkessel, hell = Grat) · a Abstand zum Inselrand (0,5 = Rand)
const LAND_F = /* glsl */`
uniform sampler2D bild; uniform sampler2D karte; uniform sampler2D maske; uniform sampler2D geladen; uniform float geladenAn; uniform float ueb; uniform float stufe; uniform vec2 schnee;
#ifdef FEIN
uniform sampler2D hang; varying float vSaum;
#endif
varying vec2 vUv; varying vec2 vKarte; varying vec3 vOrt; varying float vH;
${tiefeFragKopf}
#include <common>
${LICHT} ${jahresfarbeGLSL}
void main() {
  vec4 k = texture2D(karte, vKarte); float rand = (k.a - 0.5) * ${(2 * RANDWEITE).toFixed(1)};
  if (rand < -120.0) discard;
#ifdef FEIN
  if (vSaum < 0.001 && texture2D(maske, vKarte).r * 255.0 > stufe + 0.5) discard;
#else
  if (texture2D(maske, vKarte).r * 255.0 > stufe + 0.5) discard;
#endif
#ifdef FEIN
  vec2 g = (texture2D(hang, vUv * (64.0 / 65.0) + 0.5 / 65.0).rg - 0.5) * ${(2 * STEIL).toFixed(2)};
#else
  vec2 g = (k.rg - 0.5) * ${(2 * STEIL).toFixed(2)};
#endif
  float u = min(ueb, 1.9); vec3 n = normalize(vec3(-g.x * u, 1.0, -g.y * u));
  float fleck = rausch(vOrt.xz / 900.0), lage = smoothstep(0.12, 0.8, k.b);
  vec3 a0 = ohneGlanz(texture2D(bild, vUv).rgb, vH), a = jahresFarbe(a0, vH, fleck);
  // Schnee wie im Spiel (kern/jahreszeit.js): auf Nordhängen tiefer, steiler Fels bleibt frei
  float hor = length(g), sued = hor > 0.001 ? -g.y / hor * smoothstep(0.02, 0.15, hor) : 0.0, hs = mix(schnee.x, schnee.y, 0.5 + 0.5 * sued) + (fleck - 0.5) * 260.0;
  // im Wald liegt er nur zwischen den Kronen (wie im Spiel)
  float krone = max(smoothstep(0.0, 0.03, a0.g - 0.95 * max(a0.r, a0.b)) * (1.0 - smoothstep(0.07, 0.16, max(a0.r, max(a0.g, a0.b)))) * (1.0 - smoothstep(1850.0, 2100.0, vH)), (1.0 - smoothstep(0.036, 0.062, dot(a0, vec3(0.2126, 0.7152, 0.0722)))) * (1.0 - smoothstep(1700.0, 2000.0, vH)));
  float weiss = smoothstep(hs - 160.0, hs + 160.0, vH) * smoothstep(1.35, 0.75, hor); a = mix(a, vec3(0.8, 0.84, 0.9), (0.92 - 0.64 * krone) * weiss);
  if (vH < 1.5) a = mix(a, vec3(0.012, 0.05, 0.075), 0.65 * smoothstep(1.5, 0.3, vH));             // Adria
  a = mix(a, vec3(0.16, 0.13, 0.095) * (0.7 + 0.6 * fleck), smoothstep(900.0, 100.0, rand) * 0.85);
  float s = max(dot(n, sonne), 0.0);
  float Y = dot(a, vec3(0.2126, 0.7152, 0.0722)); a = max(vec3(0.0), mix(vec3(Y), a, stufe > 0.5 ? 1.06 : 1.2));                                   // von so hoch oben schluckt die Luft Farbe: etwas zurückgeben
  if (stufe > 0.5) a *= 1.12;                                    // Orthofotos sind im Wald dunkler als das Satellitenbild
  vec3 c = a * (vec3(0.8, 0.95, 1.18) * (0.35 + 0.8 * lage) * (0.6 + 0.4 * n.y) + sonneTon * s * (1.35 + 0.6 * lage));
  c = mitLuft(c, vOrt);
  // Schon auf dem Gerät: heller Rand, darin ein Hauch Farbe. Von weitem ist die Fläche nur ein paar Bildpunkte groß, dort trägt die Farbe allein
  if (geladenAn > 0.0) { float da = texture2D(geladen, vKarte).r, w = max(fwidth(da), 1e-3), innen = smoothstep(0.5 - w, 0.5 + w, da), linie = 1.0 - smoothstep(1.2 * w, 2.4 * w, abs(da - 0.5)); vec2 q = fwidth(vKarte) * vec2(textureSize(geladen, 0)); float weit = smoothstep(0.25, 1.5, max(q.x, q.y));
    c = mix(c, vec3(0.16, 1.0, 0.62) * (0.35 + 0.65 * dot(c, vec3(0.33))), geladenAn * innen * mix(0.14, 0.55, weit)); c = mix(c, vec3(0.2, 1.0, 0.65), geladenAn * linie * 0.9 * step(0.02, da)); }
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  ${tiefeFrag}
}`;

const FELS_V = /* glsl */`
uniform float ueb; attribute float oben; varying vec3 vOrt; varying vec3 vN; varying float vUnten;
#include <common>
${tiefeVertKopf}
void main() {
  // oben = Geländehöhe an der Kante: rutscht mit der Überhöhung mit, nach unten hin immer weniger
  vOrt = position + vec3(0.0, oben * ueb, 0.0); vN = normal; vUnten = -position.y; vOrt = (modelMatrix * vec4(vOrt, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vOrt, 1.0);
  ${tiefeVert}
}`;
const FELS_F = /* glsl */`
varying vec3 vOrt; varying vec3 vN; varying float vUnten;
${tiefeFragKopf}
#include <common>
${LICHT}
void main() {
  float w = atan(vOrt.z, vOrt.x); vec2 quer = vec2(dot(vOrt.xz, vec2(0.8, 0.6)), dot(vOrt.xz, vec2(-0.6, 0.8)));
  vec3 n = normalize(vN);
  // Schichten: Boden, helle Kalkbänke, darunter dunkler werdender Fels; leicht verbogen, mit Klüften
  float biegung = fbm(quer / 42000.0) * 5200.0, lage = (vUnten + biegung) / 3600.0 + 0.9 * rausch(vec2(vUnten / 5200.0, 1.7));
  float bank = rausch(vec2(floor(lage) * 7.3, 3.0)), fuge = smoothstep(0.0, 0.1, fract(lage)) * smoothstep(1.0, 0.72, fract(lage));
  float kluft = fbm(quer / 5200.0 + vOrt.y / 21000.0), korn = fbm(quer / 900.0 + vOrt.y / 2300.0);
  vec3 kalk = mix(vec3(0.25, 0.2, 0.14), vec3(0.4, 0.36, 0.29), bank), tief = mix(vec3(0.1, 0.085, 0.08), vec3(0.17, 0.14, 0.115), bank);
  vec3 a = mix(kalk, tief, smoothstep(12000.0, 60000.0, vUnten + biegung));
  a *= (0.72 + 0.28 * fuge) * (0.3 + 1.1 * kluft) * (0.75 + 0.5 * korn);
  a = mix(vec3(0.075, 0.052, 0.033) * (0.7 + 0.7 * korn), a, smoothstep(250.0, 900.0, vUnten + korn * 500.0));      // Erdschicht unter der Kante
  n = normalize(n + 0.55 * vec3(0.0, fuge - 0.75, 0.0) + 0.5 * (kluft - 0.5) * vec3(-sin(w), 0.0, cos(w)));
  float s = max(dot(n, sonne), 0.0), auf = 0.5 + 0.5 * n.y;
  vec3 c = a * (mix(vec3(0.72, 0.8, 0.92), vec3(0.8, 0.95, 1.18), auf) * (0.55 + 0.45 * smoothstep(-1.0, 0.1, n.y)) + sonneTon * s * 1.5);
  gl_FragColor = vec4(mitLuft(c, vOrt), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  ${tiefeFrag}
}`;

// Freier Raum: heller Himmel ringsum, tief unten ein Wolkenmeer
const RAUM_F = /* glsl */`
varying vec3 vStrahl; uniform vec3 oben; uniform float uhr;
#include <common>
${LICHT}
void main() {
  vec3 r = normalize(vStrahl); float h = r.y;
  vec3 c = mix(dunstTon, oben, 1.0 - exp(-max(h, 0.0) * 2.6));
  if (h < 0.02) {
    vec2 p = kamera.xz / 90000.0 + r.xz / max(-h, 0.018) * (kamera.y + 230000.0) / 90000.0; float w = fbm(p * 0.8 + uhr * 0.004), w2 = fbm(p * 0.8 + sonne.xz * 0.16 + uhr * 0.004);
    float fern = smoothstep(0.0, -0.16, h), decke = smoothstep(0.2, 0.72, w), hell = clamp(0.98 + (w - w2) * 1.5, 0.72, 1.2);
    vec3 m = mix(dunstTon * vec3(0.5, 0.64, 0.8), vec3(0.98, 1.04, 1.12) * mix(vec3(1.0), sonneTon / max(sonneTon.r, 0.01), 0.6) * hell, decke * 0.9);
    c = mix(c, m, fern * 0.9);
  }
  float s = max(dot(r, sonne), 0.0); c += sonneTon * (pow(s, 900.0) * 3.0 + pow(s, 24.0) * 0.1);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Fähnchen: immer aufrecht im Bild und gleich groß, egal von wo man schaut; der Fuß steht genau am Platz
const FAHNE_V = /* glsl */`
attribute vec3 ort; attribute vec4 art; attribute vec3 ton; uniform float ueb; uniform vec2 punkt; uniform float gross; uniform float uhr; varying vec3 vTon; varying float vHell; varying vec2 vLage; varying float vTeil;
#include <common>
${tiefeVertKopf}
void main() {
  // position: x, y in Fahnenhöhen (0…1), z: 0 = Stange, 1 = Tuch, 2 = Ring am Boden; art: x Größe, y Zufall, z gewählt, w Form (0 Wimpel, 1 Rechteck)
  vec2 p = position.xy; vTeil = position.z; vTon = ton; vHell = 1.0; float hoch = gross * art.x * (1.0 + 0.35 * art.z);
  if (vTeil > 0.5 && vTeil < 1.5) {
    float l = clamp((p.x - 0.03) / 0.62, 0.0, 1.0); p.y = mix(p.y, 0.8, (1.0 - art.w) * l * 0.92);
    float w = sin(uhr * 5.0 + art.y * 9.0 - l * 5.5) * l; p.y += w * 0.045; p.x -= l * l * 0.05; vHell = 0.92 + 0.22 * cos(uhr * 5.0 + art.y * 9.0 - l * 5.5) * l;
  }
  vLage = p;
  vec4 o = projectionMatrix * viewMatrix * modelMatrix * vec4(ort.x, ort.y * ueb, ort.z, 1.0);
  if (vTeil > 1.5) { float r = art.z * (0.75 + 0.25 * sin(uhr * 3.0)); p = p * vec2(0.62, 0.34) * r; }
  o.xy += p * hoch * punkt * 2.0 * o.w; o.w = max(o.w, 1.0);
  gl_Position = o;
  ${tiefeVert}
  gl_Position.z -= 0.0016 * gl_Position.w;                     // etwas nach vorn, damit der Fuß nicht im Hang steckt
}`;
const FAHNE_F = /* glsl */`
uniform float deck; varying vec3 vTon; varying float vHell; varying vec2 vLage; varying float vTeil;
#include <common>
void main() {
  vec3 c = vTeil < 0.5 ? vec3(0.95) : vTon * vHell; float a = deck;
  if (vTeil > 1.5) c = vec3(1.0, 0.95, 0.75);
  gl_FragColor = vec4(c, a);
  #include <colorspace_fragment>
}`;

export class Insel {
  constructor() {
    this.szene = new THREE.Scene(); this.gruppe = new THREE.Group(); this.szene.add(this.gruppe);
    const w = (v) => ({ value: v });
    this.u = { ueb: w(2), sonne: w(new THREE.Vector3(0.3, 0.7, 0.6)), sonneTon: w(new THREE.Color(1.5, 1.4, 1.2)), dunstTon: w(new THREE.Color(0.52, 0.64, 0.76)), oben: w(new THREE.Color(0.1, 0.24, 0.47)),
      dunstWeite: w(4e5), kamera: w(new THREE.Vector3()), rahmen: w(new THREE.Vector4()), karte: w(null), maske: w(null), schnee: w(new THREE.Vector2(9000, 9000)), jahr: w(new THREE.Vector4(9000, 9000, 0, 0)),
      uhr: w(0), punkt: w(new THREE.Vector2()), gross: w(30), geladen: w(null), geladenAn: w(0) };
    this.feine = new Map(); this.laeuft = 0; this.fertig = false; this.tFein = 0;
  }

  /** alles laden und aufbauen; grob: Schrittweite des Netzes (Handy 4, Rechner 3), verbund: für die feinen Kacheln */
  async lade(verbund, { grob = 3, melde = () => {} } = {}) {
    this.verbund = verbund;
    const teile = [abruf(ORT + "uebersicht.json", "json"), abruf(ORT + "hoehe.gz"), abruf(ORT + "bild.jpg", "blob")]; let da = 0;
    for (const t of teile) t.then(() => melde(++da / 4), () => {});
    const [d, gz, blob] = await Promise.all(teile); if (!d || !gz || !blob) throw new Error("Karte fehlt auf dem Server");
    const [roh, bmp] = await Promise.all([entpacke(gz), createImageBitmap(blob, { imageOrientation: "flipY", colorSpaceConversion: "none" })]);
    this.d = d; const W = this.W = d.breite, Hn = this.Hn = d.hoehe, n = W * Hn, b = new Uint8Array(roh), h = this.h = new Float32Array(n);
    for (let j = 0; j < Hn; j++) { let v = 0; for (let i = 0; i < W; i++) { const k = j * W + i; v = (v + (b[k] << 8) + b[n + k]) << 16 >> 16; h[k] = v; } }
    const mitte = vZuLat((d.y + d.ny / 2) / 2 ** d.z); this.m = UMFANG * Math.cos(mitte * Math.PI / 180); this.G = this.m / 2 ** d.z; this.dx = this.G / 64;
    this.halbX = d.nx * this.G / 2; this.halbZ = d.ny * this.G / 2; this.u.rahmen.value.set(-this.halbX, -this.halbZ, 1 / (2 * this.halbX), 1 / (2 * this.halbZ));
    await pause(); this.umriss(); await this.macheKarte(); melde(0.9); await pause();
    this.macheLand(bmp, grob); this.macheFels(); this.macheRaum(); this.macheFahnen(); this.fertig = true; melde(1);
  }

  geoZuOrt(lat, lon) { const n = 2 ** this.d.z; return { x: (lonZuU(lon) * n - this.d.x) * this.G - this.halbX, z: (latZuV(lat) * n - this.d.y) * this.G - this.halbZ }; }
  ortZuGeo(x, z) { const n = 2 ** this.d.z; return { lat: vZuLat(((z + this.halbZ) / this.G + this.d.y) / n), lon: (((x + this.halbX) / this.G + this.d.x) / n) * 360 - 180 }; }
  /** echte Höhe (m) am Ort, ohne Überhöhung */
  hoehe(x, z) {
    const fx = Math.min(this.W - 1.001, Math.max(0, (x + this.halbX) / this.dx)), fy = Math.min(this.Hn - 1.001, Math.max(0, (z + this.halbZ) / this.dx)), i = Math.floor(fx), j = Math.floor(fy), a = fx - i, b = fy - j, k = j * this.W + i, h = this.h;
    return (h[k] * (1 - a) + h[k + 1] * a) * (1 - b) + (h[k + this.W] * (1 - a) + h[k + this.W + 1] * a) * b;
  }
  umriss() {
    const N = 2048, r = this.radien = new Float32Array(N + 1), a = this.halbX * 0.985, b = this.halbZ * 0.985, p = 3.4;
    for (let i = 0; i <= N; i++) { const t = i / N * 2 * Math.PI, c = Math.abs(Math.cos(t)) / a, s = Math.abs(Math.sin(t)) / b; r[i] = (c ** p + s ** p) ** (-1 / p) * (0.955 + 0.045 * wellig(t, 1) - 0.0); }
  }
  /** Abstand der Küstenlinie vom Mittelpunkt in Richtung (x, z) */
  randBei(x, z) { const f = (Math.atan2(z, x) / (2 * Math.PI) + 1) % 1 * 2048, i = Math.floor(f); return this.radien[i] + (this.radien[Math.min(2048, i + 1)] - this.radien[i]) * (f - i); }

  async macheKarte() {
    const { W, Hn, h } = this, Q = 4, w = Math.ceil(W / Q), hh = Math.ceil(Hn / Q); let g = new Float32Array(w * hh), t = new Float32Array(w * hh);
    for (let j = 0; j < hh; j++) for (let i = 0; i < w; i++) g[j * w + i] = h[Math.min(Hn - 1, j * Q) * W + Math.min(W - 1, i * Q)];
    for (let r = 0; r < 2; r++) {                                                  // zweimal Kasten über ± 4 Zellen ≈ 3 km Umkreis
      for (let j = 0; j < hh; j++) for (let i = 0; i < w; i++) { let s = 0; for (let k = -4; k <= 4; k++) s += g[j * w + Math.min(w - 1, Math.max(0, i + k))]; t[j * w + i] = s / 9; }
      for (let j = 0; j < hh; j++) for (let i = 0; i < w; i++) { let s = 0; for (let k = -4; k <= 4; k++) s += t[Math.min(hh - 1, Math.max(0, j + k)) * w + i]; g[j * w + i] = s / 9; }
    }
    const aus = new Uint8Array(W * Hn * 4), byte = (v) => v < 0 ? 0 : v > 255 ? 255 : v, f = 127.5 / STEIL / (2 * this.dx);
    for (let j = 0; j < Hn; j++) {
      if (j % 300 === 299) await pause();
      const o = j > 0 ? -W : 0, u = j < Hn - 1 ? W : 0, z = j * this.dx - this.halbZ, gj = Math.min(hh - 1.001, j / Q), J = Math.floor(gj), bj = gj - J;
      for (let i = 0; i < W; i++) {
        const k = j * W + i, q = k * 4, gi = Math.min(w - 1.001, i / Q), I = Math.floor(gi), ai = gi - I, m = J * w + I;
        aus[q] = byte(127.5 + (h[k + (i < W - 1 ? 1 : 0)] - h[k - (i > 0 ? 1 : 0)]) * f); aus[q + 1] = byte(127.5 + (h[k + u] - h[k + o]) * f);
        const mittel = (g[m] * (1 - ai) + g[m + 1] * ai) * (1 - bj) + (g[m + w] * (1 - ai) + g[m + w + 1] * ai) * bj;
        aus[q + 2] = byte(127.5 + (h[k] - mittel) * 0.16);
        const x = i * this.dx - this.halbX; aus[q + 3] = byte(127.5 + (this.randBei(x, z) - Math.hypot(x, z)) / RANDWEITE * 127.5);
      }
    }
    const tex = new THREE.DataTexture(aus, W, Hn, THREE.RGBAFormat); tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.anisotropy = 4; tex.needsUpdate = true;
    this.u.karte.value = tex;
    const M = this.maske = new THREE.DataTexture(new Uint8Array(this.d.nx * 4 * this.d.ny * 4), this.d.nx * 4, this.d.ny * 4, THREE.RedFormat); M.unpackAlignment = 1; M.needsUpdate = true; this.u.maske.value = M;
  }
  /** Schon geladenes Gelände zeigen. geladen: js/ohnenetz.js; Rückgabe: Ist überhaupt etwas geladen? */
  zeigeGeladen(geladen, an) {
    const b = this.d.nx * 16, h = this.d.ny * 16; let t = this.u.geladen.value;
    if (!t) { t = new THREE.DataTexture(new Uint8Array(b * h), b, h, THREE.RedFormat); t.unpackAlignment = 1; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; this.u.geladen.value = t; geladen.nr = -1; }
    if (geladen.maske(this.d, t.image.data)) t.needsUpdate = true; this.u.geladenAn.value = an && geladen.anzahl ? 1 : 0; return geladen.anzahl > 0;
  }
  landMaterial(bild, stufe, hang = null) {
    const m = new THREE.ShaderMaterial({ vertexShader: LAND_V, fragmentShader: LAND_F, uniforms: { ...this.u, bild: { value: bild }, stufe: { value: stufe }, hang: { value: hang }, nachbar: { value: new THREE.Vector4() } } });
    if (hang) m.defines.FEIN = 1; return m;
  }
  macheLand(bmp, s) {
    const bild = new THREE.Texture(bmp); bild.flipY = false; bild.colorSpace = THREE.SRGBColorSpace; bild.anisotropy = 8; bild.needsUpdate = true; bild.onUpdate = () => bmp.close(); this.bild = bild;
    // Netz in Blöcken, damit beim Hineinzoomen nur gezeichnet wird, was im Bild ist
    const { W, Hn, h, dx } = this, B = 128, mat = this.landMaterial(bild, 0);
    for (let j0 = 0; j0 < Hn - 1; j0 += B) for (let i0 = 0; i0 < W - 1; i0 += B) {
      const xs = [], ys = []; for (let i = i0; i < Math.min(W - 1, i0 + B); i += s) xs.push(i); xs.push(Math.min(W - 1, i0 + B)); for (let j = j0; j < Math.min(Hn - 1, j0 + B); j += s) ys.push(j); ys.push(Math.min(Hn - 1, j0 + B));
      const nx = xs.length, ny = ys.length, pos = new Float32Array(nx * ny * 3), uv = new Float32Array(nx * ny * 2), idx = []; let hoch = 0, innen = false;
      ys.forEach((j, b) => xs.forEach((i, a) => { const k = b * nx + a, x = i * dx - this.halbX, z = j * dx - this.halbZ, y = h[j * W + i]; pos.set([x, y, z], k * 3); uv.set([i / (W - 1), 1 - j / (Hn - 1)], k * 2); hoch = Math.max(hoch, y); if (Math.hypot(x, z) < this.randBei(x, z) + 3000) innen = true; }));
      if (!innen) continue;
      for (let b = 0; b < ny - 1; b++) for (let a = 0; a < nx - 1; a++) { const k = b * nx + a; idx.push(k, k + nx, k + nx + 1, k, k + nx + 1, k + 1); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); geo.setIndex(idx);
      const mx = (xs[0] + xs[nx - 1]) / 2 * dx - this.halbX, mz = (ys[0] + ys[ny - 1]) / 2 * dx - this.halbZ; geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(mx, hoch, mz), B * dx * 0.71 + hoch * 1.5);
      this.gruppe.add(new THREE.Mesh(geo, mat));
    }
  }
  // Felskante und Unterseite: von der Küstenlinie erst fast senkrecht hinab, dann in Zacken nach innen
  macheFels() {
    const N = 1080, R = 72, KANTE = 14, pos = [], oben = [], idx = [], TIEF = 47000;
    const zufall = (i, j) => { const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return v - Math.floor(v); }, f = (t) => t * t * (3 - 2 * t);
    const rausch = (x, y) => { const i = Math.floor(x), j = Math.floor(y), a = f(x - i), b = f(y - j); return (zufall(i, j) * (1 - a) + zufall(i + 1, j) * a) * (1 - b) + (zufall(i, j + 1) * (1 - a) + zufall(i + 1, j + 1) * a) * b; };
    const grat = (x, y) => (1 - Math.abs(2 * rausch(x, y) - 1)) ** 1.6;            // Zapfen und Rippen hängen herab
    for (let j = 0; j <= R; j++) for (let i = 0; i <= N; i++) {
      const t = i % N / N * 2 * Math.PI, c = Math.cos(t), s = Math.sin(t), r0 = this.randBei(c, s), kante = Math.min(1, j / KANTE), innen = Math.max(0, (j - KANTE) / (R - KANTE));
      const rippe = 0.5 + 0.5 * wellig(t * 5.3, 2.2 + kante * 0.35), rho = (1 - 0.022 * kante ** 1.4 * (0.35 + 0.9 * rippe)) * (1 - innen), x = c * r0 * rho, z = s * r0 * rho;
      const bauch = (1 - rho ** 2.1) ** 0.72, zapfen = 0.55 * grat(x / 52000 + 3.1, z / 52000 + 1.7) + 0.42 * grat(x / 24000 + 9.2, z / 24000 + 4.4) + 0.16 * grat(x / 9000 + 5.5, z / 9000 + 8.1);
      const y = j === 0 ? 0 : -(8500 * kante * (0.8 + 0.35 * rippe) + TIEF * bauch * (0.22 + 1.15 * zapfen) * Math.min(1, innen * 9));
      pos.push(x, y, z); oben.push(this.hoehe(c * r0, s * r0) * (1 - Math.min(1, kante * 1.3)));
    }
    for (let j = 0; j < R; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + N + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute("oben", new THREE.Float32BufferAttribute(oben, 1)); geo.setIndex(idx); geo.computeVertexNormals();
    const nn = geo.attributes.normal; for (let j = 0; j <= R; j++) { const a = j * (N + 1), b = a + N, x = nn.getX(a) + nn.getX(b), y = nn.getY(a) + nn.getY(b), z = nn.getZ(a) + nn.getZ(b), l = Math.hypot(x, y, z) || 1; nn.setXYZ(a, x / l, y / l, z / l); nn.setXYZ(b, x / l, y / l, z / l); }
    this.fels = new THREE.Mesh(geo, new THREE.ShaderMaterial({ vertexShader: FELS_V, fragmentShader: FELS_F, uniforms: this.u, side: THREE.DoubleSide })); this.fels.frustumCulled = false; this.gruppe.add(this.fels);
  }
  macheRaum() {
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.raum = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: this.u, depthTest: false, depthWrite: false, fragmentShader: RAUM_F,
      vertexShader: "varying vec3 vStrahl; void main() { vec2 p = position.xy / vec2(projectionMatrix[0][0], projectionMatrix[1][1]); vStrahl = transpose(mat3(viewMatrix)) * vec3(p, -1.0); gl_Position = vec4(position.xy, 0.0, 1.0); }" }));
    this.raum.frustumCulled = false; this.raum.renderOrder = -10; this.szene.add(this.raum);
  }
  macheFahnen() {
    const pos = [], idx = [], viereck = (z, ...p) => { const k = pos.length / 3; for (const [x, y] of p) pos.push(x, y, z); idx.push(k, k + 1, k + 2, k, k + 2, k + 3); };
    viereck(0, [-0.022, 0], [0.022, 0], [0.018, 1], [-0.018, 1]);
    for (let i = 0; i < 8; i++) { const a = 0.018 + 0.632 * i / 8, b = 0.018 + 0.632 * (i + 1) / 8; viereck(1, [a, 0.58], [b, 0.58], [b, 1], [a, 1]); }
    for (let i = 0; i < 28; i++) { const a = i / 28 * 2 * Math.PI, b = (i + 1) / 28 * 2 * Math.PI, r = 0.8; viereck(2, [Math.cos(a) * r, Math.sin(a) * r], [Math.cos(a), Math.sin(a)], [Math.cos(b), Math.sin(b)], [Math.cos(b) * r, Math.sin(b) * r]); }
    const P = this.plaetze = [];
    for (const g of this.d.gebiete) {
      g.startplaetze.forEach((s, nr) => P.push({ ...s, art: "start", gebiet: g.id, gebietName: g.name, nr }));
      g.landeplaetze.forEach((s, nr) => P.push({ ...s, art: "lande", gebiet: g.id, gebietName: g.name, nr }));
    }
    const geo = new THREE.InstancedBufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.instanceCount = P.length;
    const ort = new Float32Array(P.length * 3), art = this.fahnenArt = new Float32Array(P.length * 4), ton = new Float32Array(P.length * 3), START = new THREE.Color("#ff6a14"), LANDE = new THREE.Color("#1f8fff");
    P.forEach((p, i) => { Object.assign(p, this.geoZuOrt(p.lat, p.lon)); p.y = this.hoehe(p.x, p.z); ort.set([p.x, p.y, p.z], i * 3); art.set([p.art === "start" ? 1 : 0.74, (i * 0.618) % 1, 0, p.art === "start" ? 0 : 1], i * 4); (p.art === "start" ? START : LANDE).toArray(ton, i * 3); });
    geo.setAttribute("ort", new THREE.InstancedBufferAttribute(ort, 3)); geo.setAttribute("art", new THREE.InstancedBufferAttribute(art, 4)); geo.setAttribute("ton", new THREE.InstancedBufferAttribute(ton, 3)); this.fahnenGeo = geo;
    const mat = (deck, opt) => new THREE.ShaderMaterial({ vertexShader: FAHNE_V, fragmentShader: FAHNE_F, uniforms: { ...this.u, deck: { value: deck } }, defines: { TIEFE_ECKE: 1 }, side: THREE.DoubleSide, toneMapped: false, transparent: true, ...opt });
    // zuerst verdeckte Fähnchen blass (hinter einem Berg), dann die sichtbaren
    for (const [deck, opt, nr] of [[0.28, { depthFunc: THREE.GreaterDepth, depthWrite: false }, 5], [1, {}, 6]]) { const m = new THREE.Mesh(geo, mat(deck, opt)); m.frustumCulled = false; m.renderOrder = nr; this.gruppe.add(m); }
  }
  /** gewähltes Fähnchen hervorheben (Nummer in plaetze) */
  waehle(nr) { this.plaetze.forEach((_, i) => { this.fahnenArt[i * 4 + 2] = i === nr ? 1 : 0; }); this.fahnenGeo.attributes.art.needsUpdate = true; }

  /** Licht und Jahreszeit: sonne { richtung, hoehe } in Grad, schnee { nord, sued }, gruen { wiese, laub, herbst } */
  setzeTag(sonne, schnee, gruen) {
    const h = Math.max(17, sonne.hoehe) * Math.PI / 180, r = sonne.richtung * Math.PI / 180, warm = Math.max(0, Math.min(1, (34 - sonne.hoehe) / 30));
    this.u.sonne.value.set(Math.sin(r) * Math.cos(h), Math.sin(h), -Math.cos(r) * Math.cos(h));
    const kraft = 1.5 / Math.max(0.55, Math.sin(h) + 0.12); this.u.sonneTon.value.setRGB(kraft, kraft * (0.93 - 0.2 * warm), kraft * (0.82 - 0.42 * warm));
    this.u.dunstTon.value.setRGB(0.52 + 0.14 * warm, 0.64 - 0.05 * warm, 0.76 - 0.16 * warm); this.u.oben.value.setRGB(0.1, 0.24 - 0.04 * warm, 0.47 - 0.08 * warm);
    this.u.schnee.value.set(schnee.nord, schnee.sued); this.u.jahr.value.set(gruen.wiese, gruen.laub, gruen.herbst, 0);
  }

  // ---- feine Kacheln in der Nähe
  /** welche Kacheln die Kamera braucht: nah z13, mittel z12, nur was im Bild liegt; die nächsten zuerst */
  feinWunsch(kam, hoechstens, nah, mittel) {
    const o = kam.position, u = this.u.ueb.value, G2 = this.G / 2, l = [], kugel = this._k || (this._k = new THREE.Sphere()), bild = this._f || (this._f = new THREE.Frustum()), mat = this._m || (this._m = new THREE.Matrix4());
    bild.setFromProjectionMatrix(mat.multiplyMatrices(kam.projectionMatrix, kam.matrixWorldInverse));
    const kachel = (z, i, j) => {
      const n = 2 ** (z - this.d.z), g = this.G / n; if (i < 0 || j < 0 || i >= this.d.nx * n || j >= this.d.ny * n) return null;
      const x = (i + 0.5) * g - this.halbX, zz = (j + 0.5) * g - this.halbZ, h = this.hoehe(x, zz) * u, d = Math.max(0, Math.hypot(x - o.x, h - o.y, zz - o.z) - g * 0.6);
      kugel.center.set(x, h, zz); kugel.radius = g * 0.71 + 900 * u; if (!bild.intersectsSphere(kugel)) return { d, fort: true };
      const X = this.d.x * n + i, Y = this.d.y * n + j, ord = this.verbund.ordner(z, X, Y); return ord && { z, x: X, y: Y, i, j, n, g, d, o: ord, key: `${z}/${X}/${Y}` };
    };
    const mx = Math.floor((o.x + this.halbX) / G2), mz = Math.floor((o.z + this.halbZ) / G2), k = Math.ceil(mittel / G2);
    if (o.y > mittel + 9000 * u) return l;
    for (let j = mz - k; j <= mz + k; j++) for (let i = mx - k; i <= mx + k; i++) {
      const a = kachel(12, i, j); if (!a || a.fort || a.d > mittel) continue;
      let selbst = a.d > nah; if (!selbst) for (let q = 0; q < 4; q++) { const c = kachel(13, i * 2 + (q & 1), j * 2 + (q >> 1)); if (!c || (!c.fort && c.d > nah)) selbst = true; else if (!c.fort) l.push(c); }
      if (selbst) l.push(a);
    }
    return l.sort((a, b) => a.d - b.d).slice(0, hoechstens);
  }
  /** feine Kacheln nachladen und alte vergessen; hoechstens: Zahl der Kacheln im Speicher */
  fein(kam, jetzt, { hoechstens = 40, nah = 22000, mittel = 70000 } = {}) {
    if (jetzt < this.tFein) return; this.tFein = jetzt + 180;
    const l = this.feinWunsch(kam, hoechstens, nah, mittel), soll = new Set(l.map((k) => k.key));
    for (const k of l) { let f = this.feine.get(k.key); if (f && f.fehler && jetzt > f.fehler) { this.feine.delete(k.key); f = null; } if (!f && this.laeuft < 4) this.ladeFein(k); }
    const fertigAlle = l.every((k) => this.feine.get(k.key)?.netz || this.feine.get(k.key)?.fehler);
    // Alte erst weg, wenn die neuen stehen (sonst blitzt das grobe Bild auf); bei zu vielen die fernsten zuerst
    const alte = [...this.feine.values()].filter((f) => f.netz && !soll.has(f.k.key)); if (!alte.length) return;
    if (fertigAlle) alte.forEach((f) => this.feinWeg(f));
    else if (this.feine.size > hoechstens * 1.6) alte.sort((a, b) => b.zeit - a.zeit).slice(0, 6).forEach((f) => this.feinWeg(f));
  }
  async ladeFein(k) {
    const f = { k, zeit: performance.now() }; this.feine.set(k.key, f); this.laeuft++;
    try {
      const [hb, bb] = await Promise.all([abruf(`${k.o}h/${k.key}.u16`), abruf(`${k.o}bild/${k.key}.jpg`, "blob")]); if (!hb || !bb) throw new Error("fehlt");
      const bmp = await createImageBitmap(bb, { imageOrientation: "flipY", colorSpaceConversion: "none" });
      if (this.feine.get(k.key) !== f) { bmp.close(); return; }
      const d = new Uint16Array(hb), N = 65, dx = k.g / 64, x0 = k.i * k.g - this.halbX, z0 = k.j * k.g - this.halbZ, pos = [], uv = [], idx = [], hang = new Uint8Array(N * N * 4), H = (i, j) => d[Math.min(64, Math.max(0, j)) * N + Math.min(64, Math.max(0, i))] / 10 - 500;
      let hoch = 0;
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const h = H(i, j); hoch = Math.max(hoch, h); pos.push(x0 + i * dx, h, z0 + j * dx); uv.push(i / 64, 1 - j / 64);
        const wx = (Math.min(64, i + 1) - Math.max(0, i - 1)) * dx, wz = (Math.min(64, j + 1) - Math.max(0, j - 1)) * dx, q = ((64 - j) * N + i) * 4;
        hang[q] = Math.max(0, Math.min(255, 127.5 + (H(i + 1, j) - H(i - 1, j)) / wx / STEIL * 127.5)); hang[q + 1] = Math.max(0, Math.min(255, 127.5 + (H(i, j + 1) - H(i, j - 1)) / wz / STEIL * 127.5)); hang[q + 3] = 255;
      }
      for (let j = 0; j < 64; j++) for (let i = 0; i < 64; i++) { const a = j * N + i; idx.push(a, a + N, a + N + 1, a, a + N + 1, a + 1); }
      // Saum rundum: schließt nach oben und unten an das grobe Netz an, wo daneben keine feine Kachel liegt (Nachbarn: maskiere)
      const saum = new Array(pos.length / 3 * 2).fill(0);
      for (const [seite, ort] of [[1, (q) => q], [2, (q) => q * N + 64], [3, (q) => 64 * N + q], [4, (q) => q * N]]) for (let q = 0; q <= 64; q++) {
        const e = ort(q), x = pos[e * 3], h = pos[e * 3 + 1], z = pos[e * 3 + 2], g = this.hoehe(x, z), c = pos.length / 3;
        for (const y of [Math.min(h, g) - 180, Math.max(h, g + 15)]) { pos.push(x, y, z); uv.push(uv[e * 2], uv[e * 2 + 1]); saum.push(seite, h); }
        if (q < 64) idx.push(c, c + 1, c + 2, c + 1, c + 3, c + 2);
      }
      const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute("saum", new THREE.Float32BufferAttribute(saum, 2)); geo.setIndex(idx);
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(x0 + k.g / 2, hoch, z0 + k.g / 2), k.g * 0.71 + hoch * 1.5);
      const bild = new THREE.Texture(bmp); bild.flipY = false; bild.colorSpace = THREE.SRGBColorSpace; bild.anisotropy = 8; bild.needsUpdate = true; bild.onUpdate = () => bmp.close();
      const ht = new THREE.DataTexture(hang, N, N, THREE.RGBAFormat); ht.magFilter = ht.minFilter = THREE.LinearFilter; ht.needsUpdate = true;
      const mat = this.landMaterial(bild, k.z, ht); mat.side = THREE.DoubleSide; f.netz = new THREE.Mesh(geo, mat); f.weg = () => { this.gruppe.remove(f.netz); geo.dispose(); mat.dispose(); bild.dispose(); ht.dispose(); };
      this.gruppe.add(f.netz); this.maskiere();
    } catch { f.fehler = performance.now() + PAUSE_NACH_FEHLER; }
    finally { this.laeuft--; this.tFein = 0; }
  }
  feinWeg(f) { this.feine.delete(f.k.key); f.weg?.(); this.maskiere(); }
  maskiere() {
    const b = this.maske.image.data, B = this.d.nx * 4; b.fill(0);
    for (const f of [...this.feine.values()].filter((f) => f.netz).sort((a, c) => a.k.z - c.k.z)) { const s = 4 / f.k.n; for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) b[(f.k.j * s + j) * B + f.k.i * s + i] = f.k.z; }
    this.maske.needsUpdate = true;
    const M = this.d.ny * 4, an = (i, j) => i >= 0 && j >= 0 && i < B && j < M && b[j * B + i] > 0;            // Nachbar überall fein? (Norden, Osten, Süden, Westen)
    for (const f of this.feine.values()) if (f.netz) {
      const s = 4 / f.k.n, x = f.k.i * s, y = f.k.j * s, alle = (g) => { for (let q = 0; q < s; q++) if (!g(q)) return 0; return 1; };
      f.netz.material.uniforms.nachbar.value.set(alle((q) => an(x + q, y - 1)), alle((q) => an(x + s, y + q)), alle((q) => an(x + q, y + s)), alle((q) => an(x - 1, y + q)));
    }
  }

  /** Größe der Fähnchen (0 = weg … 1), k(platz, nr) → Anteil; auf der weiten Karte bleiben nur die Gebietsnamen */
  groessen(k) { let neu = false; this.plaetze.forEach((p, i) => { const g = (p.art === "start" ? 1 : 0.74) * k(p, i); if (Math.abs(this.fahnenArt[i * 4] - g) > 0.004 || (g === 0 && this.fahnenArt[i * 4] !== 0)) { this.fahnenArt[i * 4] = g; neu = true; } }); if (neu) this.fahnenGeo.attributes.art.needsUpdate = true; }

  vorZeichnen(kamera, breite, hoehe, uhr, grossPx) {
    this.u.kamera.value.copy(kamera.position); this.u.punkt.value.set(1 / breite, 1 / hoehe); this.u.uhr.value = uhr; this.u.gross.value = grossPx;
  }
  entferne() {
    for (const f of [...this.feine.values()]) f.weg?.(); this.feine.clear();
    this.szene.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); this.bild?.dispose(); this.u.karte.value?.dispose(); this.maske?.dispose(); this.u.geladen.value?.dispose(); this.fertig = false;
  }
}
