// nachbild.js – letzter Schritt vor dem Bildschirm, je Grafikstufe anders. Aufbau nach dem Vorbild der Drachenwacht (nachbild.js), hier für
// logarithmische Tiefe und mit vollem Helligkeitsumfang auf den hohen Stufen.
//   leicht  (Niedrig, Mittel)   Kanten nachträglich glätten (FXAA) in einem Durchgang. Die Kantenglättung der Zeichenfläche kostete am Laptop 7 ms
//                               je Bild, ein Viertel der ganzen Bildzeit; das hier kostet unter 1 ms.
//   voll    (Hoch)              vier Proben je Bildpunkt, dazu Kontaktschatten: Traufen, Hausfüße, Waldboden, Baumkronen
//   weit    (Sehr hoch, Extrem) wie voll, aber mit vollem Helligkeitsumfang (16-Bit-Gleitkomma): Überstrahlung und Sonnenstrahlen, erst dann Tonwert
// Überstrahlung: sehr Helles (Sonne, Glitzern auf Wasser und Schnee) streut im Auge und in jeder Linse in die Umgebung. Es ist kein Zusatzlicht:
// 4 % des Lichts werden verteilt, der Rest bleibt, wo er ist. Strahlen: Dunst leuchtet dort, wo zwischen Graten oder Wolken Sonne durchkommt.
import * as THREE from "../../vendor/three.module.js";

const VERT = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const KORN = "float korn(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }";
const TIEFE = `uniform sampler2D tiefe; uniform float weitLog;
float tiefeM(vec2 u) { return exp2(texture2D(tiefe, u).r * weitLog) - 1.0; }`;       // Umkehrung des logarithmischen Tiefenpuffers, weitLog = log2(far + 1)
// Bildschirmfarben zuletzt: etwas mehr Kontrast in den Mitten, helle Töne eine Spur wärmer, Schatten kühler (sichtbar, aber nicht als Filter erkennbar)
const FARBE = `vec3 abstimmen(vec3 c) { c = clamp(c, 0.0, 1.0); c = mix(c, c * c * (3.0 - 2.0 * c), 0.16);
  float y = dot(c, vec3(0.299, 0.587, 0.114)); return c + mix(vec3(-0.005, 0.0, 0.009), vec3(0.009, 0.004, -0.008), smoothstep(0.15, 0.75, y)); }`;

