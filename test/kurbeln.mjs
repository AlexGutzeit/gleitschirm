// kurbeln.mjs – wie gut kreist der Regel-Pilot? Er fliegt mit 0–60 m Versatz auf bekannte Bärte zu; gemessen wird das Steigen gegen das, was ein
// Kreis von 35 m Radius genau um den Kern brächte. Aufruf: node test/kurbeln.mjs [gebiet] [nr] [uhr] [monat] [wind km/h] [--laut]
import fs from "node:fs";
import { Hoehen } from "../spiel/js/kern/gelaende-daten.js";
import { Luftdaten } from "../spiel/js/kern/luft/umgebung.js";
import { baueAtmosphaere } from "../spiel/js/kern/atmosphaere.js";
import { SCHIRME, pilotFuer } from "../spiel/js/kern/schirm-daten.js";
import { baueSchirm, startZustand, schritt } from "../spiel/js/kern/flugmodell.js";
const { bauePilot } = await import(process.env.AUTOPILOT || "../spiel/js/kern/autopilot.js");      // AUTOPILOT=/pfad: ältere Fassung zum Vergleich
const [g = "pustertal", nr = "0", uhr = "12.5", mon = "6", wind = "8"] = process.argv.slice(2).filter((a) => !a.startsWith("--")), laut = process.argv.includes("--laut"), RAD = Math.PI / 180, DT = 1 / 50;
const B = `${process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`}/kacheln/${g}/`, G = JSON.parse(fs.readFileSync(B + "gebiet.json")), holen = async (p) => { const b = fs.readFileSync(B + p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const H = new Hoehen(G, holen), D = new Luftdaten(H, holen), sp = G.startplaetze[+nr], w = H.geoZuWelt(sp.lat, sp.lon); await H.ladeUm(w.x, w.z, 12000, 12); await H.ladeUm(w.x, w.z, 8000, 13);
const h = H.hoehe(w.x, w.z), gr = H.gefaelle(w.x, w.z, 40), kurs = Math.atan2(-gr.x, gr.z) / RAD, A = baueAtmosphaere({ hoehen: H, daten: D, uhr: +uhr, seed: 3, wahl: { monat: +mon, wind: +wind / 3.6, windRichtung: kurs, bezugHoehe: h } }); await A.bereite({ x: w.x, y: h, z: w.z });
const d = SCHIRME.codexL, S = baueSchirm(d, pilotFuer(d, 110), { stuecke: 10 }), erg = [];
const bart = (b, y, t) => { const k = Math.min(b.n - 1, Math.max(0, Math.round((y - b.h) / 25))); return { x: b.cx[k], z: b.cz[k], w: b.wk[k] * A.puls(b, t, k), R: b.R[k] }; };
for (const hoch of [150, 400, 800]) {
  const L = A.baerte.filter((b) => !b.umkehr && b.wMax > 2.8 && b.top > b.h + hoch + 500 && [0, 80, 160, 240].every((t) => A.puls(b, t, Math.round(hoch / 25)) > 0.6)).slice(0, 14); let i = 0;
  for (const b of L) {
    const y = b.h + hoch, m = bart(b, y, 0), a = i * 137.5 * RAD, quer = (i % 4) * 20; i++; const ex = Math.sin(a), ez = -Math.cos(a), x = m.x - ex * 170 - ez * quer, zz = m.z - ez * 170 + ex * quer; if (H.hoehe(x, zz) > y - 60) continue;
    const z = startZustand(S, { x, y, z: zz }, a / RAD, 10.5), luft = A.fuehler(), P = bauePilot(S, { hoehe: (p, q) => H.hoehe(p, q) }); let soll = 0, ab = 0, d2 = 0, n2 = 0, y60 = y, spur = [];
    for (let t = 0; t < 240; t += DT) { const zi = bart(b, z.p.y, z.t), wi = P.zustand.wind || { x: 0, z: 0 }, tx = zi.x - ez * quer - z.p.x, tz = zi.z + ex * quer - z.p.z, tl = Math.hypot(tx, tz) || 1;
      schritt(S, z, P.steuere(z, luft, DT, Math.atan2(tx / tl * 10.8 - wi.x, -(tz / tl * 10.8 - wi.z)) / RAD, t > 5), luft, DT); if (Math.abs(t - 60) < DT / 2) y60 = z.p.y; const c = bart(b, z.p.y, z.t); if (t > 60) { soll += (c.w * Math.exp(-((35 / c.R) ** 2)) - 1.25) * DT; const e = Math.hypot(z.p.x - c.x, z.p.z - c.z); d2 += Math.min(e, 400); n2++; if (P.zustand.modus !== "kurbeln") ab += DT; } if (Math.round(t / DT) % 1000 === 0) spur.push(`${Math.hypot(z.p.x - c.x, z.p.z - c.z).toFixed(0)}/${P.zustand.steigen.toFixed(1)}`); if (H.hoehe(z.p.x, z.p.z) > z.p.y - 5) break; }
    const ist = (z.p.y - y60) / 180, s = soll / 180; erg.push({ hoch, ist, s, d: d2 / n2, ab }); if (laut) console.log(`${hoch} m über dem Fuß, Kern ${m.w.toFixed(1)} R ${m.R.toFixed(0)} quer ${quer}: ${ist.toFixed(1)} von ${s.toFixed(1)} m/s, Abstand zum Kern ${(d2 / n2).toFixed(0)} m, nicht im Kreis ${ab.toFixed(0)} s | ${spur.join(" ")}`);
  }
}
for (const hoch of [150, 400, 800]) { const e = erg.filter((q) => q.hoch === hoch), m = (f) => e.reduce((a, q) => a + f(q), 0) / Math.max(1, e.length); console.log(`${hoch} m: ${e.length} Bärte, Steigen ${m((q) => q.ist).toFixed(2)} von ${m((q) => q.s).toFixed(2)} m/s = ${(100 * m((q) => q.ist) / m((q) => q.s)).toFixed(0)} %, Abstand ${m((q) => q.d).toFixed(0)} m, verloren ${e.filter((q) => q.ab > 60).length}`); }
A.ende(); process.exit(0);
