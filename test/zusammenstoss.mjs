// zusammenstoss.mjs – Rettungsschirm, Zusammenstöße und Wirbelschleppe in Node prüfen (ohne Bild).
import { SCHIRME, PILOT } from "../spiel/js/kern/schirm-daten.js";
import { baueSchirm, startZustand, schritt, messwerte } from "../spiel/js/kern/flugmodell.js";
import { wirfRetter } from "../spiel/js/kern/rettung.js";
import { baueZusammenstoesse } from "../spiel/js/kern/zusammenstoss.js";
import { baueSchleppen } from "../spiel/js/kern/wirbel.js";
import { lageWinkel, dreh, zufall } from "../spiel/js/kern/mathe.js";
const DT = 1 / 150, ruhig = () => ({ x: 0, y: 0, z: 0 }), k = (x, n = 1) => x.toFixed(n).replace(".", ",");
let fehler = 0; const pruefe = (gut, text) => { console.log(`  ${gut ? "ok    " : "FEHLER"} ${text}`); if (!gut) fehler++; };
const nehme = (id, N = 24) => baueSchirm(SCHIRME[id], PILOT, { stuecke: N });

function retter(titel, vor, dt = DT, N = 24) {
  console.log(`\n${titel}`); const S = nehme("codexL", N), z = startZustand(S, { x: 0, y: 1500, z: 0 }, 0); for (let t = 0; t < 8; t += dt) schritt(S, z, {}, ruhig, dt);
  for (let t = 0; t < vor.sek; t += dt) schritt(S, z, vor.ein, ruhig, dt); const h0 = z.p.y, t0 = z.t, v0 = messwerte(S, z, ruhig).vario; wirfRetter(S, z); let g = 0, offen = 0, naechste = 0, taumel = 0;
  while (z.t - t0 < 25) { schritt(S, z, {}, ruhig, dt); const t = z.t - t0; g = Math.max(g, z.rettung.spitze / (S.masse * 9.81)); if (!offen && z.rettung.offen >= 1) { offen = t; var hOffen = h0 - z.p.y; } if (t > 12) { const L = lageWinkel(z.qq); taumel = Math.max(taumel, Math.abs(L.nick), Math.abs(L.roll)); }
    if (process.env.LANG_ && t >= naechste) { naechste += 1; const L = lageWinkel(z.qq); console.log(`    t ${k(t)}  Vario ${k(messwerte(S, z, ruhig).vario)}  offen ${k(z.rettung.offen, 2)}  geholt ${k(z.geholt || 0, 2)}  Zug ${z.rettung.kraft | 0} N  Nick ${L.nick | 0} Roll ${L.roll | 0} om ${k(Math.hypot(z.om.x, z.om.y, z.om.z))} geklappt ${k(z.geklappt, 2)}`); } }
  const m = messwerte(S, z, ruhig); console.log(`  vorher ${k(v0)} m/s; offen nach ${k(offen)} s und ${hOffen | 0} m; größte Last ${k(g)} g; am Schluss Sinken ${k(-m.vario)} m/s, Fahrt ${k(m.grund)} m/s, Pendeln bis ${taumel | 0}°`);
  pruefe(offen > 1 && offen < 5, "offen nach 1–5 s"); pruefe(-m.vario > 4.6 && -m.vario < 6, "Sinken 4,6–6 m/s"); pruefe(g < 12, "Öffnungsstoß unter 12 g"); pruefe(taumel < 35, "hängt ruhig");
}
retter("Rettung aus dem Trimmflug", { sek: 0, ein: {} });
retter("Rettung aus der Steilspirale", { sek: 16, ein: { bremseL: 0.75, gewicht: -1 } });
retter("Rettung aus dem Trimmflug, grob gerechnet wie bei den Mitfliegern", { sek: 0, ein: {} }, 1 / 50, 10);

