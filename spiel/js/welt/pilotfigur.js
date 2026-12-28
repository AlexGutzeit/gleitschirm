// pilotfigur.js – die Pilotenfigur: ein in Blender gebautes und gebackenes Netz mit neun Gelenken (werkzeug/figur, Ausgabe pilot.bin/pilot-fern.bin).
// Alle Punkte liegen in Spielachsen ab der Mitte zwischen den Karabinern. Die Gelenkmatrizen bilden die Grundhaltung auf die jetzige Haltung ab,
// beides in den Achsen des Schirms: So bleiben die Zahlen klein, und die Figur zittert auch 50 km vom Weltursprung nicht.
import * as THREE from "../../vendor/three.module.js";

const ORT = "modelle/", V3 = (a) => new THREE.Vector3(...a);
export const KNOCHEN = { sitz: 0, rumpf: 1, kopf: 2, oberL: 3, unterL: 4, handL: 5, oberR: 6, unterR: 7, handR: 8 };
const HELL = 1.5;                                     // hebt die Figur auf die Helligkeit der Landschaft [A]: Szenenlicht 2,2/π ist für reine Lambert-Flächen knapp
export const farbton = (c) => new THREE.Color(c).multiplyScalar(HELL);
export const WEISS = [0.5, 0.993];                    // weißes Feld im Bild, für einfarbige Teile im selben Zeichenaufruf
let nah = null, fern = null, hose = null, mass = null, groesse = 0;
// Zwei Bilder für alle Figuren: Farbe mit eingerechnetem Umgebungsschatten, Relief (Falten, Nähte)
export const bilder = { farbe: new THREE.Texture(), relief: new THREE.Texture() };
bilder.farbe.colorSpace = THREE.SRGBColorSpace; for (const b of Object.values(bilder)) b.anisotropy = 4;

function lies(puffer) {
  const t = new TextDecoder(), n = new DataView(puffer).getUint32(4, true); if (t.decode(new Uint8Array(puffer, 0, 4)) !== "GSP1") throw new Error("pilot.bin: falsches Format");
  const kopf = JSON.parse(t.decode(new Uint8Array(puffer, 8, n))), netze = {};
  for (const [name, g] of Object.entries(kopf.gruppen)) {
    let o = 8 + n + g.ab; const nimm = (Art, zahl) => { const a = new Art(puffer, o, zahl); o += Math.ceil(a.byteLength / 4) * 4; return a; };
    const roh = nimm(Int16Array, g.ecken * 3), pos = new Float32Array(roh.length); for (let i = 0; i < roh.length; i++) pos[i] = roh[i] / kopf.maßstab;
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(nimm(Int16Array, g.ecken * 4), 4, true)); geo.setAttribute("uv", new THREE.BufferAttribute(nimm(Uint16Array, g.ecken * 2), 2, true));
    geo.setAttribute("skinIndex", new THREE.BufferAttribute(nimm(Uint8Array, g.ecken * 4), 4)); geo.setAttribute("skinWeight", new THREE.BufferAttribute(nimm(Uint8Array, g.ecken * 4), 4, true));
    geo.setIndex(new THREE.BufferAttribute(nimm(Uint16Array, g.index), 1)); netze[name] = geo;
  }
  return { kopf, netze };
}
// Grundhaltung eines Arms: Bezugssysteme von Ober- und Unterarm (y entlang des Glieds, x senkrecht auf der Armebene) und der Hand
const achsen = (von, nach, normale, ziel = new THREE.Matrix4()) => { const y = _y.subVectors(nach, von).normalize(), x = _x.copy(normale).addScaledVector(y, -normale.dot(y)).normalize(); return ziel.makeBasis(x, y, _z.crossVectors(x, y)).setPosition(von); };
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _n = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _m = new THREE.Matrix4();
const ebene = (s, e, h) => { _d.subVectors(h, s).normalize(); _p.subVectors(e, s); _p.addScaledVector(_d, -_p.dot(_d)); return _n.crossVectors(_d, _p).normalize(); };
function masse(k) {
  const arme = ["L", "R"].map((s) => {
    const a = k.arme[s], S = V3(a.schulter), E = V3(a.ellbogen), G = V3(a.griff), n = ebene(S, E, G).clone(), H = new THREE.Matrix4().makeBasis(...a.hand.map(V3)).setPosition(G);
    return { schulter: S, ober: S.distanceTo(E), unter: E.distanceTo(G), oberInv: achsen(S, E, n).clone().invert(), unterInv: achsen(E, G, n).clone().invert(), handInv: H.invert() };
  });
  return { arme, auge: V3(k.auge), nacken: V3(k.nacken), becken: V3(k.becken) };
}
/** Einmal vor dem ersten Schirm laden */
export async function ladeFigur() {
  const hol = async (n) => { const a = await fetch(ORT + n); if (!a.ok) throw new Error(`${n}: ${a.status}`); return lies(await a.arrayBuffer()); };
  [nah, fern, hose] = await Promise.all([hol("pilot.bin"), hol("pilot-fern.bin"), hol("pilot-hose.bin")]); mass = masse(nah.kopf);
}
export const figurMasse = () => mass, fernNetze = () => fern.netze;
/** Bildgröße je Grafikstufe (1024 oder 2048); lädt nur bei Bedarf */
export function stelleBilder(gr) {
  if (gr === groesse) return; groesse = gr;
  for (const [name, t] of Object.entries(bilder)) { const b = new Image(); b.onload = () => { if (gr !== groesse) return; t.dispose(); t.image = b; t.needsUpdate = true; }; b.src = `${ORT}pilot-${name}-${gr}.webp`; }
}

