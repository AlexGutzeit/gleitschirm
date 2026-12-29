// zusammenstoss.js – Berührungen zwischen Schirmen in der Luft. Ohne Zeichnung, läuft auch in Node (Prüfung: test/zusammenstoss.mjs).
//
// Jeder Schirm besteht hier aus seinen Tuchstücken (je eine Strecke von der Vorder- zur Hinterkante mit halber Stückbreite), den Leinen (vom Karabiner zu jedem
// Tuchstück) und dem Piloten (Kugel). Berühren sich zwei davon, bremsen sie ihre Bewegung gegeneinander: Kraftstöße an der Berührstelle, gleich groß und entgegengesetzt
// (Impuls bleibt erhalten), begrenzt durch das, was Tuch und Leinen dabei halten [A]. Daraus folgt, was man von draußen kennt:
//   • Flügelspitzen streifen sich: Das Tuch gibt nach, die Ohren klappen kurz ein und gehen wieder auf.
//   • Kappe in den Leinen des anderen: Das Tuch fällt an der Stelle ein und legt sich um die Leinen. Ein kleines Stück rutscht wieder heraus, ein größeres verhängt sich.
//   • Pilot in Leinen oder Tuch des anderen: fast immer verhängt.
// Verhängt heißt: Die Schirme hängen aneinander (ein Seil zwischen den Berührstellen), das gefangene Tuch öffnet nicht mehr. Mit wenig gefangenem Tuch kann der Zug die
// Verbindung lösen; sonst drehen beide ein und brauchen den Rettungsschirm.
//
// Schirme, die ein anderer Rechner fliegt (gemeinsame Runde), sind hier „fest": Jeder Rechner rechnet nur die Wirkung auf seinen eigenen.
import { v, add, sub, mul, addS, dot, len, klemme, dreh, drehZurueck } from "./mathe.js";
import { nachgeben, stosse, punktFahrt } from "./rettung.js";

const NAH = 14;                                                        // m zwischen den Mitten, darunter wird genau gerechnet
// Größte Kraft je Berührstelle (N) [A]: Tuch an Tuch gleitet, Tuch in Leinen bremst stark, der Pilot bleibt hängen
const HALT = { tuchTuch: 60, tuchLeine: 90, pilotTuch: 500, pilotLeine: 160, pilotPilot: 4000 }, PILOT = 0.55;

/** kürzester Abstand der Strecken a0–a1 und b0–b1; Rückgabe [Abstand², s, t] */
function strecken(a0, a1, b0, b1, aus) {
  const ux = a1.x - a0.x, uy = a1.y - a0.y, uz = a1.z - a0.z, wx = b1.x - b0.x, wy = b1.y - b0.y, wz = b1.z - b0.z, rx = a0.x - b0.x, ry = a0.y - b0.y, rz = a0.z - b0.z;
  const a = ux * ux + uy * uy + uz * uz, e = wx * wx + wy * wy + wz * wz, f = wx * rx + wy * ry + wz * rz, c = ux * rx + uy * ry + uz * rz, b = ux * wx + uy * wy + uz * wz, n = a * e - b * b;
  let s = n > 1e-9 ? klemme((b * f - c * e) / n, 0, 1) : 0, t = (b * s + f) / e; if (t < 0) { t = 0; s = klemme(-c / a, 0, 1); } else if (t > 1) { t = 1; s = klemme((b - c) / a, 0, 1); }
  const dx = rx + ux * s - wx * t, dy = ry + uy * s - wy * t, dz = rz + uz * s - wz * t; aus[0] = dx * dx + dy * dy + dz * dz; aus[1] = s; aus[2] = t; return aus;
}
function punktStrecke(p, b0, b1, aus) {
  const wx = b1.x - b0.x, wy = b1.y - b0.y, wz = b1.z - b0.z, t = klemme(((p.x - b0.x) * wx + (p.y - b0.y) * wy + (p.z - b0.z) * wz) / (wx * wx + wy * wy + wz * wz), 0, 1);
  const dx = p.x - b0.x - wx * t, dy = p.y - b0.y - wy * t, dz = p.z - b0.z - wz * t; aus[0] = dx * dx + dy * dy + dz * dz; aus[1] = t; return aus;
}

