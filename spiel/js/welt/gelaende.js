// gelaende.js – Geländekacheln zeichnen: Viererbaum über den Stufen (z11 … z15), je Kachel 64×64 Felder mit Luftbild.
// Nähe → feinere Stufe (Teilen, wenn der Abstand unter faktor × Kachelgröße liegt). Ränder zwischen Stufen verdecken Schürzen.
// Eine Kachel wird erst gezeigt, wenn Höhen UND Luftbild da sind; bis dahin bleibt die gröbere stehen.
import * as THREE from "../../vendor/three.module.js";
import { tiefeVertKopf, tiefeVert, tiefeFragKopf, tiefeFrag } from "./tiefe.js";
import { wolkenSchattenGLSL, dunstTonGLSL } from "./himmel.js";
import { fernregenVertGLSL, fernregenFragGLSL } from "./fernregen.js";
import { rauschGLSL } from "./rauschen.js";
import { bergLichtGLSL } from "./bergschatten.js";
import { schlagGLSL, schalteSchlag } from "./schlagschatten.js";
import { schirmSchattenGLSL } from "./schirmschatten.js";
import { jahresfarbeGLSL } from "./jahresfarbe.js";
import { Hoehen, NK } from "../kern/gelaende-daten.js";
import { abruf, PAUSE_NACH_FEHLER } from "./abruf.js";

const N = NK - 1;

// Gitter je Auflösung (64 oder 32 Felder je Seite): Dreiecke mit derselben Diagonale wie Hoehen.hoehe (Nordwest → Südost),
// dazu Schürzen (4 Ränder, unter die Randpunkte gehängt, beidseitig). Ferne Stufen nehmen das halbe Gitter.
// Im selben Zahlenfeld folgen dieselben Dreiecke mit halber und viertel Dichte: Ein ebener Talboden braucht keine 8192 Dreiecke. Welche
// Dichte gezeichnet wird, entscheidet je Bild der Höhenfehler gegen den Abstand (aktualisiere), umgeschaltet nur über den Zeichenbereich.
// Die Zahlenfelder werden geteilt, die BufferAttribute-Objekte NICHT – three.js löscht beim dispose() einer Geometrie die
// GL-Puffer ihrer Attribute; geteilte Attribute rissen sonst Löcher in andere Kacheln.
const RASTER = {};
function raster(M) {
  if (RASTER[M]) return RASTER[M];
  const MK = M + 1, idx = [], dichte = [];
  const base = MK * MK;
  const rand = (k) => { const r = Math.floor(k / MK), i = k % MK; return r === 0 ? i : r === 1 ? M * MK + i : r === 2 ? i * MK : i * MK + M; };   // N, S, W, O
  for (const q of [1, 2, 4]) {
    const start = idx.length;
    for (let j = 0; j < M; j += q) for (let i = 0; i < M; i += q) {
      const a = j * MK + i, b = a + q, c = a + q * MK, d = c + q;
      idx.push(a, c, d, a, d, b);
    }
    for (let r = 0; r < 4; r++) for (let i = 0; i < M; i += q) {
      const k = r * MK + i, t0 = rand(k), t1 = rand(k + q), s0 = base + k, s1 = base + k + q;
      idx.push(t0, s0, s1, t0, s1, t1, t0, s1, s0, t0, t1, s1);
    }
    dichte.push({ start, anzahl: idx.length - start });
  }
  const verts = MK * MK + 4 * MK, uv = new Float32Array(verts * 2);
  for (let j = 0; j < MK; j++) for (let i = 0; i < MK; i++) { uv[(j * MK + i) * 2] = i / M; uv[(j * MK + i) * 2 + 1] = j / M; }
  for (let k = 0; k < 4 * MK; k++) { const t = rand(k); uv[(base + k) * 2] = uv[t * 2]; uv[(base + k) * 2 + 1] = uv[t * 2 + 1]; }
  const schuerze = new Float32Array(verts); schuerze.fill(1, base);    // 1 = Schürze (im Spiegelbild unsichtbar)
  return (RASTER[M] = { M, MK, idx: new Uint16Array(idx), uv, schuerze, rand, verts, dichte });
}
// Höhenunterschied (m) zwischen vollem Gitter und einem mit q-fachem Abstand (gleiche Diagonale), den nur 2 % der Punkte überschreiten.
// Der größte Einzelwert taugt nicht als Maß: Ein Felszacken hielte die ganze Kachel fein.
const FACH = new Uint16Array(400);       // Zählfächer zu 0,1 m
function gitterFehler(pos, MK, q) {
  const M = MK - 1, y = (i, j) => pos[(j * MK + i) * 3 + 1]; let n = 0; FACH.fill(0);
  for (let j = 0; j < M; j += q) for (let i = 0; i < M; i += q) {
    const a = y(i, j), b = y(i + q, j), c = y(i, j + q), d = y(i + q, j + q);
    for (let v = 0; v < q; v++) for (let u = 0; u < q; u++) { if (!u && !v) continue; const s = u / q, t = v / q, h = s > t ? a + (b - a) * s + (d - b) * t : a + (c - a) * t + (d - c) * s; FACH[Math.min(399, Math.abs(h - y(i + u, j + v)) * 10 | 0)]++; n++; }
  }
  let rest = 0.02 * n, k = 399; while (k > 0 && (rest -= FACH[k]) > 0) k--;
  return (k + 1) / 10;
}
let FEHLER_WINKEL = 0.0018;        // erlaubter Höhenfehler je Meter Abstand: gut ein Bildpunkt; höchstens 0,2 % des Bilds ändern sich merklich (gemessen)
function gemeinsameAttribute() { raster(64); raster(32); }

