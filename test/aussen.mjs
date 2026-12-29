// aussen.mjs – Außenlandungen des Autopiloten: von jedem Startplatz ein Stück hinaus, 160 m über Grund, abends ohne Thermik, kein Landeplatz in
// Reichweite. Gemessen wird, wo und wie er aufsetzt: Fahrt über Grund, Sinken, Neigung, Waldanteil des Bodenfelds.
// Aufruf:  node test/aussen.mjs [gebiet]
import { GEBIETE } from "../werkzeug/gebietsliste.mjs";
import fs from "node:fs"; import { seilWache, ende } from "./seile.mjs"; const W = new URL("../spiel/js/kern/", import.meta.url).href;
const { Hoehen } = await import(W + "gelaende-daten.js"), { Luftdaten } = await import(W + "luft/umgebung.js"), { baueAtmosphaere } = await import(W + "atmosphaere.js"), { SCHIRME, pilotFuer } = await import(W + "schirm-daten.js"), { baueSchirm, startZustand, schritt } = await import(W + "flugmodell.js"), { dreh } = await import(W + "mathe.js");
const { baueAutopilot } = await import(process.env.AUTOPILOT || W + "autopilot.js");      // AUTOPILOT=…: ältere Fassung zum Vergleich
const RAD = Math.PI / 180, d = SCHIRME.epsilon, S = baueSchirm(d, pilotFuer(d, 95), { stuecke: 10 }), fahrt = []; let n = 0, wald = 0, steil = 0, schnell = 0, oben = 0, seile = 0;
for (const geb of GEBIETE.filter((g) => !process.argv[2] || g === process.argv[2])) {
  const B = `${process.env.GLEITSCHIRM_DATEN || process.env.HOME + "/.local/share/gleitschirm-daten"}/kacheln/${geb}/`, G = JSON.parse(fs.readFileSync(B + "gebiet.json")), holen = async (p) => { try { const b = fs.readFileSync(B + p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } catch { throw Object.assign(new Error(p), { gibtEsNicht: true }); } };
  const H = new Hoehen(G, holen), D = new Luftdaten(H, holen), schritte = Math.max(1, Math.floor(G.startplaetze.length / 6));
  for (const [i, sp] of G.startplaetze.filter((_, k) => k % schritte === 0).slice(0, 6).entries()) {
    const w = H.geoZuWelt(sp.lat, sp.lon); await H.ladeUm(w.x, w.z, 6000, 13); await H.ladeUm(w.x, w.z, 3000, 14);
    const g = H.gefaelle(w.x, w.z, 40), l = Math.hypot(g.x, g.z), hinaus = 400 + 500 * (i % 3), x = w.x - g.x / l * hinaus, z0 = w.z - g.z / l * hinaus, kurs = Math.atan2(-g.x, g.z) / RAD, h = H.hoehe(x, z0);
    const A = baueAtmosphaere({ hoehen: H, daten: D, uhr: 18.5, seed: 3, wahl: { monat: 6, wind: (i % 2 ? 18 : 9) / 3.6, windRichtung: kurs, bezugHoehe: h, thermik: 0.3 } }); await A.bereite({ x, y: h + 160, z: z0 });
    const z = startZustand(S, { x, y: h + 160, z: z0 }, kurs, 10.5), luft = A.fuehler(), wache = await seilWache(H, B, S, x, z0, 5000), auto = baueAutopilot({ S, H, hindernis: wache.hindernis, steht: wache.steht, hand: { radius: 38, einstieg: 1.2 }, A: { teile: A.teile, get baerte() { return []; }, get stand() { return A.stand; }, puls: () => 0, bodenBei: A.bodenBei }, kurs, landeplaetze: [] }); z.t = 100;
    for (let t = 0; t < 1500; t += 0.02) { const ein = auto.steuere(z, luft, 0.02); schritt(S, z, ein, luft, 0.02); wache.nimm(z); if (auto.zustand.agl < 0.3 || wache.treffer) break; }
    const v = dreh(z.qq, z.vb), vg = Math.hypot(v.x, v.z) * 3.6, q = H.gefaelle(z.p.x, z.p.z, 30), ng = Math.hypot(q.x, q.z), b = D.bodenBei(z.p.x, z.p.z), wa = (b & 15) / 15, u = auto.pilot.zustand.wind, unten = auto.zustand.agl < 0.3;
    if (!unten) oben++; else { n++; fahrt.push(vg); if (wa > 0.5) wald++; if (ng > 0.25) steil++; if (vg > 28) schnell++; }
    console.log(`${geb.padEnd(13)} ${sp.name.slice(0, 26).padEnd(27)} Wind ${(Math.hypot(u.x, u.z) * 3.6).toFixed(0).padStart(2)}  ${unten ? "gelandet" : "OBEN    "} ${(z.t - 100).toFixed(0).padStart(4)} s  Grund ${vg.toFixed(0).padStart(3)} km/h  Sinken ${(-v.y).toFixed(1)}  Neigung ${(ng * 100).toFixed(0).padStart(3)} %  Wald ${(wa * 100).toFixed(0).padStart(3)} %  Wärme ${((b >> 4) * 0.04).toFixed(2)}  ${wache.text()}`); if (wache.treffer) seile++;
    A.ende();
  }
}
console.log(`${n} Außenlandungen (${oben} noch oben): im Mittel ${(fahrt.reduce((a, b) => a + b, 0) / Math.max(1, n)).toFixed(1)} km/h über Grund, über 28 km/h ${schnell}, im Wald ${wald}, steiler als 25 % ${steil}, ins Seil ${seile}`);
process.exitCode = schnell > 0.25 * n ? 1 : 0;
ende();
