// rettung3d.js – zeichnet den Rettungsschirm (kern/rettung.js): Rundkappe mit eingezogenem Scheitel, 20 Bahnen, Fangleinen zu einem Knoten, von dort zwei
// Gurte zu den Schultern. Eigene Form und Farben (Weiß und Signalorange), kein Vorbild eines Herstellers.
import * as THREE from "../../vendor/three.module.js";
import { farbton } from "./pilotfigur.js";

const BAHNEN = 20, JE = 4, RINGE = 14; let form = null;
// Einheitskappe (Radius 1, Saum bei y = 0): Zwischen den Nähten wölbt sich jede Bahn nach außen, der Scheitel ist von der Mittelleine heruntergezogen
function kappe() {
  if (form) return form; const pos = [], col = [], idx = [], n = BAHNEN * JE, weiss = new THREE.Color(farbton(0xf1efe9)), orange = new THREE.Color(farbton(0xe8621c));
  for (let r = 0; r <= RINGE; r++) for (let s = 0; s <= n; s++) {
    const u = r / RINGE, w = 2 * Math.PI * s / n, bahn = Math.abs(Math.sin(Math.PI * s / JE)), t = u * 1.62, rad = Math.min(1, Math.sin(Math.min(Math.PI / 2, t)) * (1 - 0.05 * Math.max(0, t - 1.4))) * (0.955 + 0.075 * bahn * u), hoch = 0.62 * Math.cos(Math.min(1.62, t)) - 0.34 * Math.exp(-((u / 0.2) ** 2)) + 0.03 * bahn * u;
    pos.push(rad * Math.cos(w), hoch, rad * Math.sin(w)); const F = Math.floor(Math.min(s, n - 1) / JE) % 4 === 0 || u > 0.93 ? orange : weiss; col.push(F.r, F.g, F.b);
    if (r && s) { const a = r * (n + 1) + s, b = a - 1, c = a - n - 1, d = c - 1; idx.push(d, c, b, c, a, b); }
  }
  form = new THREE.BufferGeometry(); form.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); form.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); form.setIndex(idx); form.computeVertexNormals(); return form;
}

export class Rettung3D {
  constructor(szene) {
    this.gruppe = new THREE.Group(); szene.add(this.gruppe);
    this.tuch = new THREE.Mesh(kappe(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: 0x1c1a17 })); this.tuch.frustumCulled = false; this.gruppe.add(this.tuch);
    const g = new THREE.BufferGeometry(); this.pos = new Float32Array((BAHNEN + 3) * 6); g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    this.leinen = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: farbton(0xd9d5c8), transparent: true, opacity: 0.75 })); this.leinen.frustumCulled = false; szene.add(this.leinen);
    this._a = new THREE.Vector3(); this._b = new THREE.Vector3(); this._c = new THREE.Vector3(); this._o = new THREE.Vector3(0, 1, 0);
  }
  /** R: z.rettung, dx/dy/dz: Versatz des gezeichneten Orts gegenüber dem gerechneten, sL, sR: Schultern in der Welt; t: Uhr für das Atmen der Kappe */
  zeige(R, versatz, sL, sR, t) {
    const o = Math.max(0, R.offen), p = this.gruppe.position.set(R.p.x + versatz.x, R.p.y + versatz.y, R.p.z + versatz.z), mitte = this._a.addVectors(sL, sR).multiplyScalar(0.5), achse = this._b.subVectors(p, mitte), l = achse.length() || 1; achse.divideScalar(l);
    this.gruppe.quaternion.setFromUnitVectors(this._o, achse); const weit = R.radius * (0.07 + 0.93 * o ** 0.8) * (1 + 0.02 * o * Math.sin(t * 5)), hoch = R.radius * (1 + 0.9 * (1 - o)) * Math.min(1, 0.15 + o * 3); this.gruppe.scale.set(weit, hoch, weit); this.gruppe.updateMatrix();
    p.addScaledVector(achse, -0.25 * hoch); this.gruppe.updateMatrix();                                     // R.p ist die Mitte der Kappe, der Saum liegt etwas tiefer
    const knoten = this._c.copy(mitte).addScaledVector(achse, Math.min(1.1, 0.3 * l)), v = this._b; let k = 0; const seg = (a, b) => { this.pos[k++] = a.x; this.pos[k++] = a.y; this.pos[k++] = a.z; this.pos[k++] = b.x; this.pos[k++] = b.y; this.pos[k++] = b.z; };
    for (let i = 0; i < BAHNEN; i++) { const w = 2 * Math.PI * i / BAHNEN; seg(v.set(0.955 * Math.cos(w), -0.03, 0.955 * Math.sin(w)).applyMatrix4(this.gruppe.matrix), knoten); }
    seg(knoten, sL); seg(knoten, sR); seg(v.set(0, 0.27, 0).applyMatrix4(this.gruppe.matrix), knoten); this.leinen.geometry.attributes.position.needsUpdate = true;
  }
  /** Gelandet: t Sekunden danach sinkt die Kappe neben dem Piloten zusammen */
  liege(t, boden, x, z, radius) {
    const k = THREE.MathUtils.smoothstep(t, 0.3, 4), p = this.gruppe.position; if (this.ab === undefined) this.ab = p.y; p.x += (x + 1.2 * radius - p.x) * 0.02; p.y = this.ab + (boden + 0.15 - this.ab) * k; this.gruppe.quaternion.slerp(new THREE.Quaternion(), 0.05); this.gruppe.scale.y = radius * (1 - 0.93 * k); this.gruppe.scale.x = this.gruppe.scale.z = radius * (1 - 0.25 * k); this.leinen.visible = t < 1; this.gruppe.visible = t < 40;
  }
  entferne() { this.gruppe.removeFromParent(); this.leinen.removeFromParent(); this.leinen.geometry.dispose(); this.leinen.material.dispose(); this.tuch.material.dispose(); }
}
