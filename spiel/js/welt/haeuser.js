// haeuser.js – Gebäude aus OpenStreetMap-Umrissen (haus/15/x/y.json, © OpenStreetMap-Mitwirkende, ODbL) je z15-Kachel.
// OSM kennt hier fast nur den Umriss (8024 Gebäude, 38 mit Stockwerken). Höhe, Dach und Fassade werden daher geschätzt [A],
// nach Tiroler Bauweise: flaches Satteldach 22–30°, First längs der langen Seite, großer Dachvorsprung (1–1,4 m an der Traufe),
// Wohnhaus 2–3 Geschosse, oft Holz im Obergeschoss mit Balkon (Geranien), Stadel ganz aus Holz, Hallen mit flachem Dach.
// Südlich von 46,4° N (Venetien, Friaul) andere Bauweise [A]: verputzt in Ocker, Rosé und Creme, Ziegeldach 16–22° mit kleinem
// Überstand, oft als Walmdach, Ställe gemauert, kein Holz im Obergeschoss; Glockentürme stehen dort frei neben der Kirche.
// Umriss → kleinstes umschließendes Rechteck; wenig rechteckige Umrisse (L, T, U) werden in bis zu 4 Rechtecke zerlegt, jedes mit
// eigenem Dach (die Dächer durchdringen sich wie bei echten Winkelhäusern). Große unregelmäßige Hallen: Umriss mit Flachdach.
// Dachfarbe = Luftbild (vorab von werkzeug/haeuser_bild.py bestimmt, das die Häuser zugleich aus den z15-Luftbildern retuschiert). Fenster, Fensterläden, Holz und Balkone malt der Shader,
// nur in der Nähe. Am Rand des Sichtkreises wachsen die Häuser aus dem Boden (kein Aufploppen).
import * as THREE from "../../vendor/three.module.js";
import { wolkenSchattenGLSL, dunstTonGLSL } from "./himmel.js";
import { fernregenVertGLSL, fernregenFragGLSL } from "./fernregen.js";
import { bergLichtGLSL } from "./bergschatten.js";
import { schlagGLSL, schalteSchlag } from "./schlagschatten.js";
import { abruf, PAUSE_NACH_FEHLER } from "./abruf.js";
import { zufall } from "../kern/mathe.js";
import { flaeche, innen, rechteck, alsTeil } from "../kern/umriss.js";

const Z = 15, TEIL = 8192;

export const VERT = /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 farbe;      // Grundfarbe (sRGB): Dach aus dem Luftbild, Wand Putzfarbe
attribute vec4 aWand;      // u (m längs der Wand bzw. des Firsts), v (m über dem Bezugsboden), Wandlänge, Traufhöhe (< 0: Giebelwand)
attribute vec3 aStil;      // Art, Dachneigung (tan), Zufall
attribute float aBoden;    // Bezugsboden (m ü. M.)
uniform vec3 kamPos;
uniform float radius;
${wolkenSchattenGLSL(true)}
${bergLichtGLSL}
${fernregenVertGLSL}
varying vec4 vRegen;
varying float vWolke;
varying float vHimmel;
varying vec3 vOrt;
varying vec3 vFarbe;
varying vec3 vN;
varying vec3 vSicht;
varying float vHoehe;
varying vec4 vWand;
varying vec3 vStil;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  float d = distance(w.xz, kamPos.xz);
  float wuchs = 1.0 - smoothstep(radius * 0.8, radius, d);
#ifdef SCHLOSS
  float fuss = modelMatrix[3].y - 30.0; w.y = fuss + (w.y - fuss) * wuchs;
#else
  w.y = aBoden - 3.0 + (w.y - aBoden + 3.0) * wuchs;
#endif
  vFarbe = pow(farbe, vec3(2.2));
  vN = normal;
  vWand = aWand; vStil = aStil;
  vHoehe = w.y;
#ifndef SCHATTEN
  vec2 berg = bergLicht(w.xyz);
  vWolke = (1.0 - 0.88 * wolkenDeckung(w.xyz)) * (0.05 + 0.95 * berg.x); vHimmel = mix(0.5, 1.06, berg.y); vOrt = w.xyz; vRegen = regenBis(w.xyz); vWolke *= vRegen.a;
#endif
  vec4 mv = viewMatrix * w;
  vSicht = mv.xyz;
  gl_Position = projectionMatrix * mv;
#ifndef SCHATTEN
  #include <logdepthbuf_vertex>