// Zwei Schirme aufeinander zu: ort und Kurs des zweiten gegenüber dem ersten (fliegt nach Norden, −z), retten: nach so vielen Sekunden verhängt ziehen beide
function treffen(titel, { x, y, z: zz, kurs, fahrt2, sek = 14, retten = 2, N2 = 10, seed = 1, schirm2 = "epsilon" }, soll) {
  console.log(`\n${titel}`); const A = { S: nehme("codexL"), name: "A" }, B = { S: nehme(schirm2, N2), name: "B" }, melden = [];
  for (const [a, p, k0] of [[A, { x: 0, y: 1500, z: 0 }, 0], [B, { x, y: 1500 + y, z: zz }, kurs]]) { a.z = startZustand(a.S, p, k0, 10.5); for (let t = 0; t < 6; t += DT) { schritt(a.S, a.z, {}, ruhig, DT); a.z.p = { ...p }; } a.z.t = 0; a.kl = 0; }
  if (fahrt2) { const w = dreh(B.z.qq, B.z.vb); B.z.vb = { ...B.z.vb, y: B.z.vb.y + fahrt2 }; }
  const Z = baueZusammenstoesse({ melde: (e) => melden.push({ t: A.z.t, ...e }), zufall: zufall(seed) }), impuls = () => { const p = { x: 0, y: 0, z: 0 }; for (const a of [A, B]) { const f = dreh(a.z.qq, a.z.vb); for (const c of ["x", "y", "z"]) p[c] += a.S.masse * f[c]; } return p; };
  let nr = 0, naechste = 0, gMax = 0, eng = 1e9;
  for (let t = 0; t < sek; t += DT) {
    for (const a of [A, B]) { if (a.z.verhaengt && !a.z.rettung && retten && a.z.verhaengt.seil.zeit > retten) { wirfRetter(a.S, a.z); melden.push({ t, art: `Retter ${a.name}` }); } const om0 = a.z.vb; schritt(a.S, a.z, {}, ruhig, DT); a.kl = Math.max(a.kl, a.z.geklappt); if (!(a.z.p.x === a.z.p.x)) { pruefe(false, "Zahlen kaputt"); return; } }
    if (++nr % 3 === 0) Z.schritt([A, B], 3 * DT); eng = Math.min(eng, Math.hypot(A.z.p.x - B.z.p.x, A.z.p.y - B.z.p.y, A.z.p.z - B.z.p.z));
    if (process.env.LANG_ && t >= naechste) { naechste += 0.5; const f = (a) => { const w = dreh(a.z.qq, a.z.vb); return `${[...a.z.f].map((q) => (q > 0.9 ? "█" : q > 0.5 ? "▓" : q > 0.2 ? "▒" : "·")).join("")} v ${k(Math.hypot(w.x, w.z))}/${k(w.y)} om ${k(Math.hypot(a.z.om.x, a.z.om.y, a.z.om.z))}`; }; console.log(`   ${k(t)}  ${f(A)} | ${f(B)} | Abstand ${k(Math.hypot(A.z.p.x - B.z.p.x, A.z.p.y - B.z.p.y, A.z.p.z - B.z.p.z))} Seil ${(A.z.verhaengt?.seil?.zug ?? 0) | 0}`); }
  }
  console.log(`  ${melden.map((e) => `${k(e.t)} s ${e.art}${e.wucht ? ` (${k(e.wucht)} m/s)` : ""}`).join(", ") || "keine Berührung"}; engster Abstand der Piloten ${k(eng)} m`);
  for (const a of [A, B]) { const m = messwerte(a.S, a.z, ruhig); console.log(`  ${a.name}: größter Klapper ${(100 * a.kl) | 0} %, am Schluss ${(100 * a.z.geklappt) | 0} %, Vario ${k(m.vario)}, Fahrt ${k(m.fahrt)}, verloren ${(1500 + (a === B ? y : 0) - a.z.p.y) | 0} m${a.z.rettung ? ", am Rettungsschirm" : ""}`); }
  soll?.({ A, B, melden, art: (w) => melden.some((e) => e.art === w) });
}
treffen("Flügelspitzen streifen sich (nebeneinander, 3° aufeinander zu)", { x: 9.6, y: 0, z: 0, kurs: -4, sek: 16 }, ({ A, B, art }) => { pruefe(art("beruehrt"), "Berührung bemerkt"); pruefe(!art("verhaengt"), "nicht verhängt"); pruefe(A.z.geklappt < 0.1 && B.z.geklappt < 0.1, "beide fliegen weiter"); });
treffen("Frontal auf gleicher Höhe", { x: 0.5, y: 0, z: -40, kurs: 180, sek: 20 }, ({ A, B, art }) => { pruefe(art("verhaengt"), "verhängt"); pruefe(A.z.rettung && B.z.rettung, "beide am Retter"); });
treffen("Frontal, der andere 4 m tiefer: seine Kappe in meine Leinen", { x: 1, y: -4, z: -40, kurs: 180, sek: 20 }, ({ art }) => pruefe(art("verhaengt"), "verhängt"));
treffen("Kreuzend auf gleicher Höhe", { x: -25, y: 0, z: -25, kurs: 90, sek: 20 }, ({ art }) => pruefe(art("verhaengt"), "verhängt"));
treffen("Von oben in die Kappe", { x: 0.5, y: 11, z: 0, kurs: 0, fahrt2: -6, sek: 20 }, ({ art }) => pruefe(art("beruehrt"), "berührt"));
treffen("Nur die Spitze in den äußeren Leinen (Gegenverkehr, 8,5 m seitlich, 1,5 m tiefer)", { x: 7.5, y: -2, z: -40, kurs: 180, sek: 16 }, ({ art }) => pruefe(art("beruehrt"), "berührt"));
treffen("Knapp vorbei (Gegenverkehr, 14 m seitlich)", { x: 14, y: 0, z: -40, kurs: 180, sek: 8 }, ({ melden }) => pruefe(!melden.length, "keine Berührung"));

