// schirm3d.js – Kappe, Leinen, Tragegurte und Pilot aus der Geometrie des Flugmodells (Körperachsen: x rechts, y oben,
// z hinten; Ursprung = Schwerpunkt). Die Kappe folgt dem Zustand: Bremse zieht die Hinterkante herunter, eingeklappte
// Stücke falten die Eintrittskante unter die Fläche. Kein Markendesign: eigene Farben.
// Claude 26.12.2026: Leinen nach echten Durchmessern (deckend nur so weit, wie sie einen Bildpunkt wirklich füllen),
// Zweileiner mit vierstufiger Kaskade, Tragegurte mit Maillons und Bremsrolle, Pilot im Liegegurtzeug mit Armen an den Bremsen.
import * as THREE from "../../vendor/three.module.js";
import { wolkenSchattenGLSL, dunstTonGLSL } from "./himmel.js";
import { bergLichtGLSL } from "./bergschatten.js";
import { Pilotfigur, figurMasse, fernNetze, verbinde, bilder, farbton, beuge, feste, griffschlaufe, KNOTEN, STEH_KARABINER } from "./pilotfigur.js";
import { Rettung3D } from "./rettung3d.js";
import { glatt } from "../kern/mathe.js";

const P_OBEN = 11, P_UNTEN = 9;          // Profilpunkte oben (Hinterkante → Nase) und unten (Nase → Hinterkante)
const P = P_OBEN + P_UNTEN;
const DICKE = 0.16;

function profil() {
  // NACA-artige Dicke, leichte Wölbung; x von 0 (Nase) bis 1 (Hinterkante)
  const yt = (x) => 5 * DICKE * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
  const yc = (x) => (x < 0.35 ? 0.03 * (0.7 * x - x * x) / 0.1225 : 0.03 * (0.3 + 0.7 * x - x * x) / 0.4225);
  const pts = [];
  for (let k = 0; k < P_OBEN; k++) { const x = 0.5 * (1 + Math.cos(Math.PI * k / (P_OBEN - 1))); pts.push({ x, y: yc(x) + yt(x), oben: true }); }
  for (let k = 1; k <= P_UNTEN; k++) { const x = 0.5 * (1 - Math.cos(Math.PI * k / P_UNTEN)); pts.push({ x, y: yc(x) - yt(x) * 0.85, oben: false }); }
  return pts;
}

