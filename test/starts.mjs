// starts.mjs – fliegt an jedem Startplatz eines Gebiets los wie im Spiel (40 m vor dem Platz, 35 m über Grund, Blick bergab): 25 s geradeaus ohne
// Steuern, dann 6 Minuten Autopilot. Meldet Plätze, an denen man in den ersten zwei Minuten aufsitzt, und Plätze ohne erreichbaren Landeplatz.
// Aufruf: [NUR=Regex] node test/starts.mjs [gebiet …]      (Sommer, 13 Uhr, 8 km/h Wind von vorn)
import { GEBIETE } from "../werkzeug/gebietsliste.mjs";
import fs from "node:fs"; import { seilWache, ende } from "./seile.mjs";
import { Hoehen } from "../spiel/js/kern/gelaende-daten.js";
import { Luftdaten } from "../spiel/js/kern/luft/umgebung.js";
import { baueAtmosphaere } from "../spiel/js/kern/atmosphaere.js";
import { baueAutopilot } from "../spiel/js/kern/autopilot.js";
import { SCHIRME, pilotFuer } from "../spiel/js/kern/schirm-daten.js";
import { baueSchirm, startZustand, schritt } from "../spiel/js/kern/flugmodell.js";
const RAD = Math.PI / 180, DT = 0.02, d = SCHIRME.epsilon, S = baueSchirm(d, pilotFuer(d, (d.startgewicht[0] + d.startgewicht[1]) / 2), { stuecke: 10 }), SEKTOR = { N: 0, NO: 45, O: 90, SO: 135, S: 180, SW: 225, W: 270, NW: 315 }; let schlecht = 0;
for (const geb of process.argv.length > 2 ? process.argv.slice(2) : GEBIETE) {
  const B = `${process.env.GLEITSCHIRM_DATEN || process.env.HOME + "/.local/share/gleitschirm-daten"}/kacheln/${geb}/`, G = JSON.parse(fs.readFileSync(B + "gebiet.json")), holen = async (p) => { try { const b = fs.readFileSync(B + p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } catch { throw Object.assign(new Error(p), { gibtEsNicht: true }); } }, H = new Hoehen(G, holen), D = new Luftdaten(H, holen);
  // wie im Spiel zählen auch Landeplätze der Nachbargebiete, soweit sie in Reichweite eines Starts liegen
  const fremd = GEBIETE.filter((n) => n !== geb).flatMap((n) => JSON.parse(fs.readFileSync(B.replace(/[^/]+\/$/, `${n}/gebiet.json`))).landeplaetze || []).filter((q) => G.startplaetze.some((s) => Math.hypot(q.lat - s.lat, (q.lon - s.lon) * 0.68) * 111.3 < 12));
  const lp = [...G.landeplaetze, ...fremd].map((q) => { const p = H.geoZuWelt(q.lat, q.lon); return { name: q.name, x: p.x, z: p.z, h: q.hoehe ?? null }; });
  for (const q of lp) { await H.ladeUm(q.x, q.z, 300, Math.min(13, H.feinsteStufe(q.x, q.z))); q.h ??= H.hoehe(q.x, q.z); }
  for (const sp of G.startplaetze) {
    if (process.env.NUR && !new RegExp(process.env.NUR).test(sp.name)) continue;
    const w = H.geoZuWelt(sp.lat, sp.lon); await H.ladeUm(w.x, w.z, 7000, 13); await H.ladeUm(w.x, w.z, 2500, 14); await H.ladeUm(w.x, w.z, 600, H.feinsteStufe(w.x, w.z));
    const g = H.gefaelle(w.x, w.z, 40), rein = Math.atan2(-g.x, g.z) / RAD, s = SEKTOR[sp.richtung]; let ri = rein; if (s != null) ri = s + Math.max(-35, Math.min(35, ((rein - s + 540) % 360) - 180)); ri = (ri + 360) % 360;
    const x = w.x + Math.sin(ri * RAD) * 40, zz = w.z - Math.cos(ri * RAD) * 40, h0 = H.hoehe(w.x, w.z), A = baueAtmosphaere({ hoehen: H, daten: D, uhr: 13, seed: 5, wahl: { monat: 6, wind: 8 / 3.6, windRichtung: ri, bezugHoehe: h0, thermik: 1 } }); await A.bereite({ x: w.x, y: h0, z: w.z });
    const flug = async (auto, dauer) => { const z = startZustand(S, { x, y: H.hoehe(x, zz) + 35, z: zz }, ri, 10.5), luft = A.fuehler(), wache = await seilWache(H, B, S, w.x, w.z, 4000), P = auto && baueAutopilot({ S, H, hindernis: wache.hindernis, steht: wache.steht, kurs: ri, A, landeplaetze: lp }); let min = 1e9, hoch = 0;
      for (let t = 0; t < dauer; t += DT) { if (Math.round(t / DT) % 50 === 0) await A.verwalten(z.p, z.t); schritt(S, z, P ? P.steuere(z, luft, DT) : { bremseL: 0, bremseR: 0, gewicht: 0, beschleuniger: 0 }, luft, DT); wache.nimm(z); const agl = z.p.y - H.hoehe(z.p.x, z.p.z); min = Math.min(min, agl); hoch = Math.max(hoch, z.p.y); if (agl < 1 || wache.treffer) break; } return { min, hoch, t: z.t, treffer: wache.text(), y: z.p.y, amPlatz: Math.min(...lp.map((q) => Math.hypot(z.p.x - q.x, z.p.z - q.z))) < 300 }; };
    const frei = await flug(false, 25), auto = await flug(true, 360), nah = lp.map((q) => ({ q, d: Math.hypot(q.x - w.x, q.z - w.z), gz: Math.hypot(q.x - w.x, q.z - w.z) / Math.max(1, h0 - q.h) })).sort((a, b) => a.gz - b.gz)[0]; A.ende();
    const gut = frei.min > 12 && (auto.min > 3 || auto.amPlatz || auto.t > 120) && nah.gz < 7; if (!gut) schlecht++;
    console.log(`${gut ? "ok    " : "PRÜFEN"} ${geb.padEnd(9)} ${sp.name.slice(0, 40).padEnd(41)} ${h0.toFixed(0).padStart(4)} m  Kurs ${ri.toFixed(0).padStart(3)}° (Gelände ${((rein + 360) % 360).toFixed(0).padStart(3)}°, ${sp.richtung || "–"})  geradeaus mind. ${frei.min.toFixed(0).padStart(3)} m  Autopilot mind. ${auto.min.toFixed(0).padStart(3)} m, ${(auto.hoch - h0).toFixed(0).padStart(4)} m Überhöhung  ${nah.q.name.slice(0, 26)}: Gleitzahl ${nah.gz.toFixed(1)}  ${auto.treffer}`);
  }
}
console.log(schlecht ? `${schlecht} Plätze ansehen` : "alles gut"); process.exitCode = schlecht ? 1 : 0;
ende();
