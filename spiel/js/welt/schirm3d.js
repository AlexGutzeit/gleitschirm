// schirm3d.js – Kappe, Leinen, Tragegurte und Pilot aus der Geometrie des Flugmodells (Körperachsen: x rechts, y oben,
// z hinten; Ursprung = Schwerpunkt). Die Kappe folgt dem Zustand: Bremse zieht die Hinterkante herunter, eingeklappte
// Stücke falten die Eintrittskante unter die Fläche. Kein Markendesign: eigene Farben.
// Claude 26.12.2026: Leinen nach echten Durchmessern (deckend nur so weit, wie sie einen Bildpunkt wirklich füllen),
// Zweileiner mit vierstufiger Kaskade, Tragegurte mit Maillons und Bremsrolle, Pilot im Liegegurtzeug mit Armen an den Bremsen.
import * as THREE from "../../vendor/three.module.js";
import { wolkenSchattenGLSL, dunstTonGLSL } from "./himmel.js";
import { bergLichtGLSL } from "./bergschatten.js";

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
uniform float dunstWeite;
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
  c = mix(c, dunstTon(normalize(vWelt - cameraPosition)), 1.0 - exp(-length(vWelt - cameraPosition) / dunstWeite * exp(-(cameraPosition.y - dunstBoden) / dunstSkala) * dk));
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
// Ringliste mit Catmull-Rom auf das n-fache verfeinern (rundet Knicke wie den Übergang Sitz → Beinsack)
function glaette(ringe, n = 3) {
  const aus = [], R = ringe.length, felder = ["y", "z", "a", "bo", "bu", "e"];
  for (let i = 0; i < R - 1; i++) {
    const p0 = ringe[Math.max(0, i - 1)], p1 = ringe[i], p2 = ringe[i + 1], p3 = ringe[Math.min(R - 1, i + 2)];
    for (let k = 0; k < n; k++) {
      const u = k / n, u2 = u * u, u3 = u2 * u, r = { quelle: i + u };
      for (const f of felder) { const a = p0[f] ?? 2, b = p1[f] ?? 2, c = p2[f] ?? 2, d = p3[f] ?? 2;
        r[f] = 0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u2 + (-a + 3 * b - 3 * c + d) * u3); }
      aus.push(r);
    }
  }
  aus.push({ ...ringe[R - 1], quelle: R - 1 });
  return aus;
}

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