/** Gestalt in Körperachsen, je Schirm einmal: Tuchstücke, Karabiner, Pilot */
function gestalt(S) {
  if (S._gestalt) return S._gestalt; const halb = S.bf / S.N / 2, f = S.d.flaecheFlach, leinen = [], n = Math.ceil(2 * halb / 0.4), st = S.stuecke, oben = (i) => v(st[i].r.x, st[i].r.y, st[i].r.z + 0.1 * st[i].c);
  // Leinen: höchstens 40 cm auseinander, auch beim grob gerechneten Schirm; j: zu welchem Tuchstück sie gehören
  for (let j = 0; j < S.N; j++) for (let k = 0; k < n; k++) { const q = (k + 0.5) / n - 0.5, i = klemme(j + Math.sign(q), 0, S.N - 1), P = oben(j), R = oben(i), g = Math.abs(q); leinen.push({ j, k: st[j].seite < 0 ? 0 : 1, oben: add(P, mul(sub(R, P), g)) }); }
  return S._gestalt = { leinen, stuecke: S.stuecke.map((s) => ({ vorn: v(s.r.x, s.r.y, s.r.z - 0.2 * s.c), hinten: v(s.r.x, s.r.y, s.r.z + 0.7 * s.c), mitte: v(s.r.x, s.r.y, s.r.z + 0.1 * s.c), halb: Math.min(0.4, halb) + 0.05, teil: s.S / f })),
    kar: [v(-0.23, -S.cg.y, 0.02 - S.cg.z), v(0.23, -S.cg.y, 0.02 - S.cg.z)], mitte: v(0, 0.47 * S.stuecke[S.N >> 1].r.y, 0) };
}
/** dieselben Punkte in der Welt; vor: um so viele Sekunden weitergeflogen */
function inDerWelt(a, vor) {
  const g = gestalt(a.S), z = a.z, q = z.qq, o = a.ort, fahrt = a.fahrt, X = z.p.x - o.x + fahrt.x * vor, Y = z.p.y - o.y + fahrt.y * vor, Z = z.p.z - o.z + fahrt.z * vor, w = (r) => { const p = dreh(q, r); p.x += X; p.y += Y; p.z += Z; return p; }, zu = z.geholt || 0;
  return { stuecke: g.stuecke.map((s, i) => ({ vorn: w(z.f[i] > 0.4 ? s.vorn : s.mitte), hinten: w(s.hinten), mitte: w(s.mitte), halb: s.halb * (1 - 0.8 * zu) })), leinen: g.leinen.map((l) => ({ j: l.j, k: l.k, oben: w(l.oben) })), kar: g.kar.map(w), pilot: w(a.S.rPilot) };
}

