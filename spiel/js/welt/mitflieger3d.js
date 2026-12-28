// mitflieger3d.js – zeichnet die anderen Piloten (kern/mitflieger.js). Je Schirm fünf Zeichenaufrufe: Kappe, Leinen, Pilot (drei Netze, die sich alle
// teilen). Nahe Kappen werden jedes Bild neu geformt, ferne nur ab und zu.
import * as THREE from "../../vendor/three.module.js";
import { Schirm3D } from "./schirm3d.js";
import { baueSchirm, startZustand } from "../kern/flugmodell.js";
import { SCHIRME, STANDARD_SCHIRM, pilotFuer } from "../kern/schirm-daten.js";

const JACKEN = [0x2f4a6e, 0x8f2b25, 0x2f5f3d, 0x34373d, 0xb8651f, 0x4b7f9a, 0x6a6f3a], HELME = [0xe9e6de, 0x24272c, 0xc9382c, 0xd9c23a, 0x3a6fb0];

// Stehender Pilot nach der Landung (Füße bei 0, Blick nach −z), als drei Netze wie die sitzende Figur
function stehendeFigur() {
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), O = new THREE.Vector3(0, 1, 0), V = (x, y, z) => new THREE.Vector3(x, y, z);
  const netz = (teile) => {
    const pos = [], nor = [], col = [], idx = [], p = V(0, 0, 0), nm = new THREE.Matrix3(), f = new THREE.Color();
    for (const [g, m, farbe] of teile) { const n0 = pos.length / 3, P = g.attributes.position, N = g.attributes.normal; nm.getNormalMatrix(m); f.set(farbe); for (let i = 0; i < P.count; i++) { p.fromBufferAttribute(P, i).applyMatrix4(m); pos.push(p.x, p.y, p.z); p.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor.push(p.x, p.y, p.z); col.push(f.r, f.g, f.b); } for (const i of g.index.array) idx.push(n0 + i); g.dispose(); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); return g;
  };
  const glied = (a, b, r, farbe) => { const d = b.clone().sub(a), l = d.length(); return [new THREE.CapsuleGeometry(r, l, 3, 8), new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), Q.clone().setFromUnitVectors(O, d.normalize()), V(1, 1, 1)), farbe]; };
  const kugel = (o, sx, sy, sz, farbe) => [new THREE.SphereGeometry(1, 12, 9), M.clone().compose(o, Q.clone(), V(sx, sy, sz)), farbe], rest = [], jacke = [], hose = 0x3a4048, sack = 0x23262b;
  for (const s of [-1, 1]) {
    rest.push(glied(V(0.10 * s, 0.86, 0), V(0.12 * s, 0.48, -0.03), 0.078, hose), glied(V(0.12 * s, 0.48, -0.03), V(0.13 * s, 0.12, 0.02), 0.058, hose), kugel(V(0.13 * s, 0.055, -0.05), 0.055, 0.055, 0.14, 0x2a2420), kugel(V(0.27 * s, 0.86, -0.14), 0.04, 0.05, 0.04, 0xb98a6c));
    jacke.push(glied(V(0.19 * s, 1.40, 0.01), V(0.26 * s, 1.13, 0.03), 0.052, 0xffffff), glied(V(0.26 * s, 1.13, 0.03), V(0.27 * s, 0.92, -0.10), 0.043, 0xffffff));
  }
  jacke.push(kugel(V(0, 1.20, 0), 0.19, 0.30, 0.13, 0xffffff)); rest.push(kugel(V(0, 1.02, 0.20), 0.20, 0.33, 0.17, sack), kugel(V(0, 0.92, 0), 0.17, 0.11, 0.13, hose), kugel(V(0, 1.60, -0.045), 0.075, 0.10, 0.07, 0xc79a7c));      // Gurtzeug mit Protektor am Rücken, Gesicht
  return { rest: netz(rest), jacke: netz(jacke), helm: netz([kugel(V(0, 1.655, 0.015), 0.125, 0.125, 0.14, 0xffffff)]) };
}

export class Mitflieger3D {
  constructor(szene, licht) { this.gruppe = new THREE.Group(); szene.add(this.gruppe); this.licht = licht; this.modelle = new Map(); this.figur = null; this.nr = 0; this._p = new THREE.Vector3(); }
  figurHolen() {
    if (this.figur) return this.figur;
    const d = SCHIRME[STANDARD_SCHIRM], S = baueSchirm(d, pilotFuer(d)), ort = new THREE.Group(), vorlage = new Schirm3D(ort, S, this.licht), z = startZustand(S, { x: 0, y: 0, z: 0 }, 0); z.bL = z.bR = 0.1;
    vorlage.aktualisiere(z, false); this.figur = vorlage.backeFigur(); vorlage.entferne(); return this.figur;
  }
  aktualisiere(schwarm, kam, hoehePx) {
    this.nr++; const px = 2 * Math.tan(kam.fov * Math.PI / 360) / hoehePx, p = this._p;
    for (const a of schwarm.alle) {
      let M = this.modelle.get(a.nr);
      if (!M) { M = new Schirm3D(this.gruppe, a.S, this.licht, { figur: this.figurHolen(), farben: a.farben, jacke: JACKEN[a.nr % JACKEN.length], helm: HELME[Math.floor(a.helm * HELME.length)] }); this.modelle.set(a.nr, M); M.neu = true; }
      const r = a.gelandet ? 0 : schwarm.rest; p.set(a.p.x + a.v.x * r, a.p.y + a.v.y * r, a.p.z + a.v.z * r); const d = p.distanceTo(kam.position);
      M.aktualisiereMitflieger(a.z, p, d, px, !a.gelandet && (M.neu || (this.nr + a.nr) % (d < 80 ? 1 : d < 400 ? 3 : 20) === 0)); M.neu = false; M.bild = this.nr;
      if (a.gelandet) M.stehe(a.gelandet, a.boden ?? p.y - 1, this.stehend ??= stehendeFigur());
    }
    for (const [nr, M] of this.modelle) if (M.bild !== this.nr) { M.entferne(); this.modelle.delete(nr); }
  }
  leeren() { for (const M of this.modelle.values()) M.entferne(); this.modelle.clear(); }
}
