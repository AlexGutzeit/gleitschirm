// bauwerke.js – besondere Bauwerke Bauteil für Bauteil: Schlösser aus den „building:part“-Umrissen von OpenStreetMap, dazu die Marienbrücke
// (bauwerke.json, werkzeug/bauwerke.mjs, © OpenStreetMap-Mitwirkende, ODbL). Grundriss, Höhen und Dachformen sind echt; Fensterteilung,
// Gesimse, Zinnen und Farben sind nach dem allgemeinen Eindruck gewählt [A]. Weithin sichtbar, deshalb nicht an die Hauskacheln gebunden.
import * as THREE from "../../vendor/three.module.js";
import { VERT, FRAG, FRAG_SCHATTEN, Puffer } from "./haeuser.js";
import { flaeche, ebenen, hoch } from "../kern/umriss.js";
import { schalteSchlag } from "./schlagschatten.js";

const WEIT = 32000, HAUS = 8, TURM = 9, GLATT = 10;                    // Sichtweite (m); Wandarten im Shader
const farbe = (h) => [0, 2, 4].map((k) => parseInt(h.slice(k, k + 2), 16) / 255), heller = (f, k) => f.map((x) => Math.min(1, x * k));

/** Umriss (im Sinn von flaeche > 0) um r nach außen versetzen, Ecken auf Gehrung (höchstens 2,2 r) */
function versetze(P, r) {
  const n = P.length, N = P.map((p, i) => { const q = P[(i + 1) % n], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[1] - p[1]) / l, -(q[0] - p[0]) / l]; });
  return P.map((p, i) => { const a = N[(i + n - 1) % n], b = N[i], mx = a[0] + b[0], mz = a[1] + b[1], m2 = mx * mx + mz * mz, k = Math.min(2 / Math.max(m2, 1e-3), 2.2 / Math.sqrt(Math.max(m2, 1e-3))); return [p[0] + mx * k * r, p[1] + mz * k * r]; });
}
/** Teil des Umrisses, über dem Ebene i die unterste ist */
function schneide(P, E, i) {
  let Q = P; const [a, b, c] = E[i];
  E.forEach(([p, q, r], j) => {
    if (j === i || !Q.length) return; const d = Q.map(([x, z]) => (p - a) * x + (q - b) * z + r - c), N = [];
    Q.forEach((v, k) => { const l = (k + 1) % Q.length, da = d[k], db = d[l]; if (da >= 0) N.push(v); if (da >= 0 !== db >= 0) { const s = da / (da - db); N.push([v[0] + (Q[l][0] - v[0]) * s, v[1] + (Q[l][1] - v[1]) * s]); } }); Q = N;
  });
  return Q;
}
const decke = (pf, P, y, n, F, S, B, w = (p) => [p[1], 0, 0, 0]) => { const V = P.map(([x, z]) => new THREE.Vector2(x, z)); for (const d of THREE.ShapeUtils.triangulateShape(V, [])) pf.dreieck(...d.map((i) => [P[i][0], y(P[i]), P[i][1]]), n, F, ...d.map((i) => w(P[i])), S, B); };
/** Ring aus senkrechten Flächen (Gesims, Brüstung) mit Deckel und Boden */
function reif(pf, P, r0, r1, y0, y1, F, B) {
  const A = versetze(P, r1), I = versetze(P, r0), n = P.length, S = [GLATT, 4, 0.5];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, a = A[i], b = A[j], c = I[j], d = I[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, N = [(b[1] - a[1]) / L, 0, -(b[0] - a[0]) / L], w = (u, v) => [u, v, L, 1e3], q = (p, y) => [p[0], y, p[1]];
    pf.viereck(q(a, y0), q(b, y0), q(b, y1), q(a, y1), N, F, w(0, y0), w(L, y0), w(L, y1), w(0, y1), S, B); pf.viereck(q(a, y1), q(b, y1), q(c, y1), q(d, y1), [0, 1, 0], F, w(0, y1), w(L, y1), w(L, y1), w(0, y1), S, B); pf.viereck(q(a, y0), q(b, y0), q(c, y0), q(d, y0), [0, -1, 0], F, w(0, y0), w(L, y0), w(L, y0), w(0, y0), S, B);
    if (r0 > -0.6 && r0 < 0) pf.viereck(q(d, y0), q(c, y0), q(c, y1), q(d, y1), [-N[0], 0, -N[2]], F, w(0, y0), w(L, y0), w(L, y1), w(0, y1), S, B);
  }
}
function quader(pf, m, u, l, b, h, F, B, art = GLATT) {      // m Mitte unten, u Einheitsrichtung (x, z), Länge, Breite, Höhe
  const e = (s, t, y) => [m[0] + u[0] * s * l / 2 - u[1] * t * b / 2, m[1] + y * h, m[2] + u[1] * s * l / 2 + u[0] * t * b / 2], S = [art, 4, 0.5], w = [0, 0, 1, 1e3], f = (A, C, D, E2, N) => pf.viereck(A, C, D, E2, N, F, w, w, w, w, S, B);
  f(e(-1, 1, 0), e(1, 1, 0), e(1, 1, 1), e(-1, 1, 1), [-u[1], 0, u[0]]); f(e(-1, -1, 0), e(1, -1, 0), e(1, -1, 1), e(-1, -1, 1), [u[1], 0, -u[0]]); f(e(1, -1, 0), e(1, 1, 0), e(1, 1, 1), e(1, -1, 1), [u[0], 0, u[1]]); f(e(-1, -1, 0), e(-1, 1, 0), e(-1, 1, 1), e(-1, -1, 1), [-u[0], 0, -u[1]]); f(e(-1, -1, 1), e(1, -1, 1), e(1, 1, 1), e(-1, 1, 1), [0, 1, 0]);
}
/** Stab mit quadratischem Querschnitt zwischen zwei Punkten (Fachwerk, Geländer) */
function stab(pf, a, b, d, F, B) {
  const A = new THREE.Vector3(...a), D = new THREE.Vector3(...b).sub(A).normalize(), X = Math.abs(D.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0), s = new THREE.Vector3().crossVectors(D, X).normalize(), t = new THREE.Vector3().crossVectors(s, D), S = [GLATT, 4, 0.5], w = [0, 0, 1, 1e3];
  for (const [p, q] of [[s, t], [t, s], [s.clone().negate(), t], [t.clone().negate(), s]]) { const e = (o, k) => [0, 1, 2].map((i) => o[i] + (p.getComponent(i) + q.getComponent(i) * k) * d / 2); pf.viereck(e(a, -1), e(b, -1), e(b, 1), e(a, 1), p.toArray(), F, w, w, w, w, S, B); }
}
function bauteil(pf, t, B) {
  const P = []; for (let i = 0; i < t.p.length; i += 2) P.push([t.p[i], t.p[i + 1]]);
  const A = flaeche(P), W = farbe(t.wand), D = farbe(t.dachf), hof = t.stil === "hof", kegel = t.dach === "kegel", E = kegel ? [[0, 0, t.o]] : ebenen(t, P), sockel = Math.max(0, t.u), n = P.length;
  const stock = (t.o - sockel) / Math.max(1, Math.round((t.o - sockel) / 4.4)), art = hof || A < 6 ? GLATT : t.stil === "turm" ? TURM : HAUS, umfang = P.reduce((s, p, i) => s + Math.hypot(p[0] - P[(i + 1) % n][0], p[1] - P[(i + 1) % n][1]), 0);
  // Wände; an Knicken der Dachlinie (First, Grat) geteilt
  let lauf = 0;
  for (let i = 0; i < n; i++) {
    const [x0, z0] = P[i], [x1, z1] = P[(i + 1) % n], L = Math.hypot(x1 - x0, z1 - z0); if (L < 0.02) continue; const N = [(z1 - z0) / L, 0, -(x1 - x0) / L], T = [0, 1];
    for (let a = 0; a < E.length; a++) for (let b = a + 1; b < E.length; b++) { const g = (x, z) => (E[a][0] - E[b][0]) * x + (E[a][1] - E[b][1]) * z + E[a][2] - E[b][2], p = g(x0, z0), q = g(x1, z1); if (p * q < 0) T.push(p / (p - q)); }
    T.sort((a, b) => a - b); const rund = art === TURM, U = (s) => (rund ? lauf + s * L : s * L), LL = rund ? umfang : L, S = [art, stock, i / n];
    for (let k = 0; k + 1 < T.length; k++) {
      if (T[k + 1] - T[k] < 1e-4) continue; const e = [T[k], T[k + 1]].map((s) => { const x = x0 + (x1 - x0) * s, z = z0 + (z1 - z0) * s; return { x, z, y: Math.max(t.u, kegel ? t.o : hoch(E, x, z)), u: U(s) }; });
      const [a, b] = e; pf.viereck([a.x, t.u, a.z], [b.x, t.u, b.z], [b.x, b.y, b.z], [a.x, a.y, a.z], N, W, [a.u, t.u - sockel, LL, a.y - sockel], [b.u, t.u - sockel, LL, b.y - sockel], [b.u, b.y - sockel, LL, b.y - sockel], [a.u, a.y - sockel, LL, a.y - sockel], S, B);
    }
    lauf += L;
  }
  const mitte = [P.reduce((s, p) => s + p[0], 0) / n, P.reduce((s, p) => s + p[1], 0) / n];
  // Dach mit kleinem Überstand
  if (kegel) {
    const Q = versetze(P, 0.35), spitze = [mitte[0], t.f, mitte[1]], steil = t.f - t.o;
    for (let i = 0; i < n; i++) { const a = Q[i], b = Q[(i + 1) % n], nx = b[1] - a[1], nz = -(b[0] - a[0]), l = Math.hypot(nx, nz) || 1, r = Math.hypot(a[0] - mitte[0], a[1] - mitte[1]), h = Math.hypot(steil, r), y0 = t.o - 0.25; pf.dreieck([a[0], y0, a[1]], [b[0], y0, b[1]], spitze, [nx / l * steil / h, r / h, nz / l * steil / h], D, [0, 0, 0, 0], [0, 0, 0, 0], [steil, 0, 0, 0], [0, 0, 0.5], B); }
    if (A > 10) stab(pf, [mitte[0], t.f - 0.3, mitte[1]], [mitte[0], t.f + 1.8, mitte[1]], 0.14, [0.62, 0.5, 0.26], B);
  } else {
    const Q = E.length > 1 || t.dach === "skillion" ? versetze(P, 0.3) : P;
    E.forEach(([a, b, c], i) => { const V = E.length > 1 ? schneide(Q, E, i) : Q; if (V.length < 3) return; const l = Math.hypot(a, 1, b); decke(pf, V, ([x, z]) => a * x + b * z + c + (E.length > 1 ? 0.04 : 0), [-a / l, 1 / l, -b / l], D, [hof ? GLATT : 0, 0, 0.5], B, ([x, z]) => [a * x + b * z + c, 0, 0, 1e3]); });
  }
  // Unterseite schwebender Teile: kleine Erker auf einer Konsole, große eben
  if (t.u > 0) { if (A < 20) for (let i = 0; i < n; i++) { const a = P[i], b = P[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; pf.dreieck([a[0], t.u, a[1]], [b[0], t.u, b[1]], [mitte[0], t.u - Math.sqrt(A) * 1.1, mitte[1]], [(b[1] - a[1]) / l * 0.8, -0.6, -(b[0] - a[0]) / l * 0.8], W, [0, 1, 1, 1e3], [0, 1, 1, 1e3], [0, 1, 1, 1e3], [GLATT, 4, 0.5], B); } else decke(pf, P, () => t.u, [0, -1, 0], W, [GLATT, 4, 0.5], B); }
  if (t.tor) torbogen(pf, t.tor, heller(W, 1.08), B);
  if (hof || A < 6) return;
  // Gesims unter der Traufe, Zinnen auf flachen Dächern
  const hell = heller(W, 1.05); reif(pf, P, 0, t.stil === "turm" ? 0.32 : 0.24, t.o - 0.95, t.o - 0.35, hell, B);
  if (t.dach === "flat" && t.o > 9) {
    reif(pf, P, -0.35, 0.3, t.f - 0.35, t.f + 0.35, hell, B); const Q = versetze(P, 0.05);
    for (let i = 0; i < n; i++) { const a = Q[i], b = Q[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.floor(L / 1.7); if (L < 0.9) { if (i % 2) quader(pf, [(a[0] + b[0]) / 2, t.f + 0.35, (a[1] + b[1]) / 2], [(b[0] - a[0]) / L, (b[1] - a[1]) / L], L, 0.35, 0.8, hell, B); continue; } for (let k = 0; k < Math.max(1, m); k++) { const s = (k + 0.5) / Math.max(1, m); quader(pf, [a[0] + (b[0] - a[0]) * s, t.f + 0.35, a[1] + (b[1] - a[1]) * s], [(b[0] - a[0]) / L, (b[1] - a[1]) / L], 0.95, 0.35, 0.8, hell, B); } }
  }
}
/** Tor mit Rundbogen: heller Steinrahmen, darin dunkler Durchgang, beides knapp vor der Wand. t: [x, z, Normale x, z, Schwelle, Breite, Höhe] */
function torbogen(pf, [x, z, nx, nz, y0, b, h], F, B) {
  const S = [GLATT, 4, 0.5], w = [0, 0, 1, 1e3], bild = (r, vor, farbe) => {
    const k = r - b / 2, yk = y0 + h - b / 2, q = (u, y) => [x + nx * vor - nz * u, y, z + nz * vor + nx * u], R = [[-r, y0 - 1]]; for (let i = 0; i <= 14; i++) { const a = Math.PI * (1 - i / 14); R.push([Math.cos(a) * r, yk + Math.sin(a) * r]); } R.push([r, y0 - 1]);
    for (let i = 1; i + 1 < R.length; i++) pf.dreieck(q(...R[0]), q(...R[i]), q(...R[i + 1]), [nx, 0, nz], farbe, w, w, w, S, B); return k; };
  bild(b / 2 + 0.55, 0.05, F); bild(b / 2, 0.1, [0.16, 0.13, 0.11]);
}
/** Stählerne Fußgängerbrücke: Holzdeck, zwei Fachwerkbögen darunter, Geländer. Alles relativ zur Deckhöhe */
function bruecke(pf, w, B) {
  const [a, b] = w.bruecke, [d0, d1] = w.deck, L = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], q = [-u[1], u[0]], hb = w.breite / 2, holz = [0.36, 0.28, 0.2], stahl = [0.2, 0.22, 0.23];
  const DL = Math.hypot(d1[0] - d0[0], d1[1] - d0[1]); quader(pf, [(d0[0] + d1[0]) / 2, -0.22, (d0[1] + d1[1]) / 2], u, DL, w.breite, 0.22, holz, B);
  const ort = (s, t, y) => [a[0] + u[0] * s * L + q[0] * t, y, a[1] + u[1] * s * L + q[1] * t], bogen = (s) => -0.9 - 5.2 * (2 * s - 1) ** 2, n = 12;
  for (const t of [-hb + 0.1, hb - 0.1]) {
    for (let i = 0; i < n; i++) { const s = i / n, s1 = (i + 1) / n; stab(pf, ort(s, t, bogen(s)), ort(s1, t, bogen(s1)), 0.26, stahl, B); stab(pf, ort(s, t, -0.3), ort(s1, t, -0.3), 0.2, stahl, B); stab(pf, ort(s, t, bogen(s)), ort(s, t, -0.3), 0.12, stahl, B); stab(pf, i < n / 2 ? ort(s, t, -0.3) : ort(s, t, bogen(s)), i < n / 2 ? ort(s1, t, bogen(s1)) : ort(s1, t, -0.3), 0.1, stahl, B); }
    const m = Math.round(DL / 2), g = (k, y) => [d0[0] + (d1[0] - d0[0]) * k / m + q[0] * t, y, d0[1] + (d1[1] - d0[1]) * k / m + q[1] * t]; for (let k = 0; k <= m; k++) stab(pf, g(k, 0), g(k, 1.25), 0.07, stahl, B); for (const y of [0.35, 0.8, 1.25]) stab(pf, g(0, y), g(m, y), y > 1 ? 0.09 : 0.04, stahl, B);
  }
  for (let i = 0; i <= n; i += 2) stab(pf, ort(i / n, -hb + 0.1, bogen(i / n)), ort(i / n, hb - 0.1, bogen(i / n)), 0.12, stahl, B);
}
/** Netz eines Bauwerks, Höhen relativ zu h0 */
export function baueWerk(w) {
  const pf = new Puffer(), B = 0; if (w.bruecke) bruecke(pf, w, B); else for (const t of w.teile) bauteil(pf, t, B);
  const g = new THREE.BufferGeometry(), f = (n, a, k) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, k)); f("position", pf.p, 3); f("normal", pf.n, 3); f("farbe", pf.f, 3); f("aWand", pf.w, 4); f("aStil", pf.s, 3); f("aBoden", pf.b, 1); g.computeBoundingSphere(); return g;
}

