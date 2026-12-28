// wald.js – Bäume als Instanzen auf den Waldflächen um die Kamera (je z15-Kachel ein Satz).
// Wo Wald steht, sagt die Waldkarte (ESA WorldCover, wald/15/x/y.u8, 128² Werte). Innerhalb davon setzt ein Zufallsgitter
// (8 m) Bäume bevorzugt auf dunkle Stellen des Luftbilds (Kronen sind dunkler als Lücken, Fels und Wege hell).
// Farbe jedes Baums = Luftbild an seinem Ort: dunkel-blaugrün → Nadelbaum (Fichte/Tanne), heller und gelbgrüner → Laubbaum
// (Buche/Ahorn). So passen Bäume und Bild zusammen und verschwinden in der Ferne unauffällig im Bild.
// Höhe nach Meereshöhe [A]: bis 1200 m 20–32 m, darüber abnehmend bis ≈ 8–12 m an der Waldgrenze.
// Fels und Latschen: WorldCover führt im Gebiet weder Gebüsch noch nennenswert Fels – beides steckt in der Waldklasse. Daher:
// kein Baum, wo im Umkreis von ≈ 5 m ein heller, grauer Bildpunkt liegt (Kalkfels, Schotter, Weg, Dach); ab 40° (im Tal 48°) Hangneigung
// dünner, ab 52° nichts. Ab ≈ 1420 m und neben Fels werden aus Bäumen Latschen (Bergkiefer, 1,2–2,8 m, breit) [A].
// In und bis 3 m um Gebäude (OSM-Umrisse) keine Bäume.
// Drei Formen je Baum, damit nichts erst kurz vor dem Piloten „fertig“ wird (Alex, 27.12.2026):
//   nah    0–140 m      Astspitzen, Blattbüschel (≈ 70–200 Dreiecke)
//   mittel 140–≈ 400 m  dieselbe Bauart mit wenigen großen Zweigen (≈ 20–60 Dreiecke)
//   weit   dahinter     Kegel oder Ballen (6–18 Dreiecke), je Block (z16, ≈ 412 m) ein Satz
// Nah und mittel sammelt je eine Gruppe um die Kamera (bei 15 bzw. 30 m Bewegung neu). An den Grenzen (± 15 %) blenden die
// Formen über ein Punktraster ineinander, jeder Bildpunkt gehört genau einer Form.
// Ausdünnen je Baum im Shader: bis `voll` stehen alle Bäume, dahinter bleibt nur ein Anteil (voll/d)² (Rang je Baum zufällig).
// Ein Baum wächst über die letzten 30 % seiner Reichweite heraus – bei 1000 m sind das 300 m Flugweg, also kein Aufploppen.
import * as THREE from "../../vendor/three.module.js";
import { wolkenSchattenGLSL, dunstTonGLSL } from "./himmel.js";
import { rauschGLSL } from "./rauschen.js";
import { bergLichtGLSL } from "./bergschatten.js";
import { schlagGLSL, schalteSchlag } from "./schlagschatten.js";
import { jahresfarbeGLSL } from "./jahresfarbe.js";
import { tiefeVertKopf, tiefeVert, tiefeFragKopf, tiefeFrag } from "./tiefe.js";
import { luftbildPixel, PW } from "./luftbild-pixel.js";
import { hausMaske } from "./haeuser.js";
import { abruf, PAUSE_NACH_FEHLER } from "./abruf.js";
import { glatt, zufall } from "../kern/mathe.js";

const Z = 15, MW = 128;      // Stufe und Auflösung der Waldkarte
const RASTER = 8;            // m Abstand der Kandidaten (≈ 150 Bäume je ha bei geschlossenem Wald)

