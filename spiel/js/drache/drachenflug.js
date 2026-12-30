// drachenflug.js – verbindet den Drachen aus der Drachenwacht (flug.js, drache.js, kamera.js, strahlbild.js) mit der Welt des Gleitschirm-Spiels. Ein Spaß neben der
// Simulation: Tempo, Rolle, Salto, Sturzflug und Schubhebel sind die der Drachenwacht; Wind, Thermik und Abwind sind dieselben wie beim Gleitschirm und tragen ihn mit (flug.js, SEGEL).
// Wird erst geladen, wenn man ihn wählt.
import * as THREE from "../../vendor/three.module.js";
import { erzeugeFlug, SEGEL } from "./flug.js";
import { erzeugeDrache } from "./drache.js";
import { erzeugeKamera } from "./kamera.js";
import { erzeugeStrahlbild } from "./strahlbild.js";
import { setzeSonne } from "./licht.js";

const DT = 1 / 60, PUNKT = [{ x: 0, y: 0, z: 0 }];
const WENDE = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);      // Drache schaut nach +z, der Gleitschirm nach −z

export class Drachenflug {
  /** hoehe(x, z): Gelände samt Seen (unbekannt < −400); stoesst(p): steckt der Punkt in Baum, Haus, Bauwerk oder Seil? oben(x, z): Oberkante von Bäumen und Häusern; kam: Kamera des Spiels */
  constructor({ szene, kam, hoehe, stoesst, oben, art = "feuer" }) {
    this.szene = szene; this.kam = kam; this.art = art; this.modell = erzeugeDrache({ art }); this.gruppe = this.modell.gruppe; this.gruppe.rotation.order = "YXZ"; this.gruppe.name = "Drache"; szene.add(this.gruppe);
    this.maul = this.modell.maulAnker;
    let zuletzt = 0; this.boden = (x, z) => { const h = hoehe(x, z); return h > -400 ? (zuletzt = h) : zuletzt; };      // noch nicht geladen: letzte bekannte Höhe
    this.hohen = { hill: this.boden }; const ort = new THREE.Vector3(), treffer = { position: new THREE.Vector3() };
    // flug.js drückt den Drachen vom Mittelpunkt des Hindernisses weg. Den kennt hier niemand: Stößt der Körper an, liegt es voraus, sonst jenseits des Flügels
    this.stadt = { kollidiert: (q) => { if (!stoesst(ort.copy(q), PUNKT)) return null; const p = this.gruppe.position, x = q.x - p.x, z = q.z - p.z, y = this.fz ? this.fz.yaw : 0, fluegel = Math.hypot(x, z) > 2.5;
      treffer.position.set(q.x + (fluegel ? x : Math.sin(y) * 5), q.y, q.z + (fluegel ? z : Math.cos(y) * 5)); return treffer; } };
    this.strahl = erzeugeStrahlbild({ szene, vorrat: () => null, pruefe: (x, y, z) => y < this.boden(x, z) || y < oben(x, z) });
    this.quelle = { aktiv: false, art, id: 1, unbegrenzt: true, pos: new THREE.Vector3(), richtung: new THREE.Vector3(), tempo: 0, vel: new THREE.Vector3() };
    this.kamera = erzeugeKamera({ kamera: kam, hohen: this.hohen }); this.alt = { near: kam.near, fov: kam.fov }; this.zeit = 0; this.akku = 0; this.fz = null; this.ein = {}; this.ereignis = {}; this.vorher = new THREE.Vector3(); this.qVor = new THREE.Quaternion(); this.qJetzt = new THREE.Quaternion();
  }
  /** kurs in Grad (0 = Nord, 90 = Ost) */
  beginne(p, kurs) {
    const yaw = Math.PI - kurs * Math.PI / 180; this.flug = erzeugeFlug({ hohen: this.hohen, stadt: this.stadt, startPos: new THREE.Vector3(p.x, p.y, p.z), startYaw: yaw }); this.flug.setzeFluegelQuelle(() => this.modell.fluegelPunkte());
    this.gruppe.position.set(p.x, p.y, p.z); this.gruppe.rotation.set(0, yaw, 0); this.zeit = this.akku = 0; this.kamera.zuruecksetzen(false); this.schritt({ nicken: 0, kurve: 0, rolle: 0, schub: 0.8 }); this.vorher.copy(this.gruppe.position); this.qVor.copy(this.gruppe.quaternion);
  }
  /** Luft am Körper und an beiden Flügeln, aus derselben Atmosphäre wie beim Gleitschirm */
  fuehle() {
    if (!this.luft) return null; const p = this.gruppe.position, y = this.fz?.yaw ?? 0, t = this.luftUhr += DT, a = Math.cos(y) * SEGEL.FLUEGEL, b = -Math.sin(y) * SEGEL.FLUEGEL, m = this.luft(p, t);
    return { x: m.x, y: m.y, z: m.z, links: this.luft({ x: p.x + a, y: p.y, z: p.z + b }, t).y, rechts: this.luft({ x: p.x - a, y: p.y, z: p.z - b }, t).y };
  }
  schritt(ein) {
    this.zeit += DT; this.flug.setzeSimZeit(this.zeit); this.vorher.copy(this.gruppe.position); this.qVor.copy(this.gruppe.quaternion); const f = this.fz = this.flug.aktualisiere(DT, ein, this.fuehle()), g = this.gruppe, E = this.ereignis; this.ein = ein;
    g.position.copy(f.pos); g.rotation.set(-f.pitchKoerper, f.yaw, f.rollwinkel);
    this.modell.aktualisiere(DT, { tempo: f.tempo, nicken: ein.nicken || 0, boost: f.boostAktiv, steigt: f.steigt, pitch: f.pitch, yaw: f.yaw, rolleRichtung: f.rolleRichtung, spucken: ein.spucken, schwebt: f.schwebt, segelt: f.segelt, sturz: f.sturz, kopfExtra: f.kopfExtra });
    if (f.knall) E.knall = true; if (f.rolleGeloest || f.loopGeloest) E.manoever = true; if (f.loopVerweigert || f.rolleVerweigert) E.nein = f.loopVerweigert === "hoehe" ? "hoehe" : "ausdauer";
    return f;
  }
  /** so viel Zeit fliegen, wie das Bild gedauert hat; lies() liefert die Eingabe, erledigt(f) meldet zurück; luft(p, t) = Bewegung der Luft, t = Flugzeit */
  fliege(dt, lies, erledigt, luft = null, t = 0) { this.luft = luft; if (!(Math.abs((this.luftUhr ?? 1e9) - t) < 0.3)) this.luftUhr = t; this.akku += Math.min(dt, 0.1); while (this.akku >= DT) { this.akku -= DT; erledigt?.(this.schritt(lies())); } return this.fz; }
  /** einmal je Bild nach fliege(): Zwischenlage, Kamera, Feuer */
  bild(dt, ego) {
    const g = this.gruppe, f = this.fz, a = this.akku / DT, p = g.position.clone(); this.qJetzt.copy(g.quaternion); this.modell.zier(); g.position.lerpVectors(this.vorher, p, a); g.quaternion.slerpQuaternions(this.qVor, this.qJetzt, a); g.updateMatrixWorld(true);
    this.kamera.setzeEgo(ego); const ort = g.position.clone(); this.kamera.aktualisiere(dt, { ...f, pos: ort, spuckt: !!this.ein.spucken }, g, this.modell.auge(true)); const e = this.kamera.egoWert(); this.strahl.setzeEgo(e); if (this.modell.maulSchein && e > 0.6) this.modell.maulSchein.visible = false;
    const q = this.quelle; q.aktiv = !!this.ein.spucken; q.tempo = f.tempo; this.maul.updateWorldMatrix(true, false); this.maul.getWorldPosition(q.pos); this.maul.getWorldDirection(q.richtung); q.vel.set(Math.sin(f.yaw) * Math.cos(f.pitch), Math.sin(f.pitch), Math.cos(f.yaw) * Math.cos(f.pitch)).multiplyScalar(f.tempo).add(f.wind); this.strahl.aktualisiere(dt, [q], this.kam);
    this.nachZeichnen = () => { g.position.copy(p); g.quaternion.copy(this.qJetzt); this.nachZeichnen = null; };      // nach dem Zeichnen zurück auf den Rechenstand
  }
  licht(richtung, farbe, kraft) { setzeSonne(richtung, farbe, kraft); }
  /** Lage für die übrigen Teile des Spiels (Karte, Nachladen, Anzeige): Körperachsen wie beim Gleitschirm */
  lage(z) { const f = this.fz, q = this.qJetzt.copy(this.gruppe.quaternion).multiply(WENDE); z.p.x = f.pos.x; z.p.y = f.pos.y; z.p.z = f.pos.z; z.qq.x = q.x; z.qq.y = q.y; z.qq.z = q.z; z.qq.w = q.w; z.vb.x = 0; z.vb.y = 0; z.vb.z = -f.tempo; return f; }
  /** Schatten auf dem Boden: Mitte, halbe Spannweite, halbe Tiefe */
  schatten() { const q = this.gruppe.quaternion; return { ort: this.gruppe.position, quer: new THREE.Vector3(6.5, 0, 0).applyQuaternion(q), lang: new THREE.Vector3(0, 0, 2.6).applyQuaternion(q), pilot: this.gruppe.position }; }
  ende() { this.szene.remove(this.gruppe, this.strahl.gruppe); this.strahl.abmelden(); this.strahl.gruppe.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); this.gruppe.traverse((o) => { if (o.isMesh) o.material.dispose(); }); this.kam.near = this.alt.near; this.kam.fov = this.alt.fov; this.kam.up.set(0, 1, 0); this.kam.updateProjectionMatrix(); }
}
