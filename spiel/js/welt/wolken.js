// wolken.js – Quellwolken (Cumulus) über den Thermikschläuchen: flache Basis auf dem Kondensationsniveau, Kuppel darüber.
// Je Wolke ein Haufen weicher Kugel-Bilder (Billboards, ein Zeichenaufruf für alle). Jeder Schub eines Barts, der das Kondensationsniveau
// erreicht, bildet eine Wolke (atmosphaere.js: wolken); reißt er ab, zieht sie mit dem Höhenwind weiter und löst sich auf – wer sie liest,
// findet die Thermik (darunter, gegen den Wind versetzt) und meidet die zerfallenden.
// Jenseits des gerechneten Felds (6 km) stehen Fernwolken nur fürs Bild: ortsfest gewürfelt, häufiger über hohem Gelände, mit demselben
// Bedeckungsgrad, derselben Basis und Dicke wie die echten.
//
// Licht (Claude 27.12.2026, vorher gleichmäßig helle „Wattebäusche“): Jede Teilkugel bekommt je Bildpunkt die Normale einer Kugel,
// beleuchtet mit weichem Umgreifen (Vielfachstreuung: die Schattenseite einer dichten Wolke bleibt hell, nicht schwarz).
// Tiefer in der Wolke wird es dunkler (mehr Wolke zur Sonne hin), die flache Basis liegt im Eigenschatten und ist grau.
// Gegen die Sonne leuchten die dünnen Ränder (Vorwärtsstreuung der Tröpfchen, „Silberrand“). Kuppel aus vielen kleineren Quellen
// mit recht scharfem Rand (Blumenkohl), innen wenige große. Flocken je Aufbau von hinten nach vorn sortiert.
// Schauertürme (wetterbild.js: turmFlocken) laufen durch dieselbe Zeichnung; ihre Unterseite ist viel dunkler, Blitze erhellen sie von innen.
// Dazu die Flecken für die Schattenkarte am Boden (wolkenschatten.js).
//
// Nichts springt (Claude 29.12.2026, nach Alex' Hinweis „in Bassano blinken die Wolken“): Jeder Ballen hat seinen festen Platz und eigene, feste Würfe. Zahl und
// Größe hängen stetig an Wolke und Entfernung, neue Ballen wachsen hinein. Fernwolken laufen durch dieselbe Überblendung wie die nahen, und reicht das Budget
// (max) nicht, rückt die ganze Vereinfachung langsam näher (spar) und danach das Ende der Sicht (weite), statt hinten hart abzuschneiden. Aufgebaut wird über drei Bilder verteilt.
import * as THREE from "../../vendor/three.module.js";
import { dunstTonGLSL } from "./himmel.js";
import { fernregenVertGLSL, fernregenFragGLSL } from "./fernregen.js";
import { WolkenSchatten } from "./wolkenschatten.js";
import { zufall, glatt } from "../kern/mathe.js";
import { turmFlocken, wurf, SCHAUER_AB } from "./wetterbild.js";

const MAX_FLOCKEN = 6000, FERNZELLE = 1700, TURMFEIN = [1, 0.7, 0.45, 0.29, 0.18, 0.1], SPAR_MAX = 5, WEIT_MAX = 2;