// Glänzende Schale: spiegelt streifend den Himmel (Helm wenig, Brille stark)
function glanz(stoff, licht, staerke) {
  stoff.onBeforeCompile = (s) => {
    s.uniforms.himmelFarbe = licht.himmelFarbe; s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vWeltN, vWeltP;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvWeltN = normalize(mat3(modelMatrix) * objectNormal); vWeltP = mat3(modelMatrix) * transformed + modelMatrix[3].xyz - cameraPosition;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vWeltN, vWeltP; uniform vec3 himmelFarbe;")
      .replace("#include <opaque_fragment>", `vec3 gn = normalize(vWeltN), gb = normalize(vWeltP), gs = reflect(gb, gn);
        float gf = ${staerke.toFixed(2)} * (0.06 + 0.94 * pow(1.0 - max(0.0, -dot(gb, gn)), 4.0)); outgoingLight = mix(outgoingLight, himmelFarbe * mix(vec3(0.42, 0.40, 0.34), vec3(1.1), smoothstep(-0.12, 0.2, gs.y)), gf);
        #include <opaque_fragment>`);
  };
  stoff.customProgramCacheKey = () => `glanz${staerke}`; return stoff;
}

const _grau = new THREE.Color();
/** Bewegliche Figur für den eigenen Piloten. Hängt in der Gruppe des Schirms. */
export class Pilotfigur {
  constructor(gruppe, licht, { jacke = 0x30568a, helm = 0xf0eee8 } = {}) {
    const stoff = (o = {}) => new THREE.MeshLambertMaterial({ map: bilder.farbe, normalMap: bilder.relief, emissiveMap: bilder.farbe, ...o, color: farbton(o.color ?? 0xffffff) }), relief = { map: bilder.farbe, normalMap: bilder.relief, emissiveMap: bilder.farbe };
    this.knochen = Object.keys(KNOCHEN).map(() => { const b = new THREE.Bone(); b.matrixAutoUpdate = b.matrixWorldAutoUpdate = false; return b; });
    this.gerippe = new THREE.Skeleton(this.knochen, this.knochen.map(() => new THREE.Matrix4()));
    this.teile = {}; this.himmel = licht.himmelFarbe.value;
    const stoffe = { sitz: stoff(), jacke: stoff({ color: jacke, side: THREE.DoubleSide }), kopf: stoff(), helm: glanz(new THREE.MeshPhongMaterial({ ...relief, color: farbton(helm), shininess: 60, specular: 0x3a3a3a }), licht, 0.5),
      brille: glanz(new THREE.MeshPhongMaterial({ map: bilder.farbe, shininess: 160, specular: 0x9a9a9a }), licht, 1) };
    for (const [n, geo] of Object.entries(nah.netze)) {
      const m = new THREE.SkinnedMesh(geo, stoffe[n]); m.bindMode = THREE.DetachedBindMode; m.bind(this.gerippe, new THREE.Matrix4()); m.frustumCulled = false; m.name = `figur-${n}`; m.userData.geteilt = true;
      gruppe.add(m); this.teile[n] = m;
    }
  }
  /** Schattenseite aufhellen: Himmel und besonnter Boden streuen Licht von allen Seiten [A: 0,3] */
  streulicht() { for (const m of Object.values(this.teile)) if (m.material.emissiveMap) m.material.emissive.copy(this.himmel).lerp(_grau.setScalar(this.himmel.g), 0.6).multiply(m.material.color).multiplyScalar(0.3); }
  setze(name, m) { this.knochen[KNOCHEN[name]].matrixWorld.copy(m); }
  /** Arm i (0 links, 1 rechts): Schulter, Ellbogen, Hand und die Achsen der Hand, alles in Schirmachsen */
  arm(i, S, E, H, hand) {
    const s = i ? "R" : "L", a = mass.arme[i], n = ebene(S, E, H);      // dieselbe Armebene für beide Glieder
    this.setze(`ober${s}`, achsen(S, E, n, _m).multiply(a.oberInv)); this.setze(`unter${s}`, achsen(E, H, n, _m).multiply(a.unterInv)); this.setze(`hand${s}`, _m.copy(hand).setPosition(H).multiply(a.handInv));
  }
  ego(an) { for (const n of ["helm", "kopf", "brille"]) this.teile[n].visible = !an; }
}

