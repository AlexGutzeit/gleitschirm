// landen.mjs – Landeanflüge des Autopiloten: aus 900 m Entfernung und gut 200 m Höhe zu je vier Plätzen jedes Gebiets, bei schwachem und frischem
// Wind. Gemessen werden Fahrt über Grund, Sinken und Abstand zum Platz beim Aufsetzen.
// Aufruf:  node test/landen.mjs [Teil eines Platznamens → jeden Schritt ausgeben]
import fs from "node:fs"; const W = new URL("../spiel/js/kern/", import.meta.url).href;
const { Hoehen } = await import(W + "gelaende-daten.js"), { Luftdaten } = await import(W + "luft/umgebung.js"), { baueAtmosphaere } = await import(W + "atmosphaere.js"), { baueAutopilot } = await import(W + "autopilot.js"), { SCHIRME, pilotFuer } = await import(W + "schirm-daten.js"), { baueSchirm, startZustand, schritt } = await import(W + "flugmodell.js"), { dreh } = await import(W + "mathe.js");
const RAD = Math.PI / 180, d = SCHIRME.epsilon, S = baueSchirm(d, pilotFuer(d, 95), { stuecke: 10 }); let schlecht = 0; const fahrt = [], weit = [];
for (const geb of ["koessen", "neunerkoepfle", "pustertal", "grappa"]) {
  const B = `${process.env.GLEITSCHIRM_DATEN || process.env.HOME + '/.local/share/gleitschirm-daten'}/kacheln/${geb}/`, G = JSON.parse(fs.readFileSync(B + "gebiet.json")), holen = async (p) => { try { const b = fs.readFileSync(B + p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } catch { throw Object.assign(new Error(p), { gibtEsNicht: true }); } }, H = new Hoehen(G, holen), D = new Luftdaten(H, holen);
  const lp = G.landeplaetze.map((q) => { const p = H.geoZuWelt(q.lat, q.lon); return { name: q.name, x: p.x, z: p.z, h: q.hoehe ?? null }; });
  for (const l of lp.slice(0, 4)) { await H.ladeUm(l.x, l.z, 6000, 13); await H.ladeUm(l.x, l.z, 2500, 14); l.h ??= H.hoehe(l.x, l.z);
    for (const [wind, ri] of [[8, 270], [16, 30]]) {
      const A = baueAtmosphaere({ hoehen: H, daten: D, uhr: 18.5, seed: 3, wahl: { monat: 6, wind: wind / 3.6, windRichtung: ri, bezugHoehe: l.h + 1000, thermik: 0.3 } }); await A.bereite({ x: l.x, y: l.h + 200, z: l.z });
      let r = 900, w = ri * 1.7 * RAD, x, z0; for (let k = 0; k < 12; k++, w += 0.5) { x = l.x + r * Math.sin(w); z0 = l.z + r * Math.cos(w); if (H.hoehe(x, z0) < l.h + 80) break; }
      const kurs = Math.atan2(l.x - x, -(l.z - z0)) / RAD, z = startZustand(S, { x, y: Math.max(l.h, H.hoehe(x, z0)) + 220, z: z0 }, kurs, 10.5), luft = A.fuehler(), auto = baueAutopilot({ S, H, hand: { radius: 38, einstieg: 1.2 }, A: { get baerte() { return []; }, get stand() { return A.stand; }, puls: () => 0 }, kurs, landeplaetze: lp }); z.t = 100;
      const spur = process.argv[2] && l.name.includes(process.argv[2]); if (process.argv[2] && !spur) { A.ende(); continue; } for (let t = 0; t < 500; t += 0.02) { if (spur && Math.round(t / 0.02) % 250 === 0) { const M = auto.zustand, L = auto.lotse.zustand; console.log(`   ${t.toFixed(0)} s  Ost ${(z.p.x - l.x) | 0} Süd ${(z.p.z - l.z) | 0}  über Platz ${(z.p.y - l.h) | 0}  agl ${M.agl | 0}  Kurs ${L.kurs | 0}/${L.wunsch | 0} ${L.landen ? 'LANDEN ' + lp.find((q) => q.x === L.landen.x)?.name : ''}`); } const ein = auto.steuere(z, luft, 0.02); schritt(S, z, ein, luft, 0.02); if (auto.zustand.agl < 0.3) break; }
      const v = dreh(z.qq, z.vb), vg = Math.hypot(v.x, v.z) * 3.6, ab = Math.min(...lp.map((q) => Math.hypot(z.p.x - q.x, z.p.z - q.z))), g = H.gefaelle(z.p.x, z.p.z, 20), u = auto.pilot.zustand.wind; fahrt.push(vg); weit.push(ab); if (vg > 28 || v.y < -2.6 || ab > 150 || auto.zustand.agl > 0.3) schlecht++;
      console.log(`${geb.padEnd(13)} ${l.name.slice(0, 26).padEnd(27)} Wind ${(Math.hypot(u.x, u.z) * 3.6).toFixed(0).padStart(2)}  ${auto.zustand.agl < 0.3 ? "gelandet" : "OBEN    "} ${(z.t - 100).toFixed(0).padStart(4)} s  Grund ${vg.toFixed(0).padStart(3)} km/h  Sinken ${(-v.y).toFixed(1)}  ${ab.toFixed(0).padStart(5)} m vom Platz  Neigung ${(Math.hypot(g.x, g.z) * 100).toFixed(0)} %`); A.ende();
    } }
}
weit.sort((a, b) => a - b); console.log(`${fahrt.length} Landungen, im Mittel ${(fahrt.reduce((a, b) => a + b, 0) / fahrt.length).toFixed(1)} km/h über Grund, Abstand Median ${weit[weit.length >> 1]?.toFixed(0)} m, auffällig ${schlecht}`);
process.exitCode = schlecht > 0.2 * fahrt.length ? 1 : 0;