const VERT = /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 iMitte;
attribute vec4 iWerte;        // Größe, Wolkenhöhe über der Basis, Deckkraft (+ 2 · Drehung 0…15), Saum (0 Kern … 1 äußere Quelle; −1 = flache Unterseite; −0,25 = Eis)
attribute vec4 iWolke;        // Mitte der ganzen Wolke (x, y, z) und ihr Radius
attribute vec2 iZug;          // Tempo der Wolke (x, z) in m/s
uniform float seit;           // s, seit die Ballen gesetzt wurden: Dazwischen zieht jede Wolke gleichmäßig weiter
varying vec2 vUv;
varying vec2 vTex;             // Flockenbild je Quelle anders gedreht, sonst sieht man überall denselben Umriss
varying vec4 vWerte;
varying vec4 vWolke;
varying vec3 vWelt;
varying vec4 vRegen;
${fernregenVertGLSL}
void main() {
  vUv = uv;
  vec3 zug = vec3(iZug.x, 0.0, iZug.y) * seit;
  vWerte = iWerte; vWolke = iWolke + vec4(zug, 0.0);
  float dreh = floor(iWerte.z * 0.5); vWerte.z = iWerte.z - 2.0 * dreh; dreh *= 2.39996;
  vTex = mat2(cos(dreh), sin(dreh), -sin(dreh), cos(dreh)) * (uv - 0.5) + 0.5;
  vec3 rechts = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 oben = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 p = iMitte + zug + (iWerte.w < -0.5 ? vec3(position.x, 0.0, position.y) : rechts * position.x + oben * position.y) * iWerte.x;
  vWelt = p; vRegen = regenBis(iMitte + zug);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;
const FRAG = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D flocke;
uniform float basis;
uniform vec3 sonneRichtung;
uniform vec3 sonneFarbe;
uniform vec3 himmelFarbe;
uniform vec3 zenitFarbe;
uniform vec3 dunstFarbe;
uniform float dunstWeite;
uniform vec4 blitz;            // Ort, Stärke
${dunstTonGLSL}
${fernregenFragGLSL}
varying vec4 vRegen;
varying vec2 vUv;
varying vec2 vTex;
varying vec4 vWerte;
varying vec4 vWolke;
varying vec3 vWelt;
void main() {
  #include <logdepthbuf_fragment>
  vec2 q = vUv * 2.0 - 1.0;
  float r2 = dot(q, q);
  float t = texture2D(flocke, vTex).r * step(r2, 1.0);
  float schwer = smoothstep(${(SCHAUER_AB * 0.7).toFixed(1)}, ${(SCHAUER_AB * 2).toFixed(1)}, vWerte.y);        // Schauerwolke: mehrere Kilometer Wasser über der Basis, unten kommt kaum noch Licht an
  vec3 zuBlitz = vWelt - blitz.xyz; vec3 funke = vec3(0.75, 0.82, 1.0) * blitz.w * exp(-dot(zuBlitz, zuBlitz) / 4.0e6);
  if (vWerte.w < -0.5) {
    // Unterseite: waagrechte Fläche, Umriss aus Rauschen in Weltmaßen (keine glatten Ellipsen), grau im Eigenschatten der Wolke.
    // Dünne Wolken lassen mehr Licht durch, über Dellen in der Basis ist es etwas dunkler.
    vec2 w = vWelt.xz - vWolke.xz * 0.6;                                              // wandert langsam über das Muster
    float n1 = texture2D(flocke, w / 900.0).g, n2 = texture2D(flocke, w / 310.0 + 0.37).g, n3 = texture2D(flocke, w / 95.0 + 0.71).g;
    float form = 1.0 - sqrt(r2) + (n1 - 0.5) * 0.9 + (n2 - 0.5) * 0.55 + (n3 - 0.5) * 0.22 + 0.22 * schwer;
    vec3 sicht = normalize(vWelt - cameraPosition);
    float a = smoothstep(0.16, 0.46, form) * (1.0 - smoothstep(0.80, 0.98, r2)) * vWerte.z * smoothstep(0.05, 0.24, abs(sicht.y));
    if (a < 0.01) discard;
    float dicht = clamp(vWerte.y / 380.0, 0.0, 1.0) * smoothstep(0.2, 0.8, form), beule = (n2 - 0.5) * 0.5 + (n3 - 0.5) * 0.35;
    vec3 c = sonneFarbe * mix(0.46, 0.13, dicht) * (1.0 + beule) + mix(himmelFarbe, zenitFarbe, 0.35) * mix(0.72, 0.55, dicht) * (1.0 + 0.35 * beule) + vec3(0.03, 0.03, 0.025);
    c = c * mix(1.0, 0.36 + 0.25 * beule, schwer) + funke;
    c = hinterRegen(mix(c, dunstTon(sicht), 1.0 - exp(-length(vWelt - cameraPosition) / (dunstWeite * 1.6))), vRegen);
    gl_FragColor = vec4(c, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    return;
  }
  // Rand: äußere Quellen scharf (dichte Wolke endet abrupt), innere weich
  float eis = vWerte.w < -0.1 ? 1.0 : 0.0, rauh = texture2D(flocke, vTex * 1.7 + vWerte.x * 0.013).g - 0.5;
  float a = smoothstep(mix(0.10, 0.30, vWerte.w), mix(0.45, 0.42, vWerte.w), t + rauh * 0.14) * vWerte.z;
  if (eis > 0.5) a = vWerte.z * smoothstep(0.0, 1.0, (1.0 - sqrt(r2)) * 1.5 + rauh * 0.9 - 0.12) * 0.8;       // Eiswolke: weich und faserig, kein Rand
  // zur Basis hin weich auslaufen: Viele harte Schnitte in verschiedener Entfernung sähe man von unten als waagrechte Streifen
  a *= smoothstep(basis - 0.10 * vWerte.x, basis + 0.30 * vWerte.x, vWelt.y + (t - 0.5) * 0.3 * vWerte.x) * (1.0 - smoothstep(0.72, 0.98, r2));   // nie bis an den Rand des Vierecks
  if (a < 0.01) discard;
  // Kugelnormale je Bildpunkt (Billboard zeigt zur Kamera: Mitte = zur Kamera)
  vec3 rechts = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 oben = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 zurKam = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
  vec3 nQuelle = normalize(rechts * q.x + oben * q.y + zurKam * sqrt(max(0.0, 1.0 - min(r2, 1.0))));
  // Licht vor allem nach der Form der ganzen Wolke (flaches Ellipsoid), die einzelnen Quellen nur als Beulen darauf –
  // Vielfachstreuung gleicht zwischen benachbarten Quellen aus
  vec3 nWolke = normalize(vec3((vWelt.x - vWolke.x) / vWolke.w, (vWelt.y - vWolke.y) / max(vWerte.y * 0.7, 40.0), (vWelt.z - vWolke.z) / vWolke.w));
  vec3 n = normalize(nWolke * 0.7 + nQuelle * mix(0.3, 0.06, eis) + oben * rauh * 0.55);
  float sonnig = clamp(0.5 + 0.5 * dot(n, sonneRichtung), 0.0, 1.0);
  // Höhe in der Wolke: unten mehr Wolke zur Sonne hin → dunkler; Basis grau
  float h = clamp((vWelt.y - basis) / max(vWerte.y, 50.0), 0.0, 1.0);
  float tiefe = mix(0.45, 1.0, smoothstep(0.0, 0.75, h)) * (1.0 + rauh * 0.35 * (1.0 - eis));
  float direkt = mix(0.25, 1.0, sonnig * sonnig) * tiefe;
  // Vorwärtsstreuung am dünnen Rand, wenn man zur Sonne blickt
  vec3 sicht = normalize(vWelt - cameraPosition);
  float mu = max(dot(sicht, sonneRichtung), 0.0);
  float saum = smoothstep(0.35, 0.95, r2) * (1.0 - smoothstep(0.3, 0.7, t)) + 0.15;
  // nur die äußersten Quellen leuchten: innen liegende Flocken haben keinen freien Rand
  float vor = pow(mu, 10.0) * (0.25 + saum * max(vWerte.w, 0.0) * 1.1) * mix(0.35, 1.0, h);
  vec3 c = sonneFarbe * (direkt * 0.95 + vor) + mix(himmelFarbe, zenitFarbe, 0.35) * mix(0.55, 0.9, h) + vec3(0.03, 0.03, 0.025);
  c = c * mix(1.0, mix(0.55, 1.0, smoothstep(0.0, 0.3, h)), schwer) + funke;
  c = hinterRegen(mix(c, dunstTon(sicht), 1.0 - exp(-length(vWelt - cameraPosition) / (dunstWeite * 1.6))), vRegen);
  // Kamera in der Wolke: Das Licht kommt vielfach gestreut von allen Seiten – gleichmäßiges, neutrales Grauweiß, nach oben heller
  vec3 k = (cameraPosition - vWolke.xyz) / vec3(vWolke.w, max(vWerte.y * 0.7, 40.0), vWolke.w);
  float innen = (1.0 - smoothstep(0.75, 1.15, length(k))) * (1.0 - smoothstep(300.0, 900.0, length(vWelt - cameraPosition)));
  c = mix(c, vec3(dot(c, vec3(0.3, 0.5, 0.2))) * vec3(1.0, 1.0, 1.015) * (1.0 + 0.10 * sicht.y), innen * 0.85);
  gl_FragColor = vec4(c, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 170.0;      // gegen Farbstufen in der glatten Fläche
}`;

// weiche Flocke mit Fraktalrauschen (im Browser gezeichnet): rot = Mitte dicht, Rand zerfasert; grün = kachelbares Rauschen
function flockenTextur() {
  const n = 128, c = document.createElement("canvas"); c.width = c.height = n;
  const g = c.getContext("2d"), bild = g.createImageData(n, n), z = zufall(11);
  const gitter = (s) => { const w = []; for (let i = 0; i < (s + 1) * (s + 1); i++) w.push(z()); return w; };
  const lagen = [[4, gitter(4)], [8, gitter(8)], [16, gitter(16)], [32, gitter(32)]];
  const wert = (x, y, s, w) => { const fx = x * s, fy = y * s, ix = Math.floor(fx), iy = Math.floor(fy), u = fx - ix, v = fy - iy, k = (a, b) => w[Math.min(s, b) * (s + 1) + Math.min(s, a)];
    return (k(ix, iy) * (1 - u) + k(ix + 1, iy) * u) * (1 - v) + (k(ix, iy + 1) * (1 - u) + k(ix + 1, iy + 1) * u) * v; };
  // dasselbe Rauschen, aber am Rand umlaufend (für die Wolkenunterseiten über die Welt gekachelt)
  const wertK = (x, y, s, w) => { const fx = x * s, fy = y * s, ix = Math.floor(fx), iy = Math.floor(fy), g3 = (q) => q * q * (3 - 2 * q), u = g3(fx - ix), v = g3(fy - iy), k = (a, b) => w[(b % s) * (s + 1) + (a % s)];
    return (k(ix, iy) * (1 - u) + k(ix + 1, iy) * u) * (1 - v) + (k(ix, iy + 1) * (1 - u) + k(ix + 1, iy + 1) * u) * v; };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = (x + 0.5) / n * 2 - 1, dy = (y + 0.5) / n * 2 - 1, r = Math.hypot(dx, dy);
    let r2 = 0, amp = 0.5; for (const [s, w] of lagen) { r2 += (wert((x + 0.5) / n, (y + 0.5) / n, s, w) - 0.5) * amp; amp *= 0.55; }
    let r3 = 0; amp = 0.5; for (const [s, w] of lagen) { r3 += (wertK((x + 0.5) / n, (y + 0.5) / n, s, w) - 0.5) * amp; amp *= 0.6; }
    const a = Math.max(0, Math.min(1, (1 - r) * 1.5 + r2 * 1.7 * (0.4 + 0.6 * r)));   // Rand stärker ausgefranst als die Mitte
    const i = (y * n + x) * 4; bild.data[i] = bild.data[i + 2] = Math.round(a * 255); bild.data[i + 1] = Math.round(Math.max(0, Math.min(1, 0.5 + r3 * 1.3)) * 255); bild.data[i + 3] = 255;
  }
  g.putImageData(bild, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export class Wolken {
  constructor(szene, renderer, licht, { hoehen = null, fern = 30000, max = MAX_FLOCKEN } = {}) {
    const MAX = this.max = max;
    this.H = hoehen; this.fern = fern; this.stand = new Map(); this.basis = NaN; this.atmo = null;
    const geo = new THREE.InstancedBufferGeometry();
    const ebene = new THREE.PlaneGeometry(2, 2);
    geo.index = ebene.index; geo.setAttribute("position", ebene.attributes.position); geo.setAttribute("uv", ebene.attributes.uv);
    this.mitte = new Float32Array(MAX * 3); this.werte = new Float32Array(MAX * 4); this.wolke = new Float32Array(MAX * 4); this.zuege = new Float32Array(MAX * 2);
    geo.setAttribute("iMitte", new THREE.InstancedBufferAttribute(this.mitte, 3));
    geo.setAttribute("iWolke", new THREE.InstancedBufferAttribute(this.wolke, 4));
    geo.setAttribute("iZug", new THREE.InstancedBufferAttribute(this.zuege, 2));
    geo.setAttribute("iWerte", new THREE.InstancedBufferAttribute(this.werte, 4));
    geo.instanceCount = 0;
    this.uniforms = { flocke: { value: flockenTextur() }, basis: { value: 2500 }, sonneRichtung: licht.sonneRichtung, sonneFarbe: licht.sonneFarbe,
      himmelFarbe: licht.himmelFarbe, zenitFarbe: licht.zenitFarbe, sonneFrei: licht.sonneFrei, dunstFarbe: licht.dunstFarbe, dunstWeite: licht.dunstWeite, regenBild: licht.regenBild, regenAn: licht.regenAn, regenTon: licht.regenTon, blitz: { value: new THREE.Vector4() }, seit: { value: 0 } };
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms, transparent: true, depthWrite: false }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
    szene.add(this.mesh);
    this.geo = geo; this.naechste = 0; this.licht = licht; this.liste = []; this.tuerme = [];
    this.schatten = new WolkenSchatten(renderer, licht);
    this.fl = new Float32Array(MAX * 13); this.anzahl = 0; this.schluessel = new Uint16Array(MAX); this.topf = new Uint32Array(65537); this.reihe = new Uint32Array(MAX); this.phase = 0; this.spar = 1; this.weite = WEIT_MAX; this.turmStand = new Map(); this.turmOrt = new Map(); this.zx = this.zz = 0; this.standZeit = this.ballenZeit = 0; this.geister = 0; this.flecken = [];
    // ein Ballen: x, y, z, Größe, Hc, Deckkraft (+ 2 · Drehung), Saum, Wolke (x, y, z, R), dazu ihr Tempo (zx, zz). Über dem Budget wird nur noch gezählt
    this.lege = (x, y, z, gr, Hc, d, saum, wx, wy, wz, wR) => { const n = this.anzahl++; if (n >= this.max) return; const f = this.fl, i = n * 13; f[i] = x; f[i + 1] = y; f[i + 2] = z; f[i + 3] = gr; f[i + 4] = Hc; f[i + 5] = d; f[i + 6] = saum; f[i + 7] = wx; f[i + 8] = wy; f[i + 9] = wz; f[i + 10] = wR; f[i + 11] = this.zx; f[i + 12] = this.zz; };
  }

  deckungBei(p) { return this.schatten.deckungBei(p); }        // für Licht auf Schirm und Pilot

  /** Nebel an einem Weltpunkt: { dicht 0…1, licht (Helligkeit in der Wolke) } – dieselben Formen, die gezeichnet werden */
  nebelBei(p) {
    const y = p.y - this.basis, N = this._nebel || (this._nebel = { dicht: 0, licht: 1 }); N.dicht = 0; N.licht = 1; if (!(y > -15)) return N; const auf = glatt(-15, 40, y);
    for (const w of this.liste) { if (w.dick < y) continue; const q = Math.hypot(p.x - w.x, p.z - w.z) / w.R; if (q > 0.95) continue; const oben = w.dick * (1 - 0.55 * q * q), d = auf * (1 - glatt(0.72, 0.95, q)) * (1 - glatt(oben - 50, oben + 10, y)) * Math.min(1, w.v * 1.4) * glatt(20, 120, w.dick); if (d > N.dicht) { N.dicht = d; N.licht = 0.72 + 0.28 * Math.min(1, y / Math.max(60, w.dick)); } }
    for (const Z of this.tuerme) { if (Z.hub < y) continue; const q = Math.hypot(p.x - Z.x, p.z - Z.z) / (Z.R * 1.55), f = y / Z.hub, rad = 1 - 0.42 * f ** 1.6, d = auf * (1 - glatt(0.88 * rad, 1.02 * rad, q)) * (1 - glatt(Z.hub - 250, Z.hub, y)) * Z.dichte * (1 - Z.aus * (1 - glatt(0.45, 0.85, f))); if (d > N.dicht) { N.dicht = d; N.licht = 0.24 + 0.7 * glatt(0.1, 1, f) + 0.25 * glatt(0.6, 1, q) * (1 - f); } }
    return N;
  }

  /** Wie viel sieht man von o aus durch die Wolken bis zum Punkt (x, y, z)? 1 = freie Sicht, 0 = nichts mehr. In der Wolke reicht der Blick rund 50 m */
  klarBis(o, x, y, z) {
    const unten = this.basis - 15; if (!(Math.max(o.y, y) > unten)) return 1; const hy = y - o.y, k = Math.abs(hy) > 0.01 ? (unten - o.y) / hy : -1;
    const a = o.y > unten ? 0 : Math.max(0, k), b = y > unten ? 1 : Math.min(1, k), d = Math.hypot(x - o.x, hy, z - o.z) * (b - a), n = Math.min(160, Math.max(3, Math.ceil(d / 60))), q = this._klar || (this._klar = { x: 0, y: 0, z: 0 }); let tief = 0;
    for (let i = 0; i < n && tief < 4; i++) { const t = a + (b - a) * (i + 0.5) / n; q.x = o.x + (x - o.x) * t; q.y = o.y + hy * t; q.z = o.z + (z - o.z) * t; tief += this.nebelBei(q).dicht * d / n / 50; } return Math.exp(-tief);
  }

  leeren() { this.stand.clear(); this.atmo = null; this.liste = []; this.tuerme = []; this.geo.instanceCount = 0; this.phase = 0; this.spar = 1; this.weite = WEIT_MAX; this.turmStand.clear(); this.turmOrt.clear(); this.flecken = []; this.schatten.leeren(); }

  // Fernwolken je Zelle des Weltrasters: Lage, Takt und Größe aus einem festen Würfel
  fernliste(atmo, t, kamPos, lage, liste) {
    if (!(lage.anteil > 0.02) || !atmo.feld) return;
    const F = atmo.feld, r = Math.ceil(this.fern / FERNZELLE), ci = Math.floor(kamPos.x / FERNZELLE), cj = Math.floor(kamPos.z / FERNZELLE), tt = atmo.uhrBei(t) * 3600, wo = atmo.tag.hoehenwind(lage.basis, atmo.stand.zi, atmo.stand.stunde);
    for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
      const z = zufall(((i * 73856093) ^ (j * 19349663)) >>> 0), x0 = (i + z()) * FERNZELLE, z0 = (j + z()) * FERNZELLE, d = Math.hypot(x0 - kamPos.x, z0 - kamPos.z);
      const los = z(), takt = 1300 + 1100 * z(), phase = z() * takt, st = z(); if (d > this.fern) continue;
      const rand = Math.max(Math.abs(x0 - F.mx), Math.abs(z0 - F.mz)) / (F.n * F.dx / 2); if (rand < 0.93 || atmo.echteWolken?.(x0, z0)) continue;       // dort stehen echte
      const h = this.H ? this.H.hoehe(x0, z0, 11) : 1000; if (!(h < lage.basis - 150)) continue;
      const hoch = Math.min(1, Math.max(0, (h - atmo.stand.zb) / 1100)); if (los > lage.anteil * (0.28 + 0.62 * hoch)) continue;
      const nr = Math.floor((tt + phase) / takt), a = (tt + phase) / takt - nr, voll = Math.min(1, a / 0.22) * Math.min(1, (1 - a) / 0.3); if (voll < 0.03) continue;
      const g = 0.65 + 0.8 * st; liste.push({ id: -(((i & 1023) * 1024 + (j & 1023)) * 8 + (nr & 7)) - 1e9, x: x0 + wo.x * a * takt * 0.4, z: z0 + wo.z * a * takt * 0.4, dick: lage.dick * g * Math.sqrt(voll), R: lage.R * g * (0.6 + 0.4 * voll), voll: voll * Math.min(1, (this.fern - d) / 4000) });
    }
  }

  // Alle 0,3 s neu aufbauen (Größe, Ballen, Reihenfolge), auf drei Bilder verteilt: Bestand – Ballen setzen – sortieren und übergeben. Dazwischen
  // zieht jede Wolke in jedem Bild mit ihrem eigenen Tempo weiter, ihr Schatten ebenso. Bis 31.12.2026 rückten beide nur alle 0,3 s vor (Ruckeln am Boden).
  aktualisiere(atmo, t, kamPos) {
    this.baue(atmo, t, kamPos);
    this.uniforms.seit.value = Math.min(2, Math.max(0, t - this.ballenZeit));
    if (!this.flecken.length) return this.schatten.leeren();
    // Wurfhöhe der Schatten sehr träge: Springt sie, springen alle Schatten zugleich
    const d = t - this.wurfZeit; this.wurfZeit = t; this.wurf = d >= 0 && d < 5 && this.wurf > 0 ? this.wurf + (this.wurfZiel - this.wurf) * (1 - Math.exp(-d / 20)) : this.wurfZiel;
    this.schatten.zeichne(this.flecken, this.wurf, kamPos, this.bodenHoehe, Math.min(2, Math.max(0, t - this.standZeit)));
  }

  baue(atmo, t, kamPos) {
    if (atmo !== this.atmo) { this.atmo = atmo; this.stand.clear(); this.turmStand.clear(); this.turmOrt.clear(); this.basis = NaN; this.wurf = NaN; this.naechste = 0; this.phase = 0; }
    if (this.phase === 1) { this.setzeBallen(kamPos); this.phase = 2; return; }
    if (this.phase === 2) { this.uebergebe(kamPos); this.phase = 0; return; }
    if (t < this.naechste && t >= this.naechste - 1) return;
    this.naechste = t + 0.3;
    const lage = atmo.wolkenlage(); if (!lage) { this.leeren(); return; }
    const erst = !(this.basis > 0), dt = erst ? 0.3 : Math.min(5, Math.max(0.01, t - this.standZeit)), zu = (T) => (erst ? 1 : 1 - Math.exp(-dt / T)); this.standZeit = t;
    this.basis = erst ? lage.basis : this.basis + (lage.basis - this.basis) * zu(30);
    const basis = this.basis;
    // Bestand: Das Strömungsfeld entsteht alle zwei Minuten neu, dabei springen Ort, Größe und Alter der Wolken im Modell. Eine echte Wolke springt
    // nicht: Sie folgt mit höchstens 4 m/s, wächst und vergeht über eine gute halbe Minute; hat sie sich vom Bart gelöst, treibt sie mit dem Wind
    // und rückt nur noch unmerklich (höchstens 1,5 m/s) nach, damit sie dort steht, wo der mitziehende Aufwind ist.
    const S = this.stand, da = new Set(), soll = atmo.wolken(t).filter((w) => Math.hypot(w.x - kamPos.x, w.z - kamPos.z) < this.fern), kv = zu(2), kg = zu(15); this.fernliste(atmo, t, kamPos, lage, soll);
    for (const s of S.values()) { s.x += s.vx * dt; s.z += s.vz * dt; }
    for (const w of soll) {
      da.add(w.id); let s = S.get(w.id);
      if (s) {
        const ux = (w.x - s.wx) / dt, uz = (w.z - s.wz) / dt, ex = w.x - s.x, ez = w.z - s.z, weg = Math.hypot(ex, ez); s.wx = w.x; s.wz = w.z; if (w.zieht === false) s.frei = true;
        if (!s.frei && weg > 300) { S.delete(w.id); S.set(`alt${this.geister++}`, s); s = null; }      // der Bart steht jetzt woanders: Die alte Wolke löst sich auf, dort wächst eine neue
        else {
          if (Math.hypot(ux, uz) < 30) { s.ux = ux; s.uz = uz; }
          const c = (s.frei ? Math.min(1.5, weg / 40) : Math.min(4, weg / 20)) / (weg + 1e-6), dv = w.voll - s.v; s.vx += (s.ux + ex * c - s.vx) * kv; s.vz += (s.uz + ez * c - s.vz) * kv;
          s.R += (w.R - s.R) * kg; s.dick += (w.dick - s.dick) * kg; s.v += Math.sign(dv) * Math.min(dt / 35, Math.abs(dv) * zu(4));
        }
      }
      if (!s) S.set(w.id, { id: w.id, x: w.x, z: w.z, wx: w.x, wz: w.z, ux: 0, uz: 0, vx: 0, vz: 0, frei: w.zieht === false, R: w.R, dick: w.dick, v: erst ? w.voll : 0 });
    }
    for (const [id, s] of S) if (!da.has(id)) { s.v -= dt / 40; if (s.v <= 0.02) S.delete(id); }
    let nah = 0; const liste = this.alle = []; for (const s of S.values()) if (s.v > 0.02 && s.dick > 12) { s.d = Math.hypot(s.x - kamPos.x, s.z - kamPos.z); liste.push(s); if (s.id > -1e9) nah++; }
    liste.sort((a, b) => a.d - b.d); this.zaehler = { nah, fern: liste.length - nah };
    // Bodenschatten: Höhe, aus der sie werfen, aus der mittleren Dicke der 16 nächsten; dünne Fetzen dämpfen nur
    this.liste = liste.slice(0, 40); const zug = this.zug = atmo.schauer?.zug, tuerme = this.tuerme = atmo.zellen(t).filter((Z) => Z.dichte > 0.02).map((Z) => ({ ...Z, vx: 0, vz: 0, d: Math.hypot(Z.x - kamPos.x, Z.z - kamPos.z) })).sort((a, b) => a.d - b.d);
    for (const Z of tuerme) { const o = this.turmOrt.get(Z.id); if (o && Math.hypot(Z.x - o.x, Z.z - o.z) < 30 * dt) { Z.vx = (Z.x - o.x) / dt; Z.vz = (Z.z - o.z) / dt; } }
    this.turmOrt.clear(); for (const Z of tuerme) this.turmOrt.set(Z.id, Z);
    const n16 = Math.min(16, liste.length); let hc = 0; for (let i = 0; i < n16; i++) hc += liste[i].dick;
    const boden = this.H?.hoehe(kamPos.x, kamPos.z, 11); this.bodenHoehe = boden > -400 ? boden : 800;
    const flecken = this.flecken = [], Uz = Math.hypot(zug?.x || 0, zug?.z || 0) || 1;
    for (const Z of tuerme) { const v = 0.8 * Z.R * Z.amboss / Uz; flecken.push({ x: Z.x, z: Z.z, vx: Z.vx, vz: Z.vz, saat: Z.id, r: Z.R * 1.6, dicht: Z.dichte * (1 - 0.75 * Z.aus) }); if (Z.amboss > 0.05) flecken.push({ x: Z.x + v * zug.x, z: Z.z + v * zug.z, vx: Z.vx, vz: Z.vz, saat: Z.id + 0.5, r: Z.R * (1.2 + 2.4 * Z.amboss), dicht: 0.75 * Z.dichte * Z.amboss }); }
    for (const w of liste) flecken.push({ x: w.x, z: w.z, vx: w.vx, vz: w.vz, saat: w.id, r: w.R * 0.85, dicht: Math.min(1, w.v * (0.35 + w.dick / 260)) });
    this.wurfZiel = basis + 0.3 * (n16 ? hc / n16 : 0);
    if (!erst) { this.phase = 1; return; }
    for (let i = 0; i < 16; i++) { this.setzeBallen(kamPos, true); const voll = this.anzahl / this.max; if (voll <= 0.95) break; if (this.spar < SPAR_MAX) this.spar = Math.min(SPAR_MAX, this.spar * Math.min(1.7, (voll / 0.85) ** 1.2)); else this.weite *= Math.max(0.7, (0.88 / voll) ** 0.7); }
    this.uebergebe(kamPos);
  }

  // Fassung eines Schauerturms nach Entfernung und Budget; ein Wechsel blendet über 3 s
  turmFassung(Z, sofort) {
    const ziel = Math.min(1, this.max / 6000) * Math.min(1, 7000 / (Z.d * this.spar + 1)); let s = this.turmStand.get(Z.id), i = 0; while (i < TURMFEIN.length - 1 && ziel < Math.sqrt(TURMFEIN[i] * TURMFEIN[i + 1])) i++;
    if (!s || sofort) this.turmStand.set(Z.id, s = { i, alt: i, m: 1 });
    else if (s.m < 1) s.m = Math.min(1, s.m + 0.1);
    else if (i !== s.i) { const g = Math.sqrt(TURMFEIN[Math.min(i, s.i)] * TURMFEIN[Math.min(i, s.i) + 1]); if (Math.abs(i - s.i) > 1 || Math.abs(ziel / g - 1) > 0.08) { s.alt = s.i; s.i = i; s.m = 0; } }
    s.da = true; return s;
  }

  setzeBallen(kamPos, sofort = false) {
    const basis = this.basis, lege = this.lege, zug = this.zug, spar = this.spar, W = this.fern * this.weite, sicht = (d) => 1 - glatt(0.75 * W, W, d); this.anzahl = 0;
    for (const Z of this.tuerme) { this.zx = Z.vx; this.zz = Z.vz; const s = this.turmFassung(Z, sofort), g = sicht(Z.d * 0.7); if (g < 0.02) continue; turmFlocken(Z, basis, zug, kamPos, TURMFEIN[s.i], g * glatt(0, 0.6, s.m), lege); if (s.m < 1) turmFlocken(Z, basis, zug, kamPos, TURMFEIN[s.alt], g * (1 - glatt(0.4, 1, s.m)), lege); }      // Türme sind hoch und bleiben weiter sichtbar
    for (const [id, s] of this.turmStand) { if (!s.da) this.turmStand.delete(id); s.da = false; }
    for (const w of this.alle) { this.zx = w.vx; this.zz = w.vz;
      // franse: Entstehende und zerfallende Wolken haben weiche, ausgefranste Ränder.
      // Was dazukommt oder wegfällt (g), wächst aus der Wolke heraus oder schrumpft in sie hinein; halbdurchsichtige Scheiben sähe man.
      // Vereinfachung mit der Entfernung: f1 kleine Quellen weg, f2 halb so viele Ballen, f3 nur noch ein Turm mit zwei Schultern
      const saat = (Math.abs(w.id) * 7919 + 13) | 0, R = w.R, Hc = Math.max(25, w.dick), dd = w.d * spar, f1 = glatt(3800, 5600, dd), f2 = glatt(8500, 12500, dd), f3 = glatt(17000, 27000, dd), deck = Math.min(1, 0.25 + w.dick / 160) * Math.min(1, w.v * 1.3) * sicht(w.d); if (deck < 0.02) continue;
      const franse = glatt(0.25, 0.85, w.v), ym = basis + Hc * 0.35, ballen = (x, h, zz, gr, d, saum, dreh, g) => { if (g > 0.03) lege(x, basis + h, zz, gr * (0.3 + 0.7 * g), Hc, d * deck * Math.min(1, g * 4) + 2 * (dreh & 15), saum * franse, w.x, ym, w.z, R); };
      // Unterseite: eine große und zwei kleinere versetzte Flächen (unregelmäßiger Umriss). Von unten liegt sie vor allem anderen.
      const dreh = wurf(saat, 0) * 6.283;
      for (let i = 0; i < 3; i++) { const g = i ? 1 - f2 : 1; if (g < 0.03) break; const a = dreh + i * 2.1, r = i ? R * 0.42 : 0; lege(w.x + Math.cos(a) * r, basis + 2 + i, w.z + Math.sin(a) * r, R * (i ? 0.75 + 0.15 * wurf(saat, i) : 1.15), Hc, deck * 0.9 * g, -1, w.x, ym, w.z, R); }
      // Sockel: große, weiche Ballen knapp über der flachen Basis (goldener Winkel füllt die Fläche gleichmäßig). Ihre Zahl ist krumm: Der äußerste blendet auf
      const grS = Math.min(R * 0.55, 60 + Hc * 0.55), nS = ((4 + 2.2 * (R / grS) ** 2) * (1 - 0.4 * f1) * (1 - f2) + 2 * f2) * (1 - 0.3 * f3);
      for (let i = 0; i < nS; i++) { const a = i * 2.39996 + dreh, r = R * 0.74 * Math.sqrt((i + 0.4) / nS) * (0.92 + 0.16 * wurf(saat, 10 + i * 3)); ballen(w.x + Math.cos(a) * r, grS * (0.34 + 0.14 * wurf(saat, 11 + i * 3)), w.z + Math.sin(a) * r, grS * (0.85 + 0.3 * wurf(saat, 12 + i * 3)) * (1 + 0.5 * f3), 0.95, 0.15, i * 5, Math.min(1, nS - i)); }
      // Türme: überlappende Ballen, nach oben kleiner; der höchste steht nahe der Mitte
      const nT = Math.round(3 + 3 * wurf(saat, 5));
      for (let i = 0; i < nT; i++) {
        const gT = i > 2 ? 1 - f2 : 1; if (gT < 0.03) break; const j = 1000 + i * 1000;
        const a = wurf(saat, j) * 6.283, r = R * (i ? 0.25 + 0.42 * wurf(saat, j + 1) : 0.12 * wurf(saat, j + 1)), hoehe = Hc * (i ? (1 - 0.6 * (r / R) ** 2) * (0.6 + 0.35 * wurf(saat, j + 2)) : 1), breit = Math.min(R * (i ? 0.44 + 0.14 * wurf(saat, j + 3) : 0.6), 40 + hoehe * 0.65) * (1 + (i ? 0.5 : 0.3) * f3);
        let x = w.x + Math.cos(a) * r, zz = w.z + Math.sin(a) * r, h = breit * 0.45;
        for (let k = 0; k < 14; k++) {
          const t = Math.min(1, h / hoehe), gr = breit * (1 - 0.48 * t * t), neu = k ? (hoehe - h - gr * 0.6) / (gr * 0.45) : 1; if (neu <= 0) break;
          const g = gT * Math.min(1, neu) * (i && k ? 1 - f3 : 1), q0 = j + 10 + k * 20; ballen(x, h, zz, gr * (1 + 0.12 * f2), 0.95, 0.35 + 0.4 * t, i * 5 + k * 3, k & 1 ? g * (1 - f2) : g);
          // kleinere Quellen auf der Außenseite (Blumenkohl)
          for (let q = 0; q < 3; q++) { const gq = g * (q === 0 && !(k & 1) ? 1 - f2 : 1 - f1); if (gq < 0.03) continue; const m = q0 + 2 + q * 4, b = wurf(saat, m) * 6.283, s = gr * (0.36 + 0.22 * wurf(saat, m + 1)), d = gr * (0.62 + 0.2 * wurf(saat, m + 2)) * (0.35 + 0.65 * gq); ballen(x + Math.cos(b) * d, h + gr * (wurf(saat, m + 3) * 0.75 - 0.1), zz + Math.sin(b) * d, s, 0.9, 0.75 + 0.25 * t, i * 5 + k * 3 + q * 7 + 1, gq); }
          h += gr * 0.62; x += (wurf(saat, q0) - 0.5) * gr * 0.5; zz += (wurf(saat, q0 + 1) - 0.5) * gr * 0.5;
        }
      }
    }
    if (!sofort) { const voll = this.anzahl / this.max; const q = voll > 1.1 ? 1.05 : 1.015; if (voll > 0.97) { if (this.spar < SPAR_MAX) this.spar *= q; else this.weite /= q; } else if (voll < 0.86) { if (this.weite < WEIT_MAX) this.weite = Math.min(WEIT_MAX, this.weite * 1.01); else if (this.spar > 1) this.spar = Math.max(1, this.spar * 0.99); } }
  }

  // von hinten nach vorn (Mischen der Durchsichtigkeit): Fachsortierung nach der Wurzel der Entfernung, auf 1 km genau auf 0,3 m
  uebergebe(kamPos) {
    const fl = this.fl, n = Math.min(this.max, this.anzahl), key = this.schluessel, topf = this.topf.fill(0), reihe = this.reihe, unter = kamPos.y < this.basis ? -1.25 : 1.25; this.uniforms.basis.value = this.basis;
    for (let i = 0, f = 0; i < n; i++, f += 13) {
      const d = fl[f + 6] < -0.5 ? Math.max(0, Math.hypot(fl[f + 7] - kamPos.x, fl[f + 8] - kamPos.y, fl[f + 9] - kamPos.z) + unter * fl[f + 10]) : Math.hypot(fl[f] - kamPos.x, fl[f + 1] - kamPos.y, fl[f + 2] - kamPos.z);
      const q = 65535 - (Math.min(65535, Math.sqrt(d) * 210) | 0); key[i] = q; topf[q + 1]++;
    }
    for (let i = 1; i <= 65536; i++) topf[i] += topf[i - 1];
    for (let i = 0; i < n; i++) reihe[topf[key[i]]++] = i;
    const M = this.mitte, E = this.werte, Q = this.wolke, Z = this.zuege; this.ballenZeit = this.standZeit;
    for (let k = 0, a = 0, b = 0; k < n; k++, a += 3, b += 4) {
      const i = reihe[k] * 13; Z[2 * k] = fl[i + 11]; Z[2 * k + 1] = fl[i + 12]; M[a] = fl[i]; M[a + 1] = fl[i + 1]; M[a + 2] = fl[i + 2]; E[b] = fl[i + 3]; E[b + 1] = fl[i + 4]; E[b + 2] = fl[i + 5]; E[b + 3] = fl[i + 6]; Q[b] = fl[i + 7]; Q[b + 1] = fl[i + 8]; Q[b + 2] = fl[i + 9]; Q[b + 3] = fl[i + 10];
    }
    this.geo.instanceCount = n; const A = this.geo.attributes; for (const [x, w] of [[A.iMitte, 3], [A.iWerte, 4], [A.iWolke, 4], [A.iZug, 2]]) { x.clearUpdateRanges(); x.addUpdateRange(0, n * w); x.needsUpdate = true; }
  }
}
