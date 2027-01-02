// Windtafel der Startplätze (für „Heute startbar“ auf der 3D-Karte): rechnet den Wind 25 m über jedem Startplatz mit dem vollen Luftmodell des Spiels
// für die Fälle aus spiel/js/kern/startwind.js und schreibt kacheln/uebersicht/startwind.bin und .json.
//   node werkzeug/startwind.mjs rechne <Gebiet[,Gebiet…]> [Teil/Teile]     → <AUS>/<gebiet>.jsonl (eine Zeile je Platz, setzt fort)
//   node werkzeug/startwind.mjs probe <Plätze> <Fälle> [Anfang]            → vergleicht die Tafel mit direkter Rechnung bei zufälligem Wetter
//   node werkzeug/startwind.mjs packe                                      → Tafel aus den Zeilen zusammensetzen
// Umgebung: GLEITSCHIRM_DATEN = Datenordner, AUS = Ordner der Zeilen
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const HIER = path.dirname(fileURLToPath(import.meta.url)), W = path.join(HIER, "../spiel/js/kern/"), K = (process.env.GLEITSCHIRM_DATEN || process.env.HOME + "/.local/share/gleitschirm-daten") + "/kacheln/", AUS = process.env.AUS || K + "../arbeit/startwind";
const { MONATE, STUNDEN, STAERKEN, RICHTUNGEN, LAGEN, FAELLE, startwind, startbar } = await import(W + "startwind.js");
const { Hoehen } = await import(W + "gelaende-daten.js"), { Luftdaten } = await import(W + "luft/umgebung.js"), { baueAtmosphaere } = await import(W + "atmosphaere.js"), { Verbund } = await import(W + "verbund.js");
const UE = JSON.parse(fs.readFileSync(K + "uebersicht/uebersicht.json")).gebiete, alle = UE.map((g) => ({ id: g.id, ordner: `${K}${g.id}/`, gebiet: JSON.parse(fs.readFileSync(`${K}${g.id}/gebiet.json`)) }));
const sommer = (m) => (m > 2 && m < 10 ? 1 : 0), [, , art, ...rest] = process.argv;