/** Arm beugen: Schulter S, gewünschte Hand H (wird auf Armlänge gekürzt), pol = Richtung, in die der Ellbogen zeigt */
export function beuge(S, H, pol, ober, unter, ell, hand) {
  const d = _d.subVectors(H, S), L = Math.max(Math.abs(ober - unter) + 0.01, Math.min(ober + unter - 0.002, d.length())); d.normalize();
  const a = (ober * ober - unter * unter + L * L) / (2 * L); _p.copy(pol).addScaledVector(d, -pol.dot(d)).normalize();
  ell.copy(S).addScaledVector(d, a).addScaledVector(_p, Math.sqrt(Math.max(0, ober * ober - a * a))); hand.copy(S).addScaledVector(d, L);
}
/** Gurtband entlang von Punkten: nrm[i] = Richtung, in die die flache Seite zeigt. Ergebnis ohne Bildkoordinaten, wie verbinde() es nimmt */
export function band(pkt, nrm, breite, dicke) {
  const pos = [], nor = [], idx = [], t = new THREE.Vector3(), n = new THREE.Vector3(), w = new THREE.Vector3(), m = pkt.length;
  for (let i = 0; i < m; i++) {
    t.subVectors(pkt[Math.min(m - 1, i + 1)], pkt[Math.max(0, i - 1)]).normalize(); n.copy(nrm[i]).addScaledVector(t, -nrm[i].dot(t)).normalize(); w.crossVectors(t, n);
    for (const [a, b, r, v] of [[1, 1, n, 1], [-1, 1, n, 1], [-1, 1, w, -1], [-1, -1, w, -1], [-1, -1, n, -1], [1, -1, n, -1], [1, -1, w, 1], [1, 1, w, 1]]) {
      for (const k of ["x", "y", "z"]) { pos.push(pkt[i][k] + w[k] * a * breite / 2 + n[k] * b * dicke / 2); nor.push(r[k] * v); }
    }
  }
  for (let i = 0; i < m - 1; i++) for (let s = 0; s < 8; s += 2) { const a = 8 * i + s, b = a + 1, c = a + 8, d = c + 1; idx.push(a, c, b, b, c, d); }
  return { pos, nor, idx };
}
/** Bremsgriff in Handachsen: Der Steg liegt in der Handfläche (Ursprung), die Bänder laufen auf der Daumen- und der Kleinfingerseite an der Faust vorbei
 *  und treffen sich über den Knöcheln am Knoten – die Hand steckt in der Schlaufe. Faust mit Handschuh: ±0,05 breit, 0,04 über dem Steg. */
