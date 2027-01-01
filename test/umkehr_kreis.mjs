// umkehr_kreis.mjs – was zeigt das Vario, wenn man abends ruhig in der Umkehrthermik kreist? Maßstab (Alex, 01.01.2027): typisch 0,4 m/s Steigen des SCHIRMS, nicht der Luft.
// Aufruf: node test/umkehr_kreis.mjs [gebiete,…] [uhrzeiten,…] [monat 0–11] [labil]     SCHIRM=codexL  JE=3 (Landeplätze je Gebiet)
import fs from "node:fs";
import { Hoehen } from "../spiel/js/kern/gelaende-daten.js"; import { Luftdaten } from "../spiel/js/kern/luft/umgebung.js"; import { baueAtmosphaere } from "../spiel/js/kern/atmosphaere.js";
import { SCHIRME, pilotFuer } from "../spiel/js/kern/schirm-daten.js"; import { baueSchirm, startZustand, schritt } from "../spiel/js/kern/flugmodell.js";
const [gs = "koessen", us = "19,20", mon = "6", labil = "1"] = process.argv.slice(2), DT = 1 / 50, JE = +(process.env.JE || 3), d = SCHIRME[process.env.SCHIRM || "codexL"], S = baueSchirm(d, pilotFuer(d, 110), { stuecke: 10 }), alle = {};
const STEUER = { bremseL: 0.1, bremseR: 0.35, gewicht: 0.6 };
{ const z = startZustand(S, { x: 0, y: 2000, z: 0 }, 0, 10.5), L = () => ({ x: 0, y: 0, z: 0 }); let y = 0; for (let t = 0; t < 70; t += DT) { if (Math.abs(t - 20) < DT / 2) y = z.p.y; schritt(S, z, STEUER, L, DT); } console.log(`ruhiger Kreis in stiller Luft: ${((z.p.y - y) / 50).toFixed(2)} m/s`); }
for (const g of gs.split(",")) {
  const B = `${process.env.HOME}/.local/share/gleitschirm-daten/kacheln/${g}/`, G = JSON.parse(fs.readFileSync(B + "gebiet.json")), holen = async (p) => { const b = fs.readFileSync(B + p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); }, H = new Hoehen(G, holen), D = new Luftdaten(H, holen);
  const pl = G.landeplaetze.filter((_, i, a) => i % Math.max(1, Math.floor(a.length / JE)) === 0).slice(0, JE);
  for (const s of pl) for (const uhr of us.split(",").map(Number)) {
    const w = H.geoZuWelt(s.lat, s.lon); await H.ladeUm(w.x, w.z, 12000, 12); await H.ladeUm(w.x, w.z, 8000, 13); const h = H.hoehe(w.x, w.z), A = baueAtmosphaere({ hoehen: H, daten: D, uhr, seed: 3, wahl: { monat: +mon, wind: 5 / 3.6, windRichtung: 270, bezugHoehe: 1500, labil: +labil } }); await A.bereite({ x: w.x, y: h, z: w.z });
    const aus = [];
    for (const b of A.baerte.filter((q) => q.umkehr).slice(0, 5)) {
      const k = Math.round(b.n * 0.45), y = b.h + k * 25, mitte = (y, t) => { let m = null, w = -9; for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) { const p = { x: b.cx[k] + i * 40, y, z: b.cz[k] + j * 40 }, q = A.teile(p, t).thermik; if (q > w) { w = q; m = p; } } m.w = w; return m; }; let C = mitte(y, 0);
      const z = startZustand(S, { x: C.x - 35, y, z: C.z }, 0, 10.5), luft = A.fuehler(); let y0 = y, kl = 0, wl = 0, n = 0, alt = { x: z.p.x, z: z.p.z };
      for (let t = 0; t < 110; t += DT) { if (Math.abs(t - 20) < DT / 2) y0 = z.p.y; if (Math.round(t / DT) % 400 === 0) C = mitte(z.p.y, t); const vx = (z.p.x - alt.x) / DT, vz = (z.p.z - alt.z) / DT, dx = z.p.x - C.x, dz = z.p.z - C.z, e = Math.hypot(dx, dz), weg = (vx * dx + vz * dz) / (Math.hypot(vx, vz) * e + 1e-6) * Math.min(1, e / 50); alt = { x: z.p.x, z: z.p.z };
        schritt(S, z, { bremseL: 0.1, bremseR: 0.33 + 0.2 * weg, gewicht: 0.6 + 0.4 * weg }, luft, DT); if (t > 20) { wl += A.teile(z.p, t).w; n++; } if (t > 20) kl = Math.max(kl, z.geklappt); }
      const fern = Math.hypot(z.p.x - C.x, z.p.z - C.z); const st = (z.p.y - y0) / 90; aus.push(st); (alle[uhr] ??= []).push(st); if (kl > 0.05) console.log("  Klapper!", kl.toFixed(2));
      if (process.env.LAUT) console.log(`   Kern ${b.wMax.toFixed(2)} Puls ${A.puls(b, 60, k).toFixed(2)} Luft im Kreis ${(wl / n).toFixed(2)} → Vario ${st.toFixed(2)}, am Ende ${fern.toFixed(0)} m neben der Mitte`);
    }
    console.log(`${g.padEnd(14)} ${s.name.slice(0, 28).padEnd(28)} ${uhr} Uhr  ${aus.length} Stellen  Vario ${aus.map((v) => v.toFixed(2)).join(" ")}`); A.ende();
  }
}
for (const [u, L] of Object.entries(alle).sort((a, b) => a[0] - b[0])) { L.sort((a, b) => a - b); const q = (f) => L[Math.min(L.length - 1, Math.floor(f * L.length))].toFixed(2); console.log(`${u} Uhr: ${L.length} Kreise, Vario 10 % ${q(0.1)}  Hälfte ${q(0.5)}  90 % ${q(0.9)}  höchstens ${q(1)} m/s`); }
process.exit(0);