// Gemeinsame Runde: Jeder Rechner rechnet nur seinen Schirm und sieht den anderen 0,25 s verspätet, zehnmal je Sekunde gemeldet
{
  console.log("\nZwei Rechner, frontal, 0,25 s Verzug"); const R = [0, 1].map((i) => { const S = nehme("codexL"), p = i ? { x: 1.5, y: 1499, z: -40 } : { x: 0, y: 1500, z: 0 }, z = startZustand(S, p, i ? 180 : 0, 10.5); return { ich: { S, z, name: i ? "B" : "A" }, bild: { S: nehme("codexL", 10), z: startZustand(nehme("codexL", 10), p, 0), v: { x: 0, y: 0, z: 0 }, fest: true, gelandet: 0 }, post: [], melden: [], tV: 0 }; });
  R.forEach((r, i) => { r.Z = baueZusammenstoesse({ melde: (e) => r.melden.push(`${k(r.ich.z.t)} s ${e.art}`), zufall: zufall(3 + i) }); r.anderer = R[1 - i]; }); let nr = 0, vMax = 0;
  for (let t = 0; t < 22; t += DT, nr++) {
    for (const r of R) { const z = r.ich.z; if (nr % 15 === 0) r.post.push({ t, p: { ...z.p }, v: dreh(z.qq, z.vb), qq: { ...z.qq }, f: 1 - z.geklappt, verhaengt: !!z.verhaengt }); if (z.verhaengt && !r.tV) r.tV = t; if (r.tV && t > r.tV + 2 && !z.rettung) wirfRetter(r.ich.S, z); schritt(r.ich.S, z, {}, ruhig, DT); vMax = Math.max(vMax, Math.hypot(z.vb.x, z.vb.y, z.vb.z)); }
    if (nr % 3 === 0) for (const r of R) { const L = r.anderer.post.filter((q) => q.t <= t - 0.25), l = L.at(-1); if (!l) continue; const d = t - 0.25 - l.t, B = r.bild; B.z.p = { x: l.p.x + l.v.x * d, y: l.p.y + l.v.y * d, z: l.p.z + l.v.z * d }; B.v = l.v; B.z.qq = l.qq; B.z.f.fill(l.f); B.z.verhaengt = l.verhaengt; r.Z.schritt([r.ich, B], 3 * DT); }
  }
  for (const r of R) console.log(`  ${r.ich.name}: ${r.melden.join(", ") || "nichts"}; am Schluss Vario ${k(messwerte(r.ich.S, r.ich.z, ruhig).vario)}`);
  pruefe(R.every((r) => r.melden.some((m) => m.includes("verhaengt"))), "beide bemerken den Verhänger"); pruefe(vMax < 30, `keine Ausreißer (größte Fahrt ${k(vMax)} m/s)`); pruefe(R.every((r) => Math.abs(messwerte(r.ich.S, r.ich.z, ruhig).vario + 5.2) < 1.2), "beide sinken am Retter");
}
// Wirbelschleppe: Querschnitt messen, dann hinterherfliegen
{
  console.log("\nWirbelschleppe"); const W = baueSchleppen(), B = { S: nehme("codexL"), v: null }, z = B.z = startZustand(B.S, { x: 0, y: 1500, z: 0 }, 0); for (let t = 0; t < 10; t += DT) schritt(B.S, z, {}, ruhig, DT); let nr = 0;
  for (let t = 0; t < 26; t += DT) { schritt(B.S, z, {}, ruhig, DT); if (++nr % 15 === 0) { B.v = dreh(z.qq, z.vb); W.lege([B], z.t, ruhig); } }
  const hinten = (sek, quer, hoch) => { const F = W.fuehler(ruhig, null); const L = W.spuren.get(B).L, P = L.at(-1 - Math.round(sek / 0.4)); return F({ x: P.x + quer, y: P.y + hoch, z: P.z + 1 }, z.t); };
  for (const sek of [2, 5, 10, 20]) { const m = hinten(sek, 0, -0.27 * sek), a = hinten(sek, 5.5, -0.27 * sek); console.log(`  ${sek} s dahinter: Mitte ${k(m.y, 2)} m/s, 5,5 m seitlich ${k(a.y, 2)} m/s, 1 m über der Mitte quer ${k(hinten(sek, 3, 1 - 0.27 * sek).x, 2)} m/s`); }
  const m2 = hinten(2, 0, -0.5), a2 = hinten(2, 5.5, -0.5); pruefe(m2.y < -0.6 && m2.y > -1.6, "zwischen den Wirbeln ≈ 1 m/s abwärts"); pruefe(a2.y > 0.3, "außen aufwärts"); pruefe(Math.abs(hinten(20, 0, -3).y) < 0.35, "nach 20 s fast weg");
  for (const [text, dx, dz, dy] of [["20 m dahinter, 1,5 m tiefer", 0, 20, -1.5], ["20 m dahinter, 4 m seitlich", 4, 20, -1], ["60 m dahinter, 2 m tiefer", 0, 60, -2], ["20 m dahinter, 15 m tiefer", 0, 20, -15]]) {
    const U = baueSchleppen(), V = { S: nehme("codexL") }, N = { S: nehme("codexL") }; for (const [a, p] of [[V, { x: 0, y: 1500, z: 0 }], [N, { x: dx, y: 1500 + dy, z: dz }]]) { a.z = startZustand(a.S, p, 0); for (let t = 0; t < 8; t += DT) { schritt(a.S, a.z, {}, ruhig, DT); a.z.p = { ...p }; } a.z.t = 0; }
    const f = U.fuehler(ruhig, N), g = U.fuehler(ruhig, V), h0 = N.z.p.y - V.z.p.y; let roll = 0, kl = 0, nr2 = 0; for (let t = 0; t < 15; t += DT) { if (nr2++ % 15 === 0) { for (const a of [V, N]) a.v = dreh(a.z.qq, a.z.vb); U.lege([V, N], V.z.t, ruhig); } schritt(V.S, V.z, {}, g, DT); schritt(N.S, N.z, {}, f, DT); roll = Math.max(roll, Math.abs(lageWinkel(N.z.qq).roll)); kl = Math.max(kl, N.z.geklappt); }
    console.log(`  15 s ${text}: ${k(h0 - (N.z.p.y - V.z.p.y))} m mehr Höhe verloren, Schräglage bis ${roll | 0}°, Klapper bis ${(100 * kl) | 0} %`);
  }
}
process.exitCode = fehler ? 1 : 0; console.log(fehler ? `\n${fehler} Fehler` : "\nalles ok");