// Maße des Piloten (m), Ursprung = Mitte zwischen den Karabinern; Oberkörper um 32° zurückgelehnt (Liegegurtzeug)
const LEHNE = 32 * Math.PI / 180;
const BECKEN = new THREE.Vector3(0, -0.30, 0.03);
const OBEN = new THREE.Vector3(0, Math.cos(LEHNE), Math.sin(LEHNE));        // Rumpfachse
const RUECK = new THREE.Vector3(0, -Math.sin(LEHNE), Math.cos(LEHNE));      // nach hinten senkrecht dazu
const OA = 0.29, UA = 0.30;               // Oberarm, Unterarm bis Griffmitte
const KARABINER_X = 0.21, MAILLON_X = 0.24, GURT_LAENGE = 0.53;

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
      this.schnitte.push({ x, y, c, zLE, phi, bg, iL, iR, seite: x < 0 ? -1 : 1 });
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
    if (opt.figur) this.baueFigur(opt); else this.bauePilot();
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
  bauePilot() {
    const mat = (farbe, glanz) => (glanz ? new THREE.MeshPhongMaterial({ color: farbe, shininess: glanz, specular: 0x333333 })
      : new THREE.MeshLambertMaterial({ color: farbe }));
    const jackeMat = mat(0x2f4a6e), helmMat = mat(0xe9e6de, 40), handMat = mat(0x4a4e55);
    const hautMat = mat(0xd9a987), metall = mat(0xa7adb3, 60);
    // Pilot-Gruppe: Ursprung Karabinermitte; Gewichtverlagerung verschiebt und neigt sie
    this.pilot = new THREE.Group();
    this.gruppe.add(this.pilot);
    // Gurtzeug mit Beinsack: Schale um Becken und unteren Rücken (oben bis zu den Schulterblättern), gerundeter Sitz mit
    // Protektor, Beinsack bis über die Füße. Ringe am Rücken in Rumpfachsen (s entlang, r nach hinten), danach in y/z.
    const T = (s, r) => BECKEN.clone().addScaledVector(OBEN, s).addScaledVector(RUECK, r);
    const ringe = [];
    for (const [s, r, a, bo, bu] of [[0.41, 0.115, 0.05, 0.02, 0.02], [0.39, 0.115, 0.14, 0.035, 0.05], [0.32, 0.105, 0.19, 0.06, 0.07],
      [0.22, 0.085, 0.21, 0.09, 0.085], [0.12, 0.06, 0.22, 0.13, 0.095], [0.02, 0.035, 0.225, 0.16, 0.11]]) {
      const m = T(s, r); ringe.push({ y: m.y, z: m.z, a, bo, bu, e: 2.5 });
    }
    for (const [y, z, a, bo, bu] of [[-0.40, 0.06, 0.225, 0.15, 0.12], [-0.45, -0.03, 0.225, 0.14, 0.13], [-0.42, -0.14, 0.225, 0.14, 0.135],
      [-0.37, -0.30, 0.22, 0.145, 0.13], [-0.35, -0.50, 0.21, 0.14, 0.125], [-0.355, -0.70, 0.195, 0.13, 0.115],
      [-0.37, -0.88, 0.17, 0.115, 0.10], [-0.385, -1.01, 0.13, 0.085, 0.075], [-0.395, -1.09, 0.075, 0.05, 0.045],
      [-0.40, -1.12, 0.02, 0.012, 0.012]]) ringe.push({ y, z, a, bo, bu, e: 2.4 });
    // Farben: dunkelgrau, Oberseite des Beinsacks heller, an Sitz und Beinsack ein schmaler orangefarbener Streifen an der Seite
    const lin = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
    const fGrund = lin(0x3f434a), fOben = lin(0x50545c), fStreifen = lin(0xd0661c), fUnten = lin(0x31343a), fNaht = lin(0x5b6068);
    const gurtFarbe = (r, s, c) => (r >= 5.5 && r <= 13.5 && Math.abs(s) < 0.07 ? fStreifen : r > 12.1 && r < 12.8 ? fStreifen : r >= 7 && s > 0.35 ? (Math.abs(c) < 0.42 ? fNaht : fOben) : s < -0.5 ? fUnten : fGrund);
    this.gurtzeug = new THREE.Mesh(koerper(glaette(ringe, 3), 24, gurtFarbe), new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.pilot.add(this.gurtzeug);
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
    brett.position.set(0, -0.135, -0.44); brett.rotation.x = 0.72;
    this.pilot.add(brett);
    // Brustgurt zwischen den Karabinern
    const brust = new THREE.Mesh(new THREE.BoxGeometry(2 * KARABINER_X, 0.025, 0.003), mat(0x24272c)); brust.position.set(0, -0.015, 0.005); this.pilot.add(brust);
    // Rettungsgriff seitlich am Gurtzeug
    const retter = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.09), mat(0xc0281e));
    retter.position.set(0.215, -0.36, -0.12);
    this.pilot.add(retter);

    // Oberkörper: dreht sich am Becken (beim Gewichtverlagern legt er sich stärker in die Kurve als das Gurtzeug)
    this.oben = new THREE.Group();
    this.oben.position.copy(BECKEN);
    this.pilot.add(this.oben);
    const rr = [];
    for (const [s, a, bo, bu] of [[-0.10, 0.10, 0.05, 0.05], [-0.04, 0.16, 0.09, 0.09], [0.05, 0.175, 0.10, 0.11],
      [0.20, 0.175, 0.10, 0.11], [0.33, 0.19, 0.10, 0.12], [0.43, 0.21, 0.10, 0.105], [0.49, 0.20, 0.09, 0.09],
      [0.53, 0.16, 0.075, 0.075], [0.565, 0.10, 0.065, 0.065], [0.60, 0.075, 0.06, 0.06], [0.635, 0.06, 0.055, 0.055],
      [0.67, 0.055, 0.05, 0.05], [0.68, 0.03, 0.03, 0.03]]) {
      const m = OBEN.clone().multiplyScalar(s);
      rr.push({ y: m.y, z: m.z, a, bo, bu, e: 2.3 });
    }
    this.rumpf = new THREE.Mesh(koerper(glaette(rr, 2), 18), jackeMat);
    this.oben.add(this.rumpf);
    // Kopf mit offenem Helm (Schale bis knapp unter die Mitte, vorn hochgezogen), Sonnenbrille; Blick nach vorn
    const kopfMitte = OBEN.clone().multiplyScalar(0.66).add(new THREE.Vector3(0, 0.065, -0.045));
    const kopf = new THREE.Mesh(new THREE.SphereGeometry(0.11, 18, 14), hautMat);
    kopf.scale.set(0.8, 1.0, 0.92); kopf.position.copy(kopfMitte).add(new THREE.Vector3(0, -0.02, -0.005));
    helmMat.side = THREE.DoubleSide;
    this.helm = new THREE.Mesh(new THREE.SphereGeometry(0.135, 26, 14, 0, 2 * Math.PI, 0, 0.58 * Math.PI), helmMat);
    this.helm.scale.set(0.93, 0.95, 1.06); this.helm.rotation.x = 0.3;
    this.helm.position.copy(kopfMitte).add(new THREE.Vector3(0, 0.01, 0.006));
    const brille = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.024, 0.01), mat(0x1d2a3a, 80));
    brille.position.copy(kopfMitte).add(new THREE.Vector3(0, -0.012, -0.103));
    this.gesicht = new THREE.Group(); this.gesicht.add(kopf, brille);
    this.oben.add(this.helm, this.gesicht);
    this.augeLokal = kopfMitte.clone().add(new THREE.Vector3(0, -0.012, -0.085));
    this.schulterLokal = [-1, 1].map((s) => OBEN.clone().multiplyScalar(0.45).add(new THREE.Vector3(0.17 * s, 0, 0)));
    for (const sl of this.schulterLokal) { const k = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 10), jackeMat); k.position.copy(sl); this.oben.add(k); }

    // Arme, Hände, Bremsgriffe, Tragegurte, Karabiner: jedes Bild neu in Körperachsen gelegt
    const zyl = (r0, r1, m) => { const g = new THREE.CylinderGeometry(r1, r0, 1, 10, 1); const me = new THREE.Mesh(g, m); this.gruppe.add(me); return me; };
    const kugel = (r, m, sx = 1, sy = 1, sz = 1) => { const me = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), m); me.scale.set(sx, sy, sz); this.gruppe.add(me); return me; };
    // Faust im Handschuh um den Bremsgriff (y = Unterarmrichtung, x = quer, Griff entlang x)
    const knoechel = mat(0x5d626a), stulpe = mat(0x3a3e45);
    const faust = () => {
      const g = new THREE.Group(), teil = (geo, m, x, y, z, rx = 0) => { const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); me.rotation.x = rx; g.add(me); };
      const ballen = new THREE.SphereGeometry(0.037, 18, 12), finger = new THREE.CapsuleGeometry(0.0095, 0.022, 4, 10), daumen = new THREE.CapsuleGeometry(0.0105, 0.026, 4, 10);
      const b = new THREE.Mesh(ballen, handMat); b.scale.set(1, 0.95, 0.62); b.position.set(0, -0.012, 0.012); g.add(b);
      for (let i = 0; i < 4; i++) { const x = -0.027 + i * 0.018; teil(finger, handMat, x, 0.012, -0.018, 0.35); teil(finger, knoechel, x, 0.028, 0.004, 1.35); }
      teil(daumen, handMat, 0.026, -0.018, -0.02, 0.9);
      teil(new THREE.CylinderGeometry(0.031, 0.036, 0.05, 18), stulpe, 0, -0.052, 0.006);
      this.gruppe.add(g); return g;
    };
    this.arme = [-1, 1].map(() => ({
      ober: zyl(0.052, 0.043, jackeMat), ellbogen: kugel(0.044, jackeMat), unter: zyl(0.041, 0.033, jackeMat),
      hand: faust(), griff: zyl(0.011, 0.011, mat(0x8c1d14)), schlaufe: [zyl(0.0045, 0.0045, mat(0xb8442a)), zyl(0.0045, 0.0045, mat(0xb8442a))],
    }));
    const quader = (b, d, m) => { const me = new THREE.Mesh(new THREE.BoxGeometry(b, 1, d), m); this.gruppe.add(me); return me; };
    const gurtA = mat(0xb03224), gurtB = mat(0x434951); gurtA.map = gurtB.map = gewebe();      // schmale Gurte, wie bei leichten Zweileinern üblich (12–13 mm)
    const dreileiner = (this.S.d.leinen || 3) !== 2;
    this.gurte = [-1, 1].map(() => ({ A: quader(0.013, 0.003, gurtA), B: quader(0.013, 0.003, gurtB), C: dreileiner ? quader(0.013, 0.003, gurtB) : null,
      rolle: (() => { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.007, 14), metall); r.rotation.z = Math.PI / 2; this.gruppe.add(r); return r; })(), karabiner: (() => { const t = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.005, 8, 22), mat(0x5a6470, 60)); t.scale.set(0.8, 1.45, 1); this.gruppe.add(t); return t; })() }));
    this.kopf = new THREE.Vector3();
    this._hx = new THREE.Vector3(); this._hy = new THREE.Vector3(); this._hz = new THREE.Vector3(); this._hm = new THREE.Matrix4(); this._g0 = new THREE.Vector3(); this._g1 = new THREE.Vector3();
    this._dm = new THREE.Matrix4(); this._dh = new THREE.Matrix4(); this._eu = new THREE.Euler();
    this._m = new THREE.Matrix4(); this._a = new THREE.Vector3(); this._b = new THREE.Vector3(); this._c = new THREE.Vector3();
    this.ziele = { A: [new THREE.Vector3(), new THREE.Vector3()], B: [new THREE.Vector3(), new THREE.Vector3()], C: [new THREE.Vector3(), new THREE.Vector3()], Rolle: [new THREE.Vector3(), new THREE.Vector3()] };
    this.griffe = [new THREE.Vector3(), new THREE.Vector3()];
  }

  // ---------------------------------------------------------------- Mitflieger: Pilot als feste Figur
  // Alle Teile des Piloten in Grundhaltung zu drei Netzen zusammenfassen (Bezug: Karabinermitte): Jacke und Helm einzeln, damit jeder seine
  // Farben bekommt. Finger und Bildschirm fallen weg, das sieht man aus der Entfernung nicht.
  backeFigur() {
    const teile = { rest: [], jacke: [], helm: [] }, inv = this.gruppe.matrixWorld.clone().invert(), m = new THREE.Matrix4(), nm = new THREE.Matrix3(), p = new THREE.Vector3();
    this.gruppe.updateMatrixWorld(true); inv.copy(this.gruppe.matrixWorld).invert();
    const jacke = this.rumpf.material;
    this.gruppe.traverse((o) => { if (!o.isMesh || o === this.kappe || o.geometry.type === "CapsuleGeometry" || o.material.map === this.varioTex) return; (o === this.helm ? teile.helm : o.material === jacke ? teile.jacke : teile.rest).push(o); });
    const netz = (liste) => {
      const pos = [], nor = [], col = [], idx = [];
      for (const o of liste) {
        const g = o.geometry, P0 = g.attributes.position, N0 = g.attributes.normal, C0 = g.attributes.color, f = o.material.color, n0 = pos.length / 3; m.multiplyMatrices(inv, o.matrixWorld); nm.getNormalMatrix(m);
        for (let i = 0; i < P0.count; i++) {
          p.fromBufferAttribute(P0, i).applyMatrix4(m).sub(this.K0); pos.push(p.x, p.y, p.z); p.fromBufferAttribute(N0, i).applyMatrix3(nm).normalize(); nor.push(p.x, p.y, p.z);
          if (C0) col.push(C0.getX(i), C0.getY(i), C0.getZ(i)); else col.push(f.r, f.g, f.b);
        }
        if (g.index) for (const i of g.index.array) idx.push(n0 + i); else for (let i = 0; i < P0.count; i++) idx.push(n0 + i);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); if (liste !== teile.jacke && liste !== teile.helm) g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); return g;
    };
    return { rest: netz(teile.rest), jacke: netz(teile.jacke), helm: netz(teile.helm), fern: new THREE.SphereGeometry(1, 8, 6).scale(0.3, 0.42, 0.75).translate(0, -0.12, -0.15) };
  }
  baueFigur({ figur, jacke = 0x2f4a6e, helm = 0xe9e6de }) {
    const K0 = this.K0; this.figur = new THREE.Group(); this.figur.position.copy(K0); this.gruppe.add(this.figur);
    this.nahFigur = new THREE.Group(); this.figur.add(this.nahFigur);
    this.nahFigur.add(new THREE.Mesh(figur.rest, new THREE.MeshLambertMaterial({ vertexColors: true })), new THREE.Mesh(figur.jacke, new THREE.MeshLambertMaterial({ color: jacke })), new THREE.Mesh(figur.helm, new THREE.MeshPhongMaterial({ color: helm, shininess: 40, specular: 0x333333, side: THREE.DoubleSide })));
    this.fernFigur = new THREE.Mesh(figur.fern, new THREE.MeshLambertMaterial({ color: 0x3a4048 })); this.figur.add(this.fernFigur);
    const paar = (f) => [-1, 1].map((s) => f(s).add(K0)), P3 = (x, y, z) => new THREE.Vector3(x, y, z);
    this.ziele = { A: paar((s) => P3(MAILLON_X * s, GURT_LAENGE, -0.04)), B: paar((s) => P3(MAILLON_X * s, GURT_LAENGE, 0)), C: paar((s) => P3(MAILLON_X * s, GURT_LAENGE, 0.045)), Rolle: paar((s) => P3((MAILLON_X + 0.008) * s, GURT_LAENGE - 0.09, 0.04)) };
    this.griffe = paar((s) => P3(0.292 * s, 0.32, 0));
  }
  /** Mitflieger zeichnen: d = Abstand zur Kamera, px = Winkel eines Bildpunkts, formNeu: Kappe neu formen (Bremse, Klapper) */
  aktualisiereMitflieger(z, p, d, px, formNeu) {
    this.gruppe.position.set(p.x, p.y, p.z); this.gruppe.quaternion.set(z.qq.x, z.qq.y, z.qq.z, z.qq.w);
    // Sichthilfe [A]: Das Auge löst rund fünfmal feiner auf als ein Bildschirm (≈ 0,3 gegen 1,5 Tausendstel) und findet einen Schirm in 3 km. Damit das
    // hier auch geht, bleibt die Kappe mindestens 7 Bildpunkte breit, höchstens aber auf das 2,2-Fache vergrößert (am Laptop erst ab gut 1 km).
    const gross = Math.min(2.2, Math.max(1, 7 * px * d / 11)); this.gruppe.scale.setScalar(gross); d /= gross;
    // Aus 2 km ist die Kappe 11 m breit, aber nur 0,45 m dick – ein Bruchteil eines Bildpunkts. Sie wird auf gut einen Bildpunkt verdickt und
    // dafür durchscheinend: So bleibt sie ein feiner Strich und flimmert nicht.
    const dick = Math.min(9, Math.max(1, 1.25 * px * d / 0.45));
    if (formNeu || Math.abs(dick - this.dick) > 0.15 * this.dick) { this.dick = dick; this.forme(z); }
    this.kappe.material.uniforms.deckkraft.value = Math.min(1, Math.max(0.45, 1.7 / dick));
    this.leinen.visible = d < 420; if (this.leinen.visible) { this.leinen.material.uniforms.pixelWinkel.value = px; if (formNeu) this.aktualisiereLeinen(); }
    const punkte = 0.7 / (px * d); this.nahFigur.visible = punkte > 5; this.fernFigur.visible = !this.nahFigur.visible && punkte > 0.3; this.fernFigur.scale.setScalar(Math.min(2, Math.max(1, 1.3 / punkte)));
    this.figur.rotation.set(z.pilot?.nick || 0, z.pilot?.gier || 0, -0.9 * (z.ws || 0), "YXZ");
  }

  /** Gelandeter Mitflieger: t Sekunden nach dem Aufsetzen. Der Pilot steht, die Kappe fällt hinter ihm um, liegt eine Weile und wird eingepackt */
  stehe(t, boden, figur) {
    const g = this.gruppe, w = this._v.set(0, 0, -1).applyQuaternion(g.quaternion), kurs = Math.atan2(-w.x, -w.z), s = THREE.MathUtils.smoothstep;
    if (!this.steher) { this.steher = new THREE.Group(); const teil = this.nahFigur.children; this.steher.add(new THREE.Mesh(figur.rest, teil[0].material), new THREE.Mesh(figur.jacke, teil[1].material), new THREE.Mesh(figur.helm, teil[2].material)); g.parent.add(this.steher); }
    this.steher.position.set(g.position.x, boden, g.position.z); this.steher.rotation.y = kurs; this.steher.visible = this.nahFigur.visible; this.nahFigur.visible = false;
    if (t > 40) { this.kappe.visible = this.leinen.visible = false; return; }
    // um die Karabiner nach hinten kippen (Kappe +y → +z), dabei verliert sie ihre Füllung und sackt zu einem flachen Bündel zusammen
    const k = s(t, 0.5, 3.2), flach = 1 - 0.8 * s(t, 1.6, 4.5), x = this._a ??= new THREE.Vector3(), kipp = this._q ??= new THREE.Quaternion();
    g.quaternion.setFromAxisAngle(x.set(0, 1, 0), kurs).multiply(kipp.setFromAxisAngle(x.set(1, 0, 0), 1.64 * k)); g.scale.set(1 - 0.25 * s(t, 2, 5), 1, flach);
    x.copy(this.K0).multiply(g.scale).applyQuaternion(g.quaternion); g.position.set(g.position.x - x.x, boden + 1.05 - x.y, g.position.z - x.z);
  }

  // aus der Szene nehmen und Grafikspeicher freigeben (Schirmwechsel)
  entferne() {
    this.gruppe.removeFromParent(); this.steher?.removeFromParent();
    this.gruppe.traverse((o) => { if (!this.nahFigur || o === this.kappe || o === this.leinen) o.geometry?.dispose();      /* die Figur gehört allen Mitfliegern */ if (o.material) { if (o.material.map !== gewebeTex) o.material.map?.dispose(); o.material.dispose(); } });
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
    // in die Schnittebene: x → nach hinten (Körper +z), y → Flächennormale (sin φ, cos φ, 0)
    const sp = Math.sin(sn.phi), cp = Math.cos(sn.phi), c = sn.c;
    aus.set(sn.x + y * c * sp, sn.y + y * c * cp, sn.zLE + x * c);
    return aus;
  }

  // kam/hoehePx: für die Deckung der Leinen (Winkel eines Bildpunkts)
  aktualisiere(z, ego, kam, hoehePx) {
    this.gruppe.position.set(z.p.x, z.p.y, z.p.z);
    this.gruppe.quaternion.set(z.qq.x, z.qq.y, z.qq.z, z.qq.w);
    this.forme(z);
    this.aktualisierePilot(z);
    this.aktualisiereLeinen();
    if (kam && hoehePx) this.leinen.material.uniforms.pixelWinkel.value = 2 * Math.tan(kam.fov * Math.PI / 360) / hoehePx;
    this.helm.visible = this.gesicht.visible = !ego;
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

  // Kappe nach Bremse und Füllung formen
  forme(z) {
    const pos = this.kappe.geometry.attributes.position.array, v = this._v;
    for (let s = 0; s < this.schnitte.length; s++) {
      const sn = this.schnitte[s];
      const f = Math.min(z.f[sn.iL], z.f[sn.iR]);
      const b = sn.seite < 0 ? z.bL : z.bR;
      for (let p = 0; p < P; p++) { this.punkt(sn, this.prof[p], b, f, v); pos.set([v.x, v.y, v.z], (s * P + p) * 3); }
      sn._f = f; sn._b = b;
    }
    this.kappe.geometry.attributes.position.needsUpdate = true;
    this.kappe.geometry.computeVertexNormals();
  }

  aktualisierePilot(z) {
    const K0 = this.K0, ws = z.ws || 0, bar = z.bar || 0;
    // Gewicht verlagern: Pilot rückt zur Seite, das Gurtzeug neigt sich zur belasteten Seite, der Oberkörper noch etwas mehr
    // Eigenes Pendeln und Verdrehen gegenüber der Kappe um die Karabinermitte
    const pn = z.pilot?.nick || 0, pg = z.pilot?.gier || 0;
    this.pilot.position.set(K0.x + 0.8 * ws * Math.cos(pg), K0.y, K0.z - 0.8 * ws * Math.sin(pg));
    this.pilot.rotation.set(pn, pg, -0.9 * ws, "YXZ");
    this.oben.rotation.z = -0.6 * ws;
    this.pilot.updateMatrix(); this.oben.updateMatrix();
    const mP = this.pilot.matrix, mO = this._m.multiplyMatrices(mP, this.oben.matrix);
    this.kopf.copy(this.augeLokal).applyMatrix4(mO);
    // Oben drehen die Maillons zum größten Teil mit (das Leinenbündel ist dort noch schmal); Hände in Pilotenachsen
    const dm = this._dm.makeRotationY(0.8 * pg), dh = this._dh.makeRotationFromEuler(this._eu.set(0.6 * pn, pg, 0, "YXZ"));
    const um = (p, m) => p.sub(K0).applyMatrix4(m).add(K0);
    for (let i = 0; i < 2; i++) {
      const seite = i === 0 ? -1 : 1, b = i === 0 ? z.bL : z.bR, g = this.gurte[i], arm = this.arme[i];
      // Tragegurte: Karabiner am Gurtzeug, Maillons oben; der Beschleuniger zieht den A-Gurt herunter [A: 12 cm bei Vollgas]
      const kar = this._a.set(KARABINER_X * seite, 0, 0).applyMatrix4(mP);
      const mA = this.ziele.A[i].set(K0.x + MAILLON_X * seite, K0.y + GURT_LAENGE - 0.12 * bar, K0.z - 0.04);
      // Zweileiner: B bleibt fast stehen. Dreileiner: B geht etwa zur Hälfte mit, C bleibt [A]
      const mB = this.ziele.B[i].set(K0.x + MAILLON_X * seite, K0.y + GURT_LAENGE - (g.C ? 0.07 : 0.02) * bar, K0.z + (g.C ? 0 : 0.04));
      um(mA, dm); um(mB, dm);
      zwischen(g.A, kar, mA); zwischen(g.B, kar, mB);
      let hinten = mB;
      if (g.C) { hinten = um(this.ziele.C[i].set(K0.x + MAILLON_X * seite, K0.y + GURT_LAENGE, K0.z + 0.045), dm); zwischen(g.C, kar, hinten); }
      g.karabiner.position.copy(kar); g.karabiner.rotation.set(0, Math.PI / 2, 0);
      // Bremsrolle am hintersten Gurt, 9 cm unter dem Maillon
      const rolle = this.ziele.Rolle[i].lerpVectors(kar, hinten, (GURT_LAENGE - 0.09) / GURT_LAENGE);
      rolle.x += 0.012 * seite; rolle.z += 0.01;
      g.rolle.position.copy(rolle);
      // Hand am Bremsgriff: Hände oben = knapp unter der Rolle; volle Bremse = neben der Hüfte
      const bb = Math.max(0, Math.min(1, b));
      const griff = this.griffe[i].set(
        K0.x + seite * (0.292 + 0.02 * bb + 0.03 * Math.sin(Math.PI * bb)),
        K0.y + 0.385 - 0.64 * bb,
        K0.z + 0.02 - 0.33 * bb + 0.41 * bb * bb);          // Hände vor der Brust nach unten, erst bei tiefer Bremse neben die Hüfte
      um(griff, dh);
      // Arm: Schulter → Ellbogen → Hand (zwei Glieder, Ellbogen nach außen und unten)
      const sch = this._b.copy(this.schulterLokal[i]).applyMatrix4(mO);
      const d = this._c.subVectors(griff, sch); let L = d.length();
      L = Math.max(Math.abs(OA - UA) + 0.01, Math.min(OA + UA - 0.002, L)); d.normalize();
      const a = (OA * OA - UA * UA + L * L) / (2 * L), h = Math.sqrt(Math.max(0, OA * OA - a * a));
      const pol = new THREE.Vector3(0.7 * seite, -0.9, 0.45); pol.addScaledVector(d, -pol.dot(d)).normalize();
      const ell = sch.clone().addScaledVector(d, a).addScaledVector(pol, h);
      const hand = sch.clone().addScaledVector(d, L);
      zwischen(arm.ober, sch, ell); arm.ellbogen.position.copy(ell); zwischen(arm.unter, ell, hand);
      arm.hand.position.copy(hand);
      // Faust: y = Unterarm, x = quer; der Griff liegt quer in der Hand, zwei Bänder führen zum Knoten der Bremsleine darüber
      const hy = this._hy.subVectors(hand, ell).normalize(), hx = this._hx.set(1, 0, 0).applyMatrix4(dh); hx.addScaledVector(hy, -hx.dot(hy)).normalize();
      const hz = this._hz.crossVectors(hx, hy); this._hm.makeBasis(hx, hy, hz); arm.hand.quaternion.setFromRotationMatrix(this._hm);
      const g0 = this._g0.copy(hand).addScaledVector(hx, -0.05), g1 = this._g1.copy(hand).addScaledVector(hx, 0.05);
      zwischen(arm.griff, g0, g1);
      const knoten = griff.copy(this._c.subVectors(rolle, hand).setLength(Math.min(0.075, Math.max(0.01, rolle.distanceTo(hand) - 0.02)))).add(hand);
      zwischen(arm.schlaufe[0], g0, knoten); zwischen(arm.schlaufe[1], g1, knoten);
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
