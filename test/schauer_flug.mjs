// schauer_flug.mjs [gebiet] [startplatz] [schirm] – kommt der Autopilot vor der Böenfront herunter? Je Fall ein Flug in Node, mit und ohne Blick zum Himmel.
import fs from "node:fs";
import { Hoehen } from "../spiel/js/kern/gelaende-daten.js";
import { Luftdaten } from "../spiel/js/kern/luft/umgebung.js";
import { baueAtmosphaere } from "../spiel/js/kern/atmosphaere.js";
import { SCHIRME, pilotFuer } from "../spiel/js/kern/schirm-daten.js";
import { baueSchirm, startZustand, schritt, messwerte, naesse } from "../spiel/js/kern/flugmodell.js";
import { baueAutopilot } from "../spiel/js/kern/autopilot.js";
const [geb = "koessen", start = "", schirm = "epsilon"] = process.argv.slice(2), DT = 1 / 150, RAD = Math.PI / 180, UHR = 14.5;
const B = `${process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`}/kacheln/${geb}/`, G = JSON.parse(fs.readFileSync(B + "gebiet.json"));
const holen = async (p) => { try { const b = fs.readFileSync(B + p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } catch { throw Object.assign(new Error(p), { gibtEsNicht: true }); } };
const H = new Hoehen(G, holen), D = new Luftdaten(H, holen), sp = G.startplaetze.find((s) => s.name.includes(start)) || G.startplaetze[0], w = H.geoZuWelt(sp.lat, sp.lon);
await H.ladeUm(w.x, w.z, 9000, 13); await H.ladeUm(w.x, w.z, 3000, 14);
const g = H.gefaelle(w.x, w.z, 40), l = Math.hypot(g.x, g.z), bergab = { x: -g.x / l, z: -g.z / l }, kurs = (Math.atan2(-g.x, g.z) / RAD + 360) % 360, hb = H.hoehe(w.x, w.z);
const lp = (G.landeplaetze || []).map((q) => { const p = H.geoZuWelt(q.lat, q.lon); return { x: p.x, z: p.z, h: q.hoehe ?? H.hoehe(p.x, p.z) }; }), d0 = SCHIRME[schirm], pilot = pilotFuer(d0, (d0.startgewicht[0] + 2 * d0.startgewicht[1]) / 3);
let fehler = 0;
for (const [name, abst, ri, alter] of [["Schauer 6 km im Osten, reift gerade", 6000, 90, 10], ["Schauer 7 km im Westen, regnet schon", 7000, 270, 24], ["Zelle wächst über dem Startplatz", 1200, 200, 1]]) for (const blind of [false, true]) {
  const A = baueAtmosphaere({ hoehen: H, daten: D, uhr: UHR, seed: 3, wahl: { monat: 6, wind: 2, windRichtung: kurs, bezugHoehe: hb, thermik: 1, labil: 1 } }); await A.bereite({ x: w.x, y: hb, z: w.z });
  const ort = { x: w.x + Math.sin(ri * RAD) * abst, z: w.z - Math.cos(ri * RAD) * abst }; A.schauer.setze([A.schauer.neueZelle(4242, { ...ort, h: H.hoehe(ort.x, ort.z, 11) }, UHR * 3600 - alter * 60, 1.05, 0)]);
  const S = baueSchirm(d0, pilot), z = startZustand(S, { x: w.x + bergab.x * 40, y: H.hoehe(w.x + bergab.x * 40, w.z + bergab.z * 40) + 35, z: w.z + bergab.z * 40 }, kurs), AA = blind ? new Proxy(A, { get: (o, k) => (k === "gefahr" ? undefined : Reflect.get(o, k)) }) : A;
  const auto = baueAutopilot({ S, H, A: AA, kurs, landeplaetze: lp }); let hMax = 0, klapper = 0, zu = false, ohr = 0, wind = 0, wolke = 0, regen = 0, minSink = 0, n = 0, text = "nach 45 min noch in der Luft", front0 = null;
  for (let t = 0; t < 2700; t += DT, n++) {
    if (n % 75 === 0) { const a = A.verwalten(z.p, z.t); if (a) await a; if (n % 3000 === 0) await H.ladeUm(z.p.x, z.p.z, 3500, 14); const q = A.teile(z.p, z.t); wind = Math.max(wind, Math.hypot(q.wind.x, q.wind.z)); if (q.inWolke > 0.5) wolke += 0.5; if (q.regen > 0.1) regen += 0.5; naesse(z, q.regen, 0.5); const gf = A.gefahr(z.p, z.t); if (front0 === null && gf?.front === 0) front0 = t; }
    schritt(S, z, auto.steuere(z, A.luft, DT), A.luft, DT); hMax = Math.max(hMax, z.p.y); if (z.ohren > 0.5) ohr += DT; const kl = z.geklappt - z.ohrFlaeche; if (kl > 0.15 && !z.ohrNach) { if (!zu) klapper++; zu = true; } else if (kl < 0.05) zu = false; minSink = Math.min(minSink, messwerte(S, z, A.luft).vario);
    if (auto.zustand.agl < 0.2) { const m = messwerte(S, z, A.luft), d = Math.min(...lp.map((q) => Math.hypot(q.x - z.p.x, q.z - z.p.z))), W = A.teile({ x: z.p.x, y: z.p.y + 5, z: z.p.z }, z.t).wind; text = `gelandet nach ${(t / 60).toFixed(1)} min, ${d.toFixed(0)} m neben einem Landeplatz, Sinken ${(-m.vario).toFixed(1)} m/s, Grund ${(m.grund * 3.6).toFixed(0)} km/h, Bodenwind ${(3.6 * Math.hypot(W.x, W.z)).toFixed(0)} km/h`; const gf = A.gefahr(z.p, z.t); text += gf && gf.front > 0 ? `, Front käme in ${(gf.front / 60).toFixed(0)} min` : ", Front war schon da"; if (!blind && !(gf?.front > 0)) { fehler++; text += "  <-- zu spät"; } break; }
  }
  console.log(`${blind ? "  blind " : name + "\n  sieht "} ${text}; höchstens ${hMax | 0} m (Basis ${A.stand.lcl | 0}), Ohren ${ohr.toFixed(0)} s, Klapper ${klapper}, Wind bis ${(3.6 * wind).toFixed(0)} km/h, in der Wolke ${wolke.toFixed(0)} s, Regen ${regen.toFixed(0)} s${front0 !== null ? `, Front traf nach ${(front0 / 60).toFixed(0)} min` : ""}`); A.ende();
}
console.log(fehler ? `${fehler} Auffälligkeiten` : "alles in Ordnung"); process.exit(0);
