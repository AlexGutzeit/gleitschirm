// himmel.js – Himmelskuppel mit Sonne, Licht für Schirm und Pilot, gemeinsame Werte für Gelände-Dunst.
// Einfaches Modell: Farbverlauf Zenit → Horizont (Rayleigh: tiefblau oben, heller und weißlicher zum Horizont), Sonnenscheibe
// und Vorwärtsstreuung (Mie) um die Sonne. Tiefe Sonne färbt Licht und Dunst wärmer. Werte in linearem Farbraum.
import * as THREE from "../../vendor/three.module.js";
import { bergLichtUniforms } from "./bergschatten.js";
import { schlagUniforms } from "./schlagschatten.js";
import { schirmSchattenUniforms } from "./schirmschatten.js";
import { tiefeVertKopf, tiefeVert, tiefeFragKopf, tiefeFrag } from "./tiefe.js";

const VERT = /* glsl */`
#include <common>
${tiefeVertKopf}
varying vec3 vRicht;
void main() {
  vRicht = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
${tiefeVert}
}`;
const FRAG = /* glsl */`
#include <common>
${tiefeFragKopf}
uniform vec3 sonneRichtung;
uniform vec3 sonneFarbe;
uniform vec3 zenitFarbe;
uniform vec3 dunstFarbe;
varying vec3 vRicht;
void main() {
${tiefeFrag}
  vec3 r = normalize(vRicht);
  float h = max(r.y, 0.0);
  vec3 c = mix(dunstFarbe, zenitFarbe, pow(h, 0.45));
  if (r.y < 0.0) c = dunstFarbe * (1.0 - 0.25 * min(1.0, -r.y * 4.0));
  float cs = dot(r, sonneRichtung);
  c += sonneFarbe * (0.06 * pow(max(cs, 0.0), 6.0) + 0.25 * pow(max(cs, 0.0), 64.0));
  c += sonneFarbe * 20.0 * smoothstep(0.99995, 0.99999, cs);
  gl_FragColor = vec4(c, 2.0);                       // Alpha 2 = freier Himmel (Maske für die Sonnenstrahlen, nachbild.js); auf dem Bildschirm ohne Wirkung
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// GLSL-Baustein: Anteil (0…1), zu dem ein Weltpunkt im Schatten einer Quellwolke liegt. Strahl zur Sonne bis auf die Wolkenhöhe,
// dort Abstand zu den Wolkenmitten; Rand mit Rauschen ausgefranst (Wolken sind nicht rund). mitSonne: sonneRichtung selbst deklarieren
// (für Vertex-Shader). Unter der Wolke fehlt das direkte Sonnenlicht fast ganz, das Himmelslicht bleibt.
export const wolkenSchattenGLSL = (mitSonne = false) => /* glsl */`
${mitSonne ? "uniform vec3 sonneRichtung;" : ""}
uniform vec4 wolkenSchatten[16];
uniform float wolkenSchattenHoehe;
float wsHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float wsRausch(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(wsHash(i), wsHash(i + vec2(1.0, 0.0)), u.x), mix(wsHash(i + vec2(0.0, 1.0)), wsHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float wolkenDeckung(vec3 p) {
  if (sonneRichtung.y < 0.03 || p.y > wolkenSchattenHoehe || wolkenSchatten[0].w <= 0.0) return 0.0;   // über den Wolken oder keine da (Liste ist von vorn gefüllt)
  vec2 q = p.xz + sonneRichtung.xz / sonneRichtung.y * (wolkenSchattenHoehe - p.y);
  float zit = (wsRausch(q * 0.005) - 0.5) * 0.45 + (wsRausch(q * 0.017 + 7.0) - 0.5) * 0.15;
  float s = 0.0;
  for (int i = 0; i < 16; i++) {
    vec4 w = wolkenSchatten[i];
    if (w.w <= 0.0) break;
    float d = length(q - w.xy) / max(w.z, 1.0) + zit;
    s = max(s, w.w * (1.0 - smoothstep(0.82, 1.0, d)));   // Halbschatten schmal (Sonnenscheibe 0,5°), Rand der Wolke etwas dünner
  }
  return s;
}`;

// Dunst in Blickrichtung r (Einheitsvektor, von der Kamera weg): derselbe helle Hof um die Sonne wie am Himmel (Vorwärtsstreuung), sonst
// stünden ferne Berge vor der Sonne als kalte Scheiben im warmen Himmel. Steht die Kamera im Bergschatten, fehlt er.
export const dunstTonGLSL = /* glsl */`
uniform float sonneFrei;
vec3 dunstTon(vec3 r) {
  float c = max(dot(r, sonneRichtung), 0.0), c2 = c * c, c4 = c2 * c2, c16 = c4 * c4 * c4 * c4;
  return dunstFarbe + sonneFarbe * sonneFrei * (0.06 * c4 * c2 + 0.25 * c16 * c16 * c16 * c16);
}`;

export class Himmel {
  constructor(szene) {
    this.licht = {
      sonneRichtung: { value: new THREE.Vector3(0, 1, 0) },
      sonneFarbe: { value: new THREE.Color(1, 1, 1) },
      himmelFarbe: { value: new THREE.Color(0.5, 0.6, 0.8) },
      zenitFarbe: { value: new THREE.Color(0.1, 0.25, 0.6) },
      dunstFarbe: { value: new THREE.Color(0.6, 0.7, 0.85) },
      dunstWeite: { value: 42000 },
      dunstSkala: { value: 1800 },
      dunstBoden: { value: 600 },
      kameraHoehe: { value: 1500 },
      hell: { value: 1.0 },
      ...bergLichtUniforms(),                    // Bergschatten und Himmelsanteil (bergschatten.js füllt)
      ...schlagUniforms(), ...schirmSchattenUniforms(),
      sonneFrei: { value: 1 },                   // Sonne an der Kamera (Bergschatten)
      // Schatten der Quellwolken (wolken.js füllt: x, z, Radius, Dichte; Höhe, aus der sie werfen)
      wolkenSchatten: { value: Array.from({ length: 16 }, () => new THREE.Vector4()) },
      wolkenSchattenHoehe: { value: 2500 },
      // Schneegrenze (kern/jahreszeit.js): x Nordhang, y Südhang in m; 9000 = kein Schnee
      schneeGrenze: { value: new THREE.Vector2(9000, 9000) },
      // Grün der Vegetation (kern/jahreszeit.js, welt/jahresfarbe.js): Grenze Wiese, Grenze Laub, Herbst; 9000 = Sommer
      jahr: { value: new THREE.Vector4(9000, 9000, 0, 0) },
    };
    const geo = new THREE.SphereGeometry(150000, 48, 24);
    this.kuppel = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, uniforms: this.licht, side: THREE.BackSide, depthWrite: false, defines: { TIEFE_ECKE: 1 },
    }));
    this.kuppel.renderOrder = 4;   // nach allem Undurchsichtigen, vor den Wolken: nur wo wirklich Himmel ist
    this.kuppel.frustumCulled = false;
    szene.add(this.kuppel);
    // Licht für Schirm, Pilot und Wolken (Standardmaterialien)
    this.sonne = new THREE.DirectionalLight(0xffffff, 2.2);
    this.himmelLicht = new THREE.HemisphereLight(0x9fbfe8, 0x5a5040, 0.9);
    szene.add(this.sonne, this.sonne.target, this.himmelLicht);
  }

  // Sonnenstand setzen (Richtung zur Sonne, Höhe in Grad)
  setzeSonne(richtung, hoeheGrad) {
    const s = this.licht.sonneRichtung.value.set(richtung.x, Math.max(richtung.y, -0.05), richtung.z).normalize();
    // tiefe Sonne: längerer Weg durch die Luft → wärmeres, schwächeres Licht
    const t = THREE.MathUtils.clamp(hoeheGrad / 40, 0, 1);
    const warm = new THREE.Color().setRGB(1.0, 0.62 + 0.36 * t, 0.38 + 0.57 * t);
    const staerke = THREE.MathUtils.clamp(hoeheGrad / 12, 0, 1);
    this.licht.sonneFarbe.value.copy(warm).multiplyScalar(0.25 + 1.1 * staerke);
    this.licht.zenitFarbe.value.setRGB(0.07 + 0.05 * (1 - t), 0.2 + 0.05 * t, 0.52 + 0.1 * t).multiplyScalar(0.35 + 0.65 * staerke);
    this.licht.dunstFarbe.value.setRGB(0.62 + 0.15 * (1 - t), 0.7 + 0.02 * t, 0.82 - 0.12 * (1 - t)).multiplyScalar(0.35 + 0.65 * staerke);
    this.licht.himmelFarbe.value.setRGB(0.42, 0.52, 0.7).multiplyScalar(0.35 + 0.65 * staerke);
    this.sonne.color.copy(warm); this.sonne.intensity = this.sonneKraft = 2.4 * staerke + 0.2;
    this.himmelLicht.intensity = 0.4 + 0.6 * staerke;
    // Belichtung: Auge und Kamera gleichen einen Teil des schwächeren Lichts bei tiefer Sonne aus (Licht auf ebenem Boden, hoch 0,6 [A])
    const eben = 0.35 * (0.35 + 0.65 * staerke) + (0.25 + 1.1 * staerke) * (0.25 + 0.75 * Math.max(0, s.y));
    this.licht.hell.value = Math.min(1.75, 1.08 * Math.pow(1.45 / eben, 0.6));
    this.sonneVektor = s;
  }

  // je Bild: Kuppel und Licht mit der Kamera führen
  // deckung: Wolkenschatten am Piloten (dimmt die Sonne für Schirm und Pilot)
  aktualisiere(kamera, deckung = 0, frei = 1) {
    this.licht.sonneFrei.value = frei;
    if (this.sonneKraft !== undefined) this.sonne.intensity = this.sonneKraft * (1 - 0.88 * deckung);
    this.kuppel.position.copy(kamera.position);
    this.kuppel.updateMatrixWorld();
    this.licht.kameraHoehe.value = kamera.position.y;
    this.sonne.position.copy(kamera.position).addScaledVector(this.licht.sonneRichtung.value, 100);
    this.sonne.target.position.copy(kamera.position);
  }
}