// Kanten nachträglich glätten (FXAA): quer zum stärksten Helligkeitssprung mitteln
const GLAETTEN = `
float hell(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
vec3 glaetten(sampler2D bild, vec2 u, vec2 punkt) {
  vec3 m = texture2D(bild, u).rgb;
  float lm = hell(m), a = hell(texture2D(bild, u + punkt * vec2(-0.5, -0.5)).rgb), b = hell(texture2D(bild, u + punkt * vec2(0.5, -0.5)).rgb),
        c = hell(texture2D(bild, u + punkt * vec2(-0.5, 0.5)).rgb), d = hell(texture2D(bild, u + punkt * vec2(0.5, 0.5)).rgb);
  float lo = min(lm, min(min(a, b), min(c, d))), hi = max(lm, max(max(a, b), max(c, d)));
  if (hi - lo > max(0.03, hi * 0.09)) {
    vec2 r = vec2(-((a + b) - (c + d)), (a + c) - (b + d));                                    // quer zum Helligkeitsgefälle = entlang der Kante
    r = clamp(r / (min(abs(r.x), abs(r.y)) + max((a + b + c + d) * 0.03125, 0.0078)), -6.0, 6.0) * punkt;
    vec3 n = 0.5 * (texture2D(bild, u + r * (1.0 / 3.0 - 0.5)).rgb + texture2D(bild, u + r * (2.0 / 3.0 - 0.5)).rgb),
         w = n * 0.5 + 0.25 * (texture2D(bild, u - r * 0.5).rgb + texture2D(bild, u + r * 0.5).rgb);
    float lw = hell(w); m = lw < lo || lw > hi ? n : w;
  }
  return m;
}`;
const LEICHT = `
uniform sampler2D bild; uniform vec2 punkt; varying vec2 vUv; ${KORN} ${FARBE} ${GLAETTEN}
void main() { gl_FragColor = vec4(abstimmen(glaetten(bild, vUv, punkt)) + (korn(gl_FragCoord.xy) - 0.5) / 255.0, 1.0); }`;
// Kontaktschatten: je Bildpunkt Proben auf einer Spirale; was aus der Fläche herausragt, nimmt Himmelslicht weg. Fern größerer Umkreis.
const KONTAKT = `
varying vec2 vUv; uniform vec2 tangens; uniform vec2 schrittW; ${TIEFE} ${KORN}
vec3 ort(vec2 u) { float z = tiefeM(u); return vec3((u * 2.0 - 1.0) * tangens * z, -z); }
void main() {
  vec2 m = (floor(vUv / schrittW) + 0.5) * schrittW; vec3 p = ort(m); float weit = -p.z;
  if (weit > 700.0) { gl_FragColor = vec4(1.0); return; }
  vec3 l = ort(m - vec2(schrittW.x, 0.0)), r = ort(m + vec2(schrittW.x, 0.0)), u = ort(m - vec2(0.0, schrittW.y)), o = ort(m + vec2(0.0, schrittW.y));
  vec3 dx = abs(l.z - p.z) < abs(r.z - p.z) ? p - l : r - p, dy = abs(u.z - p.z) < abs(o.z - p.z) ? p - u : o - p;
  vec3 n = normalize(cross(dx, dy)); float umkreis = 2.6 * (1.0 + weit / 90.0), summe = 0.0, dreh = korn(gl_FragCoord.xy) * 6.2832;
  for (int i = 0; i < PROBEN; i++) {
    float t = (float(i) + 0.5) / float(PROBEN), rad = umkreis * (0.12 + 0.88 * t * t), w = dreh + float(i) * 2.39996;
    vec2 s = m + vec2(cos(w), sin(w)) * clamp(rad / weit, 2.0 * schrittW.y, 0.12) / tangens * 0.5;
    s = (floor(clamp(s, 0.001, 0.999) / schrittW) + 0.5) * schrittW; vec3 v = ort(s) - p; float vv = dot(v, v), vn = dot(v, n);
    summe += max(0.0, vn - 0.02 - 0.003 * weit) / (vv + 0.08 + 0.05 * rad) * rad * smoothstep(rad * rad * 7.0, rad * rad * 1.2, vv);
  }
  gl_FragColor = vec4(mix(max(0.0, 1.0 - summe * 2.6 / float(PROBEN)), 1.0, smoothstep(350.0, 700.0, weit)));
}`;
const GLATT = `
varying vec2 vUv; uniform sampler2D bild; uniform vec2 schrittW; ${TIEFE}
void main() { float z = tiefeM(vUv), s = 0.0, g = 0.0;
  for (int i = -3; i <= 3; i++) { vec2 u = vUv + schrittW * float(i); float w = exp(-float(i * i) * 0.13) * exp(-abs(tiefeM(u) - z) * 9.0 / (0.35 + z * 0.02)); s += texture2D(bild, u).r * w; g += w; }
  gl_FragColor = vec4(s / max(g, 1e-4)); }`;
