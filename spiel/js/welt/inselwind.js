// inselwind.js – Windpfeile über der ganzen Insel (Alex, 02.01.2027): in den Tälern der Talwind, sonst der Wind in einer gewählten Höhe.
// Damit die Insel sichtbar bleibt: Pfeile in festem Abstand auf dem BILDSCHIRM (beim Hineinzoomen kommen neue dazu), halb durchsichtig, und keiner dort,
// wo der Berg höher ist als die gewählte Höhe. Länge und Farbe = Stärke; alle Höhen an einer Stelle liefert schichten(). Daten: kacheln/uebersicht/talwind.gz (werkzeug/inselwind.mjs); fehlt sie, gibt es nur die Höhen.
import * as THREE from "../../vendor/three.module.js";
import { abruf } from "./abruf.js";
import { entpacke } from "./insel.js";

const VIELE = 900, F = 8, TALHOEHE = 60, HOEHEN = [500, 1000, 1500, 2000, 2500, 3000, 4000];
/** Farbskala [km/h, Farbe]. Jede Stufe ist dunkler als die vorige, so bleibt die Reihenfolge auch bei Farbsehschwäche lesbar */
export const WINDFARBEN = [[5, "#f4f8ff"], [15, "#ffe45c"], [25, "#ffa21f"], [35, "#f0431c"], [50, "#a3126f"]];
const RGB = WINDFARBEN.map(([v, f]) => [v, ...[1, 3, 5].map((i) => parseInt(f.slice(i, i + 2), 16))]);
/** Farbe zu einer Windgeschwindigkeit: [r, g, b] 0 … 255 */
export function windfarbe(kmh) { let i = 1; while (i < RGB.length - 1 && kmh > RGB[i][0]) i++; const a = RGB[i - 1], b = RGB[i], t = Math.min(1, Math.max(0, (kmh - a[0]) / (b[0] - a[0]))); return [1, 2, 3].map((c) => a[c] + (b[c] - a[c]) * t); }
/** Talwind in der Höhe h (0 = Talboden, 1 = Kammhöhe), wie talprofil in kern/luft/feld.js: unten voll, zur Kammhöhe hin aus */
const glatt = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const profil = (h, s) => { const k = Math.min(1, s / 6); return 1 - glatt(0.12 + 0.28 * k, 0.50 + 0.42 * k, h); };

const FARBE = new THREE.Color();