export const KNOTEN = 0.132;
export function griffschlaufe() {
  const halb = [[0, -0.009], [0.034, -0.009], [0.050, -0.006], [0.057, 0.004], [0.059, 0.022], [0.058, 0.044], [0.052, 0.062], [0.038, 0.086], [0.020, 0.110], [0.004, KNOTEN - 0.002]];
  const p = [...halb.slice(1).reverse().map(([x, y]) => new THREE.Vector3(-x, y, 0)), ...halb.map(([x, y]) => new THREE.Vector3(x, y, 0))];
  const n = p.map((_, i) => { const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)]; return new THREE.Vector3(b.y - a.y, a.x - b.x, 0).normalize(); });
  const fest = (g) => ({ pos: [...g.attributes.position.array], nor: [...g.attributes.normal.array], idx: [...g.index.array] });
  return verbinde([band(p, n, 0.017, 0.0035), fest(new THREE.CylinderGeometry(0.0095, 0.0095, 0.09, 10).rotateZ(Math.PI / 2)), fest(new THREE.SphereGeometry(0.0065, 8, 6).translate(0, KNOTEN, 0))], false);
}
/** Netz in einer festen Haltung ausrechnen: knochen = Matrizen wie oben, behalte(gewicht(knochen), ecke) wählt Dreiecke aus */
export function feste(geo, knochen, behalte = null) {
  const P = geo.attributes.position, N = geo.attributes.normal, I = geo.attributes.skinIndex, W = geo.attributes.skinWeight, pos = [], nor = [], p = new THREE.Vector3(), q = new THREE.Vector3(), idx = [];
  for (let i = 0; i < P.count; i++) {
    q.set(0, 0, 0); const n = new THREE.Vector3();
    for (let k = 0; k < 4; k++) { const w = W.getComponent(i, k); if (!w) continue; const m = knochen[I.getComponent(i, k)]; q.addScaledVector(p.fromBufferAttribute(P, i).applyMatrix4(m), w); n.addScaledVector(p.fromBufferAttribute(N, i).transformDirection(m), w); }
    pos.push(q.x, q.y, q.z); n.normalize(); nor.push(n.x, n.y, n.z);
  }
  const gut = (i) => !behalte || behalte((k) => { let s = 0; for (let j = 0; j < 4; j++) if (I.getComponent(i, j) === k) s += W.getComponent(i, j); return s; }, i);
  for (let i = 0; i < geo.index.count; i += 3) { const d = [0, 1, 2].map((k) => geo.index.getX(i + k)); if (d.every(gut)) idx.push(...d); }
  const uv = []; for (let i = 0; i < P.count; i++) uv.push(geo.attributes.uv.getX(i), geo.attributes.uv.getY(i));
  return { pos, nor, uv, idx };
}
/** Teile {pos, nor, uv, idx, col?} zu einem Netz; ohne uv: weißes Feld, ohne col: weiß */
export function verbinde(teile, farbig = true) {
  const pos = [], nor = [], uv = [], col = [], idx = [];
  for (const t of teile) {
    const n0 = pos.length / 3, n = t.pos.length / 3; for (const x of t.pos) pos.push(x); for (const x of t.nor) nor.push(x); for (const i of t.idx) idx.push(n0 + i);
    for (let i = 0; i < n; i++) { if (t.uv) uv.push(t.uv[2 * i], t.uv[2 * i + 1]); else uv.push(...WEISS); if (t.col) col.push(t.col[3 * i], t.col[3 * i + 1], t.col[3 * i + 2]); else col.push(1, 1, 1); }
  }
  const g = new THREE.BufferGeometry(), f = (n, a, k) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, k)); f("position", pos, 3); f("normal", nor, 3); f("uv", uv, 2); if (farbig) f("color", col, 3); g.setIndex(idx); return g;
}