// Kappe: Tuch ist durchscheinend – von der Schattenseite leuchtet es im Gegenlicht (sonst wäre die Unterseite fast schwarz).
// Zellen (Anzahl wie beim echten Schirm): Das Tuch wölbt sich zwischen den Rippen, an den Rippen eine Naht, vorn unten die
// Eintrittsöffnungen. Farbflächen je Bildpunkt aus Spannweite und Tiefe, senkrechte Grenzen liegen auf Rippen.
const KAPPE_VERT = /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec2 ort;          // x: Zelle (0 … Anzahl), y: Profiltiefe (oben 0 … 1, unten 0 … −1)
attribute vec3 quer;         // Richtung der Spannweite (Körperachsen)
${wolkenSchattenGLSL(true)}
${bergLichtGLSL}
varying float vSonne;
varying vec2 vOrt;
varying vec3 vN;
varying vec3 vQuer;
varying vec3 vWelt;
void main() {
  vOrt = ort;
  vWelt = (modelMatrix * vec4(position, 1.0)).xyz;
  vSonne = (1.0 - 0.88 * wolkenDeckung(vWelt)) * bergLicht(vWelt).x;
  vN = normalize(mat3(modelMatrix) * normal);
  vQuer = normalize(mat3(modelMatrix) * quer);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}`;
const KAPPE_FRAG = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 sonneRichtung;
uniform vec3 sonneFarbe;
uniform vec3 himmelFarbe;
uniform vec3 farbeA;
uniform vec3 farbeB;
uniform vec3 farbeC;
uniform float muster;
uniform float zellen;
uniform float deckkraft;
uniform vec3 dunstFarbe;
uniform float dunstWeiteNah;
uniform float dunstSkala;
uniform float dunstBoden;
${dunstTonGLSL}
varying float vSonne;
varying vec2 vOrt;
varying vec3 vN;
varying vec3 vQuer;
varying vec3 vWelt;
void main() {
  #include <logdepthbuf_fragment>
  float zelle = clamp(vOrt.x, 0.0, zellen - 0.001), ph = fract(zelle), x = abs(vOrt.y);
  float unten = step(vOrt.y, 0.0), u = abs((floor(zelle) + 0.5) / zellen * 2.0 - 1.0), us = abs(vOrt.x / zellen * 2.0 - 1.0);
  // Farbflächen
  vec3 f;
  if (muster < 0.5) f = u > 0.62 ? farbeC : u > 0.5 ? farbeB : farbeA;                                   // Blöcke
  else if (muster < 1.5) { float g = us - 0.30 * x; f = g > 0.42 ? farbeC : g > 0.34 ? farbeB : farbeA; }   // schräge Flächen
  else if (muster < 2.5) f = x > 0.62 ? farbeC : x > 0.52 ? farbeB : (u > 0.8 ? farbeC : farbeA);          // hintere Hälfte farbig
  else { float g = us + 0.55 * x; f = g > 1.12 ? farbeC : g > 0.98 ? farbeB : farbeA; }                    // Pfeil
  if (x < 0.06) f = farbeB;
  f = mix(f, vec3(1.0), 0.25 * unten);                              // Untersegel heller
  // Wölbung zwischen den Rippen; verschwindet, wenn eine Zelle nur noch wenige Bildpunkte breit ist
  float fein = fwidth(vOrt.x), nah = 1.0 - smoothstep(0.12, 0.5, fein);
  vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
  float bauch = (ph - 0.5) * 2.0;
  n = normalize(n + vQuer * bauch * abs(bauch) * 0.42 * nah * smoothstep(1.0, 0.8, x));
  float nl = dot(n, sonneRichtung);
  vec3 licht = himmelFarbe * (0.55 + 0.25 * n.y) + sonneFarbe * (max(nl, 0.0) * 0.9 + max(-nl, 0.0) * 0.55) * vSonne;
  // Naht und Rippe: dunkler Strich, bei Durchlicht als Schatten der Rippe zu sehen
  float rand = min(ph, 1.0 - ph), naht = 1.0 - smoothstep(0.012, 0.03 + fein, rand);
  licht *= 1.0 - (0.18 + 0.20 * unten) * naht * nah;
  // Eintrittsöffnungen vorn unten
  float oeff = unten * smoothstep(0.012, 0.022, x) * (1.0 - smoothstep(0.050, 0.062, x)) * smoothstep(0.10, 0.18, rand);
  vec3 c = mix(f * licht, vec3(0.012, 0.013, 0.016) + f * 0.05, oeff * mix(0.55, 1.0, nah));
  float dx = (vWelt.y - cameraPosition.y) / dunstSkala, dk = abs(dx) > 1e-3 ? (1.0 - exp(-dx)) / dx : 1.0;
  c = mix(c, dunstTon(normalize(vWelt - cameraPosition)), 1.0 - exp(-length(vWelt - cameraPosition) / dunstWeiteNah * exp(-(cameraPosition.y - dunstBoden) / dunstSkala) * dk));
  gl_FragColor = vec4(c, deckkraft);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Leinen: Eine Leine von 1 mm ist aus 13 m Abstand nur ein Zwanzigstel Bildpunkt breit. Gezeichnet wird sie als Linie
// von einem Bildpunkt, deckend nur zu dem Anteil, den sie wirklich bedeckt (× VERSTAERKUNG für Glanz und Kantenkontrast,
// den das Auge an dünnen hellen Linien wahrnimmt – Annahme). Nahe Leinen (Ego-Sicht, Stammleinen) werden voll deckend.
const LEINE_VERT = /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
attribute float dicke;
uniform float pixelWinkel;
${wolkenSchattenGLSL(true)}
${bergLichtGLSL}
varying float vSonne;
varying vec3 vFarbe;
varying float vDeckung;
void main() {
  vFarbe = color;
  vec3 ort = (modelMatrix * vec4(position, 1.0)).xyz; vSonne = (1.0 - 0.88 * wolkenDeckung(ort)) * bergLicht(ort).x;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vDeckung = dicke / (max(-mv.z, 0.05) * pixelWinkel);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;
const LEINE_FRAG = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 sonneFarbe;
uniform vec3 himmelFarbe;
uniform float verstaerkung;
uniform float mindest;
varying float vSonne;
varying vec3 vFarbe;
varying float vDeckung;
void main() {
  #include <logdepthbuf_fragment>
  float a = clamp(vDeckung * verstaerkung, mindest, 1.0);
  gl_FragColor = vec4(vFarbe * (himmelFarbe * 0.7 + sonneFarbe * 0.6 * vSonne), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Körper aus Querschnitten entlang einer Mittellinie in der Ebene x = 0. Ring: {y, z, a (halbe Breite), bo, bu (halbe Dicke
// zur einen und anderen Seite der Mittellinie), e (Superellipse, 2 = Ellipse)}. „bo“ zeigt bei einer nach vorn laufenden
// Mittellinie nach oben, bei einer nach oben laufenden nach hinten.
function koerper(ringe, nU = 18, farbe = null) {
  const R = ringe.length, pos = new Float32Array((R * nU + 2) * 3), idx = [];
  const col = farbe ? new Float32Array((R * nU + 2) * 3) : null;
  for (let r = 0; r < R; r++) {
    const g = ringe[r], vor = ringe[Math.max(0, r - 1)], nach = ringe[Math.min(R - 1, r + 1)];
    let ty = nach.y - vor.y, tz = nach.z - vor.z; const l = Math.hypot(ty, tz) || 1; ty /= l; tz /= l;
    const ny = -tz, nz = ty, e = g.e || 2;
    for (let k = 0; k < nU; k++) {
      const th = 2 * Math.PI * k / nU, c = Math.cos(th), s = Math.sin(th);
      const cx = Math.sign(c) * Math.abs(c) ** (2 / e), sy = Math.sign(s) * Math.abs(s) ** (2 / e);
      const b = s >= 0 ? g.bo : g.bu, o = (r * nU + k) * 3;
      pos[o] = g.a * cx; pos[o + 1] = g.y + b * sy * ny; pos[o + 2] = g.z + b * sy * nz;
      if (col) col.set(farbe(g.quelle ?? r, s, c), o);
    }
  }
  for (let r = 0; r < R - 1; r++) for (let k = 0; k < nU; k++) {
    const a = r * nU + k, b = r * nU + (k + 1) % nU;
    idx.push(a, a + nU, b, b, a + nU, b + nU);
  }
  const k0 = R * nU, k1 = k0 + 1;          // Deckel vorn und hinten
  pos.set([0, ringe[0].y, ringe[0].z], k0 * 3); pos.set([0, ringe[R - 1].y, ringe[R - 1].z], k1 * 3);
  for (let k = 0; k < nU; k++) { idx.push(k0, k, (k + 1) % nU); idx.push(k1, (R - 1) * nU + (k + 1) % nU, (R - 1) * nU + k); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  if (col) { col.set(farbe(ringe[0].quelle ?? 0, 1, 0), k0 * 3); col.set(farbe(ringe[R - 1].quelle ?? R - 1, 1, 0), k1 * 3); geo.setAttribute("color", new THREE.BufferAttribute(col, 3)); }
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// Gurtband: feines Fischgrat mit Kantennaht (wiederholt sich je 6 cm)
let gewebeTex = null;
function gewebe() {
  if (gewebeTex) return gewebeTex;
  const c = document.createElement("canvas"); c.width = 32; c.height = 128; const g = c.getContext("2d");
  g.fillStyle = "#d8d8d8"; g.fillRect(0, 0, 32, 128);
  for (let y = -32; y < 128; y += 4) { g.strokeStyle = (y / 4) % 2 ? "#f4f4f4" : "#a9a9a9"; g.lineWidth = 1.6; g.beginPath(); g.moveTo(0, y); g.lineTo(16, y + 10); g.lineTo(32, y); g.stroke(); }
  g.fillStyle = "#ffffff"; for (let y = 0; y < 128; y += 8) { g.fillRect(4, y, 1.5, 5); g.fillRect(26.5, y, 1.5, 5); }
  gewebeTex = new THREE.CanvasTexture(c); gewebeTex.wrapT = THREE.RepeatWrapping; gewebeTex.repeat.set(1, 9); gewebeTex.colorSpace = THREE.SRGBColorSpace; gewebeTex.anisotropy = 8;
  return gewebeTex;
}

const Y_ACHSE = new THREE.Vector3(0, 1, 0);
// Stab (Zylinder/Quader mit Länge 1 entlang y) von a nach b legen
function zwischen(mesh, a, b) {
  const d = mesh.userData.d || (mesh.userData.d = new THREE.Vector3());
  d.subVectors(b, a); const l = d.length() || 1e-6;
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(Y_ACHSE, d.multiplyScalar(1 / l));
  mesh.scale.set(1, l, 1);
}

const GURT_KIPP = 2.73;      // rad je m Gewichtsverlagerung: voll belastet (0,16 m) 25° Neigung des Gurtzeugs [A] (bis 30.12.2026 15°, laut Alex zu wenig)
// Maße des Piloten (m), Ursprung = Mitte zwischen den Karabinern; Oberkörper um 32° zurückgelehnt (Liegegurtzeug)
const KARABINER_X = 0.21, GURT_LAENGE = 0.53;
const STEH_GURT = new THREE.BoxGeometry(0.013, 1, 0.003); let STEH_STOFF = null;      // Tragegurte der Gelandeten, für alle dieselben
const KARABINER_QUER = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);

export class Schirm3D {
  /** opt.figur: gebackener Pilot (backeFigur) statt des beweglichen – für Mitflieger; opt.farben: andere Farben als die des Schirms; opt.jacke, opt.helm */
  constructor(szene, S, licht, opt = {}) {
    this.S = S; this.dick = 1;
    this.gruppe = new THREE.Group();
    szene.add(this.gruppe);
    const N = S.N, st = S.stuecke;
    // Schnitte: an jeder Stücksgrenze und jeder Stückmitte (2N+1)
    this.schnitte = [];
    const tipC = st[0].c * 0.75;
    for (let s = 0; s <= 2 * N; s++) {
      let x, y, c, zLE, phi, bg, iL, iR;
      if (s % 2 === 1) {
        const i = (s - 1) / 2, t = st[i];
        x = t.r.x; y = t.r.y; c = t.c; zLE = t.r.z - c / 4; phi = t.phi; bg = t.bremsGewicht; iL = iR = i;
      } else {
        const k = s / 2, g = S.grenze[k];
        const a = st[Math.max(0, k - 1)], b = st[Math.min(N - 1, k)];
        x = g.x; y = g.y;
        if (k === 0 || k === N) { const t = k === 0 ? st[0] : st[N - 1]; c = tipC; zLE = t.r.z - t.c / 4 + (t.c - c) * 0.6; phi = Math.sign(t.u) * S.phiTip; bg = t.bremsGewicht; }
        else { c = (a.c + b.c) / 2; zLE = ((a.r.z - a.c / 4) + (b.r.z - b.c / 4)) / 2; phi = (a.phi + b.phi) / 2; bg = (a.bremsGewicht + b.bremsGewicht) / 2; }
        iL = Math.max(0, k - 1); iR = Math.min(N - 1, k);
      }
      this.schnitte.push({ x, y, c, zLE, phi, bg, iL, iR, seite: x < 0 ? -1 : 1, nr: s, u: x / S.grenze[N].x, _sack: 0 });
    }
    this.prof = profil();
    const NS = this.schnitte.length;
    // Kappe: Ringe aus Profilpunkten, Vierecke zwischen benachbarten Schnitten, Enden geschlossen
    const pos = new Float32Array(NS * P * 3);
    const idx = [];
    for (let s = 0; s < NS - 1; s++) for (let p = 0; p < P - 1; p++) {
      const a = s * P + p, b = a + 1, c = a + P, d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
    for (const s of [0, NS - 1]) for (let p = 1; p < P - 2; p++) idx.push(s * P, s * P + p, s * P + p + 1);
    const ort = new Float32Array(NS * P * 2), quer = new Float32Array(NS * P * 3), Z = S.d.zellen || 50;
    for (let s = 0; s < NS; s++) for (let p = 0; p < P; p++) {
      const i = s * P + p, q = this.prof[p]; ort[i * 2] = s / (NS - 1) * Z; ort[i * 2 + 1] = q.oben ? q.x : -q.x;
      quer[i * 3] = Math.cos(this.schnitte[s].phi); quer[i * 3 + 1] = -Math.sin(this.schnitte[s].phi);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("ort", new THREE.BufferAttribute(ort, 2));
    geo.setAttribute("quer", new THREE.BufferAttribute(quer, 3));
    geo.setIndex(idx);
    const F = opt.farben || S.d.farben || { a: 0xeeeff0, b: 0x47719e, c: 0xcc453f, muster: 0 }, fb = (h) => ({ value: new THREE.Color(h) });
    this.kappe = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      vertexShader: KAPPE_VERT, fragmentShader: KAPPE_FRAG, side: THREE.DoubleSide, transparent: !!opt.figur, forceSinglePass: true,
      uniforms: { ...licht, deckkraft: { value: 1 },
        farbeA: fb(F.a), farbeB: fb(F.b), farbeC: fb(F.c), muster: { value: F.muster || 0 }, zellen: { value: Z } },
    }));
    this.kappe.frustumCulled = false;
    this.gruppe.add(this.kappe);

    this.K0 = new THREE.Vector3(0, -S.cg.y, 0.02 - S.cg.z);     // Mitte zwischen den Karabinern (Körperachsen)
    this.baueLeinen(S, licht);
    if (opt.figur) this.baueFigur(opt); else this.bauePilot(licht);
    this._v = new THREE.Vector3();
  }

  // ---------------------------------------------------------------- Leinen
  // Je Seite ein Leinenbaum pro Ebene: Anknüpfpunkte an der Kappe → Kaskadenknoten → Stammleine zum Maillon (A, B, beim
  // Dreileiner auch C) bzw. zur Bremsrolle am hintersten Gurt; von der Rolle läuft die Bremsleine zum Griff in der Hand.
  baueLeinen(S, licht) {
    const zweileiner = (S.d.leinen || 3) === 2;
    // Lage an der Profilsehne (Anteil von der Nase) [A]; Zweileiner: B-Ebene etwa auf halber Tiefe
    const tragend = zweileiner ? [{ xq: 0.12, ziel: "A" }, { xq: 0.56, ziel: "B" }]
      : [{ xq: 0.10, ziel: "A" }, { xq: 0.36, ziel: "B" }, { xq: 0.64, ziel: "C" }];
    // Farben wie bei unummantelten Aramid-/Dyneema-Leinen üblich (eigene Wahl): A rot, B gelb, C grün, Bremse orange
    const farbe = { A: [0.80, 0.14, 0.09], B: [0.95, 0.70, 0.18], C: [0.28, 0.62, 0.20], Bremse: [1.0, 0.46, 0.08] };
    this.baeume = [];
    for (const seite of [-1, 1]) {
      // Schnitte dieser Seite von der Mitte nach außen (die Mittelrippe selbst trägt keine Leine)
      const liste = [];
      for (let s = 0; s < this.schnitte.length; s++) if (Math.abs(this.schnitte[s].x) > 1e-6 && this.schnitte[s].seite === seite) liste.push(s);
      liste.sort((a, b) => Math.abs(this.schnitte[a].x) - Math.abs(this.schnitte[b].x));
      for (const t of tragend) {
        // 24 Galerieleinen → 12 → 6 → 3 Stammleinen; Durchmesser in m [A, typisch Edelrid 8000U-050 … -280]
        this.baeume.push({ seite, xq: t.xq, ziel: t.ziel, schnitte: liste, gruppen: [2, 2, 2], anteile: [0.13, 0.20, 0.32],
          dicken: [0.0006, 0.0008, 0.0011, 0.0015], farbe: farbe[t.ziel] });
      }
      const bremse = liste.filter((_, i) => i % 2 === 1);   // 12 Anknüpfpunkte an der Hinterkante
      this.baeume.push({ seite, xq: 0.985, ziel: "Rolle", schnitte: bremse, gruppen: [3, 2, 2], anteile: [0.15, 0.25, 0.35],
        dicken: [0.0006, 0.0008, 0.0011, 0.0018], farbe: farbe.Bremse });
    }
    let nSeg = 2;                     // + Bremsleine Rolle → Griff, je Seite
    for (const b of this.baeume) {
      b.stufen = []; let n = b.schnitte.length;
      b.pkt = [b.schnitte.map(() => new THREE.Vector3())];
      nSeg += n;
      for (const g of b.gruppen) {
        const anz = Math.ceil(n / g), stufe = [];
        for (let j = 0; j < anz; j++) { const kinder = []; for (let i = j * g; i < Math.min(n, (j + 1) * g); i++) kinder.push(i); stufe.push(kinder); }
        b.stufen.push(stufe); b.pkt.push(stufe.map(() => new THREE.Vector3()));
        n = anz; nSeg += n;
      }
    }
    this.leinenPos = new Float32Array(nSeg * 6);
    const lcol = new Float32Array(nSeg * 6), ldick = new Float32Array(nSeg * 2);
    let o = 0;
    const setze = (f, d) => { lcol.set(f, o * 6); lcol.set(f, o * 6 + 3); ldick[o * 2] = ldick[o * 2 + 1] = d; o++; };
    for (const b of this.baeume) {
      let n = b.schnitte.length;
      for (let l = 0; l <= b.stufen.length; l++) { for (let i = 0; i < n; i++) setze(b.farbe, b.dicken[l]); n = l < b.stufen.length ? b.stufen[l].length : 0; }
    }
    setze(farbe.Bremse, 0.0018); setze(farbe.Bremse, 0.0018);
    const lgeo = new THREE.BufferGeometry();
    lgeo.setAttribute("position", new THREE.BufferAttribute(this.leinenPos, 3));
    lgeo.setAttribute("color", new THREE.BufferAttribute(lcol, 3));
    lgeo.setAttribute("dicke", new THREE.BufferAttribute(ldick, 1));
    this.leinen = new THREE.LineSegments(lgeo, new THREE.ShaderMaterial({
      vertexShader: LEINE_VERT, fragmentShader: LEINE_FRAG, vertexColors: true, transparent: true, depthWrite: false,
      uniforms: { ...licht, pixelWinkel: { value: 0.0017 },
        verstaerkung: { value: 2.5 }, mindest: { value: 0.06 } },
    }));
    this.leinen.frustumCulled = false;
    this.leinen.renderOrder = 2;
    this.gruppe.add(this.leinen);
  }

  // ---------------------------------------------------------------- Pilot
  bauePilot(licht) {
    const mat = (farbe, glanz) => (glanz ? new THREE.MeshPhongMaterial({ color: farbe, shininess: glanz, specular: 0x333333 })
      : new THREE.MeshLambertMaterial({ color: farbe }));
    const metall = mat(0xa7adb3, 60);
    // Pilot-Gruppe: Ursprung Karabinermitte; Gewichtverlagerung verschiebt und neigt sie
    this.pilot = new THREE.Group();
    this.gruppe.add(this.pilot);
    this.figur = new Pilotfigur(this.gruppe, licht);      // Körper, Kleidung, Helm und Gurtzeug (Blender-Modell)
    this.masse = figurMasse();
    // Cockpit: gepolsterter Behälter auf dem Beinsack, darauf der Bordcomputer (heller Bildschirm, in der Sonne lesbar, leuchtet
    // nicht selbst), daneben ein kleines Solarvario. Zum Piloten geneigt. Gezeichnet wird die Anzeige in instrument.js.
    const brett = new THREE.Group();
    const stoff = mat(0x2c3036), rahmenMat = mat(0x17191c, 30);
    const kasten = new THREE.Mesh(koerper([[0.092, 0.08, 0.02], [0.082, 0.12, 0.045], [0.06, 0.13, 0.05], [-0.07, 0.125, 0.045], [-0.09, 0.10, 0.03], [-0.095, 0.03, 0.012]]
      .map(([z, a, b]) => ({ y: -0.055, z, a, bo: b, bu: b, e: 4 })), 20), stoff);
    const saum = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.004, 0.006), mat(0xd0661c)); saum.position.set(0, -0.004, 0.071);
    this.varioBild = document.createElement("canvas"); this.varioBild.width = 768; this.varioBild.height = 448;
    this.varioTex = new THREE.CanvasTexture(this.varioBild);
    this.varioTex.colorSpace = THREE.SRGBColorSpace; this.varioTex.anisotropy = 8;
    const rahmen = new THREE.Mesh(new THREE.BoxGeometry(0.206, 0.013, 0.126), rahmenMat); rahmen.position.set(0, 0, -0.005);
    const schirmchen = new THREE.Mesh(new THREE.PlaneGeometry(0.19, 0.1108).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: this.varioTex, emissive: 0x20221f }));
    schirmchen.position.set(0, 0.0072, -0.005);
    brett.add(kasten, saum, rahmen, schirmchen);
    brett.position.set(0, -0.155, -0.45); brett.rotation.x = 0.68;
    this.pilot.add(brett);
    // Rettungsgriff seitlich am Gurtzeug
    const retter = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.09), mat(0xc0281e));
    retter.position.set(0.215, -0.36, -0.12);
    this.pilot.add(retter);

    // Oberkörper: dreht sich am Becken (beim Gewichtverlagern legt er sich stärker in die Kurve als das Gurtzeug)
    this.oben = new THREE.Group(); this.oben.position.copy(this.masse.becken); this.blick = 0;

    // Bremsgriffe, Tragegurte, Karabiner: jedes Bild neu in Körperachsen gelegt
    const rot = mat(0xb8442a), form = griffschlaufe(); this.arme = [-1, 1].map(() => { const griff = new THREE.Mesh(form, rot); griff.matrixAutoUpdate = false; this.gruppe.add(griff); return { griff }; });
    const quader = (b, d, m) => { const me = new THREE.Mesh(new THREE.BoxGeometry(b, 1, d), m); this.gruppe.add(me); return me; };
    const gurtA = mat(0xb03224), gurtB = mat(0x434951); gurtA.map = gurtB.map = gewebe();      // schmale Gurte, wie bei leichten Zweileinern üblich (12–13 mm)
    const dreileiner = (this.S.d.leinen || 3) !== 2;
    this.gurte = [-1, 1].map(() => ({ A: quader(0.013, 0.003, gurtA), B: quader(0.013, 0.003, gurtB), C: dreileiner ? quader(0.013, 0.003, gurtB) : null,
      rolle: (() => { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.007, 14), metall); r.rotation.z = Math.PI / 2; this.gruppe.add(r); return r; })(), karabiner: (() => { const t = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.005, 8, 22), mat(0x5a6470, 60)); t.scale.set(0.8, 1.45, 1); this.gruppe.add(t); return t; })() }));
    this.kopf = new THREE.Vector3();
    this._hx = new THREE.Vector3(); this._hy = new THREE.Vector3(); this._hz = new THREE.Vector3(); this._hm = new THREE.Matrix4(); this._g0 = new THREE.Vector3();
    this._dh = new THREE.Matrix4(); this._eu = new THREE.Euler();
    this._m = new THREE.Matrix4(); this._a = new THREE.Vector3(); this._b = new THREE.Vector3(); this._c = new THREE.Vector3();
    this.ziele = { A: [new THREE.Vector3(), new THREE.Vector3()], B: [new THREE.Vector3(), new THREE.Vector3()], C: [new THREE.Vector3(), new THREE.Vector3()], Rolle: [new THREE.Vector3(), new THREE.Vector3()] };
    this.griffe = [new THREE.Vector3(), new THREE.Vector3()]; this._k = new THREE.Matrix4(); this._l = new THREE.Matrix4();
  }

  // ---------------------------------------------------------------- Mitflieger: Pilot als feste Figur
  // Leichtes Netz der Figur, dazu Tragegurte, Karabiner und Cockpit in Grundhaltung (Bezug: Karabinermitte). Jacke und Helm bleiben einzelne Netze,
  // damit jeder seine Farben bekommt; alles andere ist ein einziger Zeichenaufruf.
  backeFigur() {
    const inv = new THREE.Matrix4(), m = new THREE.Matrix4(), nm = new THREE.Matrix3(), p = new THREE.Vector3(), rest = [], N = fernNetze();
    this.gruppe.updateMatrixWorld(true); inv.copy(this.gruppe.matrixWorld).invert();
    // Figur in der Haltung der Vorlage, nicht in der Grundhaltung: Nur so sitzen die Fäuste in den Griffschlaufen
    const haltung = this.figur.knochen.map((b) => b.matrixWorld.clone().premultiply(this._l.makeTranslation(-this.K0.x, -this.K0.y, -this.K0.z))), netz = (g) => feste(g, haltung);
    this.gruppe.traverse((o) => {
      if (!o.isMesh || o.isSkinnedMesh || o === this.kappe || o.material.map === this.varioTex) return;
      const g = o.geometry, P0 = g.attributes.position, N0 = g.attributes.normal, f = o.material.color, pos = [], nor = [], col = []; m.multiplyMatrices(inv, o.matrixWorld); nm.getNormalMatrix(m);
      for (let i = 0; i < P0.count; i++) { p.fromBufferAttribute(P0, i).applyMatrix4(m).sub(this.K0); pos.push(p.x, p.y, p.z); p.fromBufferAttribute(N0, i).applyMatrix3(nm).normalize(); nor.push(p.x, p.y, p.z); col.push(f.r, f.g, f.b); }
      rest.push({ pos, nor, col, idx: g.index ? g.index.array : [...Array(P0.count).keys()] });
    });
    return { rest: verbinde([netz(N.sitz), netz(N.kopf), ...rest]), jacke: verbinde([netz(N.jacke)], false), helm: verbinde([netz(N.helm)], false), fern: new THREE.SphereGeometry(1, 8, 6).scale(0.3, 0.42, 0.75).translate(0, -0.12, -0.15),
      ziele: Object.fromEntries(Object.entries({ ...this.ziele, C: this.gurte[0].C ? this.ziele.C : this.ziele.B }).map(([k, v]) => [k, v.map((p) => p.clone().sub(this.K0))])),      // Vorlage ist ein Zweileiner: C-Leinen an den hinteren Gurt
      griffe: this.griffe.map((p) => p.clone().sub(this.K0)) };
  }
  baueFigur({ figur, jacke = 0x2f4a6e, helm = 0xe9e6de }) {
    const K0 = this.K0; this.figur = new THREE.Group(); this.figur.position.copy(K0); this.gruppe.add(this.figur);
    this.nahFigur = new THREE.Group(); this.figur.add(this.nahFigur);
    this.nahFigur.add(new THREE.Mesh(figur.rest, new THREE.MeshLambertMaterial({ map: bilder.farbe, vertexColors: true, color: farbton(0xffffff) })), new THREE.Mesh(figur.jacke, new THREE.MeshLambertMaterial({ map: bilder.farbe, color: farbton(jacke) })), new THREE.Mesh(figur.helm, new THREE.MeshPhongMaterial({ map: bilder.farbe, color: farbton(helm), shininess: 40, specular: 0x333333 })));
    this.fernFigur = new THREE.Mesh(figur.fern, new THREE.MeshLambertMaterial({ color: 0x3a4048 })); this.figur.add(this.fernFigur);
    this.vorlage = figur; const kopie = (a) => a.map((p) => p.clone()); this.ziele = Object.fromEntries(Object.entries(figur.ziele).map(([k, v]) => [k, kopie(v)])); this.griffe = kopie(figur.griffe);
  }
  /** Mitflieger zeichnen: d = Abstand zur Kamera, px = Winkel eines Bildpunkts, formNeu: Kappe neu formen (Bremse, Klapper) */
  aktualisiereMitflieger(z, p, d, px, formNeu, sicht = 7 * px, blende = 1) {
    this.gruppe.position.set(p.x, p.y, p.z); this.gruppe.quaternion.set(z.qq.x, z.qq.y, z.qq.z, z.qq.w);
    this.figur.rotation.set(z.pilot?.nick || 0, z.pilot?.gier || 0, -GURT_KIPP * (z.ws || 0) * this.S.wsMax, "YXZ");
    if (formNeu) for (const k in this.ziele) this.ziele[k].forEach((v, i) => v.copy(this.vorlage.ziele[k][i]).applyEuler(this.figur.rotation).add(this.K0));      // Gurtenden drehen mit
    if (formNeu) this.griffe.forEach((v, i) => v.copy(this.vorlage.griffe[i]).applyEuler(this.figur.rotation).add(this.K0));
    // Sichthilfe [A]: Das Auge löst rund fünfmal feiner auf als ein Bildschirm (≈ 0,3 gegen 1,5 Tausendstel) und findet einen Schirm in 3 km. Damit das
    // hier auch geht, bleibt die Kappe mindestens so breit wie „sicht“ (Winkel; 8 Punkte der Seite, am Handy also 1,3 mm), höchstens aber auf das 2,6-Fache
    // vergrößert: am Laptop erst ab gut 1 km, am Handy ab etwa 550 m.
    const gross = Math.min(2.6, Math.max(1, sicht * d / 11)); this.gruppe.scale.setScalar(gross); d /= gross;
    // Aus 2 km ist die Kappe 11 m breit, aber nur 0,45 m dick – ein Bruchteil eines Bildpunkts. Sie wird auf gut einen Bildpunkt verdickt und
    // dafür durchscheinend: So bleibt sie ein feiner Strich und flimmert nicht.
    const dick = Math.min(9, Math.max(1, 1.25 * px * d / 0.45));
    if (formNeu || Math.abs(dick - this.dick) > 0.15 * this.dick) { this.dick = dick; this.forme(z); }
    this.kappe.material.uniforms.deckkraft.value = blende * Math.min(1, Math.max(0.45, 1.7 / dick));
    this.leinen.visible = d < 420; if (this.leinen.visible) { this.leinen.material.uniforms.pixelWinkel.value = px; if (formNeu) this.aktualisiereLeinen(); }
    this.zeigeRetter(z); const punkte = 0.7 / (px * d); this.nahFigur.visible = punkte > 5; this.fernFigur.visible = !this.nahFigur.visible && punkte > 0.3; this.fernFigur.scale.setScalar(Math.min(2, Math.max(1, 1.3 / punkte)));
  }

  /** Gelandeter Mitflieger: t Sekunden nach dem Aufsetzen. Der Pilot steht, die Kappe fällt hinter ihm um, liegt eine Weile und wird eingepackt */
  stehe(t, boden, figur) {
    if (this.retter) this.retter.liege(t, boden, this.gruppe.position.x, this.gruppe.position.z, this.retterRadius ??= this.retter.gruppe.scale.x);
    const g = this.gruppe, w = this._v.set(0, 0, -1).applyQuaternion(g.quaternion), kurs = Math.atan2(-w.x, -w.z), s = THREE.MathUtils.smoothstep;
    if (!this.steher) { this.steher = new THREE.Group(); const teil = this.nahFigur.children; this.steher.add(new THREE.Mesh(figur.rest, teil[0].material), new THREE.Mesh(figur.jacke, teil[1].material), new THREE.Mesh(figur.helm, teil[2].material)); g.parent.add(this.steher); }
    this.steher.position.set(g.position.x, boden, g.position.z); this.steher.rotation.y = kurs; this.steher.visible = this.nahFigur.visible; this.nahFigur.visible = false;
    if (!this.stehGurte) { const m = STEH_STOFF ??= [0xb03224, 0x434951].map((c) => new THREE.MeshLambertMaterial({ color: farbton(c) })); this.stehGurte = [0, 1, 2, 3].map((i) => { const b = new THREE.Mesh(STEH_GURT, m[i >> 1]); this.steher.add(b); return b; }); }
    if (t > 40) { this.kappe.visible = this.leinen.visible = false; for (const b of this.stehGurte) b.visible = false; return; }
    // um die Karabiner nach hinten kippen (Kappe +y → +z), dabei verliert sie ihre Füllung und sackt zu einem flachen Bündel zusammen
    const k = s(t, 0.5, 3.2), flach = 1 - 0.8 * s(t, 1.6, 4.5), x = this._a ??= new THREE.Vector3(), kipp = this._q ??= new THREE.Quaternion();
    g.quaternion.setFromAxisAngle(x.set(0, 1, 0), kurs).multiply(kipp.setFromAxisAngle(x.set(1, 0, 0), 1.64 * k)); g.scale.set(1 - 0.25 * s(t, 2, 5), 1, flach);
    x.copy(this.K0).multiply(g.scale).applyQuaternion(g.quaternion); g.position.set(g.position.x - x.x, boden + STEH_KARABINER.y - x.y, g.position.z - x.z);
    // Tragegurte: von den Karabinern links und rechts am Gurtzeug zuerst nach oben zur Kappe, dann hinter dem Piloten schlaff nach unten; daran alle Leinen
    if (!this.leinen.visible || t > 6 && this.liegt) return;
    this.liegt = t > 6; g.updateMatrix(); const um = (this._l ??= new THREE.Matrix4()).makeRotationY(kurs).setPosition(this.steher.position).premultiply((this._m ??= new THREE.Matrix4()).copy(g.matrix).invert()), schlaff = s(t, 2.2, 5), kar = this._b ??= new THREE.Vector3(), r = this._c ??= new THREE.Vector3();
    for (let i = 0; i < 4; i++) {
      const seite = i & 1 ? 1 : -1, B = i > 1, ende = this.ziele[B ? "B" : "A"][i & 1]; kar.copy(STEH_KARABINER); kar.x *= seite; kar.y += 0.05;
      r.set(0.28 * seite, Math.cos(1.64 * k), Math.sin(1.64 * k) + (B ? 0.05 : -0.05)).normalize().lerp(x.set(0.1 * seite, B ? -0.86 : -0.8, B ? 0.42 : 0.52), schlaff).normalize();
      ende.copy(kar).addScaledVector(r, GURT_LAENGE); zwischen(this.stehGurte[i], kar, ende);
      if (B) { this.ziele.Rolle[i & 1].lerpVectors(kar, ende, 0.83).applyMatrix4(um); this.griffe[i & 1].copy(this.ziele.Rolle[i & 1]); this.ziele.C[i & 1].copy(ende).applyMatrix4(um); }
      ende.applyMatrix4(um);
    }
    this.aktualisiereLeinen();
  }

  // aus der Szene nehmen und Grafikspeicher freigeben (Schirmwechsel)
  entferne() {
    this.gruppe.removeFromParent(); this.steher?.removeFromParent(); this.retter?.entferne(); this.retter = null;
    this.gruppe.traverse((o) => { if (!o.userData.geteilt && (!this.nahFigur || o === this.kappe || o === this.leinen)) o.geometry?.dispose();      /* die Figuren gehören allen */ if (o.material) { if (o.material.map !== gewebeTex && o.material.map !== bilder.farbe) o.material.map?.dispose(); o.material.dispose(); } });
  }

  // Punkt eines Schnitts (Körperachsen) für Profilpunkt q, mit Bremse b und Füllung f
  punkt(sn, q, b, f, aus) {
    let x = q.x, y = q.y * this.dick;      // dick > 1: ferne Kappe, damit sie nicht zwischen den Bildpunkten verschwindet
    // Bremse: Hinterkante nach unten
    if (x > 0.55) y -= b * sn.bg * 0.22 * ((x - 0.55) / 0.45) ** 2;
    // Klapper: vorderer Teil um ein Gelenk bei 55 % der Sehne unter die Fläche gefaltet, dazu etwas abgesackt
    const zu = 1 - f;
    if (zu > 0.01) {
      const xh = 0.55, yh = 0.02;
      if (x < xh) {
        const th = zu * 2.7, dx = x - xh, dy = y - yh, c = Math.cos(th), s = Math.sin(th);
        x = xh + dx * c - dy * s; y = yh + dx * s + dy * c;
      }
      y -= zu * 0.25;
    }
    // Strömungsabriss: Der Innendruck ist weg, das Profil fällt zusammen und schlägt; die Flügelenden kommen nach vorn (Hufeisen)
    const sack = sn._sack; if (sack > 0) y = y * (1 - 0.5 * sack) - 0.09 * sack * Math.sin(Math.PI * Math.min(1, Math.max(0, x))) + sack * 0.028 * Math.sin(9 * x + 1.9 * sn.nr - 15 * this.flatter);
    // B-Stall: Knick quer durch die ganze Kappe, wo die B-Leinen ziehen; Nase und Hinterteil stehen höher
    if (this.knickB > 0) y -= this.knickB * (0.13 * Math.exp(-(((x - 0.30) / 0.14) ** 2)) - 0.02);
    // in die Schnittebene: x → nach hinten (Körper +z), y → Flächennormale (sin φ, cos φ, 0)
    const o = sn._ohr, phi = o ? o.phi : sn.phi, sp = Math.sin(phi), cp = Math.cos(phi), c = sn.c;
    if (o) {
      y *= 1 - 0.55 * o.zu; x += 0.10 * o.zu * o.weit;                  // Ohr: Luft weitgehend heraus, vom Fahrtwind nach hinten gezogen
      if (o.knuell > 0) x = 0.5 + (x - 0.5) * (1 - 0.45 * o.knuell);     // Verhänger: zwischen den Leinen zusammengerafft
      if (o.lose > 0) y += o.lose * 0.035 * Math.sin(8 * x + 2.3 * sn.nr + 12 * this.flatter);
    }
    aus.set((o ? o.x : sn.x) + y * c * sp, (o ? o.y : sn.y) + y * c * cp, sn.zLE + x * c - (sack > 0 ? sack * 1.1 * sn.u * sn.u : 0));
    if (sack > 0) aus.y += sack * 0.12 * Math.sin(0.8 * sn.nr + 8 * this.flatter);
    return this.geholt > 0 ? this.buendel(aus) : aus;
  }
  // Am Rettungsschirm: Der eingeholte Gleitschirm hängt als schmales, flatterndes Bündel schräg hinter dem Piloten
  buendel(p) {
    const e = this.geholt, t = this.flatter, K = this.K0, w = 1.25 * e + 0.09 * e * Math.sin(t * 1.7), c = Math.cos(w), s = Math.sin(w), x = p.x - K.x, y = (p.y - K.y) * (1 - 0.42 * e), z = (p.z - K.z) * (1 - 0.35 * e) + e * (0.42 * Math.sin(0.9 * x + 2.1 * t) + 0.15 * Math.sin(2.1 * x - 1.3 * y - 3.7 * t));
    return p.set(K.x + x * (1 - 0.74 * e) + 0.4 * e * Math.sin(0.5 * y + 1.3 * t), K.y + y * c - z * s + e * (0.35 * Math.cos(0.7 * x) + 0.12 * Math.sin(1.7 * x + 2.9 * t)), K.z + y * s + z * c);
  }
  /** Rettungsschirm zeichnen oder wegräumen; dx, dy, dz: Versatz des Bildes gegenüber dem gerechneten Ort */
  zeigeRetter(z) {
    if (!z.rettung) { if (this.retter) { this.retter.entferne(); this.retter = null; } return; } const g = this.gruppe, R = this.retter ??= new Rettung3D(g.parent), P = this.S.rPilot; g.updateMatrix();
    const [l, r, d] = this._schultern ??= [0, 0, 0].map(() => new THREE.Vector3()); l.set(P.x - 0.19, P.y + 0.5, P.z + 0.1).applyMatrix4(g.matrix); r.set(P.x + 0.19, P.y + 0.5, P.z + 0.1).applyMatrix4(g.matrix); d.set(g.position.x - z.p.x, g.position.y - z.p.y, g.position.z - z.p.z); R.zeige(z.rettung, d, l, r, performance.now() / 1000);
  }

  // kam/hoehePx: für die Deckung der Leinen (Winkel eines Bildpunkts)
  aktualisiere(z, ego, kam, hoehePx) {
    this.gruppe.position.set(z.p.x, z.p.y, z.p.z);
    this.gruppe.quaternion.set(z.qq.x, z.qq.y, z.qq.z, z.qq.w);
    this.forme(z);
    this.aktualisierePilot(z);
    this.aktualisiereLeinen(); this.zeigeRetter(z);
    if (kam && hoehePx) this.leinen.material.uniforms.pixelWinkel.value = 2 * Math.tan(kam.fov * Math.PI / 360) / hoehePx;
    this.figur.ego(ego);
  }

  // Lage der Kappe für den Schatten am Boden: Mitte, halbe Spannweite und halbe Tiefe als Weltvektoren, dazu der Pilot
  kappenlage() {
    const L = this._lage ||= (() => { const n = this.schnitte.length, m = (f) => this.schnitte.reduce((a, s) => a + f(s), 0) / n;
      return { m: new THREE.Vector3(0, m((s) => s.y), m((s) => s.zLE + s.c / 2)), b: Math.max(...this.schnitte.map((s) => s.x)), t: m((s) => s.c) * 0.5, ort: new THREE.Vector3(), quer: new THREE.Vector3(), lang: new THREE.Vector3(), pilot: new THREE.Vector3() }; })();
    const q = this.gruppe.quaternion, p = this.gruppe.position;
    L.ort.copy(L.m).applyQuaternion(q).add(p); L.quer.set(L.b, 0, 0).applyQuaternion(q); L.lang.set(0, 0, L.t).applyQuaternion(q);
    L.pilot.copy(this.pilot.position).applyQuaternion(q).add(p);
    return L;
  }

  // Ohren: Alles außerhalb der Faltlinie klappt um sie herum nach unten und innen und schlägt dabei etwas im Wind. Rückgabe: Füllung ohne den Ohrklapper
  falteOhr(sn, f, z) {
    const falt = (this._falt ??= [-1, 1].map((seite) => { const L = this.schnitte.filter((s) => s.seite === seite || Math.abs(s.x) < 1e-6).sort((a, b) => Math.abs(a.x) - Math.abs(b.x)), n = L.findIndex((s) => Math.max(Math.abs(this.S.stuecke[s.iL].u), Math.abs(this.S.stuecke[s.iR].u)) > 1 - this.S.d.ohrAnteil + 0.02); return L[n < 0 ? L.length - 1 : n]; }))[sn.seite < 0 ? 0 : 1];
    if (Math.abs(sn.x) <= Math.abs(falt.x) + 1e-6) { sn._ohr = null; return Math.max(f, z.ohren > 0 ? 0.85 : f); }
    const o = sn._ohrPlatz ??= {}, zu = Math.min(1, (1 - f) / 0.9), dx = sn.x - falt.x, dy = sn.y - falt.y, s = Math.hypot(dx, dy); o.zu = zu; o.weit = Math.min(1, s / 1.5);
    const w = sn.seite * (zu * 2.05 * Math.min(1, 0.45 + s / 1.2) + zu * 0.10 * Math.sin(z.t * 17 + sn.seite + s * 1.7) * o.weit), c = Math.cos(w), si = Math.sin(w);
    o.x = falt.x + dx * c + dy * si; o.y = falt.y - dx * si + dy * c; o.phi = sn.phi + w; sn._ohr = o;
    return 1;
  }

  /**
   * Klapper und Verhänger: Von der offenen Fläche aus nach beiden Seiten. An der Faltlinie knickt das leere Tuch nach unten, hängt durch und läuft weiter
   * draußen wieder an seinen Leinen entlang; der Fahrtwind drückt es nach hinten, es schlägt. Ein verhängtes Ohr (z.krawatte) zieht sich nach innen
   * zwischen die Leinen und bleibt dort als Knäuel.
   */
  falteKlapper(z) {
    const N = this.schnitte, n = N.length, W = z.krawatte, t = this.flatter, fuell = (s) => Math.min(z.f[s.iL], z.f[s.iR]); let sf = 0, si = 0;
    for (let k = 0; k < n; k++) { const f = fuell(N[k]) ** 2 * N[k].c; sf += f; si += f * k; }
    const a = Math.max(0, Math.min(n - 1, Math.round(si / Math.max(1e-6, sf)))); const m = N[a], mitte = m._klappPlatz ??= {}; Object.assign(mitte, { x: m.x, y: m.y, phi: m.phi, zu: 1 - fuell(m), weit: 0, lose: 1 - fuell(m), knuell: 0 }); m._ohr = mitte;
    for (const r of [-1, 1]) {
      let x = N[a].x, y = N[a].y, w = 0, lauf = 0, offen = fuell(N[a]), alt = N[a], fAlt = offen;
      for (let k = a + r; k >= 0 && k < n; k += r) {
        const sn = N[k], f = fuell(sn), dx = sn.x - alt.x, dy = sn.y - alt.y, ds = Math.hypot(dx, dy), zu = 1 - (f + fAlt) / 2, kr = W && sn.seite === W.seite && r === W.seite && z._krawatte ? (z._krawatte[sn.iL] + z._krawatte[sn.iR]) / 2 : 0;
        offen = Math.max(offen, f); lauf = zu < 0.3 ? 0 : lauf + ds;
        const schlag = zu * (0.10 * Math.sin(13 * t + 1.7 * k) + 0.06 * Math.sin(21 * t + 0.6 * k)) * Math.min(1, lauf / 1.2);
        const soll = r * (zu * offen * (1.3 * Math.exp(-lauf / 1.7) + 0.12) * (1 - kr) + kr * 2.3 * Math.exp(-lauf / 3)); w += (soll - w) * Math.min(1, ds / 0.45);
        const wS = w + r * schlag, c = Math.cos(wS), s = Math.sin(wS); x += dx * c + dy * s; y += -dx * s + dy * c; alt = sn; fAlt = f;
        const o = sn._klappPlatz ??= {}; o.x = x; o.y = y; o.phi = sn.phi + wS; o.zu = Math.max(0, Math.min(1, zu)); o.weit = Math.min(3, lauf * 1.1 * (1 - 0.6 * kr)); o.lose = o.zu; o.knuell = kr; sn._ohr = o;
      }
    }
  }

  // Kappe nach Bremse und Füllung formen
  forme(z) {
    this.knickB = z.bStall || 0; this.geholt = z.geholt || 0; this.flatter = performance.now() / 1000;
    const pos = this.kappe.geometry.attributes.position.array, v = this._v;
    const faellt = !z.ohrNach && !this.geholt && (z.krawatte || z.f.some((f) => f < 0.93)); if (faellt) this.falteKlapper(z);
    for (let s = 0; s < this.schnitte.length; s++) {
      const sn = this.schnitte[s];
      let f = Math.min(z.f[sn.iL], z.f[sn.iR]);
      if (z.ohrNach) f = this.falteOhr(sn, f, z); else if (!faellt) sn._ohr = null;
      const b = sn.seite < 0 ? z.bL : z.bR, weg = z.abriss ? (z.abriss[sn.iL] + z.abriss[sn.iR]) / 2 * f * (1 - this.knickB) : 0;
      sn._sack = weg > 0.5 && !this.geholt && !z.ohrNach ? glatt(0.5, 0.95, weg) * (0.25 + 0.75 * glatt(0.45, 0.85, b)) : 0;      // Sackflug: Form bleibt halbwegs, bei tiefer Bremse nicht
      for (let p = 0; p < P; p++) { this.punkt(sn, this.prof[p], b, f, v); pos.set([v.x, v.y, v.z], (s * P + p) * 3); }
      sn._f = f; sn._b = b;
    }
    this.kappe.geometry.attributes.position.needsUpdate = true;
    this.kappe.geometry.computeVertexNormals();
  }

  // Richtung eines Tragegurts: Er ist ein Band unter Zug, also zeigt er genau in die Richtung, in die seine Leinen zusammen ziehen (Summe der
  // Leinenrichtungen, gewichtet mit der Last ihres Kappenstücks ~ Flächentiefe × Füllung; eingeklappte Stücke ziehen nicht). Kein Knick am Leinenschloss.
  gurtrichtung(baum, kar, laenge, aus) {
    const v = this._v, s = this._gs ??= new THREE.Vector3(), q = { x: baum.xq, y: 0 }; aus.set(0, 1, 0);
    for (let k = 0; k < 2; k++) {                                                                   // zweimal: Die Leinen beginnen erst am oberen Ende des Gurts
      s.set(0, 0, 0); for (const i of baum.schnitte) { const sn = this.schnitte[i]; this.punkt(sn, q, sn._b, sn._f, v).sub(kar).addScaledVector(aus, k ? -laenge : 0); s.addScaledVector(v, sn.c * Math.max(0.02, sn._f) / v.length()); }
      aus.copy(s).normalize();
    }
    return aus;
  }

  aktualisierePilot(z) {
    const K0 = this.K0, ws = (z.ws || 0) * this.S.wsMax, bar = z.bar || 0;
    // Gewicht verlagern: Pilot rückt zur Seite, das Gurtzeug neigt sich zur belasteten Seite, der Oberkörper noch etwas mehr
    // Eigenes Pendeln und Verdrehen gegenüber der Kappe um die Karabinermitte
    const pn = z.pilot?.nick || 0, pg = z.pilot?.gier || 0;
    this.pilot.position.set(K0.x + 0.9 * ws * Math.cos(pg), K0.y, K0.z - 0.9 * ws * Math.sin(pg));
    this.pilot.rotation.set(pn, pg, -GURT_KIPP * ws, "YXZ");      // ws = Verlagerung in m; das Gurtzeug kippt voll belastet um 25°
    this.oben.rotation.z = -1.0 * ws;
    this.pilot.updateMatrix(); this.oben.updateMatrix();
    const mP = this.pilot.matrix, mO = this._m.multiplyMatrices(mP, this.oben.matrix);
    // Figur: Sitz, Rumpf und Kopf. Der Kopf schaut in die Kurve und hält sich dabei etwas aufrecht
    const F = this.figur, A = this.masse, mR = this._k.copy(mO).multiply(this._l.makeTranslation(-A.becken.x, -A.becken.y, -A.becken.z)); F.setze("sitz", mP); F.setze("rumpf", mR);
    const q = z.qq, neig = 2 * (q.x * q.y + q.w * q.z), soll = Math.max(-0.75, Math.min(0.75, 1.1 * neig + 0.35 * ((z.bL || 0) - (z.bR || 0)))), jetzt = performance.now(), dt = Math.min(0.1, (jetzt - (this.blickZeit || jetzt)) / 1000); this.blickZeit = jetzt;
    this.blick += (soll - this.blick) * (1 - Math.exp(-dt / 0.45));
    this.kopf.copy(A.auge).applyMatrix4(mR); F.streulicht();
    F.setze("kopf", this._l.makeRotationFromEuler(this._eu.set(-0.05, this.blick, -0.4 * neig, "YXZ")).setPosition(A.nacken).premultiply(mR).multiply(this._hm.makeTranslation(-A.nacken.x, -A.nacken.y, -A.nacken.z)));
    const dh = this._dh.makeRotationFromEuler(this._eu.set(0.6 * pn, pg, 0, "YXZ"));      // Hände in Pilotenachsen
    const um = (p, m) => p.sub(K0).applyMatrix4(m).add(K0);
    // Eingedreht (Twist): Die Gurte laufen nicht mehr zur Kappe, sondern zur Verdrehung der Leinen gut einen Meter darüber
    const twist = THREE.MathUtils.smoothstep(Math.abs(pg), 0.5, 2.2), knick = this._kn ??= new THREE.Vector3(), rA = this._rA ??= new THREE.Vector3(), rB = this._rB ??= new THREE.Vector3();
    const richte = (ziel, i, kar, laenge, r, wo) => { this.gurtrichtung(this.baeume.find((b) => b.ziel === ziel && (b.seite < 0 ? 0 : 1) === i), kar, laenge, r); if (twist > 0) r.lerp(knick.set(K0.x, K0.y + 1.7, K0.z).sub(kar).normalize(), twist).normalize(); return wo.copy(kar).addScaledVector(r, laenge); };
    for (let i = 0; i < 2; i++) {
      const seite = i === 0 ? -1 : 1, b = i === 0 ? z.bL : z.bR, g = this.gurte[i], arm = this.arme[i];
      // Tragegurte: Karabiner am Gurtzeug, Maillons oben; der Beschleuniger zieht den A-Gurt herunter [A: 12 cm bei Vollgas]
      const kar = this._a.set(KARABINER_X * seite, 0, 0).applyMatrix4(mP);
      const mA = richte("A", i, kar, GURT_LAENGE - 0.12 * bar, rA, this.ziele.A[i]);
      // Zweileiner: B bleibt fast stehen. Dreileiner: B geht etwa zur Hälfte mit, C bleibt [A]
      const mB = richte("B", i, kar, GURT_LAENGE - (g.C ? 0.07 : 0.02) * bar - 0.17 * (z.bStall || 0), rB, this.ziele.B[i]);      // B-Stall: beide B-Gurte heruntergezogen
      zwischen(g.A, kar, mA); zwischen(g.B, kar, mB);
      let hinten = mB;
      if (g.C) { hinten = richte("C", i, kar, GURT_LAENGE, rB, this.ziele.C[i]); zwischen(g.C, kar, hinten); }
      g.karabiner.position.copy(kar); g.karabiner.quaternion.setFromUnitVectors(Y_ACHSE, rA.add(rB).normalize()).multiply(KARABINER_QUER);
      // Bremsrolle am hintersten Gurt, 9 cm unter dem Maillon
      const rolle = this.ziele.Rolle[i].lerpVectors(kar, hinten, (GURT_LAENGE - 0.09) / GURT_LAENGE);
      rolle.x += 0.012 * seite; rolle.z += 0.01;
      g.rolle.position.copy(rolle);
      // Hand am Bremsgriff: Hände oben = knapp unter der Rolle; volle Bremse = neben der Hüfte
      const bb = Math.max(0, Math.min(1, b));
      const griff = this.griffe[i].set(
        K0.x + seite * (0.292 + 0.02 * bb + 0.03 * Math.sin(Math.PI * bb)),
        K0.y + 0.30 - 0.555 * bb,
        K0.z + 0.02 - 0.33 * bb + 0.41 * bb * bb);          // Hände vor der Brust nach unten, erst bei tiefer Bremse neben die Hüfte
      um(griff, dh);
      // Hände oben: Der Knoten der Schlaufe hängt dicht unter der Bremsrolle, die Faust also eine Schlaufenlänge tiefer; je tiefer die Bremse, desto freier die Hand
      griff.lerp(this._c.set(rolle.x + 0.03 * seite, rolle.y - KNOTEN - 0.012, rolle.z + 0.005), 1 - THREE.MathUtils.smoothstep(bb, 0, 0.45));
      // Ohren: Hände an den äußeren A-Leinen, B-Stall: an den B-Gurten – immer knapp unter dem Leinenschloss
      const amGurt = Math.max(z.ohren || 0, z.bStall || 0);
      if (amGurt > 0) { const wo = (z.bStall || 0) > (z.ohren || 0) ? mB : mA; griff.lerp(this._c.set(wo.x + 0.035 * seite, wo.y - 0.05, wo.z - 0.01), THREE.MathUtils.smoothstep(amGurt, 0, 0.6)); }
      // Arm: Schulter → Ellbogen → Hand (zwei Glieder, Ellbogen nach außen und unten)
      const AR = A.arme[i], sch = this._b.copy(AR.schulter).applyMatrix4(mR);
      const ell = this._ell ??= new THREE.Vector3(), hand = this._hand ??= new THREE.Vector3(); beuge(sch, griff, (this._pol ??= new THREE.Vector3()).set(0.7 * seite, -0.9, 0.45), AR.ober, AR.unter, ell, hand);
      // Faust: y = Unterarm, x = quer (Steg des Griffs), möglichst rechtwinklig zum Zug der Bremsleine. Die Schlaufe zieht zur Rolle, die Bänder laufen beidseits an der Faust vorbei
      const zug = this._g0.subVectors(rolle, hand).normalize(), hy = this._hy.subVectors(hand, ell).normalize(), hx = this._hx.set(1, 0, 0).applyMatrix4(dh); hx.addScaledVector(zug, -hx.dot(zug)); hx.addScaledVector(hy, -hx.dot(hy)).normalize();
      const hz = this._hz.crossVectors(hx, hy); F.arm(i, sch, ell, hand, this._hm.makeBasis(hx, hy, hz));
      zug.addScaledVector(hx, -zug.dot(hx)).normalize(); arm.griff.matrix.makeBasis(hx, zug, hz.crossVectors(hx, zug)).setPosition(hand); arm.griff.matrixWorldNeedsUpdate = true;
      griff.copy(hand).addScaledVector(zug, KNOTEN);
    }
  }

  aktualisiereLeinen() {
    const L = this.leinenPos, w = this._v;
    let o = 0;
    const seg = (a, b) => { L[o++] = a.x; L[o++] = a.y; L[o++] = a.z; L[o++] = b.x; L[o++] = b.y; L[o++] = b.z; };
    const unten = (xq) => { let best = this.prof[P_OBEN]; for (const q of this.prof) if (!q.oben && Math.abs(q.x - xq) < Math.abs(best.x - xq)) best = q; return best.y; };
    for (const b of this.baeume) {
      const ziel = this.ziele[b.ziel][b.seite < 0 ? 0 : 1], yq = unten(b.xq);
      const oben = b.pkt[0];
      b.schnitte.forEach((s, i) => { const sn = this.schnitte[s]; this.punkt(sn, { x: b.xq, y: yq }, sn._b, sn._f, oben[i]); });
      let akt = oben;
      for (let l = 0; l < b.stufen.length; l++) {
        const knoten = b.pkt[l + 1];
        b.stufen[l].forEach((kinder, j) => {
          const k = knoten[j].set(0, 0, 0);
          for (const c of kinder) k.add(akt[c]);
          k.multiplyScalar(1 / kinder.length).lerp(ziel, b.anteile[l]);
          for (const c of kinder) seg(akt[c], k);
        });
        akt = knoten;
      }
      for (const k of akt) seg(k, ziel);
    }
    for (let i = 0; i < 2; i++) seg(this.ziele.Rolle[i], this.griffe[i]);
    this.leinen.geometry.attributes.position.needsUpdate = true;
  }
}
