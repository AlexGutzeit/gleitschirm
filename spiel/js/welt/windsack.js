// windsack.js – Windsäcke an den Landeplätzen (aus gebiet.json, OSM). Zeigen, wohin der Bodenwind weht, und füllen sich mit ihm.
// Wie übliche Windsäcke: fünf Streifen orange/weiß, waagrecht ab etwa 28 km/h (15 kn), darunter hängt er je schwächer desto tiefer [A].
// Wind aus der Atmosphäre in Masthöhe (atmo.teile, ohne die feine Turbulenz), dazu Flattern nach der Turbulenzstärke.
import * as THREE from "../../vendor/three.module.js";

const MAST = 6, LANG = 2.4, R0 = 0.3, R1 = 0.13, STREIFEN = 5, VOLL = 7.7;   // m, m/s

function sackGeometrie() {
  // Kegelstumpf entlang +x (Öffnung R0 bei x = 0, Ende R1 bei x = LANG); Streifen je Dreieck gefärbt (scharfe Grenzen)
  let geo = new THREE.CylinderGeometry(R1, R0, LANG, 16, STREIFEN, true);
  geo.rotateZ(-Math.PI / 2); geo.translate(LANG / 2, 0, 0);
  geo = geo.toNonIndexed();
  const p = geo.attributes.position, farben = new Float32Array(p.count * 3);
  const orange = [0.95, 0.35, 0.05], weiss = [0.92, 0.92, 0.9];
  for (let i = 0; i < p.count; i += 3) {
    const xm = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3;
    const c = Math.min(STREIFEN - 1, Math.floor(xm / LANG * STREIFEN)) % 2 === 0 ? orange : weiss;
    for (let k = 0; k < 3; k++) farben.set(c, (i + k) * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(farben, 3));
  return geo;
}

export class Windsaecke {
  constructor(szene, H, landeplaetze) {
    this.H = H; this.liste = [];
    const sackGeo = sackGeometrie();
    const sackMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const mastGeo = new THREE.CylinderGeometry(0.04, 0.06, MAST, 8); mastGeo.translate(0, MAST / 2, 0);
    const mastMat = new THREE.MeshLambertMaterial({ color: 0x9a9a96 });
    const ringGeo = new THREE.TorusGeometry(R0, 0.02, 6, 16); ringGeo.rotateY(Math.PI / 2);
    for (const l of landeplaetze) {
      const w = H.geoZuWelt(l.lat, l.lon);
      const g = new THREE.Group(); g.position.set(w.x, 0, w.z);
      g.add(new THREE.Mesh(mastGeo, mastMat));
      const dreh = new THREE.Group(); dreh.position.y = MAST - 0.1;   // dreht sich um den Mast
      const neig = new THREE.Group();                                  // hängt nach unten
      const sack = new THREE.Mesh(sackGeo, sackMat);
      neig.add(sack, new THREE.Mesh(ringGeo, mastMat)); dreh.add(neig); g.add(dreh);
      g.visible = false; szene.add(g);
      this.liste.push({ g, dreh, neig, sack, x: w.x, z: w.z, hb: NaN, zeit: 0, wind: { x: 0, z: 0, sigma: 0 }, kurs: 0, haengen: Math.PI / 2, phase: Math.random() * 10 });
    }
  }

  aktualisiere(dt, atmo, t, kam) {
    for (const w of this.liste) {
      const d = Math.hypot(w.x - kam.x, w.z - kam.z);
      w.g.visible = d < 3000;
      if (!w.g.visible) continue;
      w.zeit -= dt;
      if (w.zeit < 0) {
        w.zeit = 0.5;
        const hb = this.H.hoehe(w.x, w.z);
        if (Number.isFinite(hb) && hb > -100) { w.hb = hb; w.g.position.y = hb; }
        const tl = atmo.teile({ x: w.x, y: w.hb + MAST, z: w.z }, t);
        w.wind.x = tl.wind.x; w.wind.z = tl.wind.z; w.wind.sigma = tl.sigma;
      }
      const v = Math.hypot(w.wind.x, w.wind.z);
      // Flattern: Böen ändern Richtung und Füllung, stärker bei Turbulenz
      w.phase += dt;
      const b = Math.min(1, w.wind.sigma) * (0.6 * Math.sin(w.phase * 1.7) + 0.4 * Math.sin(w.phase * 4.3 + 1));
      const vv = Math.max(0, v * (1 + 0.35 * b));
      const ziel = Math.atan2(-w.wind.z, w.wind.x) + 0.25 * b * Math.min(1, 2 / Math.max(v, 0.5));   // Gier um die Hochachse
      let dk = ziel - w.kurs; dk = Math.atan2(Math.sin(dk), Math.cos(dk));
      w.kurs += dk * Math.min(1, dt * 2.5);
      const haengen = (Math.PI / 2) * (1 - Math.min(1, vv / VOLL) ** 0.8);
      w.haengen += (haengen - w.haengen) * Math.min(1, dt * 2);
      w.dreh.rotation.y = w.kurs;
      w.neig.rotation.z = -w.haengen;
      // schlaff: schmaler und kürzer
      const f = 0.55 + 0.45 * Math.min(1, vv / (0.6 * VOLL));
      w.sack.scale.set(0.85 + 0.15 * f, f, f);
    }
  }
}
