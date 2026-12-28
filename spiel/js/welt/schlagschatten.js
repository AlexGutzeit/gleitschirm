// schlagschatten.js – echte Schlagschatten von Bäumen und Häusern (Stufen „Hoch“ und darüber) in drei Karten: nah, mittel, weit.
//
// Eine Kamera in Richtung der Sonne zeichnet nur die Tiefe von Wald und Häusern; Gelände, Bäume und Häuser fragen dort nach, ob etwas
// zwischen ihnen und der Sonne steht. Die Karten decken den Teil des Blickfelds ab, in dem Boden zu sehen ist: Wer 600 m über Grund
// fliegt, braucht keine Karte für die ersten 500 m. Die Mitten rasten auf ganze Bildpunkte ein, sonst flimmern die Ränder beim Fliegen.
// Bäume und Häuser stehen still: Jede Karte reicht 15 % weiter als nötig und gilt, bis der Blick aus ihr herausläuft (oder 0,5–1,5 s, damit
// Neugebautes seinen Schatten bekommt). Je Bild höchstens eine Karte, das spart gegenüber „jedes Bild“ rund 5 ms am Laptop. Bergschatten kommen aus bergschatten.js, der Schatten des eigenen Schirms
// wird im Gelände-Shader gerechnet (schirmschatten.js).
import * as THREE from "../../vendor/three.module.js";

const ALTER = [20, 40, 60];           // so viele Bilder gilt eine Karte höchstens
const TIEFE = 2500;                  // m vor und hinter der Mitte entlang der Sonnenrichtung

export const schlagUniforms = () => ({
  schlagKarte0: { value: null }, schlagKarte1: { value: null }, schlagKarte2: { value: null },
  schlagMitte: { value: new THREE.Vector3() }, schlagRechts: { value: new THREE.Vector3(1, 0, 0) }, schlagHoch: { value: new THREE.Vector3(0, 0, 1) }, schlagRichtung: { value: new THREE.Vector3(0, 1, 0) },
  schlagLage: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },   // Mitte im Lichtraum, 1 / Kantenlänge (0 = aus), Kantenlänge eines Bildpunkts (1 = ganze Karte)
});

// schlagSonne(p, abstand): 1 = frei, 0 = im Schatten; abstand (m) zur Sonne hin, damit eine Fläche nicht sich selbst beschattet
export const schlagGLSL = /* glsl */`
#ifdef SCHLAG
uniform highp sampler2DShadow schlagKarte0;
uniform highp sampler2DShadow schlagKarte1;
uniform highp sampler2DShadow schlagKarte2;
uniform vec3 schlagMitte;
uniform vec3 schlagRechts;
uniform vec3 schlagHoch;
uniform vec3 schlagRichtung;
uniform vec4 schlagLage[3];
float schlagPunkt(int k, vec3 q) { return k == 0 ? texture(schlagKarte0, q) : k == 1 ? texture(schlagKarte1, q) : texture(schlagKarte2, q); }
float schlagSonne(vec3 p, float abstand) {
  vec3 q = p - schlagMitte;
  vec2 l = vec2(dot(q, schlagRechts), dot(q, schlagHoch));
  float t = dot(q, schlagRichtung);
  for (int k = 0; k < 3; k++) {
    vec4 L = schlagLage[k];
    if (L.z <= 0.0) continue;
    vec2 u = (l - L.xy) * L.z, r = abs(u);
    float rand = max(r.x, r.y);
    if (rand > 0.49) continue;
    float e = L.w, z = 0.5 - (t + abstand + 0.7 * e / L.z) / ${(2 * TIEFE).toFixed(1)};   // grobe Karte: mehr Abstand
    vec2 uv = u + 0.5;
    float s = schlagPunkt(k, vec3(uv, z)) * 2.0;
    s += schlagPunkt(k, vec3(uv + vec2(0.9, 0.4) * e, z)) + schlagPunkt(k, vec3(uv + vec2(-0.4, 0.9) * e, z))
       + schlagPunkt(k, vec3(uv + vec2(-0.9, -0.4) * e, z)) + schlagPunkt(k, vec3(uv + vec2(0.4, -0.9) * e, z));
    s /= 6.0;
    return k == 2 ? mix(s, 1.0, smoothstep(0.38, 0.49, rand)) : s;                          // außen weich auslaufen
  }
  return 1.0;
}
#else
float schlagSonne(vec3 p, float abstand) { return 1.0; }
#endif
`;

// Shader-Fassung eines Materials umschalten
export function schalteSchlag(m, an) { if (an) m.defines.SCHLAG = 1; else delete m.defines.SCHLAG; m.needsUpdate = true; }

