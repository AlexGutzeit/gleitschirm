// gemeinsam.mjs – fliegen zwei Rechner einer Runde in derselben Luft? A fliegt von Anfang an, B kommt später dazu, beide treffen sich.
// Aufruf: [MONAT=6 | TAG=2026-07-18] node test/gemeinsam.mjs [gebiet] [Startplatz] [Stunde]   (TAG: echtes Wetter, jeder Rechner holt es für sich, der zweite von einem anderen Startplatz aus)
import { readFileSync, promises as fsp } from "node:fs";
import { Hoehen } from "../spiel/js/kern/gelaende-daten.js";
import { Luftdaten } from "../spiel/js/kern/luft/umgebung.js";
import { baueAtmosphaere } from "../spiel/js/kern/atmosphaere.js"; import { EchtesWetter } from "../spiel/js/kern/wetter/echt.js"; import { holen as holeWetter, holenEigen } from "./wetterquelle.mjs";
const DATEN = `${process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`}/kacheln`, [geb = "koessen", ort = "Unterberghorn", uhr0 = "13"] = process.argv.slice(2);
const holen = async (p) => { const b = await fsp.readFile(`${DATEN}/${geb}/${p}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }, G = JSON.parse(readFileSync(`${DATEN}/${geb}/gebiet.json`)), H = new Hoehen(G, holen), D = new Luftdaten(H, holen);
const sp = G.startplaetze.find((s) => s.name.includes(ort)), w = H.geoZuWelt(sp.lat, sp.lon), h0 = sp.hoehe ?? 1500, wahl = { monat: +(process.env.MONAT ?? 6), wind: 2, windRichtung: 315, bezugHoehe: h0, thermik: 1 };
const punkt = (dx, dz) => ({ x: w.x + dx, y: h0 + 300, z: w.z + dz });
const raum = new Map(), alle = [];                                  // der „Raumdienst“: die erste Meldung gilt, mit 100 ms Laufzeit
const TAG = process.env.TAG?.split("-").map(Number); if (TAG) wahl.monat = TAG[1] - 1; const echt = [];
async function wetterFuer(ort) { const E = new EchtesWetter({ jahr: TAG[0], monat: TAG[1] - 1, tag: TAG[2], uhr: +uhr0, hoehen: H, holen: holeWetter, holenEigen }); if (!await E.bereite(ort.x, ort.z, true)) throw new Error("keine Messwerte"); echt.push(E); }
if (TAG) { const q = G.startplaetze.map((s) => H.geoZuWelt(s.lat, s.lon)).sort((a, b) => Math.hypot(b.x - w.x, b.z - w.z) - Math.hypot(a.x - w.x, a.z - w.z))[0]; await wetterFuer(w); await wetterFuer(q); }
function rechner(name, uhr) {
  const stellen = new Map([...raum].map(([k, s]) => [k, { ...s }])), R = { name };
  R.A = baueAtmosphaere({ hoehen: H, daten: D, wahl: TAG ? { ...wahl, jahr: TAG[0], tag: TAG[2], echt: echt[alle.length % 2] } : wahl, uhr, seed: 4711, gemeinsam: { uhr0: +uhr0, stellen, melde: (neu) => R.post.push(...neu.map((s) => ({ ...s }))) } }); R.post = []; alle.push(R); return R;
}
function funke() { for (const R of alle) { const P = R.post; R.post = []; for (const s of P) { const g = raum.get(s.id); if (g) { R.A.nimmStellen([{ ...g }]); continue; } raum.set(s.id, s); for (const Q of alle) if (Q !== R) Q.A.nimmStellen([{ ...s }]); } } }
function vergleiche(A, B, pA, pB, tA, tB) {
  const m = { x: (pA.x + pB.x) / 2, z: (pA.z + pB.z) / 2 }, nah = (L) => new Map(L.filter((b) => Math.hypot(b.x - m.x, b.z - m.z) < 3000 && !b.umkehr).map((b) => [b.id, b])), a = nah(A.A.baerte), b = nah(B.A.baerte), beide = [...a.keys()].filter((k) => b.has(k));
  let ort = 0, puls = 0, st = 0; for (const k of beide) { const p = a.get(k), q = b.get(k); ort = Math.max(ort, Math.hypot(p.x - q.x, p.z - q.z)); puls = Math.max(puls, Math.abs(A.A.puls(p, tA, 8) - B.A.puls(q, tB, 8))); st = Math.max(st, Math.abs(p.wMax - q.wMax)); }
  // Luft an denselben Punkten (ohne Böen): 400 Stellen im Umkreis von 1,5 km
  let s = 0, n = 0, gr = 0, streuA = 0; for (let i = 0; i < 400; i++) { const r = 1500 * Math.sqrt((i + 0.5) / 400), g = i * 2.39996, p = { x: m.x + r * Math.cos(g), z: m.z + r * Math.sin(g) }; p.y = H.hoehe(p.x, p.z) + 500; const u = A.A.teile(p, tA).w, v = B.A.teile(p, tB).w; s += (u - v) ** 2; streuA += u * u; gr = Math.max(gr, Math.abs(u - v)); n++; }
  return { gleich: beide.length, nurA: a.size - beide.length, nurB: b.size - beide.length, ort: +ort.toFixed(0), puls: +puls.toFixed(3), kern: +st.toFixed(2), steigenAbw: +Math.sqrt(s / n).toFixed(3), steigenMittel: +Math.sqrt(streuA / n).toFixed(2), groesste: +gr.toFixed(2) };
}
const A = rechner("A", +uhr0), wegA = (t) => punkt(-6000 + Math.min(6000, t * 5), 0), wegB = (t) => punkt(5000 - Math.min(4500, (t - AB) * 6), 600), AB = 1000; let B = null, letzterOrt = new Map(), letzteF = null; const weg = [];
await A.A.bereite(wegA(0)); funke();
const t0 = Date.now(); let felder = 0;
for (let t = 0; t <= 2400; t += 5) {
  if (t === AB) { B = rechner("B", +uhr0 + t / 3600); await B.A.bereite(wegB(t)); funke(); }
  for (const R of alle) { const v = R.A.verwalten(R === A ? wegA(t) : wegB(t), R === A ? t : t - AB); if (v) { await v; felder++; } }
  funke();
  { const f = A.A.feld; if (f !== letzteF) { const n = new Map(f.baerte.map((b) => [b.id, b])); for (const [id, b] of n) { const o = letzterOrt.get(id); if (o) { const d = Math.hypot(o.x - b.x, o.z - b.z); weg.push(d); } } letzteF = f; letzterOrt = n; } }
  if (B && (t - AB) % 200 === 0) console.log(`t=${t} s`, JSON.stringify(vergleiche(A, B, wegA(t), wegB(t), t, t - AB)));
}
console.log(`${felder} Felder, ${raum.size} Ablösestellen, Umzug eines Barts je Feld: 90 % unter ${weg.sort((a, b) => a - b)[Math.floor(weg.length * 0.9)].toFixed(0)} m, 99 % unter ${weg[Math.floor(weg.length * 0.99)].toFixed(0)} m, höchstens ${weg.at(-1).toFixed(0)} m, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
