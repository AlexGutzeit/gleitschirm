// kamera.js – Ego-Sicht (vom Kopf des Piloten, Blick frei drehbar, auch hoch zur Kappe) und Sicht von hinten (nachgeführt).
import * as THREE from "../vendor/three.module.js";
import { pilotLage } from "./kern/flugmodell.js";

export class Kamera {
  constructor(seitenverhaeltnis) {
    this.kam = new THREE.PerspectiveCamera(62, seitenverhaeltnis, 0.08, 250000);
    this.modus = "hinten";
    this.vorne = new THREE.Vector3(0, 0, -1);    // geglättete waagrechte Blickrichtung (Sicht hinten)
    this.pos = new THREE.Vector3();
    this.erst = true;
    this._a = new THREE.Vector3(); this._b = new THREE.Vector3(); this._q = new THREE.Quaternion(); this._m = new THREE.Matrix4();
  }
  wechsle() { this.modus = this.modus === "ego" ? "hinten" : "ego"; this.erst = true; }

  aktualisiere(dt, z, S, schirm3d, blick, bodenHoehe) {
    const q = this._q.set(z.qq.x, z.qq.y, z.qq.z, z.qq.w);
    const p = new THREE.Vector3(z.p.x, z.p.y, z.p.z);
    if (this.modus === "ego") {
      this.kam.fov = 72;
      const kopf = schirm3d.kopf.clone().applyQuaternion(q).add(p);
      const l = pilotLage(z); q.set(l.x, l.y, l.z, l.w);      // der Pilot pendelt gegen die Kappe: Sie steht beim Schießen wirklich vor ihm
      // Blick: im Körper nach vorn, leicht nach unten; Umschauen um Körper-Hochachse und -Querachse
      const richt = new THREE.Vector3(0, 0, -1)
        .applyAxisAngle(new THREE.Vector3(1, 0, 0), -0.15 + blick.nick)
        .applyAxisAngle(new THREE.Vector3(0, 1, 0), blick.gier)
        .applyQuaternion(q);
      // Kopf hält den Horizont etwas (der Gleichgewichtssinn dämpft das Rollen)
      const oben = new THREE.Vector3(0, 1, 0).applyQuaternion(q).lerp(new THREE.Vector3(0, 1, 0), 0.35).normalize();
      this.kam.position.copy(kopf);
      this.kam.up.copy(oben);
      this.kam.lookAt(kopf.clone().add(richt));
    } else {
      this.kam.fov = 62;
      const vor = new THREE.Vector3(0, 0, -1).applyQuaternion(q); vor.y = 0;
      if (vor.lengthSq() > 1e-4) {
        vor.normalize();
        const k = this.erst ? 1 : 1 - Math.exp(-dt / 0.6);
        this.vorne.lerp(vor, k).normalize();
      }
      const ziel = p.clone().add(new THREE.Vector3(0, 2.5, 0));
      const abstand = 13, hoch = 3.5;
      const rueck = this.vorne.clone().multiplyScalar(-abstand)
        .applyAxisAngle(new THREE.Vector3(0, 1, 0), blick.gier);
      const seitlich = new THREE.Vector3().crossVectors(rueck, new THREE.Vector3(0, 1, 0)).normalize();
      rueck.applyAxisAngle(seitlich, Math.max(-0.6, Math.min(1.2, -blick.nick)));
      const soll = ziel.clone().add(rueck).add(new THREE.Vector3(0, hoch, 0));
      if (this.erst) this.pos.copy(soll); else this.pos.lerp(soll, 1 - Math.exp(-dt / 0.25));
      // nicht unter den Boden
      const hb = bodenHoehe(this.pos.x, this.pos.z);
      if (hb > -100 && this.pos.y < hb + 2) this.pos.y = hb + 2;
      this.kam.position.copy(this.pos);
      this.kam.up.set(0, 1, 0);
      this.kam.lookAt(ziel);
    }
    this.erst = false;
    this.kam.updateProjectionMatrix();
  }
}