const AB = `
uniform sampler2D bild; uniform vec2 punkt; uniform float erste; varying vec2 vUv;
vec4 p(float x, float y) { return min(texture2D(bild, vUv + vec2(x, y) * punkt), vec4(60.0)); }
float g(vec4 c) { return erste > 0.5 ? 1.0 / (1.0 + max(c.r, max(c.g, c.b))) : 1.0; }     // einzelne grelle Bildpunkte sollen nicht flimmern
void main() {
  vec4 m = p(0.0, 0.0), a = p(-1.0, -1.0), b = p(1.0, -1.0), c = p(-1.0, 1.0), d = p(1.0, 1.0);
  float gm = 2.0 * g(m), ga = g(a), gb = g(b), gc = g(c), gd = g(d);
  gl_FragColor = (m * gm + a * ga + b * gb + c * gc + d * gd) / (gm + ga + gb + gc + gd);
}`;
const AUF = `
uniform sampler2D bild; uniform vec2 punkt; varying vec2 vUv;
void main() {
  vec4 s = texture2D(bild, vUv) * 4.0;
  s += (texture2D(bild, vUv + vec2(punkt.x, 0.0)) + texture2D(bild, vUv - vec2(punkt.x, 0.0)) + texture2D(bild, vUv + vec2(0.0, punkt.y)) + texture2D(bild, vUv - vec2(0.0, punkt.y))) * 2.0;
  s += texture2D(bild, vUv + punkt) + texture2D(bild, vUv - punkt) + texture2D(bild, vUv + punkt * vec2(1.0, -1.0)) + texture2D(bild, vUv + punkt * vec2(-1.0, 1.0));
  gl_FragColor = vec4(s.rgb / 16.0, 0.6);          // Mischanteil: von der Himmelsmaske im Alphakanal (2 = freier Himmel, 1 = alles andere) bleiben 40 %
}`;
const ENDE = `
#include <common>
uniform sampler2D bild; uniform sampler2D kontakt; uniform vec2 punkt; varying vec2 vUv; ${KORN} ${FARBE} ${GLAETTEN}
#ifdef WEIT
uniform sampler2D schein; uniform sampler2D himmel; uniform vec3 sonneOrt; uniform vec3 sonneFarbe; uniform float strahlen; uniform float seite;
#endif
void main() {
#ifdef GLATT
  vec3 c = glaetten(bild, vUv, punkt);
#else
  vec3 c = texture2D(bild, vUv).rgb;
#endif
  float k = texture2D(kontakt, vUv).r;
  c *= mix(vec3(1.0), pow(vec3(k), vec3(1.05, 1.0, 0.92)), 0.8);                                                  // Schatten leicht kühl
  float zuf = korn(gl_FragCoord.xy);
#ifdef WEIT
  c = mix(c, texture2D(schein, vUv).rgb, 0.04);
  if (strahlen > 0.0 && sonneOrt.z > 0.0) {
    vec2 weg = sonneOrt.xy - vUv, r = weg * vec2(seite, 1.0); float d = length(r), s = 0.0, g = 0.0, w = 1.0;
    vec2 schritt = weg * min(1.0, 0.75 / max(d, 0.001)) / 28.0, p = vUv + schritt * zuf;
    for (int i = 0; i < 28; i++) { p += schritt; if (p.x > 0.0 && p.x < 1.0 && p.y > 0.0 && p.y < 1.0) { s += w * clamp((texture2D(himmel, p).a - 1.0) * 2.5, 0.0, 1.0); g += w; } w *= 0.965; }
    float frei = clamp((texture2D(himmel, vUv).a - 1.0) * 2.5, 0.0, 1.0);
    if (g > 0.0) c += sonneFarbe * strahlen * sonneOrt.z * (s / g) * exp(-d * d * 2.6) * mix(1.0, 0.35, frei);       // am freien Himmel ist der Hof um die Sonne schon da
  }
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  c = gl_FragColor.rgb;
#endif
  gl_FragColor = vec4(abstimmen(c) + (zuf - 0.5) / 255.0, 1.0);
}`;