/** melde({ a, b, art: "beruehrt" | "verhaengt" | "los", wucht }): wucht = Geschwindigkeit gegeneinander (m/s); zufall(): 0…1 */
export function baueZusammenstoesse({ melde = () => {}, zufall = Math.random } = {}) {
  const paare = new Map(), D = [0, 0, 0]; let zaehler = 0;
  const nummer = (a) => (a._zs ??= ++zaehler), schluessel = (a, b) => { const x = nummer(a), y = nummer(b); return x < y ? x * 1e6 + y : y * 1e6 + x; };
  const grenze = (a) => (a.z.halt ??= new Float64Array(a.S.N).fill(1));

  /** Geschwindigkeit gegeneinander an der Stelle P um höchstens halt·dt (Ns) bremsen; teil: Anteil je Durchgang */
  function bremse(a, b, P, halt, dt, teil = 0.5) {
    const rA = drehZurueck(a.z.qq, sub(P, a.jetzt)), rB = drehZurueck(b.z.qq, sub(P, b.jetzt)), u = sub(a.fest ? a.fahrt : punktFahrt(a.z, rA), b.fest ? b.fahrt : punktFahrt(b.z, rB)), U = len(u); if (U < 0.02) return U;
    const n = mul(u, 1 / U), nA = drehZurueck(a.z.qq, n), nB = drehZurueck(b.z.qq, n), K = (a.fest ? 0 : nachgeben(a.S, a.z, rA, nA)) + (b.fest ? 0 : nachgeben(b.S, b.z, rB, nB)), j = Math.min(teil * U / K, halt * dt);
    if (!a.fest) stosse(a.S, a.z, rA, mul(nA, -j)); if (!b.fest) stosse(b.S, b.z, rB, mul(nB, j)); return U;
  }
  /** pralles Tuch federt auseinander: ≈ 40 N je Berührstelle [A] */
  function schiebe({ x, y, P, weg }, dt) {
    const l = len(weg); if (l < 0.02) return; for (const [a, s] of [[x, 1], [y, -1]]) if (!a.fest) stosse(a.S, a.z, drehZurueck(a.z.qq, sub(P, a.jetzt)), drehZurueck(a.z.qq, mul(weg, s * 40 * dt / l)));
  }
  const einfallen = (a, i, um) => { if (!a.fest) a.z.f[i] = Math.max(0.03, a.z.f[i] - um); };

  function beruehren(E, dt) {
    const { a, b } = E, U0 = len(sub(a.fahrt, b.fahrt)), n = klemme(Math.ceil(U0 * dt / 0.3), 1, 6), h = dt / n; let treffer = 0, wucht = 0;
    for (let k = 0; k < n; k++) {
      const A = inDerWelt(a, k * h), B = inDerWelt(b, k * h), T = []; a.jetzt = add(sub(a.z.p, a.ort), mul(a.fahrt, k * h)); b.jetzt = add(sub(b.z.p, b.ort), mul(b.fahrt, k * h));
      const tuch = (X, Y, i, x, y) => {                                            // Tuchstück i von x gegen Leinen und Tuch von y
        const s = X.stuecke[i];
        for (const q of Y.leinen) { const j = q.j; strecken(s.vorn, s.hinten, Y.kar[q.k], q.oben, D); if (D[0] < s.halb * s.halb && D[2] < 0.97) T.push({ art: "tuchLeine", x, y, i, j, P: add(s.vorn, mul(sub(s.hinten, s.vorn), D[1])) }); }
      };
      for (let i = 0; i < A.stuecke.length; i++) tuch(A, B, i, a, b); for (let j = 0; j < B.stuecke.length; j++) tuch(B, A, j, b, a);
      for (let i = 0; i < A.stuecke.length; i++) for (let j = 0; j < B.stuecke.length; j++) { const s = A.stuecke[i], q = B.stuecke[j], r = 0.7 * (s.halb + q.halb); strecken(s.vorn, s.hinten, q.vorn, q.hinten, D); if (D[0] < r * r) { const P = add(s.vorn, mul(sub(s.hinten, s.vorn), D[1])); T.push({ art: "tuchTuch", x: a, y: b, i, j, P, weg: sub(P, add(q.vorn, mul(sub(q.hinten, q.vorn), D[2]))) }); } }
      for (const [X, Y, x, y] of [[A, B, a, b], [B, A, b, a]]) for (let j = 0; j < Y.stuecke.length; j++) {
        const q = Y.stuecke[j]; punktStrecke(X.pilot, q.vorn, q.hinten, D); if (D[0] < (PILOT + 0.3) ** 2) T.push({ art: "pilotTuch", x, y, j, P: X.pilot });
      }
      for (const [X, Y, x, y] of [[A, B, a, b], [B, A, b, a]]) for (const q of Y.leinen) { punktStrecke(X.pilot, Y.kar[q.k], q.oben, D); if (D[0] < PILOT * PILOT && D[1] < 0.95) T.push({ art: "pilotLeine", x, y, j: q.j, P: X.pilot }); }
      const pp = sub(A.pilot, B.pilot); if (len(pp) < 2 * PILOT) T.push({ art: "pilotPilot", x: a, y: b, P: add(B.pilot, mul(pp, 0.5)) });
      treffer += T.length;
      for (const t of T) {
        const U = bremse(t.x, t.y, t.P, HALT[t.art] * (t.x.fest || t.y.fest ? 0.6 : 1), h); wucht = Math.max(wucht, U);
        if (t.art === "tuchLeine") { einfallen(t.x, t.i, h * (2 + 0.5 * U)); einfallen(t.y, t.j, h * (0.3 + 0.12 * U)); E.tuch.get(t.x).add(t.i); E.leinen.get(t.y).add(t.j); E.ort ??= t.P; }
        else if (t.art === "tuchTuch") { schiebe(t, h); einfallen(t.x, t.i, h * (0.6 + 0.3 * U)); einfallen(t.y, t.j, h * (0.6 + 0.3 * U)); }
        else if (t.art === "pilotLeine") { einfallen(t.y, t.j, h * (0.5 + 0.2 * U)); E.leinen.get(t.y).add(t.j); E.ort ??= t.P; }
        else if (t.art === "pilotTuch") { einfallen(t.y, t.j, h * 8); E.tuch.get(t.y).add(t.j); E.ort ??= t.P; }
      }
      if (T.some((t) => t.art === "pilotLeine")) E.pilotLeine += h; if (T.some((t) => t.art === "pilotTuch")) E.pilotTuch += h;
      if (T.length) { const L = T.filter((t) => t.art !== "tuchTuch" && t.art !== "pilotPilot"); if (L.length) { E.ort = mul(L.reduce((s, t) => add(s, t.P), v()), 1 / L.length); E.jetztA = a.jetzt; E.jetztB = b.jetzt; } }
    }
    E.wucht = Math.max(E.wucht, wucht); return treffer;
  }
  const flaeche = (E, x) => { const g = gestalt(x.S); let s = 0; for (const i of E.tuch.get(x)) s += g.stuecke[i].teil; return s; };

  function verhaenge(E) {
    const { a, b } = E, P = E.ort ?? mul(add(a.jetzt, b.jetzt), 0.5); E.seil = { rA: drehZurueck(a.z.qq, sub(P, E.jetztA ?? a.jetzt)), rB: drehZurueck(b.z.qq, sub(P, E.jetztB ?? b.jetzt)), L: a.fest || b.fest ? 2.5 : 0.8, rutsch: 0, zeit: 0 };
    for (const x of [a, b]) if (!x.fest) { const h = grenze(x); for (const i of E.tuch.get(x)) h[i] = Math.min(h[i], 0.12); for (const i of E.leinen.get(x)) h[i] = Math.min(h[i], 0.45); x.z.verhaengt = E; x.z.haltLos = false; }
    melde({ a, b, art: "verhaengt", wucht: E.wucht });
  }
  function loese(E, still = false) { for (const x of [E.a, E.b]) if (!x.fest && x.z.verhaengt === E) { x.z.verhaengt = null; x.z.haltLos = true; } E.seil = null; E.tuch.get(E.a).clear(); E.tuch.get(E.b).clear(); E.pilotLeine = E.pilotTuch = 0; E.ruhe = 2; if (!still) melde({ a: E.a, b: E.b, art: "los", wucht: 0 }); }

  /** Seil zwischen den Berührstellen: zieht, sobald sie weiter als L auseinander sind. Reißt sich los, wenn der Zug größer ist als das, was das gefangene Tuch hält */
  function seil(E, dt) {
    const { a, b, seil: V } = E, PA = add(sub(a.z.p, a.ort), dreh(a.z.qq, V.rA)), PB = add(sub(b.z.p, b.ort), dreh(b.z.qq, V.rB)), d = sub(PA, PB), L = len(d); V.zeit += dt; V.zug = 0; if (L < V.L) return;
    if (L > V.L + (a.fest || b.fest ? 25 : 12)) return loese(E);                    // der andere Rechner hat ihn woanders: Verbindung gilt nicht mehr
    const n = mul(d, 1 / L), nA = drehZurueck(a.z.qq, n), nB = drehZurueck(b.z.qq, n), auf = dot(sub(a.fest ? a.fahrt : punktFahrt(a.z, V.rA), b.fest ? b.fahrt : punktFahrt(b.z, V.rB)), n) + Math.min(6, 0.1 * (L - V.L) / dt); if (auf <= 0) return;
    const teil = Math.min(0.6, flaeche(E, a) + flaeche(E, b)) + (E.pilotLeine + E.pilotTuch > 0.1 ? 0.35 : 0), haelt = 700 + 7000 * teil, fest = a.fest || b.fest, K = (a.fest ? 0 : nachgeben(a.S, a.z, V.rA, nA)) + (b.fest ? 0 : nachgeben(b.S, b.z, V.rB, nB)), j = Math.min(0.7 * auf / K, (fest ? 1500 : 5000) * dt);
    if (!a.fest) stosse(a.S, a.z, V.rA, mul(nA, -j)); if (!b.fest) stosse(b.S, b.z, V.rB, mul(nB, j)); V.zug = j / dt;
    V.rutsch = Math.max(0, V.rutsch + dt * (V.zug / haelt - 0.6)); if (V.rutsch > 0.6 && !(a.z.rettung || b.z.rettung)) loese(E);
  }

  /** alle: [{ S, z, v, gelandet, fest }]; dt: Zeit seit dem letzten Aufruf (höchstens ≈ 0,05 s) */
  function schritt(alle, dt) {
    const L = alle.filter((a) => !a.gelandet && a.S && a.z.p.y > -1e3);
    for (const a of L) { a.fahrt = a.fest ? a.v : dreh(a.z.qq, a.z.vb); const m = dreh(a.z.qq, gestalt(a.S).mitte); a.mx = a.z.p.x + m.x; a.my = a.z.p.y + m.y; a.mz = a.z.p.z + m.z; }
    for (let i = 0; i < L.length; i++) for (let k = i + 1; k < L.length; k++) {
      const a = L[i], b = L[k]; if (a.fest && b.fest) continue; const dx = a.mx - b.mx, dy = a.my - b.my, dz = a.mz - b.mz; if (dx * dx + dy * dy + dz * dz > NAH * NAH) continue;
      const s = schluessel(a, b); let E = paare.get(s);
      a.ort = b.ort = { x: a.z.p.x, y: a.z.p.y, z: a.z.p.z };                          // nahe am Ort rechnen, sonst fehlen Nachkommastellen
      if (!E) paare.set(s, E = { a, b, tuch: new Map([[a, new Set()], [b, new Set()]]), leinen: new Map([[a, new Set()], [b, new Set()]]), pilotLeine: 0, pilotTuch: 0, wucht: 0, still: 9, ruhe: 0, schwelle: 0.15 + 0.2 * zufall() });
      E.nah = true; E.ruhe -= dt; const n = beruehren(E, dt);
      if (n) {
        if (E.still > 3 && !E.seil) melde({ a, b, art: "beruehrt", wucht: E.wucht }); E.still = 0;
        if (!E.seil && E.ruhe <= 0) { const gefangen = Math.max(flaeche(E, a), flaeche(E, b)); if (gefangen > E.schwelle || E.pilotLeine > 0.12 || E.pilotTuch > 0.35 || (gefangen > 0.04 && (a.fest && a.z.verhaengt || b.fest && b.z.verhaengt))) verhaenge(E); }
        else if (E.seil) for (const x of [a, b]) if (!x.fest) { const h = grenze(x); for (const i of E.tuch.get(x)) h[i] = Math.max(0.12, h[i] - dt); }
      }
    }
    for (const [s, E] of paare) {
      if (E.seil && (!L.includes(E.a) || !L.includes(E.b))) loese(E, true);                 // einer ist unten oder weg
      if (E.seil) { E.a.ort = E.b.ort = { x: E.a.z.p.x, y: E.a.z.p.y, z: E.a.z.p.z }; seil(E, dt); }
      E.still += dt; if (E.still > 3 && !E.seil) paare.delete(s);
    }
    // Wieder frei: Die verhängten Leinen kommen nach und nach heraus
    for (const a of L) if (!a.fest && a.z.haltLos) { let zu = false; for (let i = 0; i < a.S.N; i++) if (a.z.halt[i] < 1) { a.z.halt[i] = Math.min(1, a.z.halt[i] + dt * 0.18); zu = true; } if (!zu) { a.z.halt = null; a.z.haltLos = false; } }
  }
  return { schritt, paare };
}
