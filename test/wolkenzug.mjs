// wolkenzug.mjs – zwei Freunde 2 km auseinander (Alex, 01.01.2027): Einer kurbelt an oder in der Wolke, der andere sieht dieselbe Wolke; zieht sie weiter, ohne zu zerfallen, fliegt er darunter und findet Steigen.
// Jede Wolke im Umkreis wird vom Entstehen bis zum Zerfall verfolgt: Alter, Weg, Steigen unter der Basis, und zwar mit der Luft beider Rechner.
// Aufruf: [TAG=2026-07-18 | MONAT=6] [WIND=3] [LABIL=1] [MIN=40] [LISTE=1] node test/wolkenzug.mjs [gebiet] [Startplatz] [Stunde]
import { readFileSync, promises as fsp } from "node:fs"; import { Hoehen } from "../spiel/js/kern/gelaende-daten.js"; import { Luftdaten } from "../spiel/js/kern/luft/umgebung.js"; import { baueAtmosphaere } from "../spiel/js/kern/atmosphaere.js"; import { EchtesWetter } from "../spiel/js/kern/wetter/echt.js"; import { holen as holeWetter, holenEigen } from "./wetterquelle.mjs";
const DATEN = `${process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`}/kacheln`, [geb = "koessen", ort = "Unterberghorn", uhr0 = "13"] = process.argv.slice(2), G = JSON.parse(readFileSync(`${DATEN}/${geb}/gebiet.json`)), TAG = process.env.TAG?.split("-").map(Number);
const holen = async (p) => { const b = await fsp.readFile(`${DATEN}/${geb}/${p}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }, H = new Hoehen(G, holen), D = new Luftdaten(H, holen), sp = G.startplaetze.find((s) => s.name.includes(ort)) ?? G.startplaetze[0], w = H.geoZuWelt(sp.lat, sp.lon), h0 = sp.hoehe ?? 1500;
const AUS = 315, wahl = { monat: TAG ? TAG[1] - 1 : +(process.env.MONAT ?? 6), wind: +(process.env.WIND ?? 3), windRichtung: AUS, bezugHoehe: h0, thermik: 1.1, labil: +(process.env.LABIL ?? 1) }, raum = new Map(), alle = [];
const rechner = async (name, ort) => {
  let echt; if (TAG) { echt = new EchtesWetter({ jahr: TAG[0], monat: TAG[1] - 1, tag: TAG[2], uhr: +uhr0, hoehen: H, holen: holeWetter, holenEigen }); if (!await echt.bereite(ort.x, ort.z, true)) throw new Error("keine Messwerte"); }
  const R = { name, post: [], ein: [], ort }; R.A = baueAtmosphaere({ hoehen: H, daten: D, uhr: +uhr0, seed: 4711, wahl: TAG ? { ...wahl, jahr: TAG[0], tag: TAG[2], echt } : wahl, gemeinsam: { uhr0: +uhr0, stellen: new Map([...raum].map(([k, s]) => [k, { ...s }])), melde: (n) => R.post.push(...n.map((s) => ({ ...s }))) } }); alle.push(R); await R.A.bereite(ort); return R;
};
const funke = () => { for (const R of alle) { if (R.ein.length) R.A.nimmStellen(R.ein); R.ein = []; } for (const R of alle) { const L = R.post; R.post = []; for (const s of L) { const g = raum.get(s.id); if (g) { R.ein.push({ ...g }); continue; } raum.set(s.id, s); for (const Q of alle) if (Q !== R) Q.ein.push({ ...s }); } } };
const luv = AUS / 57.2958, lee = { x: -Math.sin(luv), z: Math.cos(luv) }, hoch = (x, z) => ({ x, z, y: Math.max(H.hoehe(x, z), h0) + 500 });      // „lee“: wohin der Wind weht; B fliegt 2 km in Lee von A
await H.ladeUm(w.x, w.z, 7000, 11); const A = await rechner("A", hoch(w.x, w.z)), B = await rechner("B", hoch(w.x + 2000 * lee.x, w.z + 2000 * lee.z)), ENDE = 60 * +(process.env.MIN ?? 40), spur = new Map(), ungleich = []; let gesehen = 0, beide = 0;
// bestes Steigen 80 m unter der Basis: unter der Mitte und ringsum bis zum halben Radius, dazu im Luv
const unter = (L, c, t) => { let best = -9, bei = null; for (const r of [0, 0.35, 0.7]) for (let i = 0; i < (r ? 8 : 1); i++) { const q = { x: c.x + r * c.R * Math.cos(i * Math.PI / 4), z: c.z + r * c.R * Math.sin(i * Math.PI / 4), y: c.basis - 80 }, s = L.teile(q, t).w; if (s > best) { best = s; bei = q; } } return { best, bei }; };
for (let t = 0; t <= ENDE; t += 10) {
  for (const R of alle) for (let n = 0; n < 6; n++) { const v = R.A.verwalten(R.ort, t); if (!v) break; await v; } funke(); if (t < 300) continue;
  const LA = A.A.wolken(t), LB = new Map(B.A.wolken(t).map((c) => [c.id, c])), mx = w.x + 1000 * lee.x, mz = w.z + 1000 * lee.z;
  for (const c of LA) {
    if (c.basis === undefined || Math.hypot(c.x - mx, c.z - mz) > 2500 || !A.A.geladen(c, t) || !B.A.geladen(c, t)) continue;
    const s = spur.get(c.id) ?? { id: c.id, ab: t, x: c.x, z: c.z, L: [] }; spur.set(c.id, s); if (c.voll > 0.3) { gesehen++; const d = LB.get(c.id); if (d && Math.hypot(d.x - c.x, d.z - c.z) < 5 && Math.abs(d.basis - c.basis) < 5) beide++; }
    const u = unter(A.A, c, t), ub = B.A.teile(u.bei, t).w; if (c.voll > 0.3) ungleich.push(Math.abs(u.best - ub)); s.L.push({ t, x: c.x, z: c.z, voll: c.voll, zieht: c.zieht, dick: c.dick, R: c.R, w: u.best });
  }
}
const q = (L, p) => { L = [...L].sort((a, b) => a - b); return L.length ? L[Math.min(L.length - 1, Math.floor(p * L.length))] : NaN; }, S = [...spur.values()].filter((s) => s.ab > 330 && s.L.at(-1).t < ENDE - 20 && Math.max(...s.L.map((l) => l.voll)) > 0.3);
const weg = (s) => Math.hypot(s.L.at(-1).x - s.x, s.L.at(-1).z - s.z), teil = (f) => S.flatMap((s) => s.L.filter((l) => l.voll > 0.3 && f(l))), txt = (L, d = 1) => [0.1, 0.5, 0.9].map((p) => q(L, p).toFixed(d)).join(" / ");
console.log(`${geb}, ${sp.name}, ${uhr0} Uhr, ${TAG ? process.env.TAG : `Monat ${wahl.monat + 1}, Wind ${wahl.wind}`}: ${S.length} Wolken vom Entstehen bis zum Zerfall verfolgt (10 % / Mitte / 90 %)`);
console.log(`Alter ${txt(S.map((s) => (s.L.at(-1).t - s.ab) / 60))} min · Weg ${txt(S.map(weg), 0)} m · Dicke ${txt(S.map((s) => Math.max(...s.L.map((l) => l.dick))), 0)} m`);
console.log(`bestes Steigen 80 m unter der Basis: solange sie steht ${txt(teil((l) => l.zieht).map((l) => l.w))} m/s · beim Ziehen ${txt(teil((l) => !l.zieht).map((l) => l.w))} m/s`);
const fern = S.flatMap((s) => s.L.filter((l) => l.voll > 0.3 && Math.hypot(l.x - s.x, l.z - s.z) > 500)); console.log(`mehr als 500 m gezogen und noch da: ${new Set(S.filter((s) => s.L.some((l) => l.voll > 0.3 && Math.hypot(l.x - s.x, l.z - s.z) > 500)).map((s) => s.id)).size} Wolken, Steigen darunter ${fern.length ? txt(fern.map((l) => l.w)) : "–"} m/s`);
if (process.env.LISTE) for (const s of S.slice(0, 12)) console.log(`  Wolke ${s.id}: ${s.L.filter((l, i) => i % 6 === 0).map((l) => `${((l.t - s.ab) / 60).toFixed(0)}′ ${Math.round(Math.hypot(l.x - s.x, l.z - s.z))} m ${l.w.toFixed(1)}${l.zieht ? "" : "z"}`).join(" · ")}`);
// Springt die ziehende Wolke, wenn alle zwei Minuten ein neues Feld gilt? (Weg in 10 s minus mittlerer Zug dieser Wolke)
{ const J = []; for (const s of S) { const L = s.L.filter((l) => !l.zieht && l.voll > 0.2); if (L.length < 6) continue; const d = L.slice(1).map((l, i) => [(l.x - L[i].x), (l.z - L[i].z)]), mx = q(d.map((v) => v[0]), 0.5), mz = q(d.map((v) => v[1]), 0.5); J.push(Math.max(...d.map((v) => Math.hypot(v[0] - mx, v[1] - mz)))); } console.log(`größter Ruck einer ziehenden Wolke beim Feldwechsel: ${txt(J, 0)} m (${J.length} Wolken)`); }
const gleich = beide / gesehen, u95 = q(ungleich, 0.95); console.log(`A und B sehen dieselbe Wolke am selben Ort: ${(100 * gleich).toFixed(1)} % · Steigen darunter bei beiden: 95 % höchstens ${u95.toFixed(2)} m/s verschieden`);
const ok = gleich > 0.97 && u95 < 0.05; console.log(ok ? "alles gut" : "FEHLER: Freunde sehen oder spüren etwas anderes"); for (const R of alle) R.A.ende?.(); process.exit(ok ? 0 : 1);