export class Nachbild {
  constructor(renderer, licht) {
    this.renderer = renderer; this.licht = licht; this.art = "leicht"; this.strahlen = 0; this.proben = 0;
    this.kam = new THREE.Camera(); this.szene = new THREE.Scene();
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); geo.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.flaeche = new THREE.Mesh(geo); this.flaeche.frustumCulled = false; this.szene.add(this.flaeche);
    const w = (v) => ({ value: v }), V2 = () => w(new THREE.Vector2()), tiefe = w(null), weitLog = w(17);
    const m = (frag, uniforms, opt = {}) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...opt });
    this.tiefeU = { tiefe, weitLog };
    this.leicht = m(LEICHT, { bild: w(null), punkt: V2() });
    this.kontakt = m(KONTAKT, { tiefe, weitLog, tangens: V2(), schrittW: V2() }, { defines: { PROBEN: 10 } });
    this.glatt = m(GLATT, { tiefe, weitLog, bild: w(null), schrittW: V2() });
    this.ab = m(AB, { bild: w(null), punkt: V2(), erste: w(0) });
    this.auf = m(AUF, { bild: w(null), punkt: V2() }, { transparent: true });
    this.voll = m(ENDE, { bild: w(null), kontakt: w(null), punkt: V2() }, { defines: { GLATT: 1 } });
    this.weit = m(ENDE, { bild: w(null), kontakt: w(null), punkt: V2(), schein: w(null), himmel: w(null), sonneOrt: w(new THREE.Vector3()), sonneFarbe: licht.sonneFarbe, strahlen: w(0), seite: w(1) }, { toneMapped: true, defines: { WEIT: 1 } });
    this.ziel = null; this.stufen = []; this.ks = []; this._g = new THREE.Vector2(); this._s = new THREE.Vector3(); this._v = new THREE.Vector3();
  }
  // art: leicht | voll | weit; kontakt: Proben der Kontaktschatten (0 = keine); teiler: Auflösung der Kontaktschatten (2 = halb); kanten: Proben je Bildpunkt
  setze(art, { strahlen = 0, kontakt = 0, teiler = 2, kanten = 4 } = {}) {
    this.strahlen = strahlen; if (art === this.art && kontakt === this.proben && teiler === this.teiler && kanten === this.kanten) return;
    this.weg(); this.art = art; this.proben = kontakt; this.teiler = teiler; this.kanten = kanten;
    if (kontakt) { this.kontakt.defines.PROBEN = kontakt; this.kontakt.needsUpdate = true; }
  }
  weg() { this.ziel?.depthTexture?.dispose(); this.ziel?.dispose(); for (const s of [...this.stufen, ...this.ks]) s.dispose(); this.ziel = null; this.stufen = []; this.ks = []; }
  groesse() {
    const g = this.renderer.getDrawingBufferSize(this._g), { x, y } = g;
    if (this.ziel && this.ziel.width === x && this.ziel.height === y) return;
    this.weg();
    if (this.art === "weit") this.ziel = new THREE.WebGLRenderTarget(x, y, { type: THREE.HalfFloatType, samples: this.kanten, depthBuffer: true });
    else {
      // wie der Bildschirm behandeln: Die Schattierer schreiben fertige Bildschirmfarben (Tonwert und Farbraum), 8 Bit je Farbe genügen
      this.ziel = new THREE.WebGLRenderTarget(x, y, { samples: this.art === "voll" ? this.kanten : 0, depthBuffer: true });
      this.ziel.texture.colorSpace = THREE.SRGBColorSpace; this.ziel.texture.internalFormat = "RGBA8"; this.ziel.isXRRenderTarget = true;
    }
    if (this.proben) {
      this.ziel.depthTexture = new THREE.DepthTexture(x, y, THREE.UnsignedIntType);
      for (let i = 0; i < 2; i++) this.ks.push(new THREE.WebGLRenderTarget(Math.ceil(x / this.teiler), Math.ceil(y / this.teiler), { format: THREE.RedFormat, depthBuffer: false }));
    }
    if (this.art === "weit") for (let i = 0, w = x, h = y; i < 6 && w > 16 && h > 16; i++) { w = Math.max(1, w >> 1); h = Math.max(1, h >> 1); this.stufen.push(new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false })); }
  }
  lauf(mat, ziel) { this.flaeche.material = mat; this.renderer.setRenderTarget(ziel); this.renderer.render(this.szene, this.kam); }
  // Schattierer für die Zielart vorab übersetzen (sonst stockt das erste Bild)
  aufwaermen(szene, kamera) { this.groesse(); const r = this.renderer; r.setRenderTarget(this.ziel); try { r.compile(szene, kamera); } finally { r.setRenderTarget(null); } }
  /** Wartet, bis die Grafikkarte alle angestoßenen Schattierer übersetzt hat (das macht der Treiber nebenher auf anderen Kernen). Wer vorher zeichnet, hält das Bild bis zu zwei Sekunden an */
  async uebersetzt(hoechstens = 8000) { const ende = performance.now() + hoechstens, P = this.renderer.info.programs || []; while (P.some((p) => !p.isReady()) && performance.now() < ende) await new Promise((r) => setTimeout(r, 15)); }

  zeichne(szene, kamera) {
    const r = this.renderer; this.groesse();
    const Z = this.ziel, px = 1 / Z.width, py = 1 / Z.height;
    r.setRenderTarget(Z); r.render(szene, kamera);
    const auto = r.autoClear; r.autoClear = false;
    if (this.art === "leicht") { const u = this.leicht.uniforms; u.bild.value = Z.texture; u.punkt.value.set(px, py); this.lauf(this.leicht, null); r.autoClear = auto; return; }
    const ende = this[this.art], u = ende.uniforms;
    if (this.proben) {
      const [A, B] = this.ks, k = this.kontakt.uniforms, g = this.glatt.uniforms, t = Math.tan(kamera.fov * Math.PI / 360);
      this.tiefeU.tiefe.value = Z.depthTexture; this.tiefeU.weitLog.value = Math.log2(kamera.far + 1);
      k.tangens.value.set(t * kamera.aspect, t); k.schrittW.value.set(px, py); this.lauf(this.kontakt, A);
      g.bild.value = A.texture; g.schrittW.value.set(1 / A.width, 0); this.lauf(this.glatt, B);
      g.bild.value = B.texture; g.schrittW.value.set(0, 1 / A.height); this.lauf(this.glatt, A);
      u.kontakt.value = A.texture;
    }
    if (this.art === "weit") {
      let q = Z;
      this.stufen.forEach((s, i) => { const a = this.ab.uniforms; a.bild.value = q.texture; a.punkt.value.set(1 / q.width, 1 / q.height); a.erste.value = i ? 0 : 1; this.lauf(this.ab, s); q = s; });
      for (let i = this.stufen.length - 1; i > 0; i--) { const a = this.auf.uniforms, s = this.stufen[i]; a.bild.value = s.texture; a.punkt.value.set(1 / s.width, 1 / s.height); this.lauf(this.auf, this.stufen[i - 1]); }
      const so = this.licht.sonneRichtung.value, s = this._s.copy(so).multiplyScalar(1000).add(kamera.position).project(kamera), vorn = this._v.set(0, 0, -1).transformDirection(kamera.matrixWorld).dot(so), rand = Math.max(Math.abs(s.x), Math.abs(s.y));
      u.sonneOrt.value.set(s.x * 0.5 + 0.5, s.y * 0.5 + 0.5, vorn > 0.1 ? Math.max(0, 1 - Math.max(0, rand - 1) / 0.5) * Math.min(1, Math.max(0, so.y + 0.02) * 12) : 0);
      u.schein.value = this.stufen[0].texture; u.himmel.value = this.stufen[1].texture; u.strahlen.value = this.strahlen; u.seite.value = kamera.aspect;
    }
    u.bild.value = Z.texture; u.punkt.value.set(px, py); this.lauf(ende, null);
    r.autoClear = auto;
  }
}