const VERT = /* glsl */`
#include <common>
#ifndef SCHATTEN
${tiefeVertKopf}
#endif
attribute float stamm;   // 0 Krone (fest), 1 Stamm, 2 Blattbüschel (Karte mit Blatttextur), 3 Kronenkern (dunkel); uv deklariert three selbst
attribute vec4 aPos;     // x, y, z (im Block), Baumhöhe
attribute vec4 aForm;    // Kronenradius, Drehung, Rang (0…1), Entstehungszeit (s)
attribute vec3 aFarbe;   // Luftbild (sRGB)
uniform vec3 kamPos;
uniform float zeit;
uniform float voll;        // bis hierher stehen alle Bäume (m)
uniform float ende;        // weiter weg steht keiner
uniform float von;         // Form gilt ab hier (0 = ganz nah) …
uniform float bis;         // … bis hier; Überblendung je ± 15 %
uniform float spiegelDurchgang;
uniform float laub;        // 1 = Laubbäume (Jahreszeit: kahl bzw. gefärbt)
${wolkenSchattenGLSL(true)}
${bergLichtGLSL}
${jahresfarbeGLSL}
varying float vKahl;
varying float vWolke;
varying float vHimmel;
varying vec3 vFarbe;
varying vec3 vN;
varying vec3 vSicht;
varying float vHoehe;
varying float vRel;
varying float vStamm;
varying vec3 vWp;
varying vec2 vUv;
varying vec2 vMisch;      // eingeblendet (innen), noch sichtbar (außen)
float hash13(vec3 p3) { p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
void main() {
  vec4 fuss = modelMatrix * vec4(aPos.xyz, 1.0);
  float d = distance(fuss.xyz, kamPos);
  vMisch = vec2(von > 0.0 ? smoothstep(von * 0.85, von * 1.15, d) : 1.0, 1.0 - smoothstep(bis * 0.85, bis * 1.15, d));
  float weite = min(ende, voll / sqrt(aForm.z));
  float wuchs = (1.0 - smoothstep(weite * 0.7, weite, d)) * smoothstep(0.0, 2.5, zeit - aForm.w);
#ifdef SPIEGEL_ENDE
  if (spiegelDurchgang > 0.5) { wuchs *= vMisch.y; vMisch.y = 1.0; }   // im Spiegelbild fehlt die Weitform: Bäume schrumpfen am Rand
#endif
  if (vMisch.x <= 0.0 || vMisch.y <= 0.0 || wuchs < 0.02) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
#ifndef SCHATTEN
  vec2 berg = bergLicht(vec3(fuss.x, fuss.y + position.y * aPos.w, fuss.z));
  vWolke = (1.0 - 0.88 * wolkenDeckung(fuss.xyz)) * (0.05 + 0.95 * berg.x); vHimmel = mix(0.5, 1.06, berg.y);
#endif
  float c = cos(aForm.y), s = sin(aForm.y);
  mat2 dreh = mat2(c, -s, s, c);
  vec3 p = position;
  // Krone verbeulen: gleicher Eckpunkt → gleiche Verschiebung (keine Risse), jeder Baum anders
  if (stamm < 0.5 || stamm > 1.5) {
    float j = hash13(position * 7.31 + aPos.xzx * 0.137);
    p.xz *= 0.78 + 0.44 * j;
    p.y += (hash13(position * 3.7 + aPos.zxz * 0.21) - 0.5) * 0.05;
  }
  p.xz = dreh * p.xz;
  vec3 q = vec3(p.x * aForm.x, p.y * aPos.w, p.z * aForm.x) * wuchs + aPos.xyz;
  vec3 n = normal; n.xz = dreh * n.xz;
  vN = normalize(vec3(n.x / aForm.x, n.y / aPos.w, n.z / aForm.x));
  vRel = position.y; vStamm = stamm; vUv = uv;
  vFarbe = pow(aFarbe, vec3(2.2)); vKahl = 0.0;
  if (laub > 0.5 && jahr.y < 8000.0) {
    float zuf = fract(aForm.z * 7.31 + aForm.y * 0.37), w = ohneGruen(fuss.y + (zuf - 0.5) * 400.0, jahr.y);
    vFarbe = mix(vFarbe, tonLaub(dot(vFarbe, vec3(0.2126, 0.7152, 0.0722)), zuf), w);
    vKahl = w * mix(1.0, 0.45 * smoothstep(jahr.y + 200.0, jahr.y + 1100.0, fuss.y), jahr.z);     // Herbst: erst weit über der Grenze fällt das Laub
  }
  vec4 w = modelMatrix * vec4(q, 1.0);
  vHoehe = w.y;
  vWp = w.xyz;
  vec4 mv = viewMatrix * w;
  vSicht = mv.xyz;
  gl_Position = projectionMatrix * mv;
#ifndef SCHATTEN
${tiefeVert}
#endif
}`;
const FRAG = /* glsl */`
#include <common>
${tiefeFragKopf}
uniform vec3 sonneRichtung;
uniform vec3 sonneFarbe;
uniform vec3 himmelFarbe;
uniform vec3 dunstFarbe;
uniform float dunstWeite;
uniform float dunstSkala;
uniform float dunstBoden;
uniform float kameraHoehe;
uniform float hell;
${schlagGLSL}
${dunstTonGLSL}
varying float vWolke;
varying float vHimmel;
varying vec3 vFarbe;
varying vec3 vN;
varying vec3 vSicht;
varying float vHoehe;
varying float vRel;
varying float vStamm;
varying vec3 vWp;
varying vec2 vUv;
varying vec2 vMisch;
uniform float spiegelDurchgang;
uniform float spiegelEbene;
uniform sampler2D blatt;
varying float vKahl;
${rauschGLSL}
void main() {
#ifndef OHNE_LOCH
  // Formwechsel: Punktraster, beide Formen ergänzen sich
  float korn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (korn >= vMisch.y || korn < 1.0 - vMisch.x || (spiegelDurchgang > 0.5 && vHoehe < spiegelEbene)) discard;
#endif
${tiefeFrag}
  float d = length(vSicht);
  vec2 tx = dFdx(vUv * vec2(512.0, 256.0)), ty = dFdy(vUv * vec2(512.0, 256.0));   // außerhalb der Verzweigung (Ableitungen)
  float stufe = max(0.0, 0.5 * log2(max(dot(tx, tx), dot(ty, ty))));   // Mipmap-Stufe: gemittelte Ränder sonst zu durchsichtig
  bool karte = vStamm > 1.5 && vStamm < 2.5, holz = vStamm > 0.5 && vStamm < 1.5, kern = vStamm > 2.5;
#ifndef OHNE_LOCH
  if (vKahl > 0.0 && !holz && fract(52.9829189 * fract(dot(gl_FragCoord.yx + 19.0, vec2(0.06711056, 0.00583715)))) < vKahl * 0.62) discard;     // kahle Krone: durchsichtiges Astwerk
#endif
  vec3 tex = vec3(0.5);
  if (karte) {
    vec4 t = texture2D(blatt, vUv);
#ifndef OHNE_LOCH
    if (t.a * (1.0 + 0.25 * stufe) < 0.5) discard;
#endif
    tex = t.rgb;
  }
  vec3 n = normalize(vN);
  if (!gl_FrontFacing && !karte) n = -n;                          // Blattbüschel: Kugelnormale der Krone, beide Seiten gleich
  // Kronen streuen das Licht (Nadeln/Blätter): weiches Lambert; unten und innen dunkler (Eigenschatten)
  float lw = clamp(dot(n, sonneRichtung) * 0.6 + 0.4, 0.0, 1.0);
  // Schlagschatten: Blätter und Nadeln streuen Licht in den Schatten hinein (nie ganz dunkel); 1,3 m Abstand, sonst wäre die Außenhaut fleckig
  vec3 licht = himmelFarbe * (0.45 + 0.25 * n.y) * vHimmel + sonneFarbe * (0.2 + 0.8 * lw) * vWolke * (0.22 + 0.78 * schlagSonne(vWp, 1.3));
  float ao = mix(0.5, 1.12, smoothstep(0.1, 1.0, vRel));
  // Fichtenkegel (stamm 0): angedeutete Astetagen – unter jeder Etage dunkler, oben heller
  float etage = vStamm < 0.5 ? 0.8 + 0.3 * smoothstep(0.0, 0.75, fract(vRel * 6.5)) : 1.0;
  vec3 alb = holz ? vec3(0.07, 0.05, 0.035) : vFarbe * 1.12 * ao * (tex * 2.0) * (kern ? mix(0.42, 0.8, smoothstep(60.0, 300.0, d)) : 1.0) * etage;   // Kern: Schatten im Kroneninneren
  vec3 c = alb * licht * hell;
  // Blatt- und Nadelbüschel: hell/dunkel gefleckt, nur nah (fern wäre es Flimmern)
  float fleck = 1.0 - smoothstep(50.0, 170.0, d);
  if (fleck > 0.0 && (vStamm < 0.5 || kern)) {
    // Kern: feiner und kräftiger gefleckt (durchscheinende Äste und Nadeln statt glatter Fläche)
    float s = kern ? 0.55 * rausch3(vWp * 2.6) + 0.45 * rausch3(vWp * 7.0 + 3.0) : 0.65 * rausch3(vWp * 1.7) + 0.35 * rausch3(vWp * 4.3 + 7.0);
    c *= mix(1.0, kern ? 0.55 + 1.0 * s : 0.68 + 0.64 * s, fleck);
  }
  float dh = vHoehe - kameraHoehe;
  float a = exp(-(kameraHoehe - dunstBoden) / dunstSkala);
  float x = dh / dunstSkala;
  float k = abs(x) > 1e-3 ? (1.0 - exp(-x)) / x : 1.0;
  float tau = d / dunstWeite * a * k;
  c = mix(c, dunstTon((vWp - cameraPosition) / max(d, 0.01)), 1.0 - exp(-tau));
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Tiefe für die Schattenkarten: gleiche Form, gleiche Lücken im Laub
const FRAG_SCHATTEN = /* glsl */`
uniform sampler2D blatt;
varying float vStamm;
varying vec2 vUv;
varying vec2 vMisch;
void main() {
  float korn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (korn >= vMisch.y || korn < 1.0 - vMisch.x) discard;
  if (vStamm > 1.5 && vStamm < 2.5 && texture2D(blatt, vUv).a < 0.4) discard;
  gl_FragColor = vec4(1.0);
}`;

// ---- Grundformen (Einheitsbaum: Höhe 1, Kronenradius 1); Zahlenfelder werden geteilt, Attribute je Kachel neu
function form(teile) {
  const pos = [], nor = [], stm = [], uv = [];
  for (const t of teile) for (let i = 0; i < t.pos.length; i++) { pos.push(t.pos[i]); nor.push(t.nor[i]); }
  for (const t of teile) for (let i = 0; i < t.pos.length / 3; i++) { stm.push(t.art ?? (t.stamm ? 1 : 0)); uv.push(t.uv ? t.uv[2 * i] : 0, t.uv ? t.uv[2 * i + 1] : 0); }
  // gleiche Eckpunkte (Ort, Normale, Art, uv) nur einmal → ein Drittel bis drei Viertel weniger Rechnung im Vertex-Shader
  const P = [], N = [], T = [], U = [], idx = [], da = new Map();
  for (let i = 0; i < stm.length; i++) {
    const w = [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2], nor[3 * i], nor[3 * i + 1], nor[3 * i + 2], stm[i], uv[2 * i], uv[2 * i + 1]], key = w.map((v) => Math.round(v * 1e4)).join();
    let j = da.get(key);
    if (j === undefined) { j = T.length; da.set(key, j); P.push(w[0], w[1], w[2]); N.push(w[3], w[4], w[5]); T.push(w[6]); U.push(w[7], w[8]); }
    idx.push(j);
  }
  return { pos: new Float32Array(P), nor: new Float32Array(N), stamm: new Float32Array(T), uv: new Float32Array(U), index: new Uint16Array(idx), dreiecke: idx.length / 3 };
}
// Blattbüschel: Karten (Quadrate mit Blatttextur) auf den Kronenballen, zufällig gedreht. Einheitsbaum ist senkrecht um
// h/kr ≈ VERH gestreckt → senkrechte Maße hier durch VERH teilen. Normale = Kugelnormale des Ballens (weiches Kronenlicht).
const VERH = 3.4;
// verh = h/kr der Baumart (Laub 3,4 · Fichte 5,8 · Latsche 0,67); u0 = Hälfte der Textur (0 Blätter, 0,5 Nadeln)
function buescheln(ballenListe, anzahl, groesse, seed, verh = VERH, u0 = 0) {
  let a = seed >>> 0;
  const r = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  const pos = [], nor = [], uv = [];
  const flaechen = ballenListe.map(([, , , rr, hy]) => rr * rr + hy * hy * verh * verh);
  const summe = flaechen.reduce((p, q) => p + q, 0);
  for (let k = 0; k < anzahl; k++) {
    let w = r() * summe, b = 0;
    while (b < ballenListe.length - 1 && w > flaechen[b]) { w -= flaechen[b]; b++; }
    const [cx, cy, cz, rr, hy] = ballenListe[b];
    // Punkt auf der Ballenoberfläche (eher obere Hälfte), leicht nach innen
    const th = Math.acos(1 - 1.85 * r()), ph = 2 * Math.PI * r(), t = 0.62 + 0.4 * r();
    const ux = Math.sin(th) * Math.cos(ph), uy = Math.cos(th), uz = Math.sin(th) * Math.sin(ph);
    const m = [cx + ux * rr * t, cy + uy * hy * t, cz + uz * rr * t];
    // Kartenachsen im metrischen Raum: zufällig, ungefähr quer zur Kugelnormale
    const n = [ux, uy, uz];
    let e1 = [r() - 0.5, r() - 0.5, r() - 0.5];
    const dn = e1[0] * n[0] + e1[1] * n[1] + e1[2] * n[2];
    e1 = e1.map((v, i) => v - dn * n[i] * 0.35);
    let l = Math.hypot(...e1); e1 = e1.map((v) => v / l);
    let e2 = [n[1] * e1[2] - n[2] * e1[1], n[2] * e1[0] - n[0] * e1[2], n[0] * e1[1] - n[1] * e1[0]];
    l = Math.hypot(...e2) || 1; e2 = e2.map((v) => v / l);
    const g = groesse * (0.75 + 0.5 * r());
    const P = (s1, s2) => [m[0] + (e1[0] * s1 + e2[0] * s2) * g, m[1] + (e1[1] * s1 + e2[1] * s2) * g / verh, m[2] + (e1[2] * s1 + e2[2] * s2) * g];
    const ecken = [P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)], uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const q = ecken[i];
      pos.push(...q); uv.push(u0 + uvs[i][0] * 0.5, uvs[i][1]);
      // Kugelnormale so ablegen, dass sie nach der Umrechnung im Shader (÷ kr, ÷ h) metrisch stimmt
      const nx = q[0] - cx, ny = (q[1] - cy) * verh * verh, nz = q[2] - cz, nl = Math.hypot(nx, ny, nz) || 1;
      nor.push(nx / nl, ny / nl, nz / nl);
    }
  }
  return { pos, nor, uv, art: 2 };
}
// Fichte aus Nadelzweigen (Fichtenzweig der Textur, u = 0 am Stamm, u = 1 an der Zweigspitze).
// Je Etage ein hängender Astschirm: rundum Keile, jeder trägt einen Zweig vom Stamm bis zum Etagenrand; die Keile überlappen
// und liegen abwechselnd etwas höher und tiefer, die Spitzen geben den gezackten, gestuften Umriss. Dazwischen auf der
// Außenhaut hängende Zweige. Etagenradius nimmt nach oben ab (Kegel).
// Rechnung in „runden“ Einheiten (Kronenradius 1 in alle Richtungen), y wird erst beim Ablegen durch verh = h/kr geteilt.
function fichtenZweige(seed, verh = 5.8, { ETAGEN = 8, keile = [9, 7, 5], haut = 4, dick = 1, spitz = false } = {}) {
  let a = seed >>> 0;
  const r = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  const pos = [], nor = [], uv = [];
  const nrm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  // Viereck aus vier Punkten (y in runden Einheiten) mit uv, Lichtnormale nm (rund)
  const viereck = (P, U, nm) => {
    const nu = nrm([nm[0], nm[1] * verh, nm[2]]);
    for (const i of P.length === 3 ? [0, 1, 2] : [0, 1, 2, 0, 2, 3]) { pos.push(P[i][0], P[i][1] / verh, P[i][2]); uv.push(0.5 + U[i][0] * 0.5, U[i][1]); nor.push(...nu); }
  };
  const y0 = 0.11, y1 = 0.9, rEt = (y) => 1.0 - 0.82 * (y - y0) / (y1 - y0);
  for (let e = 0; e < ETAGEN; e++) {
    const y = (y0 + (y1 - y0) * (e + 0.25 * (r() - 0.5)) / (ETAGEN - 1)) * verh, rr = rEt(y / verh);
    const S = rr > 0.5 ? keile[0] : rr > 0.3 ? keile[1] : keile[2], off = r() * 6.283, breit = 1.6 * Math.PI / S;
    for (let k = 0; k < S; k++) {
      const w = off + 2 * Math.PI * (k + 0.3 * (r() - 0.5)) / S, len = rr * (0.85 + 0.3 * r()) * dick;
      const hang = 0.32 + 0.3 * r(), yi = y + (k % 2 ? 0.05 : 0), ya = yi - len * hang;
      const w0 = w - breit, w1 = w + breit, ri = 0.05;
      if (spitz) viereck([[0, yi, 0], [Math.cos(w0) * len, ya, Math.sin(w0) * len], [Math.cos(w1) * len, ya, Math.sin(w1) * len]],   // Dreieck: halb so teuer, von Weitem gleich
        [[0, 0.5], [1, 0.12], [1, 0.88]], [Math.cos(w), 0.9, Math.sin(w)]);
      else viereck([[Math.cos(w0) * ri, yi, Math.sin(w0) * ri], [Math.cos(w0) * len, ya, Math.sin(w0) * len],
               [Math.cos(w1) * len, ya, Math.sin(w1) * len], [Math.cos(w1) * ri, yi, Math.sin(w1) * ri]],
              [[0, 0.17], [1, 0.17], [1, 0.83], [0, 0.83]], [Math.cos(w), 0.9, Math.sin(w)]);
    }
    if (e < ETAGEN - 1) for (let k = 0; k < haut; k++) {
      // Außenhaut: zur nächsten Etage hin hängende Zweige, Karte liegt in der Kegelfläche
      const w = off + 2 * Math.PI / haut * (k + 0.5 + 0.4 * r()), c = Math.cos(w), sn = Math.sin(w);
      const ym = y + (y1 - y0) / (ETAGEN - 1) * verh * 0.5, rm = rEt(ym / verh) * 0.85, e1 = nrm([c * 0.5, -1, sn * 0.5]), e2 = [-sn, 0, c];
      const m = [c * rm, ym, sn * rm], g1 = 0.45, g2 = rm * 0.55;
      const P = (s1, s2) => [m[0] + e1[0] * s1 * g1 + e2[0] * s2 * g2, m[1] + e1[1] * s1 * g1, m[2] + e1[2] * s1 * g1 + e2[2] * s2 * g2];
      viereck([P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)], [[0, 0], [1, 0], [1, 1], [0, 1]], [c, 0.6, sn]);
    }
  }
  return { pos, nor, uv, art: 2 };
}
// Kegelmantel mit gezackter Unterkante (Astspitzen hängen leicht), seg gerade
function zackKegel(r, y0, y1, seg, unten = false) {
  const pos = [], nor = [], h = y1 - y0;
  const rand = (i) => { const aussen = i % 2 === 0, a = 2 * Math.PI * i / seg, rr = aussen ? r : r * 0.74; return [Math.cos(a) * rr, aussen ? y0 - 0.025 : y0 + 0.03, Math.sin(a) * rr]; };
  for (let i = 0; i < seg; i++) {
    const A = rand(i), B = rand(i + 1), am = 2 * Math.PI * (i + 0.5) / seg;
    const N = (p) => { const l = Math.hypot(p[0], p[2]) || 1, k = Math.hypot(h, r); return [p[0] / l * h / k, r / k, p[2] / l * h / k]; };
    pos.push(...A, 0, y1, 0, ...B); nor.push(...N(A), Math.cos(am) * h / Math.hypot(h, r), r / Math.hypot(h, r), Math.sin(am) * h / Math.hypot(h, r), ...N(B));
    if (unten) { pos.push(...A, ...B, 0, y0 + 0.06, 0); nor.push(0, -1, 0, 0, -1, 0, 0, -1, 0); }
  }
  return { pos, nor };
}
// Kegelmantel (offen) von Radius r bei y0 bis Spitze y1, dazu wahlweise eine flache, leicht hochgewölbte Unterseite
function kegel(r, y0, y1, seg, unten = false) {
  const pos = [], nor = [], h = y1 - y0, l = Math.hypot(h, r);
  for (let i = 0; i < seg; i++) {
    const a0 = 2 * Math.PI * i / seg, a1 = 2 * Math.PI * (i + 1) / seg, am = (a0 + a1) / 2;
    const P = (a) => [Math.cos(a) * r, y0, Math.sin(a) * r], N = (a) => [Math.cos(a) * h / l, r / l, Math.sin(a) * h / l];
    pos.push(...P(a0), 0, y1, 0, ...P(a1)); nor.push(...N(a0), ...N(am), ...N(a1));
    if (unten) { pos.push(...P(a0), ...P(a1), 0, y0 + 0.06, 0); nor.push(0, -1, 0, 0, -1, 0, 0, -1, 0); }
  }
  return { pos, nor };
}
function stammForm(r, y0, y1, seg = 4) {
  const pos = [], nor = [];
  for (let i = 0; i < seg; i++) {
    const a0 = 2 * Math.PI * i / seg, a1 = 2 * Math.PI * (i + 1) / seg;
    const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
    pos.push(c0 * r, y0, s0 * r, c1 * r, y1, s1 * r, c1 * r, y0, s1 * r, c0 * r, y0, s0 * r, c0 * r, y1, s0 * r, c1 * r, y1, s1 * r);
    nor.push(c0, 0, s0, c1, 0, s1, c1, 0, s1, c0, 0, s0, c0, 0, s0, c1, 0, s1);
  }
  return { pos, nor, stamm: true };
}
// Kronenballen: Körper geo, Mitte (cx, cy, cz), waagrechter Radius r, senkrechte Halbachse hy (Einheitsbaum)
function ballen(geo, cx, cy, cz, r, hy, art = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position.array, pos = [], nor = [];
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i], y = p[i + 1], z = p[i + 2], l = Math.hypot(x, y, z);
    pos.push(cx + x * r, cy + y * hy, cz + z * r);
    const nx = x / l / r, ny = (y / l) / hy * 0.6, nz = z / l / r, nl = Math.hypot(nx, ny, nz);
    nor.push(nx / nl, ny / nl, nz / nl);
  }
  g.dispose();
  return { pos, nor, art };
}
const IKO = () => new THREE.IcosahedronGeometry(1, 0), OKT = () => new THREE.OctahedronGeometry(1, 0);
const LATSCHE_BALLEN = [[0, 0.45, 0, 0.72, 0.5], [0.5, 0.32, 0.22, 0.5, 0.36], [-0.42, 0.34, -0.3, 0.52, 0.38]];
const LAUB_BALLEN = [[0, 0.6, 0, 0.78, 0.3], [0.46, 0.5, 0.16, 0.52, 0.22], [-0.36, 0.54, 0.36, 0.5, 0.22], [-0.08, 0.5, -0.47, 0.5, 0.2], [0.06, 0.8, -0.06, 0.46, 0.17]];
// Hauptast: dünnes Prisma vom Stamm schräg in die Krone (Ende bei Richtung (dx, dz), Höhe y1)
function ast(r, y0, dx, y1, dz) {
  const pos = [], nor = [], seg = 3, A = [0, y0, 0], B = [dx * 0.55, y1, dz * 0.55];
  for (let i = 0; i < seg; i++) {
    const a0 = 2 * Math.PI * i / seg, a1 = 2 * Math.PI * (i + 1) / seg;
    const o = (a) => [Math.cos(a) * r, 0, Math.sin(a) * r];
    const p0 = o(a0), p1 = o(a1);
    pos.push(A[0] + p0[0], A[1], A[2] + p0[2], B[0] + p1[0] * 0.5, B[1], B[2] + p1[2] * 0.5, A[0] + p1[0], A[1], A[2] + p1[2],
      A[0] + p0[0], A[1], A[2] + p0[2], B[0] + p0[0] * 0.5, B[1], B[2] + p0[2] * 0.5, B[0] + p1[0] * 0.5, B[1], B[2] + p1[2] * 0.5);
    nor.push(p0[0] / r, 0, p0[2] / r, p1[0] / r, 0, p1[2] / r, p1[0] / r, 0, p1[2] / r, p0[0] / r, 0, p0[2] / r, p0[0] / r, 0, p0[2] / r, p1[0] / r, 0, p1[2] / r);
  }
  return { pos, nor, stamm: true };
}
const FORMEN = {
  // nah: schmaler dunkler Kern, darum Etagen aus Nadelzweigen (fransiger Umriss, dunkle Lücken wie bei echten Fichten)
  nadelNah: form([{ ...zackKegel(0.62, 0.12, 0.5, 6), art: 3 }, { ...zackKegel(0.45, 0.4, 0.75, 6), art: 3 }, { ...kegel(0.28, 0.66, 1.0, 5), art: 3 }, stammForm(0.07, -0.06, 0.2, 3), fichtenZweige(3)]),
  // mittel: gleiche Bauart mit weniger und größeren Zweigen
  nadelMittel: form([{ ...zackKegel(0.6, 0.12, 1.0, 6), art: 3 }, fichtenZweige(5, 5.8, { ETAGEN: 6, keile: [6, 5, 4], haut: 2, dick: 1.1, spitz: true })]),
  nadelWeit: form([zackKegel(0.85, 0.15, 1.0, 6)]),
  // Laubbaum (Buche/Ahorn): Hauptballen und drei Nebenballen → unregelmäßiger Umriss statt Kugel auf Stiel
  // nah: dichter Kern (verkleinerte Ballen) und Blattbüschel darauf → fransiger, lockerer Umriss
  laubNah: form([ballen(IKO(), 0, 0.6, 0, 0.5, 0.2, 3), ballen(OKT(), 0.36, 0.5, 0.12, 0.3, 0.13, 3), ballen(OKT(), -0.27, 0.54, 0.27, 0.28, 0.13, 3),
    buescheln(LAUB_BALLEN, 60, 0.34, 7), stammForm(0.055, -0.05, 0.45, 5), ast(0.03, 0.3, 0.38, 0.5, 0.55), ast(0.03, 0.32, -0.35, 0.52, 0.5)]),
  // mittel: Kern und wenige große Büschel – gleicher Eindruck wie nah, kein eckiger Klumpen
  laubMittel: form([ballen(OKT(), 0, 0.6, 0, 0.6, 0.24, 3), buescheln(LAUB_BALLEN, 16, 0.5, 11), stammForm(0.06, -0.05, 0.42, 3)]),
  laubWeit: form([ballen(OKT(), 0, 0.58, 0, 0.8, 0.31, 3), buescheln(LAUB_BALLEN, 5, 0.6, 13), stammForm(0.06, -0.05, 0.36, 3)]),
  // Latsche (Bergkiefer): niedriges, breites Polster; dunkler Kern mit Nadelbüscheln, kein sichtbarer Stamm
  latscheNah: form([ballen(IKO(), 0, 0.34, 0, 0.28, 0.24, 3), buescheln(LATSCHE_BALLEN, 24, 0.38, 5, 0.67, 0.5)]),
  latscheMittel: form([ballen(OKT(), 0, 0.42, 0, 0.62, 0.42, 3), buescheln(LATSCHE_BALLEN, 7, 0.5, 9, 0.67, 0.5)]),
  latscheWeit: form([ballen(OKT(), 0, 0.42, 0, 0.85, 0.5, 3)]),
};
const ARTEN = ["nadel", "laub", "latsche"];
// Latschen sind klein (1,2–2,8 m) und stehen dicht: alle Entfernungen kürzer (gleiche Größe im Bild wäre noch viel kürzer)
const F_LATSCHE = { voll: 0.6, rand: 0.75, nah: 0.7, mittel: 0.6 };
const F_BAUM = { voll: 1, rand: 1, nah: 1, mittel: 1 };
const faktor = (art) => (art === "latsche" ? F_LATSCHE : F_BAUM);
// Sammelgruppen: Neuaufbau nach so viel Kamerabewegung (m), so viel weiter wird gesammelt
const GRUPPEN = { nah: { weg: 15, rand: 20, cap: { nadel: 3000, laub: 1000, latsche: 3000 } }, mittel: { weg: 30, rand: 36, cap: { nadel: 6000, laub: 2000, latsche: 6000 } } };

// Büscheltextur (selbst gezeichnet), Graustufen um 0,5 (der Shader färbt mit dem Luftbild): links ein runder Büschel aus ≈ 450
// Blättern, rechts Nadelzweige (Fichte, Latsche)
function blattTextur() {
  const N = 256, c = typeof document !== "undefined" ? document.createElement("canvas") : new OffscreenCanvas(2 * N, N);
  c.width = 2 * N; c.height = N;
  const g = c.getContext("2d");
  let a = 12345;
  const r = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  for (let i = 0; i < 450; i++) {
    const rad = Math.sqrt(r()) * N * 0.46, w = r() * 2 * Math.PI;
    const x = N / 2 + Math.cos(w) * rad, y = N / 2 + Math.sin(w) * rad;
    const l = 6 + 6 * r(), b = l * (0.42 + 0.16 * r());
    const v = Math.round(255 * (0.3 + 0.42 * r()));
    g.fillStyle = `rgb(${Math.round(v * 0.96)},${v},${Math.round(v * 0.82)})`;
    g.save(); g.translate(x, y); g.rotate(r() * Math.PI * 2);
    g.beginPath(); g.ellipse(0, 0, l, b, 0, 0, 2 * Math.PI); g.fill();
    g.restore();
  }
  // Rechte Hälfte: Fichtenzweig. Hauptast von links (u = 0, am Stamm) nach rechts (Spitze), Seitenzweige schräg nach vorn,
  // rundum benadelt wie eine Flaschenbürste. Umriss am breitesten im inneren Drittel, zur Spitze schmal.
  g.save(); g.beginPath(); g.rect(N + 2, 2, N - 4, N - 4); g.clip();
  g.lineCap = "round";
  const nadeln = (x0, y0, x1, y1, abstand, nl, breite) => {
    const L = Math.hypot(x1 - x0, y1 - y0), dx = (x1 - x0) / L, dy = (y1 - y0) / L, w0 = Math.atan2(dy, dx);
    g.strokeStyle = "rgb(58,48,36)"; g.lineWidth = breite;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    g.lineWidth = 2.1;
    for (let t = 0; t < L; t += abstand) for (const sg of [1, -1]) {
      const wn = w0 + sg * (0.55 + 0.5 * r()), l = nl * (0.75 + 0.45 * r()) * (1 - 0.45 * t / L);
      const px = x0 + dx * t, py = y0 + dy * t, v = Math.round(255 * (0.24 + 0.4 * r()));
      g.strokeStyle = `rgb(${Math.round(v * 0.86)},${v},${Math.round(v * 0.84)})`;
      g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(wn) * l, py + Math.sin(wn) * l); g.stroke();
    }
  };
  const ax = (u) => [N + 6 + u * (N - 16), N / 2 + 6 * u * u];
  nadeln(...ax(0), ...ax(1), 1.6, 9, 3);
  for (let i = 0, u = 0.06; u < 0.96; i++, u += 0.04 + 0.012 * r()) {
    const sg = i % 2 ? 1 : -1, [x0, y0] = ax(u);
    const len = N * 0.47 * Math.pow(1 - u, 0.75) * Math.min(1, (u + 0.08) * 3.2) * (0.8 + 0.3 * r());
    const w = sg * (0.75 + 0.25 * r()), x1 = x0 + Math.cos(w) * len, y1 = y0 + Math.sin(w) * len;
    nadeln(x0, y0, x1, y1, 1.8, 8, 1.6);
    if (len > 40) for (const f of [0.35, 0.65]) {   // kleine Seitenzweige zweiter Ordnung
      const qx = x0 + (x1 - x0) * f, qy = y0 + (y1 - y0) * f, w2 = w - sg * (0.9 + 0.3 * r()), l2 = len * 0.32;
      nadeln(qx, qy, qx + Math.cos(w2) * l2, qy + Math.sin(w2) * l2, 1.9, 6, 1.2);
    }
  }
  g.restore();
  // Durchsichtige Stellen bekommen ein mittleres Grün (Alpha bleibt 0) – sonst mischen die Mipmaps Schwarz an die Blattränder
  const bild = g.getImageData(0, 0, 2 * N, N), d = bild.data;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 128) { const k = d[i + 3] / 128; d[i] = d[i] * k + 112 * (1 - k); d[i + 1] = d[i + 1] * k + 120 * (1 - k); d[i + 2] = d[i + 2] * k + 98 * (1 - k); }
  const t = new THREE.DataTexture(new Uint8Array(d.buffer.slice(0)), 2 * N, N);
  t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}

const GROSS = { nah: "Nah", mittel: "Mittel", weit: "Weit" };
function grundform(F) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(F.pos, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(F.nor, 3));
  geo.setAttribute("stamm", new THREE.BufferAttribute(F.stamm, 1));
  geo.setAttribute("uv", new THREE.BufferAttribute(F.uv, 2));
  geo.setIndex(new THREE.BufferAttribute(F.index, 1));
  return geo;
}

export class Wald {
  constructor(szene, H, licht, { basis, radius = 1700, voll = 1000, nah = 140, mittel = 420, haeuser = null, leitungen = null, umfeld = null, frei = null, wasserU = {} } = {}) {
    this.H = H; this.basis = basis; this.haeuser = haeuser; this.leitungen = leitungen; this.umfeld = umfeld; this.frei = frei;      // frei: Schneisen und Landeplätze ohne Bäume; umfeld: die gebauten Bäume als Hindernisse (kern/umfeld.js)
    // gewünschte Entfernungen; die gezeichneten (ist) laufen langsam nach, damit eine neue Qualitätsstufe nichts springen lässt
    this.radius = radius; this.voll = voll; this.nah = nah; this.mittel = mittel;
    this.ist = { radius, voll, nah, mittel };
    this.t0 = performance.now(); this.tAlt = this.t0;
    this.gruppe = new THREE.Group(); szene.add(this.gruppe);
    this.fern = new THREE.Group(); this.gruppe.add(this.fern);   // Weitform getrennt: fehlt im Spiegelbild
    this.gemeinsam = { ...licht, spiegelDurchgang: wasserU.spiegelDurchgang || { value: 0 }, spiegelEbene: wasserU.spiegelEbene || { value: 0 }, kamPos: { value: new THREE.Vector3() }, zeit: { value: 0 }, blatt: { value: blattTextur() } };
    // je Form (nah/mittel/weit) und Größe (Baum/Latsche) ein Material mit eigenen Entfernungen
    this.mats = [];
    this.mat = {};
    for (const stufe of ["nah", "mittel", "weit"]) for (const art of ["baum", "laub", "latsche"]) {
      const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, defines: stufe === "nah" ? {} : stufe === "mittel" ? { TIEFE_ECKE: 1, SPIEGEL_ENDE: 1 } : { TIEFE_ECKE: 1 },
        uniforms: { ...this.gemeinsam, laub: { value: art === "laub" ? 1 : 0 }, voll: { value: 1 }, ende: { value: 1 }, von: { value: 0 }, bis: { value: 1e9 } } });
      m.userData.schatten = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG_SCHATTEN, side: THREE.DoubleSide, defines: { SCHATTEN: 1 }, uniforms: m.uniforms });
      this.mats.push({ m, stufe, f: faktor(art) });
      // Weitform jenseits der Überblendung: ohne jedes discard, dann verwirft die Grafikkarte verdeckte Bäume, bevor sie rechnet
      // (Laub behält es: Seine Blattbüschel haben Löcher)
      if (stufe === "weit" && art !== "laub") { const d = m.userData.dicht = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, defines: { TIEFE_ECKE: 1, OHNE_LOCH: 1 }, uniforms: m.uniforms }); d.userData.schatten = m.userData.schatten; }
      (this.mat[stufe] ||= {})[art] = m;
    }
    // Sammelgruppen nah und mittel: je Art eine Instanz-Geometrie in Welt-Koordinaten
    this.sammel = {};
    for (const stufe of ["nah", "mittel"]) {
      const S = this.sammel[stufe] = { stufe, pos: null, alt: true, arten: {} };
      for (const art of ARTEN) {
        const mesh = new THREE.Mesh(new THREE.InstancedBufferGeometry(), this.mat[stufe][art === "nadel" ? "baum" : art]);
        mesh.frustumCulled = false; mesh.visible = false; mesh.matrixAutoUpdate = false;
        this.gruppe.add(mesh);
        const N = S.arten[art] = { mesh, art, stufe, dreiecke: FORMEN[art + GROSS[stufe]].dreiecke };
        this.platz(N, GRUPPEN[stufe].cap[art]);
      }
    }
    this.kacheln = new Map();
    this.baut = 0;
    this.zaehler = { baeume: 0, dreiecke: 0 };
  }

  // Puffer einer Sammelgruppe (neu) anlegen – wächst bei Bedarf, sonst fehlten Bäume
  platz(N, cap) {
    const geo = grundform(FORMEN[N.art + GROSS[N.stufe]]);
    N.cap = cap;
    N.aPos = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); N.aForm = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    N.aFarbe = new THREE.InstancedBufferAttribute(new Uint8Array(cap * 3), 3, true);
    for (const a of [N.aPos, N.aForm, N.aFarbe]) a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("aPos", N.aPos); geo.setAttribute("aForm", N.aForm); geo.setAttribute("aFarbe", N.aFarbe);
    geo.instanceCount = 0;
    N.mesh.geometry.dispose(); N.mesh.geometry = N.geo = geo;
  }

  // Entfernungen der Grafikstufe (grafik.js); sofort: ohne langsames Nachlaufen (solange noch kein Flug läuft)
  setzeWeiten({ radius, voll, nah, mittel }, sofort = false) {
    Object.assign(this, { radius, voll, nah, mittel }); if (sofort) this.ist = { radius, voll, nah, mittel };
  }
  setzeSchlag(an) { if (!!this.schlag !== an) { this.schlag = an; for (const { m } of this.mats) for (const x of [m, m.userData.dicht]) if (x) schalteSchlag(x, an); } }

  // Bäume einer Kachel erzeugen (Waldkarte + Luftbild + Höhen + Hausumrisse, Trassen unter Leitungen und Bahnen bleiben frei)
  async baue(k) {
    const H = this.H, { x, y } = k, LT = this.leitungen, eck = H.kachelEcke(Z, x, y), halb = H.kachelGroesse(Z) / 2;
    const [karte, pix, , haus] = await Promise.all([
      abruf(`${this.basis}wald/${Z}/${x}/${y}.u8`).then((b) => (b ? new Uint8Array(b) : null)),
      luftbildPixel(this.basis, Z, x, y),
      H.laden(Z, x, y).catch(() => null),
      this.haeuser ? this.haeuser.daten(x, y) : [],
      LT ? LT.ladeUm(eck.x + halb, eck.z + halb, halb + 25) : null,
    ]);
    if (!karte || !pix) return { nadel: [], laub: [], latsche: [] };
    const g = H.kachelGroesse(Z), ecke = H.kachelEcke(Z, x, y), n = Math.floor(g / RASTER), W = PW;
    const maske = haus && haus.length ? await hausMaske(haus, g) : null;
    const rnd = zufall(x * 73856093 ^ y * 19349663);
    const nadel = [], laub = [], latsche = [];
    const wert = (u, v) => {   // Waldanteil 0…1, bilinear
      const fx = Math.min(MW - 1.001, Math.max(0, u * MW - 0.5)), fy = Math.min(MW - 1.001, Math.max(0, v * MW - 0.5));
      const i = Math.floor(fx), j = Math.floor(fy), a = fx - i, b = fy - j;
      const w = karte[j * MW + i] * (1 - a) * (1 - b) + karte[j * MW + i + 1] * a * (1 - b) + karte[(j + 1) * MW + i] * (1 - a) * b + karte[(j + 1) * MW + i + 1] * a * b;
      return w / 250;
    };
    // Wie geschlossen ist der Wald ringsum (± 38 m)? Summentafel der Waldkarte. In Gärten, Hecken und am Ufer der Täler stehen vor allem Laubbäume
    // (Obst, Esche, Ahorn, Erle, Weide), dort auch niedriger als im Bestand; Fichten bilden den geschlossenen Wald [A]
    const summe = new Float32Array((MW + 1) * (MW + 1));
    for (let j = 0; j < MW; j++) for (let i = 0, z = 0; i < MW; i++) { z += karte[j * MW + i]; summe[(j + 1) * (MW + 1) + i + 1] = summe[j * (MW + 1) + i + 1] + z; }
    const dichteUm = (u, v) => {
      const i = Math.floor(u * MW), j = Math.floor(v * MW), a = Math.max(0, i - 6), b = Math.min(MW, i + 7), c = Math.max(0, j - 6), d = Math.min(MW, j + 7), Q = MW + 1;
      return (summe[d * Q + b] - summe[c * Q + b] - summe[d * Q + a] + summe[c * Q + a]) / ((b - a) * (d - c) * 250);
    };
    // Fels/Schotter/Weg/Dach: hell und grau (wenig gesättigt) – je Bildpunkt einmal bestimmen
    const fels = new Uint8Array(W * W);
    for (let q = 0; q < W * W; q++) {
      const R = pix[q * 4], G = pix[q * 4 + 1], B = pix[q * 4 + 2], mx = Math.max(R, G, B), mn = Math.min(R, G, B);
      const L = (0.299 * R + 0.587 * G + 0.114 * B) / 255;
      fels[q] = (L > 0.5 && (mx - mn) < 0.25 * mx) || L > 0.66 ? 1 : 0;
    }
    const felsUm = (pi, pj, r) => {
      let c = 0;
      for (let j = Math.max(0, pj - r); j <= Math.min(W - 1, pj + r); j++) for (let i = Math.max(0, pi - r); i <= Math.min(W - 1, pi + r); i++) c += fels[j * W + i];
      return c;
    };
    let t0 = performance.now();
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      if (i === 0 && performance.now() - t0 > 5) { await new Promise((r) => setTimeout(r, 0)); t0 = performance.now(); }   // in Häppchen
      const u = (i + 0.5 + (rnd() - 0.5) * 0.9) / n, v = (j + 0.5 + (rnd() - 0.5) * 0.9) / n;
      const f = wert(u, v), r1 = rnd(), r2 = rnd(), r3 = rnd(), r4 = rnd(), r5 = rnd();
      if (f < 0.03) continue;
      const X = u * g, Zl = v * g;
      if (maske) {
        const mi = Math.min(maske.n - 1, Math.floor(X / maske.zelle)), mj = Math.min(maske.n - 1, Math.floor(Zl / maske.zelle));
        if (maske.m[mj * maske.n + mi]) continue;                    // Haus
      }
      // Luftbild an der Stelle (2×2 Mittel, ≈ 6 m)
      const pi = Math.min(W - 2, Math.floor(u * W)), pj = Math.min(W - 2, Math.floor(v * W));
      if (felsUm(pi, pj, 1)) continue;                               // Fels, Weg oder Dach im Umkreis von ≈ 5 m
      let R = 0, G = 0, B = 0;
      for (const o of [0, 4, W * 4, W * 4 + 4]) { const q = (pj * W + pi) * 4 + o; R += pix[q]; G += pix[q + 1]; B += pix[q + 2]; }
      R /= 4; G /= 4; B /= 4;
      const L = (0.299 * R + 0.587 * G + 0.114 * B) / 255;
      if (L > 0.55) continue;                                       // Schnee, Fels, Weg, Dach
      const hb = H.hoehe(ecke.x + X, ecke.z + Zl, Z);
      if (!Number.isFinite(hb)) continue;
      // Hangneigung (± 6 m): Felswände tragen keinen Wald
      const e = 6, hx = (H.hoehe(ecke.x + X + e, ecke.z + Zl, Z) - H.hoehe(ecke.x + X - e, ecke.z + Zl, Z)) / (2 * e);
      const hz = (H.hoehe(ecke.x + X, ecke.z + Zl + e, Z) - H.hoehe(ecke.x + X, ecke.z + Zl - e, Z)) / (2 * e);
      const steil = Math.atan(Math.hypot(hx, hz)) * 180 / Math.PI;
      // Latschen: oberhalb ≈ 1420 m, früher neben Fels (Kalk) [A]
      const felsNah = felsUm(pi, pj, 3);
      const latsch = Math.min(0.94, glatt(1420, 1640, hb) + glatt(1150, 1400, hb) * Math.min(1, felsNah / 5) * 0.85);
      const istLatsche = r5 < latsch;
      let p = f * Math.max(istLatsche ? 0.35 : 0.1, Math.min(1, (0.5 - L) / 0.22));
      if (G < R * 0.92) p *= 0.3;                                   // braun/grau: Fels, Boden, Gebäude
      const tief = 1 - glatt(1150, 1450, hb); p *= 1 - glatt(40 + 8 * tief, 52 + 14 * tief, steil);      // Schrofenwald in den Tälern steht steiler (Pöllatschlucht); oben ist so Steiles Fels [A]
      if (r1 > p) continue;
      const hell = 0.92 + 0.16 * rnd();
      const blk = (u >= 0.5 ? 1 : 0) + (v >= 0.5 ? 2 : 0);
      if (istLatsche) {
        // Latschenfeld: dichte Gruppe aus 3 Polstern; Farbe halb Luftbild, halb Bergkiefer-Dunkelgrün (Luftbild im Schatten oft grau)
        const lr = 0.5 * R + 0.5 * 52, lg = 0.5 * G + 0.5 * 74, lb = 0.5 * B + 0.5 * 38;
        for (let m = 0; m < 3; m++) {
          const ox = m ? (rnd() - 0.5) * 7 : 0, oz = m ? (rnd() - 0.5) * 7 : 0;
          const X2 = Math.min(g - 0.1, Math.max(0, X + ox)), Z2 = Math.min(g - 0.1, Math.max(0, Zl + oz));
          if (m && felsUm(Math.min(W - 1, Math.floor(X2 / g * W)), Math.min(W - 1, Math.floor(Z2 / g * W)), 0)) continue;
          const hb2 = m ? H.hoehe(ecke.x + X2, ecke.z + Z2, Z) : hb;
          if (!Number.isFinite(hb2)) continue;
          const h = 1.2 + 1.6 * (m ? rnd() : r3), kr = h * (1.2 + 0.6 * (m ? rnd() : r4)), hl = hell * (0.9 + 0.2 * rnd());
          latsche.push(X2, hb2 - 0.25, Z2, h, kr, rnd() * 6.283, lr * hl, lg * hl, lb * hl, (X2 >= g / 2 ? 1 : 0) + (Z2 >= g / 2 ? 2 : 0));
        }
        continue;
      }
      const basis = hb < 1200 ? 26 : hb < 1750 ? 26 - 15 * (hb - 1200) / 550 : 10;
      const gelb = (R - B) / (R + G + B + 1);
      const einzeln = (1 - glatt(0.3, 0.75, dichteUm(u, v))) * (1 - glatt(950, 1350, hb));
      const laubAnteil = Math.max(0.88 * einzeln, glatt(0.15, 0.26, L) * glatt(-0.02, 0.08, gelb) * (1 - glatt(1250, 1550, hb)) * 0.9 + 0.08 * (1 - glatt(1100, 1400, hb)));
      const istLaub = r2 < laubAnteil;
      const h = basis * (0.78 + 0.42 * r3) * (istLaub ? 0.9 : 1) * (1 - 0.38 * einzeln);
      const kr = h * (istLaub ? 0.27 + 0.08 * r4 : 0.15 + 0.045 * r4);
      if (LT && LT.schneise(ecke.x + X, ecke.z + Zl, hb + h, kr) || this.frei?.(ecke.x + X, ecke.z + Zl, hb, hb + h)) continue;
      // Farbe: Luftbild; Fichten mit einem Drittel Fichtengrün (Einzelbäume nehmen sonst Wiese oder Straße mit) [A]
      const [fr, fg, fb] = istLaub ? [R, G, B] : [0.67 * R + 0.33 * 38, 0.67 * G + 0.33 * 58, 0.67 * B + 0.33 * 44];
      (istLaub ? laub : nadel).push(X, hb - 0.3, Zl, h, kr, rnd() * 6.283, Math.min(255, fr * hell), Math.min(255, fg * hell), Math.min(255, fb * hell), blk);
    }
    return { nadel, laub, latsche, ecke, g };
  }

  // gebaute Liste je Block (2×2 je Kachel) und Art in Instanz-Geometrien (Weitform) umsetzen; Reihenfolge gemischt = Rang
  async setze(k, daten) {
    const bloecke = [];
    const g = daten.g, gb = g / 2, jetzt = (performance.now() - this.t0) / 1000;
    this.umfeld?.setzeBaeume(k.key, daten.ecke, g, daten.nadel, daten.laub);
    for (let b = 0; b < 4; b++) {
      if (b) await new Promise((r) => setTimeout(r));   // in Häppchen: kein Ruckeln
      const bx = b & 1, bz = b >> 1, block = { meshes: [], ecke: { x: daten.ecke.x + bx * gb, z: daten.ecke.z + bz * gb }, g: gb, hmin: 1e9, hmax: -1e9 };
      for (const art of ARTEN) {
        const d = daten[art], idx = [];
        for (let o = 0; o < d.length; o += 10) if (d[o + 9] === b) idx.push(o);
        const anz = idx.length;
        if (!anz) continue;
        const rnd = zufall(k.x * 31 + k.y * 17 + b * 5 + ARTEN.indexOf(art) * 7);
        for (let i = anz - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
        const aPos = new Float32Array(anz * 4), aForm = new Float32Array(anz * 4), aFarbe = new Uint8Array(anz * 3);
        idx.forEach((o, i) => {
          aPos.set([d[o] - bx * gb, d[o + 1], d[o + 2] - bz * gb, d[o + 3]], i * 4);
          aForm.set([d[o + 4], d[o + 5], (i + 0.5) / anz, jetzt], i * 4);
          aFarbe.set([d[o + 6], d[o + 7], d[o + 8]], i * 3);
          block.hmin = Math.min(block.hmin, d[o + 1]); block.hmax = Math.max(block.hmax, d[o + 1] + d[o + 3]);
        });
        const F = FORMEN[art + "Weit"], geo = grundform(F);
        geo.setAttribute("aPos", new THREE.InstancedBufferAttribute(aPos, 4));
        geo.setAttribute("aForm", new THREE.InstancedBufferAttribute(aForm, 4));
        geo.setAttribute("aFarbe", new THREE.InstancedBufferAttribute(aFarbe, 3, true));
        geo.instanceCount = 0; geo.dreiecke = F.dreiecke;
        const mesh = new THREE.Mesh(geo, this.mat.weit[art === "nadel" ? "baum" : art]);
        mesh.position.set(block.ecke.x, 0, block.ecke.z);
        mesh.matrixAutoUpdate = false; mesh.updateMatrix();
        mesh.userData = { anz, art, aPos, aForm, aFarbe };
        mesh.visible = false;
        block.meshes.push(mesh);
      }
      if (!block.meshes.length) continue;
      for (const m of block.meshes)
        m.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(gb / 2, (block.hmin + block.hmax) / 2, gb / 2), Math.hypot(gb / 2, gb / 2, (block.hmax - block.hmin) / 2 + 5));
      bloecke.push(block);
    }
    for (const bl of bloecke) for (const m of bl.meshes) this.fern.add(m);
    k.bloecke = bloecke;
    this.allesAlt();
  }

  // Sammelgruppe neu füllen: alle Bäume (aller Blöcke) von `von` bis `bis` samt Überblendung und Bewegungsrand, in Welt-Koordinaten
  // Mittelform nur im Blickfeld (je Bildrand 15° mehr; nach 8° Drehung neu) – sonst rechnete die Grafikkarte auch alles daneben
  // und dahinter. sicht = { vor, rechts, hoch, tx, ty }: Achsen der Kamera und Tangens der halben Öffnungswinkel samt Rand
  sammle(S, kam, sicht = null) {
    const eng = S.stufe === "mittel" ? sicht : null;
    const G = GRUPPEN[S.stufe], n = { nadel: 0, laub: 0, latsche: 0 };
    const weite = (art, stufe) => Math.max(this.ist[stufe], this[stufe]) * faktor(art)[stufe] * 1.15 + G.rand;
    const innen = (art) => Math.max(0, Math.min(this.ist.nah, this.nah) * faktor(art).nah * 0.85 - G.rand);
    const gr = {}; for (const art of ARTEN) gr[art] = { a2: weite(art, S.stufe) ** 2, i2: S.stufe === "nah" ? 0 : innen(art) ** 2, a: weite(art, S.stufe) };
    for (const k of this.kacheln.values()) for (const bl of k.bloecke || []) {
      const ab = this.blockAbstand(kam, bl);
      for (const m of bl.meshes) {
        const ud = m.userData, g = gr[ud.art];
        if (ab > g.a) continue;
        const N = S.arten[ud.art], P = ud.aPos, ox = m.position.x, oz = m.position.z;
        if (n[ud.art] + ud.anz > N.cap) {   // reicht vielleicht nicht: größer anlegen, Bisheriges mitnehmen
          const alt = [N.aPos.array, N.aForm.array, N.aFarbe.array];
          this.platz(N, Math.ceil((n[ud.art] + ud.anz) * 1.4));
          N.aPos.array.set(alt[0]); N.aForm.array.set(alt[1]); N.aFarbe.array.set(alt[2]);
        }
        const Q = N.aPos.array, Fo = N.aForm.array, Fa = N.aFarbe.array;
        let c = n[ud.art];
        for (let i = 0; i < ud.anz; i++) {
          const x = P[i * 4] + ox, y = P[i * 4 + 1], z = P[i * 4 + 2] + oz, dx = x - kam.x, dy = y - kam.y, dz = z - kam.z, d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > g.a2 || d2 < g.i2) continue;
          if (eng && d2 > 2500) {
            const ym = dy + 0.5 * P[i * 4 + 3], { vor, rechts, hoch } = eng, l = dx * vor.x + ym * vor.y + dz * vor.z;
            if (l <= 0 || Math.abs(dx * rechts.x + ym * rechts.y + dz * rechts.z) > eng.tx * l || Math.abs(dx * hoch.x + ym * hoch.y + dz * hoch.z) > eng.ty * l) continue;
          }
          Q[c * 4] = x; Q[c * 4 + 1] = y; Q[c * 4 + 2] = z; Q[c * 4 + 3] = P[i * 4 + 3];
          Fo[c * 4] = ud.aForm[i * 4]; Fo[c * 4 + 1] = ud.aForm[i * 4 + 1]; Fo[c * 4 + 2] = ud.aForm[i * 4 + 2]; Fo[c * 4 + 3] = ud.aForm[i * 4 + 3];
          Fa[c * 3] = ud.aFarbe[i * 3]; Fa[c * 3 + 1] = ud.aFarbe[i * 3 + 1]; Fa[c * 3 + 2] = ud.aFarbe[i * 3 + 2];
          c++;
        }
        n[ud.art] = c;
      }
    }
    for (const art of ARTEN) {
      const N = S.arten[art], c = n[art];
      N.geo.instanceCount = c; N.mesh.visible = c > 0;
      for (const [a, w] of [[N.aPos, 4], [N.aForm, 4], [N.aFarbe, 3]]) { a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, c) * w); a.needsUpdate = true; }
    }
    // Für die Zeichenreihenfolge „von vorn nach hinten“ liegt die Gruppe bei der Kamera, nicht am Weltursprung
    for (const art of ARTEN) (S.arten[art].geo.boundingSphere ||= new THREE.Sphere()).center.copy(kam);
    S.pos = kam.clone(); S.alt = false; S.vor = eng ? eng.vor.clone() : null; S.hoch = eng ? eng.hoch.clone() : null; S.tx = eng?.tx;
  }

  blickfeld(kamera) {
    const B = this.sicht ||= { vor: new THREE.Vector3(), rechts: new THREE.Vector3(), hoch: new THREE.Vector3(), tx: 0, ty: 0 }, RAND = 15 * Math.PI / 180;
    kamera.updateMatrixWorld();
    kamera.matrixWorld.extractBasis(B.rechts, B.hoch, B.vor); B.vor.negate();
    const hy = kamera.fov * Math.PI / 360, hx = Math.atan(Math.tan(hy) * kamera.aspect);
    B.tx = Math.tan(Math.min(1.5, hx + RAND)); B.ty = Math.tan(Math.min(1.5, hy + RAND));
    return B;
  }

  allesAlt() { this.sammel.nah.alt = this.sammel.mittel.alt = true; }

  entsorgen(k) {
    for (const b of k.bloecke || []) for (const m of b.meshes) { this.fern.remove(m); m.geometry.dispose(); }
    this.kacheln.delete(k.key); this.umfeld?.vergissBaeume(k.key);
    this.allesAlt();
  }

  // kürzester Abstand Kamera → Block (waagrecht und senkrecht)
  blockAbstand(kam, b) {
    const dx = Math.max(b.ecke.x - kam.x, 0, kam.x - (b.ecke.x + b.g)), dz = Math.max(b.ecke.z - kam.z, 0, kam.z - (b.ecke.z + b.g));
    const dy = Math.max(b.hmin - kam.y, 0, kam.y - b.hmax);
    return Math.hypot(dx, dy, dz);
  }

  abstand(kam, x, y) {
    const g = this.H.kachelGroesse(Z), e = this.H.kachelEcke(Z, x, y);
    const dx = Math.max(e.x - kam.x, 0, kam.x - (e.x + g)), dz = Math.max(e.z - kam.z, 0, kam.z - (e.z + g));
    return Math.hypot(dx, dz);
  }

  // voraus: Ort (x, z), dessen Kacheln schon gebaut werden sollen (Startplatz, solange das Menü offen ist)
  // kamera: fürs Blickfeld der Mittelform (ohne: rundum)
  aktualisiere(kam, { voraus = null, kamera = null } = {}) {
    const H = this.H, s = H.stufe(Z);
    if (!s) return;
    const jetzt = performance.now(), dt = Math.min(0.2, (jetzt - this.tAlt) / 1000), I = this.ist;
    this.tAlt = jetzt;
    for (const n of ["radius", "voll", "nah", "mittel"]) { const d = this[n] - I[n]; I[n] = Math.abs(d) < 1 ? this[n] : I[n] + d * Math.min(1, dt * 0.5); }
    const u = this.gemeinsam;
    u.kamPos.value.copy(kam); u.zeit.value = (jetzt - this.t0) / 1000;
    for (const { m, stufe, f } of this.mats) {
      const q = m.uniforms, na = I.nah * f.nah, mi = I.mittel * f.mittel;
      q.voll.value = I.voll * f.voll; q.ende.value = I.radius * f.rand;
      q.von.value = stufe === "nah" ? 0 : stufe === "mittel" ? na : mi;
      q.bis.value = stufe === "nah" ? na : stufe === "mittel" ? mi : 1e9;
    }
    // Sammelgruppen nach etwas Bewegung (oder bei neuen/entsorgten Blöcken) neu
    const sicht = kamera && this.blickfeld(kamera);
    for (const S of [this.sammel.nah, this.sammel.mittel])
      if (S.alt || !S.pos || S.pos.distanceTo(kam) > GRUPPEN[S.stufe].weg ||
        (S.vor && (!sicht || S.vor.dot(sicht.vor) < 0.990 || S.hoch.dot(sicht.hoch) < 0.990 || sicht.tx > S.tx * 1.02))) this.sammle(S, kam, sicht);
    const R = I.radius, RB = R + 150;   // etwas weiter bauen, als gezeichnet wird: am Rand ist die Kachel dann schon da
    const wunsch = [], gesehen = new Set();
    let baeume = 0, dreiecke = 0;
    const umkreis = (ort, tu) => {
      const a = H.weltZuKachel(ort.x - RB, ort.z - RB, Z), b = H.weltZuKachel(ort.x + RB, ort.z + RB, Z);
      for (let y = Math.max(s.y[0], Math.floor(a.fy)); y <= Math.min(s.y[1], Math.floor(b.fy)); y++)
        for (let x = Math.max(s.x[0], Math.floor(a.fx)); x <= Math.min(s.x[1], Math.floor(b.fx)); x++) {
          if (!H.gibt(Z, x, y)) continue;
          const d = this.abstand(ort, x, y);
          if (d > RB) continue;
          const key = x * 100000 + y, k = this.kacheln.get(key);
          if (!k) { if (!wunsch.some((w) => w.key === key)) wunsch.push({ key, x, y, d }); } else tu(k, key);
        }
    };
    umkreis(kam, (k, key) => {
      gesehen.add(key);
      for (const bl of k.bloecke || []) {
        const db = this.blockAbstand(kam, bl);
        // so viele Bäume (nach Rang), wie am nächsten Punkt des Blocks in Reichweite sind
        for (const m of bl.meshes) {
          const f = faktor(m.userData.art), geo = m.geometry;
          geo.instanceCount = db >= R * f.rand ? 0 : Math.ceil(m.userData.anz * Math.min(1, (I.voll * f.voll / Math.max(db, 1)) ** 2));
          m.visible = geo.instanceCount > 0;
          const s = m.userData.art !== "laub" && this.mat.weit[m.userData.art === "nadel" ? "baum" : m.userData.art]; if (s) m.material = db > s.uniforms.von.value * 1.15 ? s.userData.dicht : s;
          if (m.visible) { baeume += geo.instanceCount; dreiecke += geo.instanceCount * geo.dreiecke; }
        }
      }
    });
    if (voraus) umkreis(voraus, () => {});
    for (const k of this.kacheln.values()) {
      if (gesehen.has(k.key)) continue;
      for (const bl of k.bloecke || []) for (const m of bl.meshes) m.visible = false;
      if (k.bloecke && this.abstand(kam, k.x, k.y) > R + 800 && !(voraus && this.abstand(voraus, k.x, k.y) < R + 800)) this.entsorgen(k);
    }
    for (const S of [this.sammel.nah, this.sammel.mittel]) for (const art of ARTEN) { const N = S.arten[art]; if (N.mesh.visible) dreiecke += N.geo.instanceCount * N.dreiecke; }
    this.zaehler.baeume = baeume; this.zaehler.dreiecke = dreiecke;   // Obergrenze (verarbeitete Instanzen; nahe Bäume zählen mehrfach)
    if (wunsch.length && this.baut < (wunsch.length > 4 ? 2 : 1)) {
      wunsch.sort((p, q) => p.d - q.d);
      const w = wunsch[0], k = { key: w.key, x: w.x, y: w.y, bloecke: null };
      this.kacheln.set(w.key, k);
      this.baut++;
      this.baue(k).then((daten) => { if (this.kacheln.get(k.key) !== k) return; if (daten.ecke) return this.setze(k, daten); k.bloecke = []; })
        .catch((e) => { console.warn("Wald", k.x, k.y, e); setTimeout(() => { if (this.kacheln.get(k.key) === k) this.kacheln.delete(k.key); }, PAUSE_NACH_FEHLER); })
        .finally(() => { this.baut--; });
    }
  }
}
