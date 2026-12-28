// spiegel.js – Spiegelbild für Seen und Flüsse: eine an der Wasserfläche gespiegelte Kamera zeichnet die Szene in eine Textur,
// das Gelände liest sie dort, wo Wasser ist (Fresnel, Wellen). Vorbild: Drachenwacht landschaft.js / three Reflector.
// Eigener Durchgang VOR dem Hauptbild (nicht in onBeforeRender). Eine Ebene je Bild: der Wasserspiegel der nächsten sichtbaren
// Kachel mit Wasser; Wasser mit anderem Pegel (> 4 m daneben) spiegelt nur den Himmel (Gelände-Shader).
// Schräge Nah-Ebene (Lengyel): nichts unterhalb der Wasserfläche gerät ins Spiegelbild. Der logarithmische Tiefenpuffer
// rechnet mit w, das die schräge Ebene nicht verändert.
import * as THREE from "../../vendor/three.module.js";

export class Spiegel {
  // u: gemeinsame Uniforms des Geländes (spiegelBild, spiegelMatrix, spiegelAn, spiegelHoehe)
  constructor(renderer, u, { anteil = 0.5, jedesZweite = false } = {}) {
    this.renderer = renderer; this.u = u;
    this.anteil = anteil;              // Kantenlänge relativ zur Zeichenfläche; 0 = aus
    this.jedesZweite = jedesZweite;    // nur jedes zweite Bild neu zeichnen (Handy)
    this.kam = new THREE.PerspectiveCamera();
    this.ausblenden = [];              // Objekte, die im Spiegelbild fehlen dürfen (spart den zweiten Durchgang)
    this.tausche = null;               // (an) → Gelände auf die Fassung fürs Spiegelbild umstellen und zurück
    this.vorher = null;                // (hoehe) → weitere Objekte, die diesmal fehlen dürfen (z. B. Kacheln unter dem Wasserspiegel)
    this.ziel = null; this.frisch = false;
    this.zaehler = { durchgaenge: 0, hoehe: null };
    this._n = new THREE.Vector3(0, 1, 0); this._p = new THREE.Vector3(); this._k = new THREE.Vector3();
    this._b = new THREE.Vector3(); this._g = new THREE.Vector2(); this._rot = new THREE.Matrix4();
    this._ebene = new THREE.Plane(); this._clip = new THREE.Vector4(); this._q = new THREE.Vector4();
    this._leer = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1); this._leer.needsUpdate = true;
    u.spiegelBild.value = this._leer;
  }

  _ziel(w, h) {
    if (this.ziel && this.ziel.width === w && this.ziel.height === h) return this.ziel;
    this.ziel?.dispose();
    this.ziel = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: true });
    return this.ziel;
  }

  // hoehe: Wasserspiegel (m) oder null; vorher kamera.updateMatrixWorld()
  vorZeichnen(szene, kamera, hoehe) {
    const u = this.u, r = this.renderer;
    if (!this.anteil || hoehe == null) { u.spiegelAn.value = 0; this.frisch = false; this.zaehler.hoehe = null; return; }
    this._k.setFromMatrixPosition(kamera.matrixWorld);
    if (this._k.y < hoehe + 0.5) { u.spiegelAn.value = 0; this.frisch = false; return; }
    // Handy: jedes zweite Bild auslassen – Bild und Zuordnung stammen dann beide aus dem vorigen Bild und passen zueinander
    if (this.jedesZweite && this.frisch && u.spiegelAn.value === 1 && u.spiegelHoehe.value === hoehe) { this.frisch = false; return; }
    const g = r.getDrawingBufferSize(this._g), w = Math.max(64, Math.round(g.x * this.anteil)), h = Math.max(64, Math.round(g.y * this.anteil));
    const ziel = this._ziel(w, h);
    // gespiegelte Kamera
    // Spiegelung an der waagerechten Ebene y = hoehe: (x, y, z) → (x, 2·hoehe − y, z)
    const n = this._n, p = this._p.set(0, hoehe, 0), kam = this.kam;
    this._rot.extractRotation(kamera.matrixWorld);
    const blick = this._b.set(0, 0, -1).applyMatrix4(this._rot).add(this._k);
    blick.y = 2 * hoehe - blick.y;
    kam.position.set(this._k.x, 2 * hoehe - this._k.y, this._k.z);
    kam.up.set(0, 1, 0).applyMatrix4(this._rot).reflect(n);
    kam.lookAt(blick);
    kam.near = kamera.near; kam.far = kamera.far;
    kam.updateMatrixWorld();
    kam.projectionMatrix.copy(kamera.projectionMatrix);
    // schräge Nah-Ebene = Wasserfläche
    this._ebene.setFromNormalAndCoplanarPoint(n, p).applyMatrix4(kam.matrixWorldInverse);
    const c = this._clip.set(this._ebene.normal.x, this._ebene.normal.y, this._ebene.normal.z, this._ebene.constant);
    const pm = kam.projectionMatrix.elements, q = this._q;
    q.x = (Math.sign(c.x) + pm[8]) / pm[0]; q.y = (Math.sign(c.y) + pm[9]) / pm[5]; q.z = -1; q.w = (1 + pm[10]) / pm[14];
    c.multiplyScalar(2 / c.dot(q));
    pm[2] = c.x; pm[6] = c.y; pm[10] = c.z + 1 - 0.003; pm[14] = c.w;
    kam.projectionMatrixInverse.copy(kam.projectionMatrix).invert();
    // Zuordnung Weltpunkt → Textur
    u.spiegelMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(kam.projectionMatrix).multiply(kam.matrixWorldInverse);
    // zeichnen (im Spiegelbild selbst spiegelt nichts – sonst läse das Wasser aus dem Bild, das gerade entsteht)
    const alt = r.getRenderTarget();
    u.spiegelAn.value = 0; u.spiegelBild.value = this._leer; if (u.spiegelDurchgang) { u.spiegelDurchgang.value = 1; u.spiegelEbene.value = hoehe - 0.05; }
    this.tausche?.(true);
    r.setRenderTarget(ziel);
    r.clear();
    const weg = this.vorher ? this.ausblenden.concat(this.vorher(hoehe)) : this.ausblenden;
    const war = weg.map((o) => o.visible);
    for (const o of weg) o.visible = false;
    try { r.render(szene, kam); } finally {
      this.tausche?.(false);
      weg.forEach((o, i) => { o.visible = war[i]; });
      if (u.spiegelDurchgang) u.spiegelDurchgang.value = 0;
      r.setRenderTarget(alt);
      u.spiegelBild.value = ziel.texture; u.spiegelAn.value = 1; u.spiegelHoehe.value = hoehe;
    }
    this.frisch = true; this.zaehler.durchgaenge++; this.zaehler.hoehe = hoehe;
  }

  // Schattierer fürs Spiegelbild vorab übersetzen (Zeichnen in eine Textur ist eine eigene Fassung jedes Programms)
  aufwaermen(szene, kamera) {
    if (!this.anteil) return;
    const ziel = this._ziel(64, 64), alt = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(ziel); this.tausche?.(true);
    try { this.renderer.compile(szene, kamera); } finally { this.tausche?.(false); this.renderer.setRenderTarget(alt); }
  }
}