#endif
}`;
export const FRAG_SCHATTEN = "void main() { gl_FragColor = vec4(1.0); }";
export const FRAG = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 sonneRichtung;
uniform vec3 sonneFarbe;
uniform vec3 himmelFarbe;
uniform vec3 dunstFarbe;
uniform float dunstWeite;
uniform float dunstSkala;
uniform float dunstBoden;
uniform float kameraHoehe;
uniform float hell;
uniform vec2 schneeGrenze;
uniform vec4 jahr;
${schlagGLSL}
${dunstTonGLSL}
${fernregenFragGLSL}
varying vec4 vRegen;
varying float vWolke;
varying float vHimmel;
varying vec3 vOrt;
varying vec3 vFarbe;
varying vec3 vN;
varying vec3 vSicht;
varying float vHoehe;
varying vec4 vWand;
varying vec3 vStil;
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main() {
  #include <logdepthbuf_fragment>
  vec3 n = normalize(vN);
  float art = vStil.x, tanP = vStil.y, zuf = vStil.z;
  float u = vWand.x, v = vWand.y, L = vWand.z, He = abs(vWand.w);
  float d = length(vSicht);
  float nah = 1.0 - smoothstep(150.0, 600.0, d);          // Fassadendetails nur in der Nähe (sonst Flimmern)
  float l = max(dot(n, sonneRichtung), 0.0);
  float frei = vWolke * (0.1 + 0.9 * schlagSonne(vOrt + n * 0.2, 0.25));
  vec3 holz = vec3(0.16, 0.085, 0.045) * (0.75 + 0.5 * zuf);  // verwittertes Lärchen-/Fichtenholz (linear)
  vec3 alb = vFarbe;
  vec3 c;
  bool glas = false;
  if (art < 0.5) {
    // Dach: Farbe aus dem Luftbild; Blechfalze bzw. Ziegelreihen nur nah angedeutet
    alb *= 1.0 - 0.07 * nah * smoothstep(0.3, 0.5, abs(fract(u / 0.55) - 0.5));
    vec3 licht = himmelFarbe * (0.45 + 0.25 * n.y) * vHimmel + sonneFarbe * (0.25 + 0.75 * l) * frei;
    // Schnee auf dem Dach: gleiche Regel wie im Gelände, gut 100 m höher (Dächer sind warm und apern zuerst); steile Dächer werfen ihn ab
    float ds = 0.0;
    if (vHoehe > schneeGrenze.x - 100.0) {
      float hor = length(n.xz), hs = mix(schneeGrenze.x, schneeGrenze.y, 0.5 + 0.5 * (hor > 1e-3 ? n.z / hor * smoothstep(0.02, 0.15, hor) : 0.0)) + 120.0 + (zuf - 0.5) * 160.0;
      ds = smoothstep(hs - 110.0, hs + 110.0, vHoehe) * smoothstep(0.52, 0.72, n.y);
      alb = mix(alb, vec3(0.70, 0.72, 0.75), 0.95 * ds); licht = mix(licht, himmelFarbe * (0.3 + 0.35 * n.y) * vHimmel + sonneFarbe * (0.74 * l) * frei, ds);
    }
    c = alb * licht;
  } else {
#ifdef SCHLOSS
    // Naturstein mit Lagerfugen, darunter gröberes Fundament; Rundbogenfenster als Paar, an Türmen einzelne schmale (nur jedes zweite Geschoss)
    float punkt = max(fwidth(u), fwidth(v)), fein = 1.0 - smoothstep(0.03, 0.12, punkt), grob = 1.0 - smoothstep(0.25, 0.9, punkt);
    float zeile = floor(v / 0.45), stein = hash12(vec2(floor(u / 0.9 + 0.5 * mod(zeile, 2.0)), zeile));
    alb *= 1.0 + fein * (0.10 * (stein - 0.5) - 0.10 * smoothstep(0.42, 0.5, abs(fract(v / 0.45) - 0.5)));
    if (art < 9.5) {
      alb *= mix(1.0, 0.80 + 0.12 * stein * fein, smoothstep(0.3, -0.3, v)) * (0.93 + 0.07 * smoothstep(-1.0, 14.0, v));
      bool turm = art > 8.5; float sp = turm ? L / max(3.0, floor(L / 4.2 + 0.5)) : 3.5, nw = turm ? 99.0 : floor((L - 0.9) / sp);
      float x = turm ? u / sp : (u - L * 0.5) / sp + nw * 0.5, i = floor(x), xm = (fract(x) - 0.5) * sp, fl = floor(v / tanP), y = v - fl * tanP;
      float r = turm ? 0.24 : 0.30, y0 = 1.15, y1 = turm ? 2.35 : 2.75, px = turm ? xm : abs(xm) - 0.38; bool da = nw >= 1.0 && i >= 0.0 && i < nw && v > 0.4 && v < vWand.w - 1.7 && (!turm || mod(fl + i, 2.0) < 0.5);
      float ab = y > y1 ? length(vec2(px, y - y1)) : abs(px), b2 = y > y1 ? length(vec2(xm, y - y1)) : abs(xm);
      if (da && y > y0 && ab < r) glas = true; else if (da && y > y0 - 0.22 && b2 < (turm ? 0.42 : 0.92)) alb *= 1.0 + 0.10 * grob;
      if (!glas) alb *= mix(turm ? 0.97 : 0.90, 1.0, grob);
      nah = grob;
    }
#else
    if (art < 1.5) alb = holz * 0.85;                                  // Dachuntersicht, Ortgang
    else if (art > 3.5 && art < 4.5) {                                   // Stadel: senkrechte Bretter
      alb = holz * (1.0 + 0.18 * nah * (step(0.5, fract(u * 4.0)) - 0.5) + 0.12 * (hash12(vec2(floor(u * 4.0), 3.0)) - 0.5));
    } else {
      bool holzOben = (art > 2.5 && art < 3.5) || (art > 5.5 && art < 6.5);
      if (holzOben && v > 2.95) alb = holz * (1.0 + 0.12 * nah * (step(0.5, fract(v * 5.0)) - 0.5));
      float top = vWand.w < 0.0 ? He + max(0.0, L * 0.5 - abs(u - L * 0.5)) * tanP : He;
      if (art < 4.5 || art > 5.5) {
        // Fenster je Geschoss (2,8 m), mittig auf der Wand verteilt; Kirche: wenige hohe Fenster
        bool kirche = art > 6.5;
        float sp = kirche ? 4.8 : 3.1;
        float nw = floor((L - 1.4) / sp);
        float x = (u - L * 0.5) / sp + nw * 0.5;
        float i = floor(x), fx = abs(fract(x) - 0.5);
        float fl = kirche ? 0.0 : floor(v / 2.8);
        float y = kirche ? v : v - fl * 2.8;
        float y0 = kirche ? 2.0 : 0.85, y1 = kirche ? 6.0 : 2.15, ww = kirche ? 0.12 : 0.19;
        bool inZeile = nw >= 1.0 && i >= 0.0 && i < nw && y > y0 && y < y1 && v > 0.6 && v < top - 0.45;
        if (inZeile && fx < ww) glas = true;
        else if (inZeile && fx < ww + 0.12 && zuf > 0.45 && !kirche) {
          // Fensterläden: grün oder braun
          vec3 laden = zuf > 0.75 ? vec3(0.03, 0.09, 0.035) : vec3(0.12, 0.05, 0.02);
          alb = mix(alb, laden, nah);
        }
        // Balkon im Obergeschoss (Holzbrüstung, darüber Geranien)
        if (art > 2.5 && art < 3.5 && v > 2.95 && v < 4.0 && vWand.w > 0.0 && u > 0.6 && u < L - 0.6) {
          alb = holz * (0.8 + 0.25 * nah * step(0.5, fract(u * 6.0)));
          glas = false;
          if (v > 3.7 && jahr.x > 1400.0) {                         // Mai bis Oktober
            float b = hash12(floor(vec2(u * 3.0, v * 6.0)));
            if (b > 0.42) alb = mix(alb, b > 0.8 ? vec3(0.55, 0.06, 0.12) : vec3(0.62, 0.02, 0.02), nah);
          }
        }
        if (!glas) alb *= mix(0.88, 1.0, nah);                          // ferne Wände: Fenster im Mittel
      }
    }
#endif
#ifdef SCHLOSS
    float ao = 1.0, trauf = 1.0 - 0.25 * smoothstep(He - 0.5, He, v) * step(art, 9.5);
#else
    float ao = 0.72 + 0.28 * smoothstep(-0.3, 1.5, v);                  // Bodennähe
    float trauf = vWand.w > 0.0 ? 1.0 - 0.35 * smoothstep(He - 1.4, He, v) : 1.0;   // Schatten des Dachvorsprungs
#endif
    vec3 licht = himmelFarbe * (0.6 + 0.15 * n.y) * ao * vHimmel + sonneFarbe * l * trauf * frei;
    c = alb * licht;
    if (glas) {
      // Scheibe spiegelt den Himmel, innen dunkel
      float fres = 0.25 + 0.5 * pow(1.0 - abs(dot(n, normalize(-vSicht))), 3.0);
      c = mix(vec3(0.012, 0.014, 0.02), himmelFarbe * 0.55, fres);
      c = mix(alb * licht * 0.88, c, nah);
    }
  }
  c *= hell;
  float dh = vHoehe - kameraHoehe;
  float a = exp(-(kameraHoehe - dunstBoden) / dunstSkala);
  float x = dh / dunstSkala;
  float k = abs(x) > 1e-3 ? (1.0 - exp(-x)) / x : 1.0;
  float tau = d / dunstWeite * a * k;
  c = hinterRegen(mix(c, dunstTon((vOrt - cameraPosition) / max(d, 0.01)), 1.0 - exp(-tau)), vRegen);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// ---- Geometrie-Hilfen (2D: x, z in Kachelmetern)
const randAbstand = (P, x, z) => {
  let best = 1e9;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [ax, az] = P[j], [bx, bz] = P[i], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
  }
  return best;
};
// Belegung einer Kachel durch Häuser (für den Wald): Zellen von `zelle` m, belegt innen und bis `abstand` m um jeden Umriss, um Schlösser 11 m
export async function hausMaske(liste, g, zelle = 2, abstand = 3) {
  const n = Math.ceil(g / zelle), m = new Uint8Array(n * n);
  let t0 = performance.now();
  for (const { P, typ } of liste) {
    const rand = typ === "bauwerk" ? 11 : abstand;
    if (performance.now() - t0 > 4) { await pause(); t0 = performance.now(); }   // in Häppchen: ein Ort hat ≈ 600 Häuser
    if (P.length < 3) continue;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const [x, z] of P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    for (let j = Math.max(0, Math.floor((z0 - rand) / zelle)); j <= Math.min(n - 1, Math.floor((z1 + rand) / zelle)); j++)
      for (let i = Math.max(0, Math.floor((x0 - rand) / zelle)); i <= Math.min(n - 1, Math.floor((x1 + rand) / zelle)); i++) {
        const cx = (i + 0.5) * zelle, cz = (j + 0.5) * zelle;
        if (innen(P, cx, cz) || randAbstand(P, cx, cz) < rand) m[j * n + i] = 1;
      }
  }
  return { m, n, zelle };
}
// Umriss in Rechtecke zerlegen (rechtwinklige L-, T-, U-Formen); null = nicht sinnvoll zerlegbar
function zerlege(P, R) {
  const { ux, uz } = R;
  const Q = P.map(([x, z]) => [x * ux + z * uz, -x * uz + z * ux]);
  const fang = (werte) => {
    werte.sort((a, b) => a - b);
    const out = [];
    for (const w of werte) { if (out.length && w - out.at(-1).max < 0.8) { const o = out.at(-1); o.sum += w; o.n++; o.max = w; } else out.push({ sum: w, n: 1, max: w }); }
    return out.map((o) => o.sum / o.n);
  };
  const xs = fang(Q.map((q) => q[0])), ys = fang(Q.map((q) => q[1]));
  const nx = xs.length - 1, ny = ys.length - 1;
  if (nx < 1 || ny < 1 || nx > 14 || ny > 14) return null;
  const drin = new Uint8Array(nx * ny), fl = new Float32Array(nx * ny);
  let gesamt = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i;
    drin[k] = innen(Q, (xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2) ? 1 : 0;
    fl[k] = (xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j]);
    if (drin[k]) gesamt += fl[k];
  }
  // Teilsummen: jede Rechteckprüfung in einem Schritt
  const W1 = nx + 1;
  const teilsumme = (wert) => { const S = new Float64Array(W1 * (ny + 1)); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) S[(j + 1) * W1 + i + 1] = wert(j * nx + i) + S[j * W1 + i + 1] + S[(j + 1) * W1 + i] - S[j * W1 + i]; return S; };
  const summe = (S, i0, i1, j0, j1) => S[(j1 + 1) * W1 + i1 + 1] - S[j0 * W1 + i1 + 1] - S[(j1 + 1) * W1 + i0] + S[j0 * W1 + i0];
  const sDrin = teilsumme((k) => drin[k]), sFl = teilsumme((k) => (drin[k] ? fl[k] : 0));
  const frei = drin.slice(), teile = [];
  let rest = gesamt;
  while (teile.length < 4 && rest > 0.06 * gesamt) {
    const sFrei = teilsumme((k) => (frei[k] ? fl[k] : 0));
    let best = null;
    for (let i0 = 0; i0 < nx; i0++) for (let i1 = i0; i1 < nx; i1++) {
      if (xs[i1 + 1] - xs[i0] < 2.5) continue;
      for (let j0 = 0; j0 < ny; j0++) for (let j1 = j0; j1 < ny; j1++) {
        if (ys[j1 + 1] - ys[j0] < 2.5) continue;
        if (summe(sDrin, i0, i1, j0, j1) < (i1 - i0 + 1) * (j1 - j0 + 1) - 0.5) continue;
        const neu = summe(sFrei, i0, i1, j0, j1), alle = summe(sFl, i0, i1, j0, j1);
        if (neu < 6) continue;
        if (!best || neu > best.neu + 1e-6 || (Math.abs(neu - best.neu) < 1e-6 && alle > best.alle)) best = { i0, i1, j0, j1, neu, alle };
      }
    }
    if (!best) break;
    for (let j = best.j0; j <= best.j1; j++) for (let i = best.i0; i <= best.i1; i++) { const k = j * nx + i; if (frei[k]) { frei[k] = 0; rest -= fl[k]; } }
    teile.push(alsTeil(ux, uz, xs[best.i0], xs[best.i1 + 1], ys[best.j0], ys[best.j1 + 1]));
  }
  return rest <= 0.12 * gesamt && teile.length ? teile : null;
}

const pause = () => new Promise((r) => setTimeout(r, 0));
const PUTZ = [[238, 234, 224], [242, 239, 231], [233, 225, 206], [226, 221, 210], [236, 226, 204], [229, 215, 190], [222, 222, 218]];
const PUTZ_SUED = [[240, 229, 204], [230, 208, 164], [228, 196, 172], [214, 178, 156], [240, 226, 188], [238, 234, 226], [234, 226, 210], [218, 212, 200], [204, 192, 172]];
const BETON = [[212, 210, 204], [198, 197, 192], [222, 218, 208], [186, 188, 188]];   // Hallen im Süden
const SUED_Y = (() => { const r = 46.4 * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** Z); })();
const KLEIN = new Set(["garage", "garages", "carport", "shed", "hut", "container", "roof", "kiosk", "service", "tent", "wayside_shrine", "shrine", "toilets", "transformer_tower"]);
const STADEL = new Set(["cowshed", "barn", "stable", "farm_auxiliary", "riding_hall", "sty"]);
const GROSS = new Set(["hotel", "apartments", "school", "public", "commercial", "retail", "kindergarten", "office", "civic", "hospital", "dormitory"]);
const HALLE = new Set(["industrial", "warehouse", "sports_hall", "fire_station", "manufacture", "hangar"]);

// Bauart eines Gebäudes schätzen [A]
function bauart(typ, stock, hoehe, dach, A, b, r, sued) {
  let art, He, tanP, ueT, ueG, walm = dach === "hipped";
  const deg = (g) => Math.tan(g * Math.PI / 180);
  if (typ === "campanile" || (typ === "tower" && A > 12)) { art = 7; He = Math.min(34, (typ === "tower" ? 12 : 17) + A * 0.2 + 5 * r()); tanP = 0.7 + 1.6 * r(); ueT = ueG = 0.3; }
  else if (typ === "wayside_shrine" || typ === "shrine") { art = 5; He = 1.8; tanP = deg(40); ueT = ueG = 0.25; }
  else if (KLEIN.has(typ) || (A < 45 && !STADEL.has(typ) && typ !== "chapel")) { art = 5; He = A < 25 ? 2.3 + 0.4 * r() : 2.6 + 0.5 * r(); tanP = deg(15 + 10 * r()); ueT = 0.45; ueG = 0.35; }
  else if (STADEL.has(typ)) { art = 4; He = Math.min(8, 4 + A / 160) + r(); tanP = deg(22 + 6 * r()); ueT = 1.0; ueG = 0.8; }
  else if (typ === "church") { art = 7; He = 9 + 3 * r(); tanP = deg(46 + 6 * r()); ueT = 0.5; ueG = 0.4; }
  else if (typ === "chapel") { art = 7; He = 3.6 + 1.2 * r(); tanP = deg(45 + 8 * r()); ueT = 0.45; ueG = 0.35; }
  else if (HALLE.has(typ) || (A > 900 && !GROSS.has(typ))) { art = 5; He = 6 + 2 * r(); tanP = deg(10 + 5 * r()); ueT = 0.6; ueG = 0.4; }
  else if (GROSS.has(typ)) { art = typ === "hotel" || r() < 0.4 ? 3 : 2; He = 8.4 + 3 * r(); tanP = deg(22 + 6 * r()); ueT = 1.2; ueG = 1.0; }
  else {
    const q = r();
    if (A < 70) { art = q < 0.5 ? 5 : 2; He = 3.2 + 1.6 * r(); }
    else { art = q < 0.42 ? 3 : q < 0.58 ? 6 : 2; He = A < 90 ? 4.7 + 1.0 * r() : A < 300 ? 5.6 + 1.7 * r() : 7 + 2.5 * r(); }
    tanP = deg(21 + 9 * r()); ueT = 1.0 + 0.4 * r(); ueG = 0.8 + 0.4 * r();
  }
  if (sued && art !== 7) {                                               // Venetien, Friaul
    const klein = art === 5 && A < 45;
    if (art === 4) { art = 5; He *= 0.85; }                               // Stall und Stadel gemauert
    else if (art === 3 || art === 6) { art = 2; He += 0.8; }              // zwei bis drei verputzte Geschosse
    if (HALLE.has(typ) || A >= 900) tanP = deg(4 + 4 * r()); else { tanP = deg(16 + 6 * r()); if (!dach && !klein) walm = r() < 0.4; }
    ueT = klein ? 0.25 : 0.4 + 0.25 * r(); ueG = klein ? 0.2 : 0.15 + 0.2 * r();
  } else if (sued && typ === "church") { He += 1.5; tanP = deg(24 + 6 * r()); }
  if (stock > 0) He = stock * 2.85 + 0.3;
  if (dach === "flat") tanP = 0;
  tanP = Math.min(tanP, Math.max(0.12, (art === 7 ? 14 : 6.5) / Math.max(b, 1)));   // sehr breite Bauten: Firsthöhe begrenzt
  if (hoehe > 0) He = Math.max(2.4, hoehe - b * tanP);
  return { art, He, tanP, ueT, ueG, walm: walm && tanP > 0 };
}

// ---- Geometriepuffer
export class Puffer {
  constructor() { this.p = []; this.n = []; this.f = []; this.w = []; this.s = []; this.b = []; }
  ecke(P, N, F, W, S, B) { this.p.push(P[0], P[1], P[2]); this.n.push(N[0], N[1], N[2]); this.f.push(F[0], F[1], F[2]); this.w.push(W[0], W[1], W[2], W[3]); this.s.push(S[0], S[1], S[2]); this.b.push(B); }
  // Dreieck mit gewünschter Außenseite N (Reihenfolge wird passend gedreht)
  dreieck(A, B, C, N, F, WA, WB, WC, S, Bo) {
    const e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], e2 = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const g = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    if (g[0] * N[0] + g[1] * N[1] + g[2] * N[2] >= 0) { this.ecke(A, N, F, WA, S, Bo); this.ecke(B, N, F, WB, S, Bo); this.ecke(C, N, F, WC, S, Bo); }
    else { this.ecke(A, N, F, WA, S, Bo); this.ecke(C, N, F, WC, S, Bo); this.ecke(B, N, F, WB, S, Bo); }
  }
  viereck(A, B, C, D, N, F, WA, WB, WC, WD, S, Bo) { this.dreieck(A, B, C, N, F, WA, WB, WC, S, Bo); this.dreieck(A, C, D, N, F, WA, WC, WD, S, Bo); }
  get dreiecke() { return this.p.length / 9; }
}

// Quader mit Satteldach (tanP > 0), Flachdach (tanP = 0) oder Zeltdach (zelt)
function kiste(pf, T, yB, yE, He, bau, wand, dach, zuf, boden, zelt = false) {
  const { cx, cz, ax, az, a, b } = T, px = -az, pz = ax;
  const pt = (s, t, y) => [cx + ax * s + px * t, y, cz + az * s + pz * t];
  const yRef = yE - He, tanP = bau.tanP;
  const S = (art) => [art, tanP, zuf];
  const W = (u, y, L, he) => [u, y - yRef, L, he];
  // Wand von (s0,t0) nach (s1,t1), Außennormale (nx, nz); Giebel: Dreieck bis zum First
  const seite = (s0, t0, s1, t1, nx, nz, giebel) => {
    const A = pt(s0, t0, yB), B = pt(s1, t1, yB), C = pt(s1, t1, yE), D = pt(s0, t0, yE), L = Math.hypot(B[0] - A[0], B[2] - A[2]);
    const N = [nx, 0, nz], he = giebel ? -He : He;
    pf.viereck(A, B, C, D, N, wand, W(0, yB, L, he), W(L, yB, L, he), W(L, yE, L, he), W(0, yE, L, he), S(bau.art), boden);
    if (giebel && tanP > 0 && !zelt && !bau.walm) {
      const M = pt((s0 + s1) / 2, (t0 + t1) / 2, yE + b * tanP);
      pf.dreieck(D, C, M, N, wand, W(0, yE, L, he), W(L, yE, L, he), W(L / 2, M[1], L, he), S(bau.art), boden);
    }
  };
  seite(-a, b, a, b, px, pz, false);
  seite(a, -b, -a, -b, -px, -pz, false);
  seite(a, b, a, -b, ax, az, true);
  seite(-a, -b, -a, b, -ax, -az, true);
  const d = 0.22;                                                      // Dachstärke
  if (zelt) {
    const ue = 0.35, yT = yE - ue * tanP, yS = yE + Math.max(a, b) * tanP;
    const K = [pt(-a - ue, -b - ue, yT), pt(a + ue, -b - ue, yT), pt(a + ue, b + ue, yT), pt(-a - ue, b + ue, yT)], Sp = pt(0, 0, yS);
    for (let i = 0; i < 4; i++) {
      const P = K[i], Q = K[(i + 1) % 4];
      const e1 = [Q[0] - P[0], Q[1] - P[1], Q[2] - P[2]], e2 = [Sp[0] - P[0], Sp[1] - P[1], Sp[2] - P[2]];
      let N = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      if (N[1] < 0) N = N.map((v) => -v);
      const l = Math.hypot(...N); N = N.map((v) => v / l);
      pf.dreieck(P, Q, Sp, N, dach, [0, 0, 0, 0], [1, 0, 0, 0], [0.5, 1, 0, 0], S(0), boden);
    }
    return;
  }
  if (bau.walm) {                                                       // Walmdach: vier Flächen, First um die halbe Breite verkürzt
    const ue = bau.ueT, yT = yE - ue * tanP, yS = yE + b * tanP + d, e = a - b, m = Math.hypot(tanP, 1), lang = (b + ue) * m;
    const K = [[-a - ue, -b - ue], [a + ue, -b - ue], [a + ue, b + ue], [-a - ue, b + ue]], N4 = [[0, -1], [1, 0], [0, 1], [-1, 0]], F = [pt(-e, 0, yS), pt(e, 0, yS)];
    for (let i = 0; i < 4; i++) {
      const P = K[i], Q = K[(i + 1) % 4], [ns, nt] = N4[i], n = [ax * ns + px * nt, az * ns + pz * nt], No = [n[0] * tanP / m, 1 / m, n[1] * tanP / m];
      const A = pt(P[0], P[1], yT + d), B = pt(Q[0], Q[1], yT + d), l = Math.hypot(Q[0] - P[0], Q[1] - P[1]);
      if (i % 2) pf.dreieck(A, B, F[i === 1 ? 1 : 0], No, dach, [0, lang, 0, 0], [l, lang, 0, 0], [l / 2, 0, 0, 0], S(0), boden);
      else pf.viereck(A, B, F[i === 0 ? 1 : 0], F[i === 0 ? 0 : 1], No, dach, [0, lang, 0, 0], [l, lang, 0, 0], [l - b, 0, 0, 0], [b, 0, 0, 0], S(0), boden);
      pf.viereck(pt(P[0], P[1], yT), pt(Q[0], Q[1], yT), B, A, [n[0], 0, n[1]], wand, [0, 0, 1, 0], [0, 0, 1, 0], [0, 0, 1, 0], [0, 0, 1, 0], S(1), boden);
    }
    pf.viereck(pt(...K[0], yT), pt(...K[1], yT), pt(...K[2], yT), pt(...K[3], yT), [0, -1, 0], wand, [0, 0, 1, 0], [0, 0, 1, 0], [0, 0, 1, 0], [0, 0, 1, 0], S(1), boden);
    return;
  }
  if (tanP <= 0) {
    const ue = 0.25, yT = yE + 0.35;
    const K = [pt(-a - ue, -b - ue, yT), pt(a + ue, -b - ue, yT), pt(a + ue, b + ue, yT), pt(-a - ue, b + ue, yT)];
    pf.viereck(K[0], K[1], K[2], K[3], [0, 1, 0], dach, [0, 0, 0, 0], [2 * a, 0, 0, 0], [2 * a, 0, 0, 0], [0, 0, 0, 0], S(0), boden);
    const N4 = [[-px, -pz], [ax, az], [px, pz], [-ax, -az]];
    for (let i = 0; i < 4; i++) {
      const P = K[i], Q = K[(i + 1) % 4], N = [N4[i][0], 0, N4[i][1]];
      pf.viereck([P[0], yE, P[2]], [Q[0], yE, Q[2]], Q, P, N, wand, [0, 0, 1, 0], [0, 0, 1, 0], [0, 0, 1, 0], [0, 0, 1, 0], S(1), boden);
    }
    return;
  }
  const r0 = -a - bau.ueG, r1 = a + bau.ueG, te = b + bau.ueT, yT = yE - bau.ueT * tanP, yR = yE + b * tanP;
  const nl = Math.hypot(tanP, 1), lang = Math.hypot(te, yR - yT);
  for (const sg of [1, -1]) {
    const tt = sg * te, No = [sg * px * tanP / nl, 1 / nl, sg * pz * tanP / nl], Nu = No.map((v) => -v);
    // Oberseite (Luftbildfarbe), Unterseite (Holz)
    pf.viereck(pt(r0, tt, yT + d), pt(r1, tt, yT + d), pt(r1, 0, yR + d), pt(r0, 0, yR + d), No, dach,
      [r0, lang, 0, 0], [r1, lang, 0, 0], [r1, 0, 0, 0], [r0, 0, 0, 0], S(0), boden);
    pf.viereck(pt(r0, tt, yT), pt(r1, tt, yT), pt(r1, 0, yR), pt(r0, 0, yR), Nu, wand, [0, 0, 1, 0], [0, 0, 1, 0], [0, 0, 1, 0], [0, 0, 1, 0], S(1), boden);
    // Traufbrett und Ortgänge
    pf.viereck(pt(r0, tt, yT), pt(r1, tt, yT), pt(r1, tt, yT + d), pt(r0, tt, yT + d), [sg * px, 0, sg * pz], wand, [0, 0, 1, 0], [0, 0, 1, 0], [0, 0, 1, 0], [0, 0, 1, 0], S(1), boden);
    for (const [rs, sn] of [[r1, 1], [r0, -1]])
      pf.viereck(pt(rs, tt, yT), pt(rs, 0, yR), pt(rs, 0, yR + d), pt(rs, tt, yT + d), [sn * ax, 0, sn * az], wand, [0, 0, 1, 0], [0, 0, 1, 0], [0, 0, 1, 0], [0, 0, 1, 0], S(1), boden);
  }
}

// unregelmäßige große Halle: Wände längs des Umrisses, Flachdach
function umrissHalle(pf, P, yB, yE, wand, dach, zuf, boden) {
  const yT = yE + 0.35, He = yE - boden;
  for (let i = 0; i < P.length; i++) {
    const [x0, z0] = P[i], [x1, z1] = P[(i + 1) % P.length], L = Math.hypot(x1 - x0, z1 - z0);
    if (L < 0.05) continue;
    let nx = (z1 - z0) / L, nz = -(x1 - x0) / L;
    if (innen(P, (x0 + x1) / 2 + nx * 0.05, (z0 + z1) / 2 + nz * 0.05)) { nx = -nx; nz = -nz; }
    pf.viereck([x0, yB, z0], [x1, yB, z1], [x1, yT, z1], [x0, yT, z0], [nx, 0, nz], wand,
      [0, yB - boden, L, He], [L, yB - boden, L, He], [L, yT - boden, L, He], [0, yT - boden, L, He], [5, 0, zuf], boden);
  }
  const V = P.map(([x, z]) => new THREE.Vector2(x, z));
  for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(V, []))
    pf.dreieck([P[i][0], yT, P[i][1]], [P[j][0], yT, P[j][1]], [P[k][0], yT, P[k][1]], [0, 1, 0], dach, [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, zuf], boden);
}

export class Haeuser {
  constructor(szene, H, licht, { basis, radius = 2600, umfeld = null } = {}) {
    this.H = H; this.basis = basis; this.radius = radius; this.umfeld = umfeld;      // umfeld: die gebauten Häuser als Hindernisse (kern/umfeld.js)
    this.gruppe = new THREE.Group(); szene.add(this.gruppe);
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG,
      uniforms: { ...licht, kamPos: { value: new THREE.Vector3() }, radius: { value: radius } } });
    this.mat.userData.schatten = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG_SCHATTEN, uniforms: this.mat.uniforms, defines: { SCHATTEN: 1 }, side: THREE.DoubleSide });
    this.kacheln = new Map();
    this.roh = new Map();          // Umrisse je Kachel (auch für den Wald: keine Bäume in Häusern)
    this.baut = 0;
    this.zaehler = { haeuser: 0, dreiecke: 0 };
  }

  setzeSchlag(an) { if (!!this.schlag !== an) { this.schlag = an; schalteSchlag(this.mat, an); } }

  // Umrisse einer Kachel in Kachelmetern: [{ typ, stock, hoehe, dach, P: [[x, z], …] }]
  daten(x, y) {
    const key = x * 100000 + y;
    if (this.roh.has(key)) return this.roh.get(key);
    const g = this.H.kachelGroesse(Z), f = g / TEIL;
    const p = abruf(`${this.basis}haus/${Z}/${x}/${y}.json`, "json")
      .then((j) => (j?.g || []).map(([typ, stock, hoehe, dach, , fl, farbe]) => {
        const P = [];
        for (let i = 0; i < fl.length; i += 2) P.push([fl[i] * f, fl[i + 1] * f]);
        return { typ, stock, hoehe, dach, P, farbe: farbe ? [0, 2, 4].map((k) => parseInt(farbe.slice(k, k + 2), 16)) : null };
      }));
    p.catch(() => { if (this.roh.get(key) === p) this.roh.delete(key); });   // Netzfehler nicht als „keine Häuser“ merken
    this.roh.set(key, p);
    if (this.roh.size > 80) this.roh.delete(this.roh.keys().next().value);
    return p;
  }

  async baue(k) {
    const H = this.H, { x, y } = k;
    const [liste] = await Promise.all([this.daten(x, y), H.laden(Z, x, y).catch(() => null)]);
    if (!liste.length) return null;
    const g = H.kachelGroesse(Z), ecke = H.kachelEcke(Z, x, y), pf = new Puffer(), koerper = [];
    const merke = (T, bau, u, e, form) => koerper.push({ cx: ecke.x + T.cx, cz: ecke.z + T.cz, ax: T.ax, az: T.az, a: T.a, b: T.b, u, e, tan: bau.tanP, ut: form === "zelt" ? 0.35 : form === "flach" ? 0.25 : bau.ueT, ug: form === "zelt" ? 0.35 : form === "flach" ? 0.25 : form === "walm" ? bau.ueT : bau.ueG, form });
    const boden = (X, Zl) => H.hoehe(ecke.x + X, ecke.z + Zl, Z);
    let anzahl = 0, t0 = performance.now();
    for (const geb of liste) {
      if (performance.now() - t0 > 5) { await pause(); t0 = performance.now(); }   // in Häppchen: kein Ruckeln
      const P = geb.P;
      if (P.length < 3 || geb.typ === "bauwerk") continue;               // Schlösser zeichnet bauwerke.js
      const A = Math.abs(flaeche(P));
      if (A < 4) continue;
      const R = rechteck(P);
      if (!R) continue;
      let cx = 0, cz = 0;
      for (const [px, pz] of P) { cx += px; cz += pz; }
      cx /= P.length; cz /= P.length;
      const r = zufall(Math.round(cx * 97) * 73856093 ^ Math.round(cz * 89) * 19349663 ^ (x * 31 + y));
      const recht = A / Math.max(R.A, 1e-6);
      const ganz = alsTeil(R.ux, R.uz, R.s0, R.s1, R.t0, R.t1);
      let teile = recht >= 0.86 ? [ganz] : zerlege(P, R);
      const sued = y > SUED_Y, bau = bauart(geb.typ, geb.stock, geb.hoehe, geb.dach, A, ganz.b, r, sued);
      // Dachfarbe aus dem Luftbild [A]: Aufnahmelicht teils herausrechnen (× 0,86), etwas kräftiger; grünstichig (Baum oder Wiese
      // im Bild) → zu Grau hin entsättigen
      let dach = geb.farbe ? geb.farbe.slice() : [92, 84, 80];
      {
        const m = (dach[0] + dach[1] + dach[2]) / 3;
        const gruen = dach[1] > dach[0] * 1.06 && dach[1] > dach[2] * 1.06;
        const k = gruen ? 0.3 : 1.15;
        dach = dach.map((v) => Math.max(0, Math.min(255, (m + (v - m) * k) * 0.86)));
      }
      const halle = HALLE.has(geb.typ) || (A > 900 && bau.art === 5), putz = sued ? (halle ? BETON : PUTZ_SUED) : PUTZ, wand = putz[Math.floor(r() * putz.length)].map((v) => v / 255);
      const dachF = dach.map((v) => v / 255);
      const zuf = r();
      if (!teile) {
        // nicht zerlegbar: große Bauten mit Flachdach längs des Umrisses, kleine als ganzes Rechteck
        if (A > 500) {
          let gmin = 1e9, gs = 0;
          for (const [px, pz] of P) { const h = boden(px, pz); gmin = Math.min(gmin, h); gs += h; }
          const gm = gs / P.length;
          if (!Number.isFinite(gm)) continue;
          umrissHalle(pf, P, gmin - 2.5, gm + bau.He, wand, dachF, zuf, gm); koerper.push({ P: P.map(([px, pz]) => [ecke.x + px, ecke.z + pz]), u: gmin - 2.5, e: gm + bau.He });
          anzahl++;
          continue;
        }
        teile = [ganz];
      }
      // Kirche: kleiner, fast quadratischer Teil = Turm
      let turm = -1;
      if (bau.art === 7 && geb.typ === "church" && teile.length > 1)
        teile.forEach((T, i) => { const ar = 4 * T.a * T.b; if (T.a / T.b < 1.5 && ar < 0.3 * A && ar > 12 && turm < 0) turm = i; });
      // Bezugsboden: Mittel der Ecken aller Teile; Wände reichen bis unter die tiefste Ecke
      let gmin = 1e9, gs = 0, gn = 0;
      for (const T of teile) for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) {
        const h = boden(T.cx + T.ax * s * T.a - T.az * t * T.b, T.cz + T.az * s * T.a + T.ax * t * T.b);
        if (!Number.isFinite(h)) continue;
        gmin = Math.min(gmin, h); gs += h; gn++;
      }
      if (!gn) continue;
      const gm = gs / gn;
      teile.forEach((T, i) => {
        if (i === turm) {
          const tb = { ...bau, tanP: 3.2 };
          kiste(pf, T, gmin - 2.5, gm + 24 + 6 * zuf, 24 + 6 * zuf, tb, wand, dachF, zuf, gm, true); merke(T, tb, gmin - 2.5, gm + 24 + 6 * zuf, "zelt");
        } else {
          const b2 = { ...bau, tanP: Math.min(bau.tanP, Math.max(0.12, (bau.art === 7 ? 14 : 6.5) / Math.max(T.b, 1))), walm: bau.walm && teile.length === 1 };
          const zelt = geb.dach === "pyramidal" || geb.typ === "tower" || geb.typ === "campanile";
          kiste(pf, T, gmin - 2.5, gm + bau.He, bau.He, b2, wand, dachF, zuf, gm, zelt); merke(T, b2, gmin - 2.5, gm + bau.He, zelt ? "zelt" : b2.walm ? "walm" : b2.tanP > 0 ? "sattel" : "flach");
        }
      });
      anzahl++;
    }
    if (!pf.p.length) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pf.p, 3));
    // Normalen und Farben als Bytes: ein Ort hat Hunderttausende Eckpunkte
    geo.setAttribute("normal", new THREE.BufferAttribute(Int8Array.from(pf.n, (x) => Math.round(Math.max(-1, Math.min(1, x)) * 127)), 3, true));
    geo.setAttribute("farbe", new THREE.BufferAttribute(Uint8Array.from(pf.f, (x) => Math.round(Math.max(0, Math.min(1, x)) * 255)), 3, true));
    geo.setAttribute("aWand", new THREE.Float32BufferAttribute(pf.w, 4));
    geo.setAttribute("aStil", new THREE.Float32BufferAttribute(pf.s, 3));
    geo.setAttribute("aBoden", new THREE.Float32BufferAttribute(pf.b, 1));
    geo.computeBoundingSphere();
    return { geo, ecke, anzahl, koerper, dreiecke: pf.dreiecke };
  }

  entsorgen(k) {
    if (k.mesh) { this.gruppe.remove(k.mesh); k.mesh.geometry.dispose(); }
    this.kacheln.delete(k.key); this.umfeld?.vergissHaeuser(k.key);
  }

  abstand(kam, x, y) {
    const g = this.H.kachelGroesse(Z), e = this.H.kachelEcke(Z, x, y);
    const dx = Math.max(e.x - kam.x, 0, kam.x - (e.x + g)), dz = Math.max(e.z - kam.z, 0, kam.z - (e.z + g));
    return Math.hypot(dx, dz);
  }

  aktualisiere(kam) {
    const H = this.H, R = this.radius, s = H.stufe(Z);
    if (!s) return;
    const u = this.mat.uniforms;
    u.kamPos.value.copy(kam); u.radius.value = R;
    const a = H.weltZuKachel(kam.x - R, kam.z - R, Z), b = H.weltZuKachel(kam.x + R, kam.z + R, Z);
    const wunsch = [], gesehen = new Set();
    let haeuser = 0, dreiecke = 0;
    for (let y = Math.max(s.y[0], Math.floor(a.fy)); y <= Math.min(s.y[1], Math.floor(b.fy)); y++)
      for (let x = Math.max(s.x[0], Math.floor(a.fx)); x <= Math.min(s.x[1], Math.floor(b.fx)); x++) {
        if (!H.gibt(Z, x, y)) continue;
        const key = x * 100000 + y, k = this.kacheln.get(key), d = this.abstand(kam, x, y);
        if (d > R) continue;
        gesehen.add(key);
        if (!k) { wunsch.push({ key, x, y, d }); continue; }
        if (k.mesh) { k.mesh.visible = true; haeuser += k.anzahl; dreiecke += k.dreiecke; }
      }
    for (const k of this.kacheln.values()) {
      if (gesehen.has(k.key)) continue;
      if (k.mesh) k.mesh.visible = false;
      if (k.fertig && this.abstand(kam, k.x, k.y) > R + 600) this.entsorgen(k);
    }
    this.zaehler.haeuser = haeuser; this.zaehler.dreiecke = dreiecke;
    if (this.baut < 1 && wunsch.length) {
      wunsch.sort((p, q) => p.d - q.d);
      const w = wunsch[0], k = { key: w.key, x: w.x, y: w.y, mesh: null, fertig: false, anzahl: 0, dreiecke: 0 };
      this.kacheln.set(w.key, k);
      this.baut++;
      this.baue(k).then((e) => {
        if (this.kacheln.get(k.key) !== k) { e?.geo.dispose(); return; }
        if (e) {
          const mesh = new THREE.Mesh(e.geo, this.mat);
          mesh.position.set(e.ecke.x, 0, e.ecke.z);
          mesh.matrixAutoUpdate = false; mesh.updateMatrix();
          mesh.visible = false;
          this.gruppe.add(mesh);
          k.mesh = mesh; k.anzahl = e.anzahl; k.dreiecke = e.dreiecke; this.umfeld?.setzeHaeuser(k.key, e.koerper);
        }
        k.fertig = true;
      }).catch((e) => { console.warn("Häuser", k.x, k.y, e); setTimeout(() => { if (this.kacheln.get(k.key) === k) this.kacheln.delete(k.key); }, PAUSE_NACH_FEHLER); })
        .finally(() => { this.baut--; });
    }
  }
}

// nur für Prüfungen in Node
export const _pruefen = { rechteck, zerlege, alsTeil, bauart, flaeche, Puffer, kiste };