export class Schlagschatten {
  // werfer: Gruppen, deren Materialien eine Schattenfassung in userData.schatten tragen
  constructor(renderer, licht, werfer) {
    this.renderer = renderer; this.u = licht; this.werfer = werfer; this.groesse = 0; this.bilder = 0;
    this.kam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2 * TIEFE); this.karten = [];
    this.leer = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType); this.leer.compareFunction = THREE.LessEqualCompare;
    for (const n of [0, 1, 2]) licht["schlagKarte" + n].value = this.leer;
    this._v = new THREE.Vector3(); this._m = new THREE.Vector3(); this.zaehler = { durchgaenge: 0 };
  }
  // groesse: Kantenlänge der Karten in Bildpunkten, 0 = aus; weite: bis dahin (m) fallen Schatten
  setze(groesse, weite = 2400) {
    this.weite = weite; if (groesse === this.groesse) return;
    for (const k of this.karten) { k.ziel.depthTexture.dispose(); k.ziel.dispose(); }
    this.karten = []; this.groesse = groesse; this.bilder = 0;
    for (const n of [0, 1, 2]) {
      this.u["schlagKarte" + n].value = this.leer; this.u.schlagLage.value[n].set(0, 0, 0, 0);
      if (!groesse) continue;
      const tiefe = new THREE.DepthTexture(groesse, groesse, THREE.UnsignedIntType); tiefe.compareFunction = THREE.LessEqualCompare; tiefe.minFilter = tiefe.magFilter = THREE.LinearFilter;
      this.karten.push({ ziel: new THREE.WebGLRenderTarget(groesse, groesse, { depthTexture: tiefe, format: THREE.RedFormat, type: THREE.UnsignedByteType, generateMipmaps: false }), frisch: false });
    }
  }

  // vor dem Hauptbild. ueberGrund: Höhe der Kamera über dem Gelände (m); sonne: Richtung
  vorZeichnen(kamera, ueberGrund, sonne) {
    if (!this.groesse) return;
    const U = this.u, L = U.schlagLage.value, C = kamera.position, r = this.renderer;
    if (sonne.y < 0.03) { for (const l of L) l.z = 0; for (const k of this.karten) k.frisch = false; return; }
    // Bezug wechselt nur mit der Sonne oder nach 5 km: dann alle Karten neu
    if (U.schlagRichtung.value.dot(sonne) < 0.9999997 || U.schlagMitte.value.distanceTo(C) > 5000 || !this.bilder) {
      U.schlagRichtung.value.copy(sonne); U.schlagMitte.value.copy(C);
      U.schlagRechts.value.set(-sonne.z, 0, sonne.x).normalize(); U.schlagHoch.value.crossVectors(sonne, U.schlagRechts.value).normalize();
      for (const k of this.karten) k.frisch = false;
    }
    this.bilder++;
    const vor = this._v.set(0, 0, -1).transformDirection(kamera.matrixWorld), diag = Math.tan(kamera.fov * Math.PI / 360) * Math.hypot(1, kamera.aspect);
    const start = Math.max(0, Math.min(1500, ueberGrund * 0.85 - 15)), g = 1 + start / 500, grenzen = [[0, start + 130 * g], [start, start + 560 * g], [start, start + this.weite]];
    if (start === 0) grenzen[1][0] = 90;
    let gezeichnet = false;
    this.karten.forEach((k, n) => {
      const [a, b] = grenzen[n], m = (a + b) / 2, bedarf = Math.hypot((b - a) / 2, b * diag) * 0.92;                        // Kugel um den Abschnitt des Blickfelds
      const q = this._m.copy(C).addScaledVector(vor, m).sub(U.schlagMitte.value), qx = q.dot(U.schlagRechts.value), qy = q.dot(U.schlagHoch.value);
      if (k.frisch) {
        const reicht = Math.max(Math.abs(qx - k.x), Math.abs(qy - k.y)) + bedarf <= k.R && k.R < bedarf * 1.5;
        if ((reicht && this.bilder - k.bild < ALTER[n]) || gezeichnet) return;
      }
      gezeichnet = true;
      const R = Math.ceil(bedarf * 1.15 / 16) * 16, zelle = 2 * R / this.groesse, x = Math.round(qx / zelle) * zelle, y = Math.round(qy / zelle) * zelle;
      k.x = x; k.y = y; k.R = R; k.bild = this.bilder;
      const kam = this.kam; kam.left = -R; kam.right = R; kam.top = R; kam.bottom = -R; kam.updateProjectionMatrix();
      kam.matrixAutoUpdate = false;
      kam.matrix.makeBasis(U.schlagRechts.value, U.schlagHoch.value, U.schlagRichtung.value);
      kam.matrix.setPosition(this._m.copy(U.schlagMitte.value).addScaledVector(U.schlagRechts.value, x).addScaledVector(U.schlagHoch.value, y).addScaledVector(U.schlagRichtung.value, TIEFE));
      kam.matrixWorldNeedsUpdate = true; kam.updateMatrixWorld(true);
      this.zeichne(k.ziel, kam);
      L[n].set(x, y, 1 / (2 * R), 1 / this.groesse); U["schlagKarte" + n].value = k.ziel.depthTexture; k.frisch = true; this.zaehler.durchgaenge++;
    });
  }
  zeichne(ziel, kam) {
    const r = this.renderer, alt = r.getRenderTarget(), auto = r.autoClear, U = this.u, karten = [0, 1, 2].map((n) => U["schlagKarte" + n].value), getauscht = [];
    for (const n of [0, 1, 2]) U["schlagKarte" + n].value = this.leer;       // nicht aus der Karte lesen, die gerade entsteht
    r.setRenderTarget(ziel); r.clear(); r.autoClear = false;
    try {
      for (const w of this.werfer) {
        w.traverseVisible((o) => { const s = o.isMesh && o.material.userData?.schatten; if (s) { getauscht.push(o, o.material); o.material = s; } });
        r.render(w, kam);
      }
    } finally {
      for (let i = 0; i < getauscht.length; i += 2) getauscht[i].material = getauscht[i + 1];
      r.autoClear = auto; r.setRenderTarget(alt); for (const n of [0, 1, 2]) U["schlagKarte" + n].value = karten[n];
    }
  }
}