export class Inselwind {
  /** karte: Karte3D (Insel, Kamera, sichtbar) */
  constructor(karte) {
    this.K = karte; this.I = karte.insel; this.hoehe = null; this.wetter = null; this.tal = null; this.stufen = []; this.n = 0; this.tNeu = 0; this.alt = ""; this.liste = [];
    // Pfeil der Länge 1 in der Ebene, Spitze bei +x; dunkler Saum zuerst, heller Kern darüber (gleiche Ebene, darum ohne Tiefenspeicher)
    const form = (m) => { const s = 0.075 + m, k = 0.19 + m * 1.5, L = 0.5 + m * 1.6, a = 0.5 - 0.36 - m * 0.4, H = -0.5 - m; return [[H, -s], [a, -s], [a, s], [H, -s], [a, s], [H, s], [a, -k], [L, 0], [a, k]]; };
    const pos = [], saum = []; for (const [m, d] of [[0.045, 1], [0, 0]]) for (const [x, z] of form(m)) { pos.push(x, 0, z); saum.push(d); }
    const g = this.geo = new THREE.InstancedBufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("saum", new THREE.Float32BufferAttribute(saum, 1));
    this.ort = new THREE.InstancedBufferAttribute(new Float32Array(VIELE * 4), 4).setUsage(THREE.DynamicDrawUsage); this.art = new THREE.InstancedBufferAttribute(new Float32Array(VIELE * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute("ort", this.ort); g.setAttribute("art", this.art); this.ton = new THREE.InstancedBufferAttribute(new Float32Array(VIELE * 3), 3).setUsage(THREE.DynamicDrawUsage); g.setAttribute("ton", this.ton); g.instanceCount = 0;
    // ort: x, y (überhöht), z, Drehung; art: Länge (m), Deckung, –, Breite (m); ton: Farbe nach Stärke
    this.stoff = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: "#include <common>\n#include <logdepthbuf_pars_vertex>\nattribute vec4 ort, art; attribute float saum; attribute vec3 ton; varying float vSaum, vDeckung; varying vec3 vTon;\nvoid main() { float c = cos(ort.w), s = sin(ort.w); vec2 p = vec2(position.x * art.x, position.z * art.w); if (position.x > 0.1) p.x = 0.5 * art.x + (position.x - 0.5) * art.w * 1.25; vec3 w = ort.xyz + vec3(c * p.x - s * p.y, 0., s * p.x + c * p.y); vSaum = saum; vDeckung = art.y; vTon = ton; gl_Position = projectionMatrix * modelViewMatrix * vec4(w, 1.);\n#include <logdepthbuf_vertex>\n}",
      fragmentShader: "#include <common>\n#include <logdepthbuf_pars_fragment>\nvarying float vSaum, vDeckung; varying vec3 vTon;\nvoid main() {\n#include <logdepthbuf_fragment>\ngl_FragColor = vec4(mix(vTon, vec3(0.01, 0.03, 0.06), vSaum), vDeckung * mix(0.95, 0.55, vSaum));\n#include <colorspace_fragment>\n}" });
    const m = this.netz = new THREE.Mesh(g, this.stoff); m.frustumCulled = false; m.renderOrder = 6; m.visible = false; this.I.gruppe.add(m);
    this.lade = abruf("kacheln/uebersicht/talwind.gz").then((b) => entpacke(b)).then((b) => this.baue(new Uint8Array(b)), () => { this.ohneTal = true; });
  }
  /** Stufen wie eine Bildpyramide: je Stufe zählt von vier Feldern das mit dem stärksten Talwind */
  baue(b) {
    const nx = this.I.d.nx * F, ny = this.I.d.ny * F; if (b.length !== nx * ny * 6) { this.ohneTal = true; return; } this.tal = b; let L = new Int32Array(nx * ny).fill(-1), w = nx, h = ny;
    for (let k = 0; k < nx * ny; k++) if (b[k * 6 + 3]) L[k] = k; const s = (k) => (k < 0 ? -1 : Math.hypot(b[k * 6] - 128, b[k * 6 + 1] - 128)); this.stufen = [{ L, w, h }];
    for (let q = 0; q < 6; q++) { const W = Math.ceil(w / 2), H = Math.ceil(h / 2), N = new Int32Array(W * H).fill(-1); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = L[j * w + i], z = (j >> 1) * W + (i >> 1); if (s(k) > s(N[z])) N[z] = k; } this.stufen.push({ L: L = N, w: w = W, h: h = H }); }
    this.tNeu = 0; this.alt = "";
  }
  /** hoehe: null (aus), "tal" oder Meter; wetter: { hoch(lat, lon, y) → { grad, kmh }, tal: Stärke des Talwinds 0…1, key } */
  setze(hoehe, wetter) { this.hoehe = wetter ? hoehe : null; this.wetter = wetter; this.netz.visible = this.hoehe != null; this.alt = ""; this.tNeu = 0; if (!this.netz.visible) this.liste = []; }
  /** Pfeil am Bildpunkt (px, py), höchstens r Pixel daneben */
  unter(px, py, r = 42) { let best = null, d = r; for (const p of this.liste) { const q = Math.hypot(p.sx - px, p.sy - py); if (q < d) { d = q; best = p; } } return best; }
  /** Stelle auf der Insel ohne Pfeil (Berg höher als die gewählte Höhe …): Talfeld darunter oder −1 */
  feldBei(x, z) { const S = this.stufen[0], g = this.I.G / F, i = Math.floor((x + this.I.halbX) / g), j = Math.floor((z + this.I.halbZ) / g); return S && i >= 0 && j >= 0 && i < S.w && j < S.h ? S.L[j * S.w + i] : -1; }
  /** Wind in allen Höhen an der Stelle (x, z) mit Talfeld k, von oben nach unten: [{ hoehe, kmh, grad (woher), unten: "Tal"|"Boden"|null }] */
  schichten(x, z, k) {
    const t = k >= 0 ? this.talfeld(k) : null, tal = t && t.tief >= 200, boden = tal ? t.boden : Math.max(0, this.I.hoehe(x, z)), Y = HOEHEN.filter((h) => h > boden + 150).map((h) => [h, h, null]).reverse();
    if (typeof this.hoehe === "number" && !HOEHEN.includes(this.hoehe) && this.hoehe > boden) Y.push([this.hoehe, this.hoehe, null]); Y.push([Math.round(boden / 10) * 10, boden + TALHOEHE, tal ? "Tal" : "Boden"]);
    return Y.map(([hoehe, y, unten]) => { const w = this.windBei(x, z, y, t); return { hoehe, unten, kmh: Math.hypot(w.x, w.z) * 3.6, grad: (Math.atan2(-w.x, w.z) * 180 / Math.PI + 360) % 360, gewaehlt: unten ? this.hoehe === "tal" : this.hoehe === hoehe }; });
  }
  /** Talfeld k: Ort und Wind in m/s, h = Höhe über dem Meer */
  talfeld(k) { const b = this.tal, q = k * 6, nx = this.I.d.nx * F, i = k % nx, j = (k - i) / nx, g = this.I.G / F; return { x: (i + b[q + 4] / 256) * g - this.I.halbX, z: (j + b[q + 5] / 256) * g - this.I.halbZ, u: (b[q] - 128) / 14, v: (b[q + 1] - 128) / 14, boden: b[q + 2] * 16, tief: b[q + 3] * 10 }; }
  /** Wind (m/s) in der Höhe y über dem Ort, t = Talfeld in der Nähe oder null: unten im Tal der Talwind, darüber der Höhenwind (Schichten, keine Summe) */
  windBei(x, z, y, t) {
    const o = this.I.ortZuGeo(x, z), w = this.wetter.hoch(o.lat, o.lon, y), U = (w?.kmh ?? 0) / 3.6, g = (w?.grad ?? 0) * Math.PI / 180, a = { x: -Math.sin(g) * U, z: Math.cos(g) * U }; if (!t || t.tief < 200) return a;
    const k = this.wetter.tal, s = Math.hypot(t.u, t.v) * k, p = profil((y - t.boden) / t.tief, s); return { x: a.x * (1 - p) + t.u * k * p, z: a.z * (1 - p) + t.v * k * p };
  }
  zeichne(jetzt) {
    if (this.hoehe == null || !this.netz.visible) return; const K = this.K, I = this.I, ist = K.ist, key = [ist.x, ist.z, ist.a, ist.g * 1e5, ist.n * 1e5, innerWidth, innerHeight].map(Math.round).join(); if (key === this.alt || jetzt < this.tNeu) return; this.alt = key; this.tNeu = jetzt + 110;
    const H = innerHeight, W = innerWidth, kam = K.kam, px = 2 * Math.tan(kam.fov * Math.PI / 360) / H, schmal = Math.min(W, H) < 560, abstand = (schmal ? 58 : 78) * px * ist.a, feld = I.G / F, s = Math.max(0, Math.round(Math.log2(abstand / feld))), g = feld * 2 ** s, u = I.u.ueb.value, tal = this.hoehe === "tal", P = this._p ||= new THREE.Vector3(), o = kam.position, oy = I.gruppe.position.y; let n = 0, summe = 0, max = 0; this.liste = []; const eng = (schmal ? 40 : 54) * (tal ? 1 : 0), fach = new Map();      // in Tälern liegen die stärksten Felder zweier Nachbarn oft dicht beieinander: dann nur einer
    const St = this.stufen[Math.min(s, this.stufen.length - 1)], nx = Math.ceil(2 * I.halbX / g), ny = Math.ceil(2 * I.halbZ / g);
    for (let j = 0; j < ny && n < VIELE; j++) for (let i = 0; i < nx && n < VIELE; i++) {
      const k = St && i < St.w && j < St.h ? St.L[j * St.w + i] : -1, t = k >= 0 ? this.talfeld(k) : null; if (tal && !t) continue; const x = tal ? t.x : (i + 0.5) * g - I.halbX, z = tal ? t.z : (j + 0.5) * g - I.halbZ; if (Math.hypot(x, z) > I.randBei(x, z) - 1500) continue;
      const boden = I.hoehe(x, z), y = tal ? t.boden + TALHOEHE : this.hoehe; if (!tal && boden > y - 40) continue; const yy = Math.max(boden, y) * u + 120;
      P.set(x, yy + oy, z).project(kam); if (P.z > 1 || Math.abs(P.x) > 1.08 || Math.abs(P.y) > 1.08) continue; if (ist.n < 1.1 && !K.sichtbar({ x, z, y: Math.max(boden, y) })) continue;
      if (eng) { const sx = (P.x + 1) * W / 2, sy = (1 - P.y) * H / 2, a = Math.floor(sx / eng), b = Math.floor(sy / eng); let zuNah = false; for (let q = 0; q < 9 && !zuNah; q++) for (const [c, d] of fach.get(`${a + q % 3 - 1},${b + Math.floor(q / 3) - 1}`) || []) if (Math.hypot(c - sx, (d - sy) * 1.4) < eng) { zuNah = true; break; } if (zuNah) continue; const f = `${a},${b}`; if (fach.has(f)) fach.get(f).push([sx, sy]); else fach.set(f, [[sx, sy]]); }
      const w = this.windBei(x, z, y, t), U = Math.hypot(w.x, w.z) * 3.6; if (U < 2) continue; const d = Math.hypot(o.x - x, o.y - oy - yy, o.z - z) * px, L = Math.min(schmal ? 40 : 52, 12 + U * 0.95); summe += U; if (U > max) max = U;
      this.ort.setXYZW(n, x, yy, z, Math.atan2(w.z, w.x)); this.art.setXYZW(n, L * d, 0.9, 0, (schmal ? 17 : 21) * d); const c = windfarbe(U); FARBE.setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace); this.ton.setXYZ(n, FARBE.r, FARBE.g, FARBE.b); n++;
      this.liste.push({ sx: (P.x + 1) * W / 2, sy: (1 - P.y) * H / 2, x, z, yy, k });
    }
    this.geo.instanceCount = n; this.ort.needsUpdate = this.art.needsUpdate = this.ton.needsUpdate = true; this.n = n; this.mittel = n ? summe / n : 0; this.max = max;
  }
  entferne() { this.netz.removeFromParent(); this.geo.dispose(); this.stoff.dispose(); }
}
