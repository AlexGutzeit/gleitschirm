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
import * as THREE from "../../vendor/three.module.js";
import { dunstTonGLSL } from "./himmel.js";
import { WolkenSchatten } from "./wolkenschatten.js";
import { zufall, glatt } from "../kern/mathe.js";
import { turmFlocken, SCHAUER_AB } from "./wetterbild.js";

const MAX_FLOCKEN = 6000, FERNZELLE = 1700;

const VERT = /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 iMitte;
attribute vec4 iWerte;        // Größe, Wolkenhöhe über der Basis, Deckkraft (+ 2 · Drehung 0…15), Saum (0 Kern … 1 äußere Quelle; −1 = flache Unterseite; −0,25 = Eis)
attribute vec4 iWolke;        // Mitte der ganzen Wolke (x, y, z) und ihr Radius
varying vec2 vUv;
varying vec2 vTex;             // Flockenbild je Quelle anders gedreht, sonst sieht man überall denselben Umriss
varying vec4 vWerte;
varying vec4 vWolke;
varying vec3 vWelt;
void main() {
  vUv = uv;
  vWerte = iWerte; vWolke = iWolke;
  float dreh = floor(iWerte.z * 0.5); vWerte.z = iWerte.z - 2.0 * dreh; dreh *= 2.39996;
  vTex = mat2(cos(dreh), sin(dreh), -sin(dreh), cos(dreh)) * (uv - 0.5) + 0.5;
  vec3 rechts = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 oben = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 p = iMitte + (iWerte.w < -0.5 ? vec3(position.x, 0.0, position.y) : rechts * position.x + oben * position.y) * iWerte.x;
  vWelt = p;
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
    c = mix(c, dunstTon(sicht), 1.0 - exp(-length(vWelt - cameraPosition) / (dunstWeite * 1.6)));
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
  c = mix(c, dunstTon(sicht), 1.0 - exp(-length(vWelt - cameraPosition) / (dunstWeite * 1.6)));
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
    this.mitte = new Float32Array(MAX * 3); this.werte = new Float32Array(MAX * 4); this.wolke = new Float32Array(MAX * 4);
    geo.setAttribute("iMitte", new THREE.InstancedBufferAttribute(this.mitte, 3));
    geo.setAttribute("iWolke", new THREE.InstancedBufferAttribute(this.wolke, 4));
    geo.setAttribute("iWerte", new THREE.InstancedBufferAttribute(this.werte, 4));
    geo.instanceCount = 0;
    this.uniforms = { flocke: { value: flockenTextur() }, basis: { value: 2500 }, sonneRichtung: licht.sonneRichtung, sonneFarbe: licht.sonneFarbe,
      himmelFarbe: licht.himmelFarbe, zenitFarbe: licht.zenitFarbe, sonneFrei: licht.sonneFrei, dunstFarbe: licht.dunstFarbe, dunstWeite: licht.dunstWeite, blitz: { value: new THREE.Vector4() } };
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms, transparent: true, depthWrite: false }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
    szene.add(this.mesh);
    this.geo = geo; this.naechste = 0; this.licht = licht; this.liste = []; this.tuerme = [];
    this.schatten = new WolkenSchatten(renderer, licht);
    this._fl = []; this._ord = []; this._dist = new Float32Array(MAX);
  }

  deckungBei(p) { return this.schatten.deckungBei(p); }        // für Licht auf Schirm und Pilot

  /** Nebel an einem Weltpunkt: { dicht 0…1, licht (Helligkeit in der Wolke) } – dieselben Formen, die gezeichnet werden */
  nebelBei(p) {
    const y = p.y - this.basis, N = this._nebel || (this._nebel = { dicht: 0, licht: 1 }); N.dicht = 0; N.licht = 1; if (!(y > -15)) return N; const auf = glatt(-15, 40, y);
    for (const w of this.liste) { if (w.dick < y) continue; const q = Math.hypot(p.x - w.x, p.z - w.z) / w.R; if (q > 0.95) continue; const oben = w.dick * (1 - 0.55 * q * q), d = auf * (1 - glatt(0.72, 0.95, q)) * (1 - glatt(oben - 50, oben + 10, y)) * Math.min(1, w.v * 1.4) * glatt(20, 120, w.dick); if (d > N.dicht) { N.dicht = d; N.licht = 0.72 + 0.28 * Math.min(1, y / Math.max(60, w.dick)); } }
    for (const Z of this.tuerme) { if (Z.hub < y) continue; const q = Math.hypot(p.x - Z.x, p.z - Z.z) / (Z.R * 1.55), f = y / Z.hub, rad = 1 - 0.42 * f ** 1.6, d = auf * (1 - glatt(0.88 * rad, 1.02 * rad, q)) * (1 - glatt(Z.hub - 250, Z.hub, y)) * Z.dichte * (1 - Z.aus * (1 - glatt(0.45, 0.85, f))); if (d > N.dicht) { N.dicht = d; N.licht = 0.24 + 0.7 * glatt(0.1, 1, f) + 0.25 * glatt(0.6, 1, q) * (1 - f); } }
    return N;
  }

  leeren() { this.stand.clear(); this.atmo = null; this.liste = []; this.tuerme = []; this.geo.instanceCount = 0; this.schatten.leeren(); }

  // Fernwolken je Zelle des Weltrasters: Lage, Takt und Größe aus einem festen Würfel
  fernliste(atmo, t, kamPos, lage, liste) {
    if (!(lage.anteil > 0.02) || !atmo.feld) return;
    const F = atmo.feld, r = Math.ceil(this.fern / FERNZELLE), ci = Math.floor(kamPos.x / FERNZELLE), cj = Math.floor(kamPos.z / FERNZELLE), tt = atmo.uhrBei(t) * 3600, wo = atmo.tag.hoehenwind(lage.basis, atmo.stand.zi);
    for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
      const z = zufall(((i * 73856093) ^ (j * 19349663)) >>> 0), x0 = (i + z()) * FERNZELLE, z0 = (j + z()) * FERNZELLE, d = Math.hypot(x0 - kamPos.x, z0 - kamPos.z);
      const los = z(), takt = 1300 + 1100 * z(), phase = z() * takt, st = z(); if (d > this.fern) continue;
      const rand = Math.max(Math.abs(x0 - F.mx), Math.abs(z0 - F.mz)) / (F.n * F.dx / 2); if (rand < 0.93) continue;       // dort stehen echte
      const h = this.H ? this.H.hoehe(x0, z0, 11) : 1000; if (!(h < lage.basis - 150)) continue;
      const hoch = Math.min(1, Math.max(0, (h - atmo.stand.zb) / 1100)); if (los > lage.anteil * (0.28 + 0.62 * hoch)) continue;
      const nr = Math.floor((tt + phase) / takt), a = (tt + phase) / takt - nr, voll = Math.min(1, a / 0.22) * Math.min(1, (1 - a) / 0.3); if (voll < 0.03) continue;
      const g = 0.65 + 0.8 * st; liste.push({ id: -(((i & 1023) * 1024 + (j & 1023)) * 8 + (nr & 7)) - 1, x: x0 + wo.x * a * takt * 0.4, z: z0 + wo.z * a * takt * 0.4, dick: lage.dick * g * Math.sqrt(voll), R: lage.R * g * (0.6 + 0.4 * voll), v: voll * Math.min(1, (this.fern - d) / 4000), d });
    }
  }

  // alle 0,3 s neu aufbauen (die Wolken ziehen mit dem Wind und wachsen)
  aktualisiere(atmo, t, kamPos) {
    if (atmo !== this.atmo) { this.atmo = atmo; this.stand.clear(); this.basis = NaN; this.naechste = 0; }
    if (t < this.naechste && t >= this.naechste - 1) return;
    this.naechste = t + 0.3;
    const lage = atmo.wolkenlage(); if (!lage) { this.leeren(); return; }
    const erst = !(this.basis > 0), k = erst ? 1 : 0.05;                       // Übergänge über ≈ 6 s (auch wenn das Strömungsfeld neu gerechnet wurde)
    this.basis = erst ? lage.basis : this.basis + (lage.basis - this.basis) * 0.03;
    const basis = this.basis; this.uniforms.basis.value = basis;
    const S = this.stand, da = new Set();
    for (const w of atmo.wolken(t)) { da.add(w.id); const s = S.get(w.id); if (s) { s.x += (w.x - s.x) * 0.15; s.z += (w.z - s.z) * 0.15; s.R += (w.R - s.R) * k * 2; s.dick += (w.dick - s.dick) * k * 2; s.v += (w.voll - s.v) * k * 2; } else S.set(w.id, { id: w.id, x: w.x, z: w.z, R: w.R, dick: w.dick, v: erst ? w.voll : 0 }); }
    for (const [id, s] of S) if (!da.has(id)) { s.v -= 0.04; if (s.v <= 0.02) S.delete(id); }
    const liste = []; for (const s of S.values()) if (s.v > 0.02 && s.dick > 12) { s.d = Math.hypot(s.x - kamPos.x, s.z - kamPos.z); liste.push(s); }
    const nah = liste.length; this.fernliste(atmo, t, kamPos, lage, liste);
    liste.sort((a, b) => a.d - b.d); this.zaehler = { nah, fern: liste.length - nah };
    // Bodenschatten: Höhe, aus der sie werfen, aus der mittleren Dicke der 16 nächsten; dünne Fetzen dämpfen nur
    this.liste = liste.slice(0, 40); const zug = atmo.schauer?.zug, tuerme = this.tuerme = atmo.zellen(t).filter((Z) => Z.dichte > 0.02).map((Z) => ({ ...Z, d: Math.hypot(Z.x - kamPos.x, Z.z - kamPos.z) })).sort((a, b) => a.d - b.d);
    const n16 = Math.min(16, liste.length); let hc = 0; for (let i = 0; i < n16; i++) hc += liste[i].dick;
    const boden = this.H?.hoehe(kamPos.x, kamPos.z, 11);
    const flecken = [], Uz = Math.hypot(zug?.x || 0, zug?.z || 0) || 1;
    for (const Z of tuerme) { const v = 0.8 * Z.R * Z.amboss / Uz; flecken.push({ x: Z.x, z: Z.z, r: Z.R * 1.6, dicht: Z.dichte * (1 - 0.75 * Z.aus) }); if (Z.amboss > 0.05) flecken.push({ x: Z.x + v * zug.x, z: Z.z + v * zug.z, r: Z.R * (1.2 + 2.4 * Z.amboss), dicht: 0.75 * Z.dichte * Z.amboss }); }
    for (const w of liste) flecken.push({ x: w.x, z: w.z, r: w.R * 0.85, dicht: Math.min(1, w.v * (0.35 + w.dick / 260)) });
    this.schatten.zeichne(flecken, basis + 0.3 * (n16 ? hc / n16 : 0), kamPos, boden > -400 ? boden : 800);
    // Flocken: x, y, z, Größe, Hc, Deckkraft, Saum, Wolke (x, y, z, R)
    const fl = this._fl; fl.length = 0;
    const menge = Math.min(1, this.max / 6000); for (const Z of tuerme) { if (fl.length > this.max * 11 * 0.55) break; turmFlocken(Z, basis, zug, kamPos, Math.max(0.3, menge * (Z.d < 7000 ? 1 : Z.d < 14000 ? 0.75 : Z.d < 25000 ? 0.5 : 0.3)), fl); }
    for (const w of liste) {
      if (fl.length >= this.max * 11) break;
      const z = zufall(Math.abs(w.id) * 7919 + 13), R = w.R, Hc = Math.max(25, w.dick), weit = w.d < 4500 ? 0 : w.d < 10000 ? 1 : 2, deck = Math.min(1, 0.25 + w.dick / 160) * Math.min(1, w.v * 1.3);
      const ym = basis + Hc * 0.35, ballen = (x, h, zz, gr, d, saum, dreh = 0) => fl.push(x, basis + h, zz, gr, Hc, d * deck + 2 * (dreh & 15), saum, w.x, ym, w.z, R);
      // Unterseite: eine große und zwei kleinere versetzte Flächen (unregelmäßiger Umriss). Von unten liegt sie vor allem anderen.
      const dreh = z() * 6.283;
      for (let i = 0; i < (weit === 2 ? 1 : 3); i++) { const a = dreh + i * 2.1, r = i ? R * 0.42 : 0; fl.push(w.x + Math.cos(a) * r, basis + 2 + i, w.z + Math.sin(a) * r, R * (i ? 0.75 + 0.15 * z() : 1.15), Hc, deck * 0.9, -1, w.x, ym, w.z, R); }
      // Sockel: große, weiche Ballen knapp über der flachen Basis (goldener Winkel füllt die Fläche gleichmäßig)
      const grS = Math.min(R * 0.55, 60 + Hc * 0.55), nS = weit === 2 ? 2 : Math.round((weit ? 0.6 : 1) * (4 + 2.2 * (R / grS) ** 2));
      for (let i = 0; i < nS; i++) { const a = i * 2.39996 + dreh, r = R * 0.74 * Math.sqrt((i + 0.4) / nS) * (0.92 + 0.16 * z()); ballen(w.x + Math.cos(a) * r, grS * (0.34 + 0.14 * z()), w.z + Math.sin(a) * r, grS * (0.85 + 0.3 * z()), 0.95, 0.15, i * 5); }
      // Türme: überlappende Ballen, nach oben kleiner; der höchste steht nahe der Mitte
      const nT = weit === 2 ? 3 : Math.round((weit ? 3 : 3) + 3 * z());
      for (let i = 0; i < nT; i++) {
        const a = z() * 6.283, r = R * (i ? 0.25 + 0.42 * z() : 0.12 * z()), hoehe = Hc * (i ? (1 - 0.6 * (r / R) ** 2) * (0.6 + 0.35 * z()) : 1), breit = Math.min(R * (i ? 0.44 + 0.14 * z() : 0.6), 40 + hoehe * 0.65);
        let x = w.x + Math.cos(a) * r, zz = w.z + Math.sin(a) * r, h = breit * 0.45;
        for (let k = 0; k < 14; k++) {
          const t = Math.min(1, h / hoehe), gr = breit * (1 - 0.48 * t * t); if (h + gr * 0.6 > hoehe && k) break;
          ballen(x, h, zz, gr, 0.95, 0.35 + 0.4 * t, i * 5 + k * 3);
          // kleinere Quellen auf der Außenseite (Blumenkohl)
          const nQ = weit ? (weit === 1 && k % 2 === 0 ? 1 : 0) : 3; for (let q = 0; q < nQ; q++) { const b = z() * 6.283, s = gr * (0.36 + 0.22 * z()), d = gr * (0.62 + 0.2 * z()); ballen(x + Math.cos(b) * d, h + gr * (z() * 0.75 - 0.1), zz + Math.sin(b) * d, s, 0.9, 0.75 + 0.25 * t, i * 5 + k * 3 + q * 7 + 1); }
          h += gr * (weit === 2 ? 0.95 : 0.62); x += (z() - 0.5) * gr * 0.5; zz += (z() - 0.5) * gr * 0.5;
        }
      }
    }
    // von hinten nach vorn (Mischen der Durchsichtigkeit)
    const n = Math.min(this.max, Math.floor(fl.length / 11)), ord = this._ord, dist = this._dist;
    ord.length = n;
    for (let i = 0; i < n; i++) { ord[i] = i; const f = i * 11;
      if (fl[f + 6] < -0.5) { const d = Math.max(0, Math.hypot(fl[f + 7] - kamPos.x, fl[f + 8] - kamPos.y, fl[f + 9] - kamPos.z) + (kamPos.y < basis ? -1.25 : 1.25) * fl[f + 10]); dist[i] = d * d + fl[f + 1] * 1e-3; }
      else dist[i] = (fl[f] - kamPos.x) ** 2 + (fl[f + 1] - kamPos.y) ** 2 + (fl[f + 2] - kamPos.z) ** 2; }
    ord.sort((a, b) => dist[b] - dist[a]);
    for (let k = 0; k < n; k++) {
      const i = ord[k] * 11;
      this.mitte[k * 3] = fl[i]; this.mitte[k * 3 + 1] = fl[i + 1]; this.mitte[k * 3 + 2] = fl[i + 2];
      this.werte[k * 4] = fl[i + 3]; this.werte[k * 4 + 1] = fl[i + 4]; this.werte[k * 4 + 2] = fl[i + 5]; this.werte[k * 4 + 3] = fl[i + 6];
      this.wolke[k * 4] = fl[i + 7]; this.wolke[k * 4 + 1] = fl[i + 8]; this.wolke[k * 4 + 2] = fl[i + 9]; this.wolke[k * 4 + 3] = fl[i + 10];
    }
    this.geo.instanceCount = n;
    this.geo.attributes.iMitte.needsUpdate = true; this.geo.attributes.iWerte.needsUpdate = true; this.geo.attributes.iWolke.needsUpdate = true;
  }
}