/** Karabiner des Stehenden: links und rechts am Gurtzeug auf Höhe des Hüftgurts (Füße bei 0, Blick nach −z) */
export const STEH_KARABINER = new THREE.Vector3(0.205, 1.035, -0.035);
/** Stehender Pilot nach der Landung (Füße bei 0, Blick nach −z): Oberkörper aufgerichtet, Arme hängend, Rückenteil des Gurtzeugs, Hose und Stiefel */
export function stehendeFigur() {
  const A = mass, M = () => new THREE.Matrix4(), V = (x, y, z) => new THREE.Vector3(x, y, z), schieb = (v, s = 1) => M().makeTranslation(v.x * s, v.y * s, v.z * s);
  const R = M().makeRotationX(-29 * Math.PI / 180).premultiply(M().makeTranslation(0, 0.95, 0)).multiply(schieb(A.becken, -1)), nacken = A.nacken.clone().applyMatrix4(R), k = Array.from({ length: 9 }, () => R.clone());
  k[KNOCHEN.kopf] = M().makeRotationX(0.06).premultiply(schieb(nacken)).multiply(schieb(A.nacken, -1));
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1, a = A.arme[i], S = a.schulter.clone().applyMatrix4(R), E = V(0, 0, 0), H = V(0, 0, 0); beuge(S, V(0.31 * s, 0.93, -0.13), V(0.35 * s, -0.1, 1), a.ober, a.unter, E, H);
    const n = ebene(S, E, H).clone(), hy = H.clone().sub(E).normalize(), hx = V(0, 0, s); hx.addScaledVector(hy, -hx.dot(hy)).normalize();
    k[3 + 3 * i] = achsen(S, E, n).multiply(a.oberInv); k[4 + 3 * i] = achsen(E, H, n).multiply(a.unterInv); k[5 + 3 * i] = M().makeBasis(hx, hy, V(0, 0, 0).crossVectors(hx, hy)).setPosition(H).multiply(a.handInv);
  }
  const N = fern.netze, P = N.sitz.attributes.position, beine = feste(hose.netze.hose, [M()]), c = new THREE.Color(); beine.col = [];
  for (let i = 1; i < beine.pos.length; i += 3) { c.set(beine.pos[i] < 0.13 ? 0x33291f : 0x4a4e52); beine.col.push(c.r, c.g, c.b); }
  // vom Gurtzeug nur Schultergurte, Fäuste und der Rückenteil; der Beinsack ist eingeklappt
  const sitz = feste(N.sitz, k, (w, i) => w(5) + w(8) > 0.5 || w(1) > 0.5 || (P.getZ(i) > 0.02 && V(0, 0, 0).fromBufferAttribute(P, i).applyMatrix4(R).y > 0.915));
  const jacke = verbinde([feste(N.jacke, k)], false), koerper = new THREE.Mesh(verbinde([feste(N.jacke, k, (w) => w(1) > 0.7), beine], false), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), strahl = new THREE.Raycaster();
  // Gurte liegen an: von der Achse des Rumpfs oder Schenkels waagrecht nach außen bis auf den Stoff
  const lege = (ax, az, winkel, y, luft = 0.007, seite = 0) => { const r = V(Math.sin(winkel), 0, -Math.cos(winkel)); strahl.set(V(ax, y, az), r); const tr = strahl.intersectObject(koerper).filter((h) => h.distance < 0.24 && (!seite || h.point.x * seite > 0.004)); return { p: V(ax, y, az).addScaledVector(r, (tr.length ? tr[tr.length - 1].distance : 0.12) + luft), n: r }; };
  const gurt = (punkte, breite, farbe = 0x23262b) => { const b = band(punkte.map((q) => q.p), punkte.map((q) => q.n), breite, 0.005); c.set(farbe); b.col = b.pos.map((_, i) => [c.r, c.g, c.b][i % 3]); return b; };
  const reihe = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n)), KH = STEH_KARABINER, gurte = [];
  gurte.push(gurt(reihe(28, (u) => { const w = (u - 0.5) * 2 * 2.35; return lege(0, 0, w, KH.y - 0.012 + 0.02 * Math.cos(w), Math.abs(w) > 1.2 ? 0.012 : 0.007); }), 0.042));      // Hüft- und Brustgurt, vorn geschlossen
  // Unterkante des Rückenteils: Einfassung von Karabiner zu Karabiner hintenherum
  koerper.geometry = verbinde([sitz, beine], false); gurte.push(gurt(reihe(24, (u) => { const w = Math.PI + (u - 0.5) * 2 * 1.35; return lege(0, 0, w, 0.955, 0.004); }), 0.075));
  koerper.geometry = verbinde([beine], false);
  for (const s of [-1, 1]) {
    // Schultergurt: vom unteren Ende vor dem Bauch schräg zum Karabiner
    let spitze = null; for (const i of sitz.idx) { const x = sitz.pos[3 * i], y = sitz.pos[3 * i + 1], z = sitz.pos[3 * i + 2]; if (x * s > 0.02 && z < -0.06 && y > 1.05 && Math.abs(x) < 0.2 && (!spitze || y < spitze.y)) spitze = V(x, y, z); }
    if (spitze) { const e = V((KH.x - 0.008) * s, KH.y + 0.02, KH.z - 0.012), n = V(0.55 * s, 0.1, -1).normalize(); spitze.y += 0.03; gurte.push(gurt(reihe(4, (u) => ({ p: spitze.clone().lerp(e, u).addScaledVector(n, 0.012 * Math.sin(Math.PI * u)), n })), 0.03)); }
    gurte.push(gurt(reihe(24, (u) => { const w = 1.45 - 4.2 * u, y = w > -1.57 ? KH.y - 0.035 - 0.275 * (1.45 - w) / 3.02 : 0.725 + 0.22 * (-1.57 - w) / 1.18; return lege(0.095 * s, 0, s * w, y, 0.008, s); }), 0.036));      // Beinschlaufe: vorn schräg in den Schritt, hinten hinauf zum Rückenteil
    const ring = new THREE.TorusGeometry(0.03, 0.005, 6, 14).scale(0.8, 1.45, 1).rotateY(Math.PI / 2).translate(KH.x * s, KH.y + 0.02, KH.z); c.set(0x8a939c);
    gurte.push({ pos: [...ring.attributes.position.array], nor: [...ring.attributes.normal.array], idx: [...ring.index.array], col: Array.from({ length: ring.attributes.position.count * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]) });
  }
  return { rest: verbinde([sitz, feste(N.kopf, k), beine, ...gurte]), jacke, helm: verbinde([feste(N.helm, k)], false) };
}
