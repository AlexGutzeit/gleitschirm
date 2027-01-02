// startfrei.mjs – node werkzeug/startfrei.mjs <gebiet> <lat> <lon> <Umkreis> <Richtung> [Anzahl]: Stellen ohne Wald, von denen es mit Gleitzahl 8 frei über die Wipfel hinausgeht (Regel wie umfeld.mjs)
import fs from "node:fs"; import { umfeldUm } from "../test/umfeld-node.mjs"; import { Leitungen } from "../spiel/js/kern/leitungen.js"; import { Hoehen } from "../spiel/js/kern/gelaende-daten.js";
const [geb, la, lo, R, az, N = 8] = process.argv.slice(2), RAD = Math.PI / 180, B = `${process.env.HOME}/.local/share/gleitschirm-daten/kacheln/${geb}/`, G = JSON.parse(fs.readFileSync(B + "gebiet.json")), holen = async (p) => { try { const b = fs.readFileSync(B + p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } catch { throw Object.assign(new Error(p), { gibtEsNicht: true }); } }, H = new Hoehen(G, holen);
const L = new Leitungen(H, async (p) => { try { return JSON.parse(fs.readFileSync(B + p)); } catch { return null; } }), m = H.geoZuWelt(+la, +lo); await H.ladeUm(m.x, m.z, +R + 1500, 14); await H.ladeUm(m.x, m.z, +R + 700, 15); await L.ladeUm(m.x, m.z, +R + 1500);
const U = await umfeldUm(H, geb, L, m.x, m.z, +R + 700), aus = [];
for (let dz = -R; dz <= +R; dz += 20) for (let dx = -R; dx <= +R; dx += 20) {
  if (Math.hypot(dx, dz) > R) continue; const x = m.x + dx, z = m.z + dz, h = H.hoehe(x, z); if (U.obenBei(x, z, 9) > h + 2) continue;
  const g = H.gefaelle(x, z, 40), rein = Math.atan2(-g.x, g.z) / RAD, d = ((rein - az + 540) % 360) - 180; if (Math.abs(d) > 50) continue;
  const ri = +az + Math.max(-35, Math.min(35, d)), ux = Math.sin(ri * RAD), uz = -Math.cos(ri * RAD), y0 = H.hoehe(x + ux * 40, z + uz * 40) + 35; let luft = 1e9, wo = 0;
  for (let t = 40; t < 640; t += 8) { const l = y0 - (t - 40) / 8 - 2 - U.obenBei(x + ux * t, z + uz * t, 6); if (l < luft) { luft = l; wo = t; } }
  aus.push({ luft, wo, x, z, h, ri, st: Math.hypot(g.x, g.z) });
}
aus.sort((a, b) => b.luft - a.luft); const w = []; for (const q of aus) { if (w.every((e) => Math.hypot(e.x - q.x, e.z - q.z) > 60)) w.push(q); if (w.length >= +N) break; }
console.log(aus.length, "Stellen ohne Bäume"); for (const q of w) { const g = H.weltZuGeo(q.x, q.z); console.log(g.lat.toFixed(5), g.lon.toFixed(5), q.h.toFixed(0) + " m", "Kurs", q.ri.toFixed(0), "Luft", q.luft.toFixed(0), "m bei", q.wo, "m, Neigung", (q.st * 100).toFixed(0) + " %"); }
process.exit(0);   // der Bildleser in umfeld-node.mjs hielte das Programm sonst offen
