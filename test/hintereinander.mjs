// hintereinander.mjs – Zwei fliegen in einer Runde hintereinander durch ruppige Luft (Alex, 01.01.2027): Zieht sich der Vordere an einem Wirbel einen Klapper, muss der Hintere auf denselben Wirbel treffen.
// Hat er den Vorderen beobachtet und vorher angebremst, kommt er vielleicht ohne davon. Der Hintere startet einige Sekunden später in derselben Luft (mit dem Wind versetzt), beide lassen den Schirm laufen.
// Gegenprobe „fremde Böen“: derselbe Flug mit den Böen eines Dritten, der woanders ist. Aufruf: node test/hintereinander.mjs [gebiet] [startplatz] [schirm,…] [flüge]      FALL=Lee WIND=28
import fs from "node:fs";
import { Hoehen } from "../spiel/js/kern/gelaende-daten.js";
import { Luftdaten } from "../spiel/js/kern/luft/umgebung.js";
import { baueAtmosphaere } from "../spiel/js/kern/atmosphaere.js";
import { SCHIRME, pilotFuer } from "../spiel/js/kern/schirm-daten.js";
import { baueSchirm, startZustand, schritt } from "../spiel/js/kern/flugmodell.js";
import { zufall } from "../spiel/js/kern/mathe.js";
const [geb = "koessen", start = "Unterberghorn 1", arten = "epsilon,codexL", anzahl = "60"] = process.argv.slice(2), DT = 1 / 100, RAD = Math.PI / 180;
const B = `${process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`}/kacheln/${geb}/`, G = JSON.parse(fs.readFileSync(B + "gebiet.json"));
const holen = async (p) => { try { const b = fs.readFileSync(B + p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } catch { throw Object.assign(new Error(p), { gibtEsNicht: true }); } };
const H = new Hoehen(G, holen), D = new Luftdaten(H, holen), sp = G.startplaetze.find((s) => s.name.includes(start)) || G.startplaetze[0], w = H.geoZuWelt(sp.lat, sp.lon); await H.ladeUm(w.x, w.z, 8000, 13); await H.ladeUm(w.x, w.z, 4500, 14);
const hb = H.hoehe(w.x, w.z), prozent = (n, m) => `${(100 * n / m).toFixed(0).padStart(3)} %`, k = (x, n = 1) => x.toFixed(n).replace(".", ",");

const WIND = +(process.env.WIND ?? 28), A = baueAtmosphaere({ hoehen: H, daten: D, uhr: 13, seed: 3, wahl: { monat: 6, wind: WIND / 3.6, windRichtung: 200, bezugHoehe: hb, thermik: 1, turbulenz: 1 }, gemeinsam: { uhr0: 13, stellen: new Map(), melde: () => {} } }); await A.bereite({ x: w.x, y: hb, z: w.z });
const zz = zufall(11), orte = [], DAUER = 30; for (let v = 0; v < 9000 && orte.length < +anzahl; v++) { const a = zz() * 2 * Math.PI, r = 1800 * Math.sqrt(zz()), x = w.x + r * Math.cos(a), z = w.z + r * Math.sin(a), h = H.hoehe(x, z), y = h + 80 + 240 * zz() ** 1.5, q = A.teile({ x, y, z }, 0); if (q.lee < 0.45 || !(h > 0)) continue; orte.push({ x, y, z, kurs: zz() * 360, wind: q.wind, t0: 5 + 20 * zz() }); }
console.log(`${geb}, Lee bei ${WIND} km/h: ${orte.length} Stellen, je ${DAUER} s ohne Eingreifen`);
/** ein Flug: nach (s) hinter dem Vorderen, fremd (s): Böen einer anderen Zeit, bremse(t): beidseitig */
function flug(S, o, nach, { fremd = 0, bremse = () => 0 } = {}) {
  const f = A.fuehler(), luft = fremd ? (p, t) => { const u = { ...f({ x: p.x, y: p.y, z: p.z }, t + fremd) }; return u; } : f, p0 = { x: o.x + o.wind.x * nach, y: o.y, z: o.z + o.wind.z * nach }, z = startZustand(S, p0, o.kurs), L = []; z.t = o.t0 + nach - 4;
  for (let t = 0; t < 4; t += DT) { schritt(S, z, {}, luft, DT); z.p = { ...p0 }; } const ab = z.t; let m = 0, tk = null;
  for (let t = 0; t < DAUER; t += DT) { const b = bremse(t, z); schritt(S, z, b ? { bremseL: b[0] ?? b, bremseR: b[1] ?? b } : {}, luft, DT); m = Math.max(m, z.geklappt); if (tk === null && z.geklappt > 0.2) tk = t; if (L.length * 0.1 <= t) { const u = luft(z.p, ab + t); L.push({ t, x: z.p.x, y: z.p.y, z: z.p.z, uy: u.y, g: z.geklappt }); } if (z.p.y - H.hoehe(z.p.x, z.p.z) < 8) break; } return { m, tk, L };
}
/** Pilot, der die Bremsen aktiv führt (DHV-Info 186): Fällt der Steuerdruck auf einer Seite ab, zieht er dort sofort nach, bis er wieder wie gewohnt ist. verzug (s): überrascht rund 0,4, vorgewarnt rund 0,1; ab, bis: nur in dieser Zeit */
function aktiver(S, verzug, ab = 0, bis = 1e9) {
  const spur = [], h = [0.08, 0.08]; let gewohnt = null; return (t, z) => { const P = [0, 0], F = [0, 0]; if (z.alpha) for (let i = 0; i < S.N; i++) { const s = S.stuecke[i], k = s.seite < 0 ? 0 : 1, v = Math.hypot(z.vb.x, z.vb.y, z.vb.z); P[k] += Math.max(0, z.alpha[i] + 0.06 + 0.19 * (z._dB?.[i] || 0)) * v * v * s.S * z.f[i]; F[k] += s.S; }
    const p = [P[0] / F[0], P[1] / F[1]], m = (p[0] + p[1]) / 2; gewohnt = gewohnt === null ? m : gewohnt + (m - gewohnt) * DT / 4; spur.push(p.map((x) => x / gewohnt)); const w = spur[Math.max(0, spur.length - 1 - Math.round(verzug / DT))]; if (t < ab || t > bis) { h[0] = h[1] = 0.08; return h; }
    for (const k of [0, 1]) { const soll = Math.min(0.6, Math.max(0, 0.08 + 1.1 * (1 - w[k]))); h[k] += Math.max(-2.5 * DT, Math.min(2.5 * DT, soll - h[k])); } return h; };
}
const korr = (P) => { const n = P.length, mx = P.reduce((s, p) => s + p[0], 0) / n, my = P.reduce((s, p) => s + p[1], 0) / n; let a = 0, b = 0, c = 0; for (const [x, y] of P) { a += (x - mx) * (y - my); b += (x - mx) ** 2; c += (y - my) ** 2; } return a / Math.sqrt(b * c); };
let schlecht = 0; for (const id of arten.split(",")) { const S = baueSchirm(SCHIRME[id], pilotFuer(SCHIRME[id]), { stuecke: 12 });
  for (const nach of [2, 4]) { let vorn = 0, gleich = 0, fremdK = 0, bereit = 0; const P = [], Q = [], gr = [[], [], [], []];
    for (const o of orte) { const v = flug(S, o, 0), ende = v.tk ?? DAUER, h = flug(S, o, nach), f = flug(S, o, nach, { fremd: 3600 }); for (let i = 0; i < Math.min(v.L.length, h.L.length, f.L.length) && v.L[i].t < Math.min(ende, 8); i++) { P.push([v.L[i].uy, h.L[i].uy]); Q.push([v.L[i].uy, f.L[i].uy]); }
      if (v.tk === null) continue; vorn++; const da = (x) => x.tk !== null && Math.abs(x.tk - v.tk) < 2; if (da(h)) gleich++; if (da(f)) fremdK++; const b = flug(S, o, nach, { bremse: aktiver(S, 0.1, v.tk - nach + 0.5, v.tk + 4) }); if (da(b)) bereit++; const groesst = (x) => Math.max(0, ...x.L.filter((l) => Math.abs(l.t - v.tk) < 3).map((l) => l.g)); [v, h, f, b].forEach((x, i) => gr[i].push(groesst(x))); }
    const mit = (L) => (100 * L.reduce((s, x) => s + x, 0) / Math.max(1, L.length)).toFixed(0), r = korr(P), r0 = korr(Q); console.log(`${id.padEnd(8)} ${nach} s (rund ${nach * 10} m) dahinter: Auf und Ab wie beim Vorderen r = ${r.toFixed(2)} (fremde Böen ${r0.toFixed(2)}) · Klapper vorn ${vorn}, dahinter an derselben Stelle ${gleich} (fremde Böen ${fremdK}), vorgewarnt und aktiv ${bereit} · Größe im Mittel vorn ${mit(gr[0])} %, hinten ${mit(gr[1])} %, vorgewarnt ${mit(gr[3])} %, fremd ${mit(gr[2])} %`); if (!(r > 0.7)) schlecht++; }
}
console.log(schlecht ? "FEHLER: Der Hintere trifft nicht auf dieselben Wirbel" : "alles gut"); A.ende(); process.exit(schlecht ? 1 : 0);
