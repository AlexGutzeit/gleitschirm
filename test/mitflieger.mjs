// mitflieger.mjs – fliegen die Mitflieger vernünftig? Rechnet einen Flug mit Schwarm in Node (ohne Bild) und prüft Abstände, Hang, Klapper, Rechenzeit.
// Aufruf: node test/mitflieger.mjs [gebiet] [startplatz] [anzahl] [minuten] [monat 0–11] [uhr]
import fs from "node:fs";
import { Hoehen } from "../spiel/js/kern/gelaende-daten.js";
import { Luftdaten } from "../spiel/js/kern/luft/umgebung.js";
import { baueAtmosphaere } from "../spiel/js/kern/atmosphaere.js";
import { SCHIRME, PILOT } from "../spiel/js/kern/schirm-daten.js";
import { baueSchirm, startZustand, schritt, messwerte } from "../spiel/js/kern/flugmodell.js";
import { baueAutopilot } from "../spiel/js/kern/autopilot.js";
import { baueMitflieger } from "../spiel/js/kern/mitflieger.js";

const [geb = "koessen", start = "", anzahl = "6", minuten = "20", monat = "6", uhr = "13"] = process.argv.slice(2), DT = 1 / 150, RAD = Math.PI / 180;
const B = `${process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`}/kacheln/${geb}/`, G = JSON.parse(fs.readFileSync(B + "gebiet.json"));
const holen = async (p) => { try { const b = fs.readFileSync(B + p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } catch { throw Object.assign(new Error(p), { gibtEsNicht: true }); } };
const H = new Hoehen(G, holen), D = new Luftdaten(H, holen), sp = G.startplaetze.find((s) => s.name.includes(start)) || G.startplaetze[0], w = H.geoZuWelt(sp.lat, sp.lon);
await H.ladeUm(w.x, w.z, 9000, 13); await H.ladeUm(w.x, w.z, 5000, 14);
const g = H.gefaelle(w.x, w.z, 40), l = Math.hypot(g.x, g.z), bergab = { x: -g.x / l, z: -g.z / l }, kurs = (Math.atan2(-g.x, g.z) / RAD + 360) % 360, hb = H.hoehe(w.x, w.z);
const A = baueAtmosphaere({ hoehen: H, daten: D, uhr: +uhr, seed: 3, wahl: { monat: +monat, wind: 2, windRichtung: kurs, bezugHoehe: hb, thermik: 1 } }); await A.bereite({ x: w.x, y: hb, z: w.z });
const lp = (G.landeplaetze || []).map((q) => { const p = H.geoZuWelt(q.lat, q.lon); return { x: p.x, z: p.z, h: q.hoehe ?? H.hoehe(p.x, p.z) }; });
const M = baueMitflieger({ H, A, start: { x: w.x, z: w.z, bergab, kurs }, landeplaetze: lp, anzahl: +anzahl, seed: 5, lade: (x, z) => H.ladeUm(x, z, 900, 14) }); M.besetze();
const S = baueSchirm(SCHIRME.codexL, PILOT), z = startZustand(S, { x: w.x + bergab.x * 40, y: H.hoehe(w.x + bergab.x * 40, w.z + bergab.z * 40) + 35, z: w.z + bergab.z * 40 }, kurs), auto = baueAutopilot({ S, H, A, kurs, landeplaetze: lp, verkehr: () => M.alle.filter((a) => !a.gelandet) });
console.log(`${G.name}, ${sp.name}: ${M.alle.length} schon in der Luft, Ziel ${anzahl}`);
let nah = 1e9, nahSpieler = 1e9, engZeit = 0, rechnen = 0, n = 0, gleicheRichtung = 0, zusammen = 0; const gesehen = new Map(), T0 = Date.now();
for (let t = 0; t < minuten * 60; t += DT, n++) {
  if (n % 75 === 0) { const a = A.verwalten(z.p, z.t); if (a) await a; if (n % 3000 === 0) await H.ladeUm(z.p.x, z.p.z, 4500, 14); }
  schritt(S, z, auto.steuere(z, A.luft, DT), A.luft, DT); if (auto.zustand.agl < 0.2) { console.log(`  Spieler (Autopilot) gelandet nach ${(t / 60).toFixed(1)} min: Sinken ${(-messwerte(S, z, A.luft).vario).toFixed(1)} m/s, Fahrt über Grund ${(messwerte(S, z, A.luft).grund * 3.6).toFixed(0)} km/h`); break; }
  if (n % 3 === 0) { const t0 = performance.now(); M.schritt(z, n % 30 ? null : messwerte(S, z, A.luft), 3 * DT); rechnen += performance.now() - t0; }
  if (n % 30 === 0) {
    const L = M.alle.filter((a) => !a.gelandet);
    for (const a of M.alle) { const m = gesehen.get(a.nr) || { a, min: 1e9, max: -1e9, t: 0, agl: 1e9 }; gesehen.set(a.nr, m); m.t += 0.2; m.min = Math.min(m.min, a.p.y); m.max = Math.max(m.max, a.p.y); m.land = a.gelandet > 0; m.ende = [a.p.x, a.p.z]; m.nan ||= !(a.p.x === a.p.x); if (!a.gelandet && a.z.t > 15) { const h = a.p.y - H.hoehe(a.p.x, a.p.z); m.agl = Math.min(m.agl, h); } }
    for (let i = 0; i < L.length; i++) { const ds = Math.hypot(L[i].p.x - z.p.x, L[i].p.y - z.p.y, L[i].p.z - z.p.z); nahSpieler = Math.min(nahSpieler, ds); for (let j = i + 1; j < L.length; j++) { const d = Math.hypot(L[i].p.x - L[j].p.x, L[i].p.y - L[j].p.y, L[i].p.z - L[j].p.z); nah = Math.min(nah, d); if (d < 15) engZeit += 0.2;
      if (d < 140 && L[i].kurbelt && L[j].kurbelt) { zusammen += 0.2; if (L[i].dreht * L[j].dreht > 0) gleicheRichtung += 0.2; } } }
  }
}
for (const [nr, m] of gesehen) console.log(`  ${String(nr).padStart(2)} ${m.a.id.padEnd(9)} ${m.a.vomStart ? "Start" : "Luft "} ${(m.t / 60).toFixed(1).padStart(5)} min, ${m.min | 0}–${m.max | 0} m, tiefster Hangabstand ${m.agl | 0} m, Klapper ${m.a.klapper}${m.a.z.rettung ? ", AM RETTER" : ""}${m.a.z.krawatte ? ", verhängt" : ""}${m.land ? `, gelandet (Hangneigung ${(Math.hypot(...Object.values(H.gefaelle(...m.ende, 20))) * 100 | 0)} %, nächster Platz ${Math.min(...lp.map((q) => Math.hypot(q.x - m.ende[0], q.z - m.ende[1]))) | 0} m)` : ""}${m.nan ? " UNGÜLTIGE ZAHLEN" : ""}`);
console.log(`  engster Abstand untereinander ${nah.toFixed(0)} m (unter 15 m: ${engZeit.toFixed(1)} s), zum Spieler ${nahSpieler.toFixed(0)} m; gemeinsam gekreist ${zusammen.toFixed(0)} s, davon gleichsinnig ${(100 * gleicheRichtung / Math.max(1, zusammen)).toFixed(0)} %`);
console.log(`  Rechenzeit Schwarm ${(rechnen / (n * DT)).toFixed(1)} ms je Flugsekunde; Lauf ${((Date.now() - T0) / 1000).toFixed(0)} s; Spieler in ${z.p.y | 0} m`);
A.ende();