const VERT = /* glsl */`
#include <common>
${tiefeVertKopf}
varying vec2 vUv;
varying vec3 vN;
varying vec3 vSicht;
varying float vHoehe;
varying vec2 vWelt;
attribute float schuerze;
varying float vSchuerze;
varying vec4 vRegen;
${fernregenVertGLSL}
void main() {
  vUv = uv; vSchuerze = schuerze;
  vN = normal;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vSicht = mv.xyz;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vHoehe = w.y; vWelt = w.xz; vRegen = regenBis(w.xyz);
  gl_Position = projectionMatrix * mv;
${tiefeVert}
}`;
const FRAG = /* glsl */`
#include <common>
${tiefeFragKopf}
uniform sampler2D karte;
uniform vec3 sonneRichtung;
uniform vec3 sonneFarbe;
uniform vec3 himmelFarbe;
uniform vec3 dunstFarbe;
uniform float dunstWeite;
uniform float dunstSkala;
uniform float dunstBoden;
uniform float kameraHoehe;
uniform float hell;
uniform vec3 zenitFarbe;
// Wasser: Maske je Kachel (R Anteil, G Uferabstand, B fließend), Pegel der Kachel, Spiegelbild der nächsten Wasserfläche
uniform sampler2D wasser;
uniform float wasserAn;
uniform sampler2D spiegelBild;
uniform mat4 spiegelMatrix;
uniform float spiegelAn;
uniform float spiegelHoehe;
uniform vec2 wellen1, wellen2;   // aufsummierter Weg der beiden Wellenlagen
uniform vec2 wind;
uniform float spiegelEbene;
uniform float schuerzeTiefe;
uniform float feldGroesse;
uniform sampler2D boden;
#ifdef KARTENRAND
uniform sampler2D randBild;      // je Kachel der gröbsten Stufe ein Bildpunkt: gibt es dort Gelände?
uniform vec4 randLage;
#endif
uniform vec2 schneeGrenze;
uniform float eis;
${wolkenSchattenGLSL()}
${bergLichtGLSL}
${schlagGLSL}
${schirmSchattenGLSL}
${dunstTonGLSL}
${fernregenFragGLSL}
varying vec4 vRegen;       // Regen davor, Sonne dort (fernregen.js)
${jahresfarbeGLSL}
varying float vSchuerze;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vSicht;
varying float vHoehe;
varying vec2 vWelt;
${rauschGLSL}
// Kronendach im Luftbild (linear): dunkles Grün oder fast schwarz
float kronendach(vec3 c, float Y) { return max(smoothstep(0.0, 0.03, c.g - 0.95 * max(c.r, c.b)) * (1.0 - smoothstep(0.07, 0.16, max(c.r, max(c.g, c.b)))), 1.0 - smoothstep(0.036, 0.062, Y)); }
void main() {
${tiefeFrag}
#ifdef SPIEGELBILD
  // Im Spiegelbild (Kamera unter der Wasserfläche) sähe man die Schürzen am Ufer von unten als Vorhänge; nur die oberen 4 m
  // bleiben (sie schließen die Fugen zwischen den Stufen, sonst blitzt dort der Himmel durch). Alles unter dem Wasserspiegel
  // fällt weg (die schräge Nah-Ebene wirkt bei TIEFE_ECKE nicht). Eigene Fassung, weil schon ein mögliches discard die Grafikkarte
  // zwingt, erst zu rechnen und dann die Tiefe zu prüfen: Im Hauptbild kostete das am Laptop 6–9 ms.
  if (vSchuerze * schuerzeTiefe > 4.0 || vHoehe < spiegelEbene) discard;
#endif
  // Steile Wände: Das Luftbild fällt senkrecht von oben darauf, ein Bildpunkt wird zu einem meterlangen senkrechten Strich. Dort wird die
  // Stelle im Bild quer zur Wand verschoben, je nach Höhe anders weit: Die Farben bleiben, aus Strichen werden Flecken. Struktur (Bankung,
  // Risse, Körnung) kommt weiter unten von der Seite dazu
  vec3 n = normalize(vN), P = vec3(vWelt.x, vHoehe, vWelt.y);
  float dd = length(vSicht), wand = smoothstep(0.27, 0.5, 1.0 - n.y) * (1.0 - smoothstep(2600.0, 4500.0, dd)), w1 = 0.0;
  vec2 bildUv = vUv;
  if (wand > 0.0) {
    w1 = rausch3(P * vec3(0.03, 0.042, 0.03)) - 0.5;
    bildUv = clamp(vUv + vec2(-n.z, n.x) * (34.0 * w1 + 13.0 * (rausch3(P * 0.12 + 7.0) - 0.5)) * sqrt(wand) / feldGroesse, 0.002, 0.998);
  }
  vec3 alb = texture2D(karte, bildUv, 1.2 * wand).rgb;
  alb = ohneGlanz(alb, vHoehe);
  alb = max(mix(vec3(dot(alb, vec3(0.2126, 0.7152, 0.0722))), alb, 1.14), 0.0);           // Luftbilder sind blasser als die Landschaft (Dunst unter dem Flugzeug) [A]
  vec3 roh = alb;                                                       // vor der Jahreszeit: sagt, wo Kronendach ist
  if (jahr.x < 8000.0) alb = jahresFarbe(alb, vHoehe, 0.6 * rausch(vWelt / 260.0) + 0.4 * rausch(vWelt / 34.0 + 9.0));
  // Fels von der Seite: waagrechte Bankung, senkrechte Risse und Kamine, Körnung aus der Felstextur in zwei Maßstäben (längs x und z gemischt)
  float relief = 0.0;
  if (wand > 0.0) {
    vec2 an = n.xz * n.xz; an /= an.x + an.y;
    float nahW = 1.0 - smoothstep(250.0, 900.0, dd), warm = 1.0 - smoothstep(900.0, 2200.0, dd);
    vec2 qx = vec2(vWelt.x, vHoehe), qz = vec2(vWelt.y + 37.0, vHoehe);
    float weit = mix(texture2D(boden, qx / vec2(210.0, 150.0)).g, texture2D(boden, qz / vec2(210.0, 150.0)).g, an.x) * 2.0;
    float grob = mix(texture2D(boden, qx.yx / 47.0).g, texture2D(boden, qz.yx / 47.0).g, an.x) * 2.0;
    float fein = nahW > 0.0 ? mix(1.0, mix(texture2D(boden, qx / 9.0).g, texture2D(boden, qz / 9.0).g, an.x) * 2.0, nahW) : 1.0;
    // Bankung: flach liegende, verschieden dicke Lagen, die seitlich auslaufen; nah kommt eine feinere dazu. Kein regelmäßiges Muster, das sieht
    // nach Tortenschichten aus
    float bank = rausch3(P * vec3(0.011, 0.1, 0.011) + 0.8 * w1); if (warm > 0.0) bank = mix(bank, 0.6 * bank + 0.4 * rausch3(P * vec3(0.055, 0.29, 0.055) + 9.0), warm);
    bank = smoothstep(0.3, 0.68, bank);
    float saeule = 0.65 * rausch3(P * vec3(0.028, 0.005, 0.028) + 1.2 * w1) + 0.35 * rausch3(P * vec3(0.085, 0.014, 0.085) + 4.0);      // Pfeiler und Rinnen
    float L = dot(alb, vec3(0.2126, 0.7152, 0.0722)), dunkel = 1.0 - smoothstep(0.02, 0.11, L),
      gruenW = max(smoothstep(0.05, 0.2, (alb.g - max(alb.r, alb.b)) / max(alb.g, 0.004)), 0.85 * dunkel * (1.0 - smoothstep(1200.0, 1500.0, vHoehe)) * smoothstep(0.5, 0.62, n.y)), felsW = wand * (1.0 - 0.6 * gruenW);
    // Schatten der Luftaufnahme: Nordwände sind im Bild fast schwarz, und das Spiel schattiert noch einmal. Dunkles hier auf Fels- bzw. (grün oder unter ≈ 1300 m und flacher als ≈ 55°) Waldhelligkeit heben [A]
    alb = mix(alb, mix(vec3(0.150, 0.147, 0.138), vec3(0.030, 0.046, 0.020), gruenW) * (0.4 + 8.0 * L), 0.75 * wand * dunkel);
    alb *= mix(vec3(1.0), (0.88 + 0.22 * bank) * (0.3 + 1.4 * saeule) * vec3(1.03, 1.0, 0.95 + 0.1 * bank) * mix(1.0, weit, 0.9) * grob * fein, felsW);
    relief = felsW * (1.0 * bank + 11.0 * saeule + 2.0 * weit + 1.1 * grob + 0.35 * fein);
  }
  // Feinstruktur nur in der Nähe; jede Oktave blendet aus, bevor sie kleiner als ein Bildpunkt wird (kein Flimmern)
  if (dd < 700.0 && wand < 1.0) {
    vec2 p = vWelt;   // Weltmeter (Gebiet ± 20 km: Genauigkeit reicht)
    float r = (rausch(p * 0.23) - 0.5) * (1.0 - smoothstep(300.0, 700.0, dd))
            + (rausch(p * 0.9 + 17.0) - 0.5) * 0.6 * (1.0 - smoothstep(120.0, 300.0, dd));
    r *= 1.0 - wand;
    // steile Hänge (Fels, Schrofen) körniger als Wiesen
    float steil = 1.0 - n.y;
    alb *= 1.0 + r * (0.26 + 0.5 * steil);
    // ganz nah: Körnung aus Foto-Texturen (Gras bzw. Fels, nur Helligkeit), zwei Maßstäbe gegeneinander gedreht
    float nahF = (1.0 - smoothstep(70.0, 280.0, dd)) * (1.0 - wand);
    if (nahF > 0.0) {
      float hi = max(alb.r, max(alb.g, alb.b)), sat = (hi - min(alb.r, min(alb.g, alb.b))) / max(hi, 1e-3);
      float fels = clamp(smoothstep(0.32, 0.14, sat) * smoothstep(0.1, 0.22, hi) + smoothstep(0.3, 0.6, steil), 0.0, 1.0);
      vec2 t1 = texture2D(boden, p / 7.0).rg, t2 = texture2D(boden, mat2(0.8, -0.6, 0.6, 0.8) * p / 23.0 + 0.37).rg;
      float det = mix(mix(t1.r, t2.r, 0.45), mix(t1.g, t2.g, 0.45), fels) * 2.0;
      alb *= mix(1.0, det, nahF * mix(0.7, 0.95, fels));
    }
  }
  // Schnee nach Jahreszeit (mittlere Bedeckung wie schneeAnteil in kern/jahreszeit.js): Nordhänge tiefer als Südhänge, steiler Fels hält
  // keinen Schnee. Aus der Bedeckung werden Flecken: Am Rand der Schneedecke apert es in Mulden und Rücken aus, im Fels liegt Schnee auf
  // Bändern und in Rinnen – ein halb durchsichtiger Schleier kommt in der Natur nicht vor. Fern bleibt der weiche Mittelwert (sonst Flimmern).
  // Im Wald (dunkles Grün im Luftbild = Kronendach) liegt der Schnee nur zwischen den Kronen.
  float sch = 0.0, reliefS = 0.0, eisD = 0.0;
  // Zugefrorene Seen (nicht Flüsse) tragen eine Schneedecke
  if (vHoehe > min(schneeGrenze.x - 450.0, eis - 40.0)) {
    float offen = 0.0;                                                  // auf offenem Wasser bleibt nichts liegen
    if (wasserAn > 0.5) { vec3 wq = texture2D(wasser, vUv).rgb; float see = smoothstep(0.3, 0.7, wq.r); eisD = see * (1.0 - smoothstep(0.15, 0.5, wq.b)) * smoothstep(eis - 40.0, eis + 40.0, vHoehe); offen = see - eisD; }
    float hor = length(n.xz);
    float sued = hor > 1e-3 ? n.z / hor * smoothstep(0.02, 0.15, hor) : 0.0;
    float hs = mix(schneeGrenze.x, schneeGrenze.y, 0.5 + 0.5 * sued)
             + (rausch(vWelt / 300.0) - 0.5) * 240.0 + (rausch(vWelt / 70.0 + 5.0) - 0.5) * 100.0;
    vec2 halt = mix(vec2(0.5, 0.77), vec2(0.42, 0.66), min(1.0, 2.0 * jahr.w));     // im Hochwinter hält Schnee auch noch auf 50° (halt in kern/jahreszeit.js)
    float decke = smoothstep(hs - 150.0, hs + 150.0, vHoehe) * smoothstep(halt.x, halt.y, n.y);
    float nahS = 1.0 - smoothstep(900.0, 5000.0, dd);
    if (decke > 0.0 && decke < 1.0 && nahS > 0.0) {
      float fl = 0.5 * rausch3(P * vec3(0.045, 0.11, 0.045)) + 0.3 * rausch3(P * vec3(0.13, 0.3, 0.13) + 3.0);
      fl += 0.2 * mix(0.5, rausch3(P * vec3(0.5, 1.1, 0.5) + 8.0), 1.0 - smoothstep(250.0, 900.0, dd));
      float weich = 0.05 + 0.25 * smoothstep(200.0, 4000.0, dd);
      decke = mix(decke, smoothstep(0.5 - weich, 0.5 + weich, decke + (fl - 0.5) * 1.5 * (1.0 - abs(2.0 * decke - 1.0) * 0.4)), nahS);
    }
    // Von weitem ist Nadelwald im Luftbild oft nicht mehr grün, nur noch dunkel (Schatten zwischen den Kronen); über gut 1900 m sind es Almwiesen und Felsschatten
    float Yr = dot(roh, vec3(0.2126, 0.7152, 0.0722)), krone = kronendach(roh, Yr), nahK = jahr.w > 0.0 ? 0.8 * (1.0 - smoothstep(500.0, 1600.0, dd)) : 0.0;
    // Nah stehen echte Bäume: Die einzelnen Kronenflecken des Luftbilds lägen als Tarnmuster dazwischen am Boden, dort zählt der Mittelwert im Umkreis von gut 10 m
    if (nahK > 0.0) { vec3 um = textureLod(karte, bildUv, 3.2).rgb; float Yu = dot(um, vec3(0.2126, 0.7152, 0.0722)); krone = mix(krone, kronendach(um, Yu), nahK); Yr = mix(Yr, Yu, nahK); }
    krone *= 1.0 - smoothstep(1850.0, 2100.0, vHoehe);
    // Kahler Laubwald lässt mehr vom weißen Boden sehen, verschneite Kronen sind selbst heller
    if (jahr.x < 8000.0) krone *= 1.0 - 0.4 * (1.0 - jahr.z) * smoothstep(0.036, 0.06, Yr) * ohneGruen(vHoehe, jahr.y) * (1.0 - smoothstep(1200.0, 1500.0, vHoehe));      // weiter oben stehen fast nur Nadelbäume
    sch = max(decke * (1.0 - offen) * (1.0 - (0.86 - 0.2 * jahr.w) * krone), 0.94 * eisD);
    if (sch > 0.0 || dd < 3500.0) {      // nah auch neben dem Schnee rechnen: Sonst springt das Relief am Rand jedes Flecks und gibt eine dunkle Umrisslinie
      // Windgangeln und Verwehungen: flache Wellen quer zum Westwind, 30 m, 9 m und 2,5 m lang. Im Streiflicht geben sie dem Hang Zeichnung;
      // ohne sie ist eine besonnte Schneefläche einheitlich weiß und der Abstand nicht zu schätzen (Alex, 28.12.2026)
      vec2 q = mat2(0.88, -0.47, 0.47, 0.88) * vWelt; q += 5.0 * (rausch(vWelt / 41.0) - 0.5);
      float g1 = rausch(q / vec2(30.0, 85.0) + 2.0), g2 = rausch(q / vec2(9.0, 24.0) + 6.0), g3 = rausch(q / vec2(2.5, 7.0) + 11.0),
            f1 = 1.0 - smoothstep(1200.0, 3500.0, dd), f2 = 1.0 - smoothstep(350.0, 1100.0, dd), f3 = 1.0 - smoothstep(80.0, 300.0, dd);
      reliefS = 4.2 * g1 * f1 + 1.7 * g2 * f2 + 0.42 * g3 * f3;
      // Altschnee: nicht ganz weiß (linear ≈ 0,72); verblasene Rücken matter, Triebschnee heller, nah körnig
      float koern = 1.0 + (g1 - 0.5) * 0.2 * f1 + (g2 - 0.5) * 0.18 * f2 + (g3 - 0.5) * 0.14 * f3 + (rausch(vWelt * 0.7) - 0.5) * 0.08 * (1.0 - smoothstep(150.0, 400.0, dd));
      // Unter den Kronen liegt der Schnee im Halbschatten, mit Nadeln und Ästen darin: Verschneiter Nadelwald wirft im Ganzen nur rund 13–20 % zurück (Betts & Ball 1997)
      alb = mix(alb, vec3(0.70, 0.72, 0.75) * koern * (1.0 - 0.45 * krone * min(1.0, 2.0 * jahr.w)), sch);
    }
  }
  // Das Luftbild trägt schon Licht und Schatten der Aufnahme; daher nur maßvoll beleuchten (sonst doppelt schattiert)
  // Relief der Felswand als Neigung der Normalen (aus den Ableitungen im Bild), damit Vorsprünge und Fugen im Streiflicht stehen
  vec3 nl = n;
  { vec3 px = dFdx(P), py = dFdy(P), r1 = cross(py, n), r2 = cross(n, px); float det = dot(px, r1), hx = mix(dFdx(relief), dFdx(reliefS), sch), hy = mix(dFdy(relief), dFdy(reliefS), sch);
    if (wand > 0.0 || sch > 0.0) { vec3 g = sign(det) * (hx * r1 + hy * r2); float s = length(g) / max(abs(det), 1e-6); nl = normalize(abs(det) * n - g * min(1.0, 1.1 / max(s, 1e-3))); } }
  float l = max(dot(nl, sonneRichtung), 0.0);
  vec3 ort = P;
  vec2 berg = bergLicht(ort);                                        // Bergschatten, Himmelsanteil
  float wolke = (1.0 - 0.88 * wolkenDeckung(ort)) * (0.05 + 0.95 * berg.x) * vRegen.a, hi = mix(0.5, 1.06, berg.y);
  if (berg.x > 0.0) wolke *= schirmSonne(ort) * (0.1 + 0.9 * schlagSonne(ort + n * 0.15, 0.25));
  vec3 licht = himmelFarbe * (0.45 + 0.25 * nl.y) * hi + sonneFarbe * (0.25 + 0.75 * l) * wolke;
  // Schnee trägt keine Schatten aus dem Luftbild → voll beleuchten: Sonnenhang hell, Schattenhang nur Himmelslicht (bläulich). Das Auge regelt bei
  // Schnee herunter: Sonnenanteil 0,74 statt 1,1, sonst läuft alles in reines Weiß und die Verwehungen verschwinden
  licht = mix(licht, himmelFarbe * (0.3 + 0.35 * nl.y) * hi + sonneFarbe * (0.74 * l) * wolke, sch);
  vec3 c = alb * licht * hell;
  if (wasserAn > 0.5) {
    vec3 wm = texture2D(wasser, vUv).rgb;
    float anteil = smoothstep(0.3, 0.7, wm.r) * (1.0 - eisD);
    if (anteil > 0.0) {
      // Wellen: Neigung aus zwei wandernden Rauschlagen (mit dem Wind), Stärke nach Wind (See) bzw. fest (Fluss);
      // fern ruhiger, sonst flimmert es. Bei Windstille fast ein Spiegel.
      // Schürzen in den Fugen zwischen den Stufen zeigen das Wasser darüber (sonst helle Striche): Höhe = Wasserspiegel
      float hw = vSchuerze > 0.001 && spiegelAn > 0.5 ? spiegelHoehe : vHoehe;
      vec3 V = normalize(cameraPosition - vec3(vWelt.x, hw, vWelt.y));
      float dw = length(vSicht), ws = length(wind);
      float stark = mix(0.015 + 0.09 * smoothstep(0.5, 7.0, ws * 0.5), 0.13, wm.b) * (1.0 - 0.75 * smoothstep(150.0, 1500.0, dw));
      vec2 p1 = vWelt * 0.35 - wellen1, p2 = vWelt * 0.9 - wellen2;
      float e = 0.35;
      float h1 = rausch(p1), h2 = rausch(p2);
      vec2 grad = vec2(rausch(p1 + vec2(e, 0.0)) - h1, rausch(p1 + vec2(0.0, e)) - h1) / e * 0.35
                + vec2(rausch(p2 + vec2(e, 0.0)) - h2, rausch(p2 + vec2(0.0, e)) - h2) / e * 0.9 * 0.5;
      if (dw < 260.0) {                                               // ganz nah eine dritte, feine Lage (Kräuseln)
        vec2 p3 = vWelt * 2.6 - wellen2 * 2.3; float h3 = rausch(p3);
        grad += vec2(rausch(p3 + vec2(e, 0.0)) - h3, rausch(p3 + vec2(0.0, e)) - h3) / e * 0.5 * (1.0 - smoothstep(90.0, 260.0, dw));
      }
      vec3 nw = normalize(vec3(-grad.x * stark, 1.0, -grad.y * stark));
      // Fresnel (Wasser, n = 1,33: senkrecht 2 %)
      float fres = 0.02 + 0.98 * pow(1.0 - max(dot(V, nw), 0.0), 5.0);
      vec3 R = reflect(-V, nw);
      vec3 spieg = mix(dunstFarbe, zenitFarbe, pow(max(R.y, 0.0), 0.45));
      if (spiegelAn > 0.5) {
        float passt = 1.0 - smoothstep(2.5, 5.0, abs(hw - spiegelHoehe));
        if (passt > 0.0) {
          vec4 sk = spiegelMatrix * vec4(vWelt.x, spiegelHoehe, vWelt.y, 1.0);
          vec2 suv = sk.xy / sk.w + nw.xz * 0.35 * min(1.0, 60.0 / max(dw, 1.0));
          vec4 sp = texture2D(spiegelBild, clamp(suv, 0.002, 0.998));
          spieg = mix(spieg, sp.rgb, passt * min(sp.a, 1.0));
        }
      }
      // Wasserkörper: das Luftbild zeigt den See von oben (am Ufer der Grund). Klares Bergwasser schluckt zuerst Rot: am Ufer scheint der Grund
      // türkis durch, zur Tiefe hin zeigt sich die Eigenfarbe des Sees (werkzeug/seefarbe.py: je See ein Ton, vom Reschensee-Türkis bis zum
      // schwarzen Königssee; abgezogen ist, was der Himmel schon im Luftbild spiegelte). Flüsse: dunkel blaugrün mit etwas Luftbild (Kiesbett, Milchigkeit).
      float offen = wm.g, trueb = wm.b;
      vec3 flach = mix(alb * vec3(0.62, 0.95, 0.92), vec3(0.045, 0.16, 0.15), 0.35 * (1.0 - trueb)), tief = vec3(0.010, 0.050, 0.066);
      vec3 eigen = max(alb * vec3(0.7, 0.8, 0.8) - 0.012, vec3(0.002, 0.010, 0.014));
      vec3 koerper = mix(flach, mix(eigen, mix(alb * vec3(0.3, 0.5, 0.5), tief, 0.65), trueb), 1.0 - exp(-3.2 * offen)) * (himmelFarbe * 0.6 + sonneFarbe * 0.5 * max(sonneRichtung.y, 0.0) * wolke);
      vec3 cw = mix(koerper, spieg, fres);
      // Sonnenglanz auf den Wellen
      vec3 hv = normalize(sonneRichtung + V);
      float nh = max(dot(nw, hv), 0.0);
      cw += sonneFarbe * (pow(nh, 900.0) * 6.0 + pow(nh, 120.0) * 0.25) * step(0.0, sonneRichtung.y) * wolke;
      c = mix(c, cw * hell, anteil);
    }
  }
  // Luftperspektive: Dunstdichte nimmt mit der Höhe exponentiell ab; über den Sehstrahl integriert
  float d = length(vSicht);
  float dh = vHoehe - kameraHoehe;
  float a = exp(-(kameraHoehe - dunstBoden) / dunstSkala);
  float x = dh / dunstSkala;
  float k = abs(x) > 1e-3 ? (1.0 - exp(-x)) / x : 1.0;
  float tau = d / dunstWeite * a * k;
  vec3 blick = (ort - cameraPosition) / max(d, 0.01);
  c = mix(c, dunstTon(blick), 1.0 - exp(-tau));
#ifdef KARTENRAND
  // Kartenrand: Auf den letzten Kilometern läuft das Gelände in die Farbe aus, die der Himmel dahinter hat (dieselbe Formel wie in himmel.js)
  float leer = 1.0 - smoothstep(0.53, 0.97, texture2D(randBild, (ort.xz - randLage.xy) * randLage.zw).r);
  vec3 dahinter = blick.y < 0.0 ? dunstFarbe * (1.0 - 0.25 * min(1.0, -blick.y * 4.0)) : mix(dunstFarbe, zenitFarbe, pow(blick.y, 0.45));
  c = mix(c, dahinter + dunstTon(blick) - dunstFarbe, leer);
#endif
  c = hinterRegen(c, vRegen);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Viertel (i, j) eines Höhengitters auf die volle Größe gedehnt (zwischen den Werten gemittelt)
function viertelHoehen(h, i, j) {
  const a = new Uint16Array(NK * NK), i0 = i * N / 2, j0 = j * N / 2;
  for (let q = 0; q < NK; q++) for (let p = 0; p < NK; p++) { const x = i0 + (p >> 1), y = j0 + (q >> 1), x1 = x + (p & 1), y1 = y + (q & 1); a[q * NK + p] = (h[y * NK + x] + h[y * NK + x1] + h[y1 * NK + x] + h[y1 * NK + x1]) / 4 + 0.5; }
  return a;
}

export class Gelaende {
  static set fehlerWinkel(w) { FEHLER_WINKEL = w; }       // zum Messen
  // wurzelWeite: Wurzelkacheln (gröbste Stufe) nur in diesem Umkreis laden und zeichnen, ab wurzelWeite + 15 km wieder freigeben –
  // so bleibt der Speicher auch in einer großen Region begrenzt (Fernsicht: Dunst 42 km am Boden, in der Höhe dünner)
  constructor(szene, hoehen, renderer, licht, { basis, wasser, faktor = 1.4, gleichzeitig = 6, vorrat = 260, grobBis = 12, wurzelWeite = 100000 } = {}) {
    gemeinsameAttribute();
    // Wasser: welche Kacheln Seen/Flüsse haben (mit Pegel), gemeinsame Uniforms für Spiegelbild, Zeit und Wind
    this.wasserIndex = wasser.index;
    this.wasserBereit = wasser.bereit;
    this.wasserU = { spiegelBild: { value: null }, spiegelMatrix: { value: new THREE.Matrix4() }, spiegelAn: { value: 0 },
      spiegelHoehe: { value: 0 }, spiegelDurchgang: { value: 0 }, spiegelEbene: { value: 0 }, wellen1: { value: new THREE.Vector2() }, wellen2: { value: new THREE.Vector2() }, wind: { value: new THREE.Vector2() } };
    // Bodentextur für die Nähe (Gras/Fels, Poly Haven CC0); bis sie geladen ist, ein neutrales Grau (= keine Körnung)
    const grau = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1); grau.needsUpdate = true;
    this.bodenU = { boden: { value: grau } };
    new THREE.TextureLoader().load("texturen/boden.jpg", (t) => {
      t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = this.aniso;
      t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true;
      this.bodenU.boden.value = t;
    });
    this.bodenU = { ...this.bodenU, ...this.randKarte(hoehen) };
    this._sicht = new THREE.Frustum(); this._pv = new THREE.Matrix4(); this._kugel = new THREE.Sphere();
    this.szene = szene; this.H = hoehen; this.basis = basis; this.faktor = faktor; this.grobBis = grobBis;
    this.gleichzeitig = gleichzeitig; this.vorrat = vorrat; this.wurzelWeite = wurzelWeite;
    this.anisoMax = renderer.capabilities.getMaxAnisotropy(); this.aniso = Math.min(4, this.anisoMax);
    this.licht = licht; this.eis = 9000;   // gemeinsame Uniform-Objekte (Sonne, Dunst); eis: Seen darüber sind zugefroren (m)
    this.kacheln = new Map();      // Schlüssel → Kachel
    this.wunsch = new Map();       // Schlüssel → Vorrang (kleiner = dringender)
    this.laufend = 0; this.naechstesAufraeumen = 0; this.renderer = renderer; this.hoch = [];
    this.gruppe = new THREE.Group(); szene.add(this.gruppe);
    this.sichtbar = new Set();
    this.zaehler = { dreiecke: 0, kacheln: 0 };
  }

  // Wo gibt es Gelände? Ein Bildpunkt je Kachel der gröbsten Stufe, dazwischen weich: 0,5 an der Kante, 1 in der Mitte einer Randkachel (≈ 7 km weiter innen)
  randKarte(H) {
    const z = H.zMin, s = H.stufe(z), b = s.x[1] - s.x[0] + 3, h = s.y[1] - s.y[0] + 3, d = new Uint8Array(b * h), g = H.kachelGroesse(z), e = H.kachelEcke(z, s.x[0] - 1, s.y[0] - 1);
    for (let j = 0; j < h; j++) for (let i = 0; i < b; i++) d[j * b + i] = H.gibt(z, s.x[0] - 1 + i, s.y[0] - 1 + j) ? 255 : 0;
    const t = new THREE.DataTexture(d, b, h, THREE.RedFormat); t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
    return { randBild: { value: t }, randLage: { value: new THREE.Vector4(e.x, e.z, 1 / (g * b), 1 / (g * h)) } };
  }
  /** Der Kartenrand liegt jetzt woanders (Netz weg oder wieder da): Karte des Rands neu, und Kacheln, die nun am Rand liegen oder nicht mehr, neu bauen */
  randNeu() {
    const n = this.randKarte(this.H), U = this.bodenU; U.randBild.value.dispose(); U.randBild.value = n.randBild.value; U.randLage.value = n.randLage.value;
    for (const k of this.kacheln.values()) { if (k.mesh && k.amRand !== this.amKartenrand(k.z, k.x, k.y)) this.entsorgen(k); else if (!k.mesh) k.sperre = 0; }
  }
  /** Liegt die Kachel im äußersten Ring der Karte? Nur dort läuft das Gelände in den Dunst aus */
  amKartenrand(z, x, y) { const k = z - this.H.zMin, a = x >> k, b = y >> k; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (!this.H.gibt(this.H.zMin, a + i, b + j)) return true; return false; }

  kachel(z, x, y) {
    const key = Hoehen.schluessel(z, x, y);
    let k = this.kacheln.get(key);
    if (!k) { k = { key, z, x, y, zustand: "leer", mesh: null, zuletzt: 0, hmin: 400, hmax: 3000 }; this.kacheln.set(key, k); }
    return k;
  }

  // Wurzelstufe im Umkreis um mitte (Weltpunkt; ohne: alle) laden (für den Start): Promise, das erfüllt ist, wenn alles da ist
  async ladeWurzeln(fortschritt, mitte) {
    const s = this.H.stufe(this.H.zMin), liste = [];
    for (let y = s.y[0]; y <= s.y[1]; y++) for (let x = s.x[0]; x <= s.x[1]; x++) {
      if (!this.H.gibt(s.z, x, y)) continue;
      const k = this.kachel(s.z, x, y);
      if (!mitte || this.abstand(k, { x: mitte.x, y: k.hmin, z: mitte.z }) <= this.wurzelWeite) liste.push(k);
    }
    let fertig = 0;
    const arbeit = async (k) => { await this.ladeKachel(k); fertig++; fortschritt?.(fertig / liste.length); };
    // höchstens 8 gleichzeitig
    const reihe = [...liste];
    await Promise.all(Array.from({ length: 8 }, async () => { while (reihe.length) await arbeit(reihe.shift()); }));
  }

  // Wellen laufen mit dem Wind. Der Weg wird je Bild aufsummiert: Wind × Zeit seit dem Start ließe das Muster bei jeder kleinen
  // Winddrehung springen, je länger die Seite offen ist, desto weiter.
  welle(dt, wind) {
    const U = this.wasserU;
    if (wind) U.wind.value.set(wind.x, wind.z);
    const w = U.wind.value, ws = w.length(), zx = ws > 0.1 ? w.x / ws : 1, zy = ws > 0.1 ? w.y / ws : 0, a = (0.4 + 0.08 * ws) * dt;
    U.wellen1.value.x += zx * a; U.wellen1.value.y += zy * a;
    U.wellen2.value.x += (zx * 0.6 + zy * 0.3) * dt; U.wellen2.value.y += (zy * 0.6 - zx * 0.3) * dt;
  }

  // Luftbilder einzeln auf die Grafikkarte: Eine Vierergruppe wird auf einen Schlag sichtbar, ihre bis zu acht Bilder in einem einzigen Bildschritt hochzuladen
  // hielt das Bild 60–80 ms an (Claude 29.12.2026, gemessen). Die Kachel gilt erst danach als bereit.
  reiheEin(t) { return new Promise((fertig) => { const e = { t, fertig }; this.hoch.push(e); setTimeout(() => { const i = this.hoch.indexOf(e); if (i >= 0) { this.hoch.splice(i, 1); this.ladeHoch(e); } }, 1500); }); }      // die Uhr greift nur, wenn gerade niemand das Gelände zeichnet (3D-Karte)
  ladeHoch(e) { try { if (e.t.image?.width) this.renderer.initTexture(e.t); } finally { e.fertig(); } }

  async ladeKachel(k) {
    if (k.zustand !== "leer") return k.versprechen;
    k.zustand = "laedt";
    k.versprechen = (async () => {
      try {
        await this.wasserBereit;
        // Ersatzkachel (Rand der feinen Fläche): Ausschnitt der gröberen Kachel darüber
        const v = k.ersatz ? [k.z - 1, k.x >> 1, k.y >> 1] : [k.z, k.x, k.y], viertel = (b) => (k.ersatz ? [b, (k.x & 1) * b.width / 2, (k.y & 1) * b.height / 2, b.width / 2, b.height / 2] : [b]);
        const zuschnitt = async (b, art) => { if (!b) return null; const ganz = await createImageBitmap(b, art); if (!k.ersatz) return ganz; const teil = await createImageBitmap(...viertel(ganz), art); ganz.close(); return teil; };
        const wk = v.join("/"), mitWasser = wk in this.wasserIndex;
        const nah = k.z >= 14 ? [[-1, 0], [1, 0], [0, -1], [0, 1]] : [];   // Nachbarhöhen für Normalen ohne Lichtkante am Rand
        const [h, bild, wbild, ...nachbarn] = await Promise.all([
          this.H.laden(...v).then((a) => (k.ersatz ? viertelHoehen(a, k.x & 1, k.y & 1) : a)),
          abruf(`${this.basis}bild/${wk}.jpg`, "blob").then((b) => zuschnitt(b, {})),
          mitWasser ? abruf(`${this.basis}wasser/${wk}.png`, "blob").then((b) => zuschnitt(b, { colorSpaceConversion: "none", premultiplyAlpha: "none" })) : null,
          ...nah.map(([i, j]) => (this.H.gibt(k.z, k.x + i, k.y + j) ? this.H.laden(k.z, k.x + i, k.y + j).catch(() => null) : null)),
        ]);
        k.pegel = mitWasser ? this.wasserIndex[wk]?.[0] ?? null : null;
        k.wasserAnteil = mitWasser ? this.wasserIndex[wk]?.[3] ?? 0 : 0;
        this.baueNetz(k, h, bild, wbild, nachbarn);
        await Promise.all([k.tex, k.wtex].filter(Boolean).map((t) => this.reiheEin(t)));
        if (k.mesh) k.zustand = "bereit";
      } catch (e) {
        // gibt es nicht → endgültig; Netz weg → bald noch einmal
        if (e?.gibtEsNicht) { k.zustand = "fehlt"; console.warn("Kachel fehlt", k.z, k.x, k.y); }
        else { k.zustand = "leer"; k.versprechen = null; k.sperre = performance.now() + PAUSE_NACH_FEHLER; }
      }
    })();
    return k.versprechen;
  }

  baueNetz(k, h, bild, wbild = null, [w, o, n, s] = []) {
    const R = raster(k.z <= this.grobBis ? 32 : 64), M = R.M, MK = R.MK, schritt = N / M;
    const groesse = this.H.kachelGroesse(k.z), ecke = this.H.kachelEcke(k.z, k.x, k.y), sp = groesse / N;
    const pos = new Float32Array(R.verts * 3), nor = new Float32Array(R.verts * 3);
    let hmin = 1e9, hmax = -1e9;
    const H = (i, j) => h[Math.min(N, Math.max(0, j)) * NK + Math.min(N, Math.max(0, i))] / 10 - 500;
    for (let jj = 0; jj < MK; jj++) for (let ii = 0; ii < MK; ii++) {
      const i = ii * schritt, j = jj * schritt, p = jj * MK + ii, y = H(i, j);
      pos[p * 3] = i * sp; pos[p * 3 + 1] = y; pos[p * 3 + 2] = j * sp;
      hmin = Math.min(hmin, y); hmax = Math.max(hmax, y);
      // Normale aus Nachbarhöhen der vollen Auflösung; am Rand aus der Nachbarkachel (fehlt sie: einseitig)
      const i0 = i > 0 || w ? i - 1 : i, i1 = i < N || o ? i + 1 : i, j0 = j > 0 || n ? j - 1 : j, j1 = j < N || s ? j + 1 : j;
      const hw = i0 < 0 ? w[j * NK + N - 1] / 10 - 500 : H(i0, j), ho = i1 > N ? o[j * NK + 1] / 10 - 500 : H(i1, j);
      const hn = j0 < 0 ? n[(N - 1) * NK + i] / 10 - 500 : H(i, j0), hs = j1 > N ? s[NK + i] / 10 - 500 : H(i, j1);
      const gx = (ho - hw) / ((i1 - i0) * sp), gz = (hs - hn) / ((j1 - j0) * sp);
      const l = Math.hypot(gx, 1, gz);
      nor[p * 3] = -gx / l; nor[p * 3 + 1] = 1 / l; nor[p * 3 + 2] = -gz / l;
    }
    const tiefe = Math.max(15, groesse / 25);
    for (let q = 0; q < 4 * MK; q++) {
      const t = R.rand(q), p = MK * MK + q;
      pos[p * 3] = pos[t * 3]; pos[p * 3 + 1] = pos[t * 3 + 1] - tiefe; pos[p * 3 + 2] = pos[t * 3 + 2];
      nor[p * 3] = nor[t * 3]; nor[p * 3 + 1] = nor[t * 3 + 1]; nor[p * 3 + 2] = nor[t * 3 + 2];
    }
    const geo = new THREE.BufferGeometry();
    geo.setIndex(new THREE.BufferAttribute(R.idx, 1));
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(R.uv, 2));
    geo.setAttribute("schuerze", new THREE.BufferAttribute(R.schuerze, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(groesse / 2, (hmin + hmax) / 2, groesse / 2),
      Math.hypot(groesse / 2, groesse / 2, (hmax - hmin) / 2 + tiefe));
    let tex = null;
    if (bild) {
      tex = new THREE.Texture(bild);
      tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = this.aniso;
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.onUpdate = () => bild.close();   // liegt jetzt auf der Grafikkarte; sonst stünde jedes Luftbild doppelt im Speicher
      tex.needsUpdate = true;
    }
    let wtex = null;
    if (wbild) {
      wtex = new THREE.Texture(wbild);
      wtex.flipY = false; wtex.colorSpace = THREE.NoColorSpace;
      wtex.wrapS = wtex.wrapT = THREE.ClampToEdgeWrapping; wtex.generateMipmaps = true; wtex.minFilter = THREE.LinearMipmapLinearFilter;
      wtex.onUpdate = () => wbild.close();
      wtex.needsUpdate = true;
    }
    k.amRand = this.amKartenrand(k.z, k.x, k.y); const rand = k.amRand ? { KARTENRAND: 1 } : null, mach = (defines) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, defines: { ...defines, ...(this.schlag && { SCHLAG: 1 }), ...rand }, uniforms });
    const uniforms = { ...this.licht, ...this.wasserU, ...this.bodenU, karte: { value: tex || Gelaende.grau() },
        wasser: { value: wtex || Gelaende.grau() }, wasserAn: { value: wtex ? 1 : 0 }, schuerzeTiefe: { value: tiefe }, feldGroesse: { value: groesse } };
    k.mach = mach; k.matNah = mach({}); k.matFern = mach({ TIEFE_ECKE: 1 });   // je nach Abstand: Tiefe je Bildpunkt oder je Eckpunkt
    const mesh = new THREE.Mesh(geo, k.matFern);
    mesh.position.set(ecke.x, 0, ecke.z);
    mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    mesh.visible = false;
    this.gruppe.add(mesh);
    k.dichten = R.dichte; k.fehler = [0, gitterFehler(pos, MK, 2), gitterFehler(pos, MK, 4)]; k.dichte = -1;
    k.mesh = mesh; k.tex = tex; k.wtex = wtex; k.hmin = hmin; k.hmax = hmax; k.groesse = groesse; k.ecke = ecke;
  }
  setzeAniso(n) {
    n = Math.min(n, this.anisoMax); if (n === this.aniso) return; this.aniso = n;
    // wirkt auf neu geladene Kacheln: Die Bilder liegen nur noch auf der Grafikkarte, ein erneutes Hochladen ginge nicht
  }
  // Schlagschatten an oder aus: alle Kachelmaterialien bekommen die andere Fassung des Shaders
  setzeSchlag(an) {
    if (!!this.schlag === an) return; this.schlag = an;
    for (const k of this.kacheln.values()) if (k.mesh) for (const m of Gelaende.stoffe(k)) schalteSchlag(m, an);
  }
  static stoffe(k) { return [k.matNah, k.matFern, k.spiegelNah, k.spiegelFern].filter(Boolean); }
  // Fassung der sichtbaren Kacheln fürs Spiegelbild (an) und zurück; entsteht erst, wenn sich in der Nähe etwas spiegelt
  spiegelFassung(an) {
    for (const k of this.sichtbar) if (k.mesh) k.mesh.material = !an ? (k.nah ? k.matNah : k.matFern) : k.nah ? (k.spiegelNah ??= k.mach({ SPIEGELBILD: 1 })) : (k.spiegelFern ??= k.mach({ TIEFE_ECKE: 1, SPIEGELBILD: 1 }));
  }
  static grau() {
    if (!Gelaende._grau) { const d = new Uint8Array([110, 120, 100, 255]); Gelaende._grau = new THREE.DataTexture(d, 1, 1); Gelaende._grau.needsUpdate = true; }
    return Gelaende._grau;
  }

  entsorgen(k) {
    if (k.mesh) { this.gruppe.remove(k.mesh); k.mesh.geometry.dispose(); for (const m of Gelaende.stoffe(k)) m.dispose(); k.tex?.dispose(); k.tex?.image?.close?.(); k.wtex?.dispose(); k.wtex?.image?.close?.(); }
    k.mesh = null; k.mach = k.matNah = k.matFern = k.spiegelNah = k.spiegelFern = null; k.tex = null; k.wtex = null; k.zustand = "leer"; k.versprechen = null;
  }

  // Grafikspeicher verloren (Handy im Hintergrund): Die Bilder gibt es nur dort, also alles neu holen
  neuLaden() { for (const k of this.kacheln.values()) if (k.mesh) this.entsorgen(k); }

  abstand(k, kam) {
    const g = k.groesse ?? this.H.kachelGroesse(k.z), e = k.ecke ?? this.H.kachelEcke(k.z, k.x, k.y);
    const dx = Math.max(e.x - kam.x, 0, kam.x - (e.x + g)), dz = Math.max(e.z - kam.z, 0, kam.z - (e.z + g));
    const dy = Math.max(k.hmin - kam.y, 0, kam.y - k.hmax);
    return Math.hypot(dx, dy, dz);
  }

  // je Bild: Auswahl treffen, Nachladen anstoßen, Sichtbarkeit setzen
  aktualisiere(kam, jetzt) {
    this.sichtbar.clear();
    this.wunsch.clear();
    const s = this.H.stufe(this.H.zMin);
    for (let n = jetzt - (this.jetzt ?? 0) > 60 ? 24 : this.hoch.length > 24 ? 2 : 1; n > 0 && this.hoch.length; n--) this.ladeHoch(this.hoch.shift());      // im Flug eins je Bild, beim Laden am Start viele
    this.jetzt = jetzt;
    for (let y = s.y[0]; y <= s.y[1]; y++) for (let x = s.x[0]; x <= s.x[1]; x++) {
      if (!this.H.gibt(s.z, x, y)) continue;
      const k = this.kachel(s.z, x, y), d = this.abstand(k, kam);
      if (d <= this.wurzelWeite) this.waehle(k, kam);
      else if (d > this.wurzelWeite + 15000 && k.mesh) this.entsorgen(k);
    }
    let dreiecke = 0;
    for (const k of this.kacheln.values()) {
      if (!k.mesh) continue;
      const an = this.sichtbar.has(k);
      k.mesh.visible = an;
      if (!an) continue;
      const d = this.abstand(k, kam); k.nah = d < 120; k.mesh.material = k.nah ? k.matNah : k.matFern;
      // gröber zeichnen, wo man es nicht sieht; zurück erst bei 20 % Überschreitung, damit nichts hin und her springt
      const w = d * FEHLER_WINKEL, taugt = (q) => k.fehler[q] < w * (k.dichte >= q ? 1.2 : 1), q = taugt(2) ? 2 : taugt(1) ? 1 : 0;
      if (q !== k.dichte) { k.dichte = q; k.mesh.geometry.setDrawRange(k.dichten[q].start, k.dichten[q].anzahl); }
      dreiecke += k.dichten[q].anzahl / 3;
    }
    this.zaehler.dreiecke = dreiecke; this.zaehler.kacheln = this.sichtbar.size;
    // Nachladen: dringendste zuerst
    if (this.laufend < this.gleichzeitig && this.wunsch.size) {
      const liste = [...this.wunsch.entries()].sort((a, b) => a[1] - b[1]);
      for (const [key] of liste) {
        if (this.laufend >= this.gleichzeitig) break;
        const k = this.kacheln.get(key);
        if (k.zustand !== "leer" || k.sperre > jetzt) continue;
        this.laufend++;
        this.ladeKachel(k).finally(() => { this.laufend--; });
      }
    }
    // Vorrat begrenzen: Kacheln abgeben, die die Auswahl in diesem Bild nicht berührt hat (sichtbar, Eltern davon oder
    // wartende Kinder zählen als benutzt – sonst würden halb geladene Vierergruppen immer wieder verworfen)
    // Die gröbste Stufe zählt nicht mit (sie hängt an wurzelWeite), und wer eben noch gebraucht wurde, bleibt 15 s: beim Kreisen
    // wechselt die Auswahl ständig hin und her.
    if (jetzt < this.naechstesAufraeumen) return;
    this.naechstesAufraeumen = jetzt + 1000;
    const fein = []; for (const k of this.kacheln.values()) if (k.mesh && k.z > this.H.zMin) fein.push(k);
    if (fein.length > this.vorrat) {
      const alt = fein.filter((k) => k.zuletzt < jetzt - 15000).sort((a, b) => a.zuletzt - b.zuletzt);
      for (const k of alt.slice(0, fein.length - this.vorrat)) this.entsorgen(k);
    }
  }

  // Wasserspiegel für das Spiegelbild: Pegel der Kachel, deren Wasser im Bild am meisten ausmacht (Fläche / Abstand²), sonst null.
  // Der zweite Durchgang lohnt nur, wenn das Wasser im Bild etwas ausmacht: Reichweite wächst mit der Wasserfläche der Kachel
  // (z15: Teich 0,5 % → ≈ 560 m, Fluss 5 % → ≈ 1,1 km; z14-Kachel eines Sees mit 25 % → ≈ 4 km), höchstens 5 km.
  spiegelHoehe(kamera, kam) {
    this._sicht.setFromProjectionMatrix(this._pv.multiplyMatrices(kamera.projectionMatrix, kamera.matrixWorldInverse));
    let best = null, bw = 0;
    for (const k of this.sichtbar) {
      if (!k.wtex || k.pegel == null || kam.y < k.pegel + 0.5 || k.pegel > this.eis) continue;      // zugefroren: nichts spiegelt
      const d = this.abstand(k, kam), flaeche = k.wasserAnteil * k.groesse * k.groesse;
      if (d > Math.min(5000, 300 + 4.5 * Math.sqrt(flaeche))) continue;
      const w = flaeche / Math.max(d, 60) ** 2;
      if (w <= bw) continue;
      this._kugel.copy(k.mesh.geometry.boundingSphere).applyMatrix4(k.mesh.matrixWorld);
      if (!this._sicht.intersectsSphere(this._kugel)) continue;
      best = k.pegel; bw = w;
    }
    return best;
  }

  // für den Spiegel-Durchgang: sichtbare Kacheln, die ganz unter dem Wasserspiegel liegen (dort spiegelt sich nichts von ihnen)
  unterWasser(hoehe) {
    const liste = [];
    for (const k of this.sichtbar) if (k.hmax < hoehe + 1) liste.push(k.mesh);
    return liste;
  }

  waehle(k, kam) {
    k.zuletzt = this.jetzt;
    const d = this.abstand(k, kam), g = k.groesse ?? this.H.kachelGroesse(k.z);
    const z1 = k.z + 1;
    if (k.z < this.H.zMax && d < this.faktor * g) {
      // Am Rand der feinen Fläche fehlen manchmal ein bis drei Kinder: Für sie springt ein Ausschnitt dieser Kachel ein, sonst bliebe das ganze Viereck grob
      const kinder = []; let echte = 0;
      for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) if (this.H.gibt(z1, 2 * k.x + i, 2 * k.y + j)) echte++;
      if (echte) for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
        const x = 2 * k.x + i, y = 2 * k.y + j, c = this.kachel(z1, x, y); c.ersatz = !this.H.gibt(z1, x, y); c.zuletzt = this.jetzt; kinder.push(c);
      }
      if (kinder.length === 4) {
        if (kinder.every((c) => c.zustand === "bereit")) { for (const c of kinder) this.waehle(c, kam); return; }
        for (const c of kinder) if (c.zustand === "leer" && !(c.sperre > this.jetzt)) this.wunsch.set(c.key, d / g + (this.H.zMax - z1) * 0.01);
      }
    }
    if (k.zustand === "bereit") this.sichtbar.add(k);
    else if (k.zustand === "leer" && !(k.sperre > this.jetzt)) this.wunsch.set(k.key, -1);
  }
}
