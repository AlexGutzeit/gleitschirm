// himmel.js – Himmelskuppel mit Sonne, Licht für Schirm und Pilot, gemeinsame Werte für Gelände-Dunst.
// Einfaches Modell: Farbverlauf Zenit → Horizont (Rayleigh: tiefblau oben, heller und weißlicher zum Horizont), Sonnenscheibe
// und Vorwärtsstreuung (Mie) um die Sonne. Tiefe Sonne färbt Licht und Dunst wärmer. Werte in linearem Farbraum.
import * as THREE from "../../vendor/three.module.js";
import { bergLichtUniforms } from "./bergschatten.js";
import { schlagUniforms } from "./schlagschatten.js";
import { schirmSchattenUniforms } from "./schirmschatten.js";
import { rauschTextur, rauschGLSL } from "./rauschen.js";
import { fernregenUniforms, fernregenHimmelGLSL } from "./fernregen.js";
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
uniform float regenGrau;       // im Regen verschwindet der Himmel hinter den Tropfen
uniform vec3 zenitKlar;        // Blau zwischen den Schichtwolken
uniform vec4 decke;            // Schichtwolken: Bedeckung 0…1, Höhe über der Kamera (km), Zug nach Osten und Süden (km)
uniform vec3 deckeFarbe;
uniform vec3 deckeTon;          // dieselbe Farbe ohne die Helligkeit am Piloten (echtes Wetter: je Blickrichtung aus regenBild)
${fernregenHimmelGLSL}
varying vec3 vRicht;
${rauschGLSL}
void main() {
${tiefeFrag}
  vec3 r = normalize(vRicht);
  float h = max(r.y, 0.0);
  vec3 c = mix(dunstFarbe, zenitKlar, pow(h, 0.45));
  if (r.y < 0.0) c = dunstFarbe * (1.0 - 0.25 * min(1.0, -r.y * 4.0));
  float cs = dot(r, sonneRichtung);
  c += sonneFarbe * (0.06 * pow(max(cs, 0.0), 6.0) + 0.25 * pow(max(cs, 0.0), 64.0));
  c += sonneFarbe * 20.0 * smoothstep(0.99995, 0.99999, cs);
  float zu = 0.0, bed = decke.x; vec2 dd = vec2(0.0); vec4 davor = vec4(0.0); bool fern = regenAn > 0.5;
  if (fern) { davor = regenHimmel(r, dd); bed = davor.a; }
  if (bed > 0.003 && r.y > 0.0) {
    // Schichtwolken als ferne Ebene: große Felder, darin Ballen und Streifen; knapp über dem Horizont verläuft alles im Dunst
    vec2 q = r.xz / max(r.y, 0.045) * decke.y - decke.zw; q = mat2(0.86, 0.51, -0.51, 0.86) * q;
    float a = rausch(q * vec2(0.13, 0.19)), b = rausch(q * vec2(0.42, 0.61) + 17.0), f = rausch(q * vec2(1.3, 1.9) + 41.0), n = 0.5 * a + 0.32 * b + 0.18 * f;
    float grenze = mix(0.98, -0.12, bed), rand = smoothstep(0.03, 0.2, r.y); zu = mix(bed, smoothstep(grenze - 0.1, grenze + 0.16, n), rand);
    vec3 grau = (fern ? deckeTon * dd.x : deckeFarbe) * (1.0 + (0.62 * (a - 0.5) + 0.42 * (b - 0.5) + 0.16 * (f - 0.5)) * rand * (0.45 + 0.55 * bed));
    c = mix(c, fern ? mix(grau, dunstFarbe, dd.y) : mix(dunstFarbe, grau, smoothstep(0.0, 0.3, r.y)), zu * 0.97);
  }
  if (fern) c = mix(c, mix(regenTon * davor.g, dunstFarbe, davor.b), davor.r);      // Regen bis zur Wolkendecke
  c = mix(c, dunstFarbe * (1.0 + 0.12 * r.y), regenGrau);
  gl_FragColor = vec4(c, 2.0 - max(max(regenGrau, davor.r), zu));                       // Alpha 2 = freier Himmel (Maske für die Sonnenstrahlen, nachbild.js); auf dem Bildschirm ohne Wirkung
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// GLSL-Baustein: Anteil (0…1), zu dem ein Weltpunkt im Schatten einer Quellwolke liegt. Strahl zur Sonne bis auf die Wolkenhöhe, dort die
// fertige Karte der Deckung (wolkenschatten.js zeichnet sie in jedem Bild neu). Vorher ging jeder Bildpunkt alle 16 Wolken selbst durch: 8–14 ms je Bild am
// Laptop, fast ein Fünftel der Bildzeit. mitSonne: sonneRichtung selbst deklarieren (für Vertex-Shader). Unter der Wolke fehlt das direkte
// Sonnenlicht fast ganz, das Himmelslicht bleibt.
export const wolkenSchattenGLSL = (mitSonne = false) => /* glsl */`
${mitSonne ? "uniform vec3 sonneRichtung;" : ""}
uniform sampler2D wolkenKarte;
uniform vec4 wolkenLage;      // Mitte x, z, 1 / Kantenlänge (0 = keine Wolken), Höhe, aus der sie werfen
float wolkenDeckung(vec3 p) {
  if (sonneRichtung.y < 0.03 || p.y > wolkenLage.w || wolkenLage.z <= 0.0) return 0.0;
  return textureLod(wolkenKarte, (p.xz + sonneRichtung.xz / sonneRichtung.y * (wolkenLage.w - p.y) - wolkenLage.xy) * wolkenLage.z + 0.5, 0.0).r;      // Kartenrand ist leer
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
      regenGrau: { value: 0 },
      zenitKlar: { value: new THREE.Color(0.1, 0.25, 0.6) }, decke: { value: new THREE.Vector4(0, 3, 0, 0) }, deckeFarbe: { value: new THREE.Color(0.5, 0.53, 0.57) }, deckeTon: { value: new THREE.Color(0.53, 0.56, 0.6) }, dunstWeiteNah: { value: 42000 }, ...fernregenUniforms(),
      sonneFrei: { value: 1 },                   // Sonne an der Kamera (Bergschatten)
      // Schatten der Quellwolken (wolken.js zeichnet die Karte), Zufallsfelder für alle Schattierer
      wolkenKarte: { value: null }, wolkenLage: { value: new THREE.Vector4(0, 0, 0, 2500) }, rauschTex: { value: rauschTextur() },
      // Schneegrenze (kern/jahreszeit.js): x Nordhang, y Südhang in m; 9000 = kein Schnee
      schneeGrenze: { value: new THREE.Vector2(9000, 9000) },
      // Grün der Vegetation (kern/jahreszeit.js, welt/jahresfarbe.js): Grenze Wiese, Grenze Laub, Herbst; 9000 = Sommer
      jahr: { value: new THREE.Vector4(9000, 9000, 0, 0) },      // w: Schnee auf den Bäumen 0…1
      eis: { value: 9000 },                      // Seen über dieser Höhe sind zugefroren (m)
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
    const L = this.licht; this.sonneVektor = s; this.staerke = staerke; this.eben = [0.35 * (0.35 + 0.65 * staerke), (0.25 + 1.1 * staerke) * (0.25 + 0.75 * Math.max(0, s.y))];
    this.klar = { sonne: L.sonneFarbe.value.clone(), zenit: L.zenitFarbe.value.clone(), dunst: L.dunstFarbe.value.clone(), himmel: L.himmelFarbe.value.clone(), kraft: this.himmelLicht.intensity, sonneKraft: this.sonneKraft, hell: L.hell.value };
    this.bedecke(this.bewoelkt?.licht ?? 1, this.bewoelkt); this.trueb(this.truebung?.regen || 0, this.truebung?.dunkel || 0, this.truebung?.grau, this.truebung?.ferne || 0);
  }

  // Schichtwolken (echtes Wetter eines Tages): licht 0…1 = Anteil der Sonnenstrahlung, der am Boden ankommt. Bis etwa ein Viertel ist alles gestreutes Licht, die
  // Sonne selbst kommt erst darüber durch (Verhältnis von direkter zu gesamter Strahlung) [A: linear]. ueber: Wolken über der Kamera (km), wegX, wegZ: Zug (km)
  bedecke(licht, { ueber = 3, wegX = 0, wegZ = 0 } = {}) {
    this.bewoelkt = { licht, ueber, wegX, wegZ }; if (!this.klar) return; const L = this.licht, K = this.klar, frei = THREE.MathUtils.clamp((licht - 0.22) / 0.66, 0, 1), zu = 1 - frei, streu = THREE.MathUtils.clamp(0.3 + 3.2 * licht, 0.35, 1);
    const grau = (ziel, von, r, g, b, k) => { const w = (von.r + von.g + von.b) / 3 * k; ziel.setRGB(von.r + (w * r - von.r) * zu, von.g + (w * g - von.g) * zu, von.b + (w * b - von.b) * zu); };
    L.sonneFarbe.value.copy(K.sonne).multiplyScalar(frei); L.zenitKlar.value.copy(K.zenit); this.sonneKraft = K.sonneKraft * frei;
    // ein bedeckter Himmel ist im Zenit heller als ein blauer, am Horizont dunkler; dicke Wolken lassen wenig durch
    const w = 0.35 + 0.65 * this.staerke, gd = (K.dunst.r + K.dunst.g + K.dunst.b) / 3; L.deckeTon.value.setRGB(0.53, 0.56, 0.6).multiplyScalar(w); { const b = THREE.MathUtils.clamp((licht - 0.2) / 0.4, 0, 1); L.regenTon.value.setRGB((0.95 - 0.07 * b) * gd, (1 - 0.02 * b) * gd, (1.05 + 0.07 * b) * gd); }      /* aus der Sonne gesehen wirkt die Regenwand schieferblau */ L.deckeFarbe.value.setRGB(0.53, 0.56, 0.6).multiplyScalar(w * (0.42 + 0.75 * Math.min(1, licht / 0.45)));
    L.zenitFarbe.value.copy(K.zenit).lerp(L.deckeFarbe.value, zu); grau(L.dunstFarbe.value, K.dunst, 0.95, 1, 1.05, 0.5 + 0.42 * Math.min(1, licht / 0.45)); grau(L.himmelFarbe.value, K.himmel, 0.94, 1, 1.08, streu);
    L.decke.value.set(zu, Math.max(0.4, ueber), wegX, wegZ); const kraft = K.kraft * (1 + (streu - 1) * zu);
    // Auge und Kamera gleichen wieder einen Teil aus: trübe Tage wirken trüb, aber nicht dunkel
    L.hell.value = zu > 0 ? Math.min(1.75 + 0.6 * zu, 1.08 * Math.pow(1.45 / (this.eben[0] * (1 + (streu - 1) * zu) + this.eben[1] * frei), 0.6)) : K.hell;
    this.grund = { dunst: L.dunstFarbe.value.clone(), himmel: L.himmelFarbe.value.clone(), kraft };
  }

  // Schauer: regen 0…1 am Ort der Kamera nimmt Sicht (im kräftigen Regen gut 2 km), dunkel 0…1 (unter der Schauerwolke) Himmelslicht
  // grau 0…1: wie viel Licht der Regen schluckt (an echten Tagen steckt das schon in der gemessenen Sonne; Schneefall ist hell)
  // ferne 0…1: Anteil des Regens, den fernregen.js ringsum zeichnet; er zählt hier nur für Licht und Nahes (Schirme, Leitungen)
  trueb(regen, dunkel, grau = regen, ferne = 0) {
    if (!this.grund) return; this.truebung = { regen, dunkel, grau, ferne }; const sicht = Math.max(0, regen - ferne); const L = this.licht, luft = Math.max(0.05, Math.exp(-(L.kameraHoehe.value - L.dunstBoden.value) / L.dunstSkala.value));
    L.dunstWeite.value = 1 / (1 / 42000 + sicht / (1400 * luft)); L.dunstWeiteNah.value = 1 / (1 / 42000 + regen / (1400 * luft));
    const k = 1 - 0.42 * dunkel, g = Math.max(dunkel, regen) * 0.6, D = L.dunstFarbe.value.copy(this.grund.dunst), w = (D.r + D.g + D.b) / 3; D.setRGB(D.r + (w * 0.97 - D.r) * g, D.g + (w - D.g) * g, D.b + (w * 1.04 - D.b) * g).multiplyScalar(1 - 0.5 * Math.max(dunkel * 0.95, grau * 0.8));
    L.regenGrau.value = 1 - Math.exp(-3.2 * sicht);
    L.himmelFarbe.value.copy(this.grund.himmel).multiplyScalar(k); this.himmelLicht.intensity = this.grund.kraft * k;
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