export class Bauwerke {
  /** gruppe: Gruppe der Häuser (wirft damit Schlagschatten) */
  constructor(gruppe, H, licht) {
    this.gruppe = gruppe; this.H = H; this.netze = []; const u = { ...licht, kamPos: { value: new THREE.Vector3() }, radius: { value: WEIT } };
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: u, defines: { SCHLOSS: 1 }, side: THREE.DoubleSide });
    this.mat.userData.schatten = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG_SCHATTEN, uniforms: u, defines: { SCHATTEN: 1, SCHLOSS: 1 }, side: THREE.DoubleSide });
  }
  setzeSchlag(an) { if (!!this.schlag !== an) { this.schlag = an; schalteSchlag(this.mat, an); } }
  /** daten: Inhalt einer bauwerke.json */
  dazu(daten) {
    for (const w of daten?.w || []) { const m = new THREE.Mesh(baueWerk(w), this.mat), o = this.H.geoZuWelt(w.lat, w.lon); m.position.set(o.x, w.h0, o.z); m.name = w.name; m.matrixAutoUpdate = false; m.updateMatrix(); this.gruppe.add(m); this.netze.push(m); }
  }
  aktualisiere(kam) { this.mat.uniforms.kamPos.value.copy(kam); for (const m of this.netze) m.visible = Math.hypot(m.position.x - kam.x, m.position.z - kam.z) < WEIT; }
}