function welt(id) {
  const g = alle.find((x) => x.id === id), v = new Verbund([g, ...alle.filter((x) => x !== g)]), lies = (o) => async (p) => { try { const b = fs.readFileSync(v.weiche(o + p)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } catch { throw Object.assign(new Error(p), { gibtEsNicht: true }); } };
  const H = new Hoehen({ ...g.gebiet, stufen: v.stufen }, lies(g.ordner)), D = new Luftdaten(H, lies(g.ordner), v.gebiete.map((x) => lies(x.ordner)));
  return { id, H, D };
}
/** ein Fall: Wind (m/s) und Durchmischung am Platz */
async function fall(w, p, { monat, mez, grad = 0, kmh = 0, thermik = 1 }) {
  const A = baueAtmosphaere({ hoehen: w.H, daten: w.D, uhr: mez + sommer(monat), seed: 3, gitter: { n: 48, einmal: true }, wahl: { monat, wind: kmh / 3.6, windRichtung: grad, bezugHoehe: p.h, thermik, labil: 0 } });
  await A.bereite({ x: p.x, y: p.h + 25, z: p.z }); let x = 0, z = 0, m = 0;
  for (let t = 0; t < 600; t += 60) for (const [a, b] of p.um) { const T = A.teile({ x: p.x + a, y: w.H.hoehe(p.x + a, p.z + b) + 25, z: p.z + b }, t).wind; x += T.x; z += T.z; m++; }
  const zi = A.tag.stand(mez + sommer(monat)).zi; A.ende(); return [x / m, z / m, Math.min(1.5, Math.max(-1, (zi - p.h) / 1000))];
}
const UM = [[0, 0], [40, 0], [-40, 0], [0, 40], [0, -40]];
async function ort(w, s) { const q = w.H.geoZuWelt(s.lat, s.lon); await w.H.ladeUm(q.x, q.z, 1500, 14); return { x: q.x, z: q.z, h: w.H.hoehe(q.x, q.z), um: UM }; }
async function platz(w, p) {
  const P = { w: [], misch: [], ruhe: [] }; for (const monat of MONATE) for (const mez of STUNDEN) { const e = await fall(w, p, { monat, mez }); P.w.push(e[0], e[1]); P.misch.push(e[2]); }
  for (const [monat, mez] of LAGEN) { const e = await fall(w, p, { monat, mez }); P.ruhe.push(e[0], e[1]); P.misch.push(e[2]); for (const kmh of STAERKEN) for (let i = 0; i < RICHTUNGEN; i++) { const f = await fall(w, p, { monat, mez, kmh, grad: i * 360 / RICHTUNGEN }); P.w.push(f[0], f[1]); } }
  if (P.w.length !== FAELLE * 2) throw new Error("Fälle falsch gezählt"); return P;
}
const kurz = (P) => ({ w: P.w.map((v) => +v.toFixed(2)), misch: P.misch.map((v) => +v.toFixed(2)), ruhe: P.ruhe.map((v) => +v.toFixed(2)) });

if (art === "rechne") {
  fs.mkdirSync(AUS, { recursive: true }); const [teil, teile] = (rest[1] || "1/1").split("/").map(Number);
  for (const id of rest[0].split(",")) {
    const datei = `${AUS}/${id}.jsonl`, da = new Set(); for (const f of fs.readdirSync(AUS)) if (f.startsWith(`${id}.`) && f.endsWith("jsonl")) for (const z of fs.readFileSync(`${AUS}/${f}`, "utf8").split("\n")) if (z.endsWith("}")) { const e = JSON.parse(z); da.add(`${e.name}|${e.lat}|${e.lon}`); }
    const w = welt(id), L = UE.find((g) => g.id === id).startplaetze; let n = 0;
    for (const [i, s] of L.entries()) { if (i % teile !== teil - 1 || da.has(`${s.name}|${s.lat}|${s.lon}`)) continue; const t0 = Date.now(), p = await ort(w, s), P = await platz(w, p); fs.appendFileSync(teile > 1 ? datei.replace(".jsonl", `.${teil}.jsonl`) : datei, JSON.stringify({ name: s.name, lat: s.lat, lon: s.lon, h: Math.round(p.h), ...kurz(P) }) + "\n"); console.log(`${id} ${++n} ${s.name}: ${((Date.now() - t0) / 1000).toFixed(0)} s`); }
  }
  console.log("FERTIG");
} else if (art === "probe") {
  let same = 5; const zuf = () => (same = (same * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff, NP = +rest[0], NF = +rest[1], ab = +(rest[2] || 0), F = [];
  for (let q = ab; q < ab + NP; q++) {
    const u = UE[(q * 7 + 3) % UE.length], s = u.startplaetze[(q * 11 + 2) % u.startplaetze.length], w = welt(u.id), p = await ort(w, s), t0 = Date.now(), P = await platz(w, p), dauer = (Date.now() - t0) / 1000 / (FAELLE + 3); let txt = `${s.name.slice(0, 26).padEnd(26)} ${s.richtung}° (${dauer.toFixed(2)} s je Feld)`;
    for (let f = 0; f < NF; f++) {
      const monat = Math.floor(zuf() * 12), mez = 8 + zuf() * 10.5, grad = zuf() * 360, kmh = 3 + zuf() * 27, thermik = [0.6, 1, 1.3][Math.floor(zuf() * 3)], e = await fall(w, p, { monat, mez, grad, kmh, thermik }), d = { x: e[0], z: e[1] }, T = startwind(P, { monat, mez, grad, kmh, waerme: thermik }), a = startbar(d, s.richtung), b = startbar(T, s.richtung), nurHoch = { x: -Math.sin(grad / 57.2958) * kmh / 3.6, z: Math.cos(grad / 57.2958) * kmh / 3.6 }, c = startbar(nurHoch, s.richtung);
      const U = Math.hypot(d.x, d.z) * 3.6, r = (v) => (Math.atan2(-v.x, v.z) * 57.2958 + 360) % 360, dr = Math.abs(((r(d) - r(T) + 540) % 360) - 180); F.push({ dv: Math.hypot(d.x - T.x, d.z - T.z) * 3.6, U, dr, a, b, c });
      txt += ` | M${monat + 1} ${mez.toFixed(0)}h ${grad.toFixed(0)}/${kmh.toFixed(0)}: ${U.toFixed(0)}/${r(d).toFixed(0)} ~ ${(Math.hypot(T.x, T.z) * 3.6).toFixed(0)}/${r(T).toFixed(0)} ${a}${b}${Math.abs(a - b) > 1 ? " !!" : a !== b ? " !" : ""}`;
    }
    console.log(txt);
  }
  const mitte = (L) => [...L].sort((a, b) => a - b)[L.length >> 1], an = (f) => (F.filter(f).length / F.length * 100).toFixed(0);
  console.log(`${F.length} Fälle: Fehler Mitte ${mitte(F.map((f) => f.dv)).toFixed(1)} km/h, Richtung (ab 8 km/h) Mitte ${mitte(F.filter((f) => f.U > 8).map((f) => f.dr)).toFixed(0)}°; gleich beurteilt ${an((f) => f.a === f.b)} %, gegensätzlich (gut/nein) ${an((f) => Math.abs(f.a - f.b) > 1)} %; nur nach dem Höhenwind: gleich ${an((f) => f.a === f.c)} %, gegensätzlich ${an((f) => Math.abs(f.a - f.c) > 1)} %`);
} else if (art === "packe") {
  // je Platz: FAELLE × 2 Werte und 3 × 2 Ruhewerte in Viertel-m/s (Int8), dann Durchmischung in 0,02 km (Int8)
  const zeilen = new Map(); for (const f of fs.readdirSync(AUS)) if (f.endsWith("jsonl")) for (const z of fs.readFileSync(`${AUS}/${f}`, "utf8").split("\n")) if (z.endsWith("}")) { const e = JSON.parse(z); zeilen.set(`${f.split(".")[0]}|${e.name}|${e.lat}|${e.lon}`, e); }
  const nW = FAELLE * 2 + LAGEN.length * 2, nM = MONATE.length * STUNDEN.length + LAGEN.length, B = nW + nM, liste = [], teile = []; let fehlt = 0;
  for (const g of UE) for (const s of g.startplaetze) { const e = zeilen.get(`${g.id}|${s.name}|${s.lat}|${s.lon}`); if (!e) { fehlt++; continue; } const b = new Int8Array(B); [...e.w, ...e.ruhe].forEach((v, i) => { b[i] = Math.max(-127, Math.min(127, Math.round(v * 4))); }); e.misch.forEach((v, i) => { b[nW + i] = Math.round(v * 50); }); liste.push(`${g.id}|${s.name}`); teile.push(Buffer.from(b.buffer)); }
  fs.writeFileSync(K + "uebersicht/startwind.bin", Buffer.concat(teile)); fs.writeFileSync(K + "uebersicht/startwind.json", JSON.stringify({ fassung: 1, bytes: B, plaetze: liste }));
  console.log(`${liste.length} Plätze, ${(teile.length * B / 1024).toFixed(0)} KB${fehlt ? `, ${fehlt} FEHLEN noch` : ""}`);
}
