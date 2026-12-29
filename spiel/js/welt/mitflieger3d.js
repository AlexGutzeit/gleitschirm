// mitflieger3d.js – zeichnet die anderen Piloten (kern/mitflieger.js). Je Schirm fünf Zeichenaufrufe: Kappe, Leinen, Pilot (drei Netze, die sich alle
// teilen). Nahe Kappen werden jedes Bild neu geformt, ferne nur ab und zu.
import * as THREE from "../../vendor/three.module.js";
import { Schirm3D } from "./schirm3d.js";
import { stehendeFigur } from "./pilotfigur.js";
import { baueSchirm, startZustand } from "../kern/flugmodell.js";
import { SCHIRME, STANDARD_SCHIRM, pilotFuer } from "../kern/schirm-daten.js";

const JACKEN = [0x2f4a6e, 0x8f2b25, 0x2f5f3d, 0x34373d, 0xb8651f, 0x4b7f9a, 0x6a6f3a], HELME = [0xe9e6de, 0x24272c, 0xc9382c, 0xd9c23a, 0x3a6fb0];

export class Mitflieger3D {
  constructor(szene, licht) { this.gruppe = new THREE.Group(); szene.add(this.gruppe); this.licht = licht; this.modelle = new Map(); this.figur = null; this.nr = 0; this._p = new THREE.Vector3(); }
  figurHolen() {
    if (this.figur) return this.figur;
    const d = SCHIRME[STANDARD_SCHIRM], S = baueSchirm(d, pilotFuer(d)), ort = new THREE.Group(), vorlage = new Schirm3D(ort, S, this.licht), z = startZustand(S, { x: 0, y: 0, z: 0 }, 0); z.bL = z.bR = 0.1;
    vorlage.aktualisiere(z, false); this.figur = vorlage.backeFigur(); vorlage.entferne(); return this.figur;
  }
  /** schwaerme: Listen { alle, rest } – die hier gerechneten Piloten und die der anderen Rechner einer Runde */
  aktualisiere(schwaerme, kam, hoehePx, hoeheCss = hoehePx) {
    this.nr++; const winkel = 2 * Math.tan(kam.fov * Math.PI / 360), px = winkel / hoehePx, sicht = Math.max(7 * px, 8 * winkel / hoeheCss), p = this._p, jetzt = performance.now();
    for (const schwarm of schwaerme) if (schwarm) for (const a of schwarm.alle) {
      let M = this.modelle.get(a.nr);
      if (!M) { M = new Schirm3D(this.gruppe, a.S, this.licht, { figur: this.figurHolen(), farben: a.farben, jacke: JACKEN[(a.jacke ?? a.nr) % JACKEN.length], helm: HELME[Math.floor(a.helm * HELME.length)] }); this.modelle.set(a.nr, M); M.neu = true; M.seit = this.nr > 90 ? jetzt : -1e9; }
      const r = a.gelandet ? 0 : schwarm.rest; p.set(a.p.x + a.v.x * r, a.p.y + a.v.y * r, a.p.z + a.v.z * r); const d = p.distanceTo(kam.position);
      M.aktualisiereMitflieger(a.z, p, d, px, M.neu || !a.gelandet && ((this.nr + a.nr) % (d < 80 ? 1 : d < 400 ? 3 : 20) === 0), sicht, d > 600 ? Math.min(1, (jetzt - M.seit) / 4000) : 1); M.neu = false;      /* neue tauchen in der Ferne langsam auf */ M.bild = this.nr;
      if (a.gelandet) M.stehe(a.gelandet, a.boden ?? p.y - 1, this.stehend ??= stehendeFigur());
    }
    for (const [nr, M] of this.modelle) if (M.bild !== this.nr) { M.entferne(); this.modelle.delete(nr); }
  }
  leeren() { for (const M of this.modelle.values()) M.entferne(); this.modelle.clear(); this.nr = 0; }
}
