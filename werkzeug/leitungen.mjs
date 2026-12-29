// leitungen.mjs – Freileitungen, Seilbahnen und Zäune aus OpenStreetMap als Hindernisse je z13-Kachel (© OpenStreetMap-Mitwirkende, ODbL 1.0).
// Eingang: quellen/osm/<gebiet>-leitungen.json und -zaeune.json (leitungen_holen.mjs), Höhen aus den fertigen Kacheln.
// OSM kennt Masten und Stützen als Punkte, aber kaum Höhen. Masthöhe daher nach Spannung bzw. Bauart geschätzt [A], Durchhang ebenso. Käme ein Seil dem
// Boden zu nahe (bei Materialseilbahnen fehlen oft die Stützen), wird die Stütze höher oder eine dazugesetzt.
// Ergebnis: kacheln/<gebiet>/leitung/13/x/y.json
//   { "q": "© OpenStreetMap contributors, ODbL", "l": [[art, durchhang ‰, [x, z, boden, hoch, …], name], …], "z": [[holz?, [x, z, …]], …] }
//   x, z in 1/16384 der Kachelbreite ab der Nordwestecke (≈ 0,2 m; Punkte dürfen über den Rand hinausragen), boden (m ü. M.) und hoch (Seil über dem Boden) in dm.
//   Jedes Feld zwischen zwei Masten steht in der Kachel seines ersten Masts. art: siehe ARTEN in spiel/js/kern/leitungen.js. hoch < 0: gebundener Punkt ohne Mast.
// Aufruf: node werkzeug/leitungen.mjs [gebiet …]
import "./rohdaten.mjs";
import { GEBIETE } from "./gebietsliste.mjs";
import fs from "node:fs";
import { Hoehen } from "../spiel/js/kern/gelaende-daten.js";
const DATEN = process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`, Z = 13, TEIL = 16384, gebiete = process.argv.slice(2); if (!gebiete.length) gebiete.push(...GEBIETE);
const HOCH = 0, HOLZ = 1, SESSEL = 2, PENDEL = 3, MATERIAL = 4, SCHLEPP = 5, RUTSCHE = 6, MITTEL = 7, GONDEL = 8;
const SEILBAHN = { chair_lift: SESSEL, gondola: GONDEL, mixed_lift: SESSEL, cable_car: PENDEL, goods: MATERIAL, service: MATERIAL, "t-bar": SCHLEPP, "j-bar": SCHLEPP, platter: SCHLEPP, drag_lift: SCHLEPP, rope_tow: null, magic_carpet: null, zip_line: RUTSCHE };
const DURCHHANG = [28, 18, 16, 32, 26, 14, 30, 24, 20], FREI = [7, 5, 4.5, 6, 3, 2.6, 4, 6, 5], KNAPP = [25, 12, 12, 40, 12, 10, 10, 14, 12];      // Durchhang in ‰ der Feldlänge, Mindesthöhe über Boden (m), Punkte näher als … m zusammenfassen
/** Seilhöhe am Mast (m) [A]; bei Hochspannung die untersten Leiter, der Mast ragt darüber hinaus (ARTEN in kern/leitungen.js) */
function hoeheVon(art, t, volt) {
  if (art === HOCH) return volt >= 300000 ? 29 : volt >= 200000 ? 25 : volt >= 100000 ? 19 : 15; const h = parseFloat(t?.height); if (h > 4 && h < 120) return h;
  return [19, 9.5, 11, 32, 8, 7, 8, 12.5, 13][art];
}
for (const g of gebiete) {
  const B = `${DATEN}/kacheln/${g}/`, G = JSON.parse(fs.readFileSync(B + "gebiet.json")), H = new Hoehen(G, async (p) => { const b = fs.readFileSync(B + p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); }), Q = `${DATEN}/quellen/osm/${g}-`;
  const roh = JSON.parse(fs.readFileSync(Q + "leitungen.json")).elements, zaun = JSON.parse(fs.readFileSync(Q + "zaeune.json")).elements, stuetze = new Set(roh.filter((e) => e.type === "node" && (e.tags?.aerialway === "pylon")).map((e) => e.id)), schon = new Set(), kacheln = new Map(), zahl = { straenge: 0, felder: 0, dazu: 0, hoeher: 0, zaeune: 0 }, geladen = new Set();
  const kachel = (x, z) => { const k = H.weltZuKachel(x, z, Z), i = Math.floor(k.fx), j = Math.floor(k.fy); if (!H.gibt(Z, i, j)) return null; const s = `${i}/${j}`; let q = kacheln.get(s); if (!q) kacheln.set(s, q = { i, j, l: [], z: [], alt: null }); return q; };
  const lade = async (p, q) => { const n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / 300)); for (let i = 0; i <= n; i++) { const x = p.x + (q.x - p.x) * i / n, z = p.z + (q.z - p.z) * i / n; for (const s of [13, 14, 15]) { const k = H.weltZuKachel(x, z, s), a = Math.floor(k.fx), b = Math.floor(k.fy), n = `${s}/${a}/${b}`; if (geladen.has(n) || !H.gibt(s, a, b)) continue; geladen.add(n); try { await H.laden(s, a, b); } catch { /* fehlt eben */ } } } };
  const ecke = (k) => H.kachelEcke(Z, k.i, k.j), f = TEIL / H.kachelGroesse(Z);
  for (const e of roh) {
    if (e.type !== "way" || schon.has(e.id) || !e.geometry) continue; schon.add(e.id); const t = e.tags || {}; if (/underground|underwater/.test(t.location || "") || t.tunnel === "yes" || t.disused === "yes" || t.abandoned === "yes") continue;
    let art, volt = 0; if (t.power) { volt = Math.max(0, ...String(t.voltage || "").split(";").map((v) => +v || 0)); art = t.power === "line" ? (volt && volt < 60000 ? MITTEL : HOCH) : HOLZ; } else art = SEILBAHN[t.aerialway]; if (art == null) continue;
    // Masten: bei Seilbahnen die gekennzeichneten Stützen und die Enden, sonst jeder Punkt; dicht beieinander liegende zusammenfassen
    const bahn = !t.power, mitStuetzen = bahn && e.nodes.some((n) => stuetze.has(n)); let P = e.geometry.map((q, i) => (q ? { ...H.geoZuWelt(q.lat, q.lon), id: e.nodes[i], ende: i === 0 || i === e.geometry.length - 1 } : null)).filter(Boolean); if (mitStuetzen) P = P.filter((p) => p.ende || stuetze.has(p.id));
    P = P.filter((p, i, l) => { if (!i) return true; let j = i - 1; while (j > 0 && l[j].weg) j--; if (Math.hypot(p.x - l[j].x, p.z - l[j].z) < KNAPP[art]) { if (p.ende && j > 0) l[j].weg = true; else if (!p.ende) { p.weg = true; return false; } } return true; }).filter((p) => !p.weg); if (P.length < 2) continue;
    for (let i = 0; i < P.length; i++) await lade(P[Math.max(0, i - 1)], P[i]);
    const h0 = hoeheVon(art, t, volt); for (const p of P) { p.b = H.hoehe(p.x, p.z); p.h = bahn && p.ende ? Math.min(h0, art === PENDEL ? 10 : 5.5) : h0; } if (P.some((p) => !(p.b > -400))) { P = P.filter((p) => p.b > -400); if (P.length < 2) continue; }
    // Bodenfreiheit: erst Durchhang straffen, dann Masten erhöhen, dann einen dazusetzen
    const L = [P[0]]; for (let i = 1, runden = 0; i < P.length; i++) {
      const a = L.at(-1), b = P[i], l = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(2, Math.ceil(l / 12)); let schlimm = 0, wo = 0.5, boden = 0; for (let k = 1; k < n; k++) { const s = k / n, y = (a.b + a.h) * (1 - s) + (b.b + b.h) * s - 4 * DURCHHANG[art] / 1000 * l * s * (1 - s), h = H.hoehe(a.x + (b.x - a.x) * s, a.z + (b.z - a.z) * s), fehlt = FREI[art] + h - y; if (h > -400 && fehlt > schlimm) { schlimm = fehlt; wo = s; boden = h; } }
      if (schlimm > 0 && schlimm < (art === HOCH ? 14 : 4) && !a.fest && !b.fest) { const m = schlimm * 1.05; a.h += m * (wo < 0.7 ? 1 : 0.3); b.h += m * (wo > 0.3 ? 1 : 0.3); a.fest = b.fest = true; zahl.hoeher++; } else if (schlimm > 0.6 && l > 2 * KNAPP[art] && runden++ < 400) { const s = Math.min(0.9, Math.max(0.1, wo)), x = a.x + (b.x - a.x) * s, z = a.z + (b.z - a.z) * s; P.splice(i, 0, { x, z, b: H.hoehe(x, z), h: h0 }); i--; zahl.dazu++; continue; }
      L.push(b);
    }
    zahl.straenge++; let k = null, S = null; const neu = (q) => { k = q; S = [art, DURCHHANG[art], [], bahn && t.name ? String(t.name).slice(0, 40) : ""]; if (!S[3]) S.pop(); }, ab = () => { if (S && S[2].length >= 8) k.l.push(S); S = null; };
    const dazu = (p) => { const o = ecke(k); S[2].push(Math.round((p.x - o.x) * f), Math.round((p.z - o.z) * f), Math.round(p.b * 10), Math.round(p.h * 10)); };
    for (let i = 0; i < L.length; i++) { const q = kachel(L[i].x, L[i].z); if (S) dazu(L[i]); if (!q) { ab(); k = null; continue; } if (q !== k || !S) { ab(); neu(q); dazu(L[i]); } if (i) zahl.felder++; } ab();
  }
  for (const e of zaun) { if (e.type !== "way" || schon.has(e.id) || e.tags?.barrier !== "fence" || !e.geometry) continue; schon.add(e.id); const P = e.geometry.filter(Boolean).map((q) => H.geoZuWelt(q.lat, q.lon)), k = kachel(P[0].x, P[0].z); if (!k || P.length < 2) continue; const o = ecke(k), a = e.tags.fence_type || "", holz = /wood|rail|pole|paling|slat|^$/.test(a) ? 1 : 0; k.z.push([holz, P.flatMap((p) => [Math.round((p.x - o.x) * f), Math.round((p.z - o.z) * f)])]); zahl.zaeune++; }
  fs.rmSync(`${B}leitung`, { recursive: true, force: true }); let byte = 0; for (const { i, j, l, z } of kacheln.values()) { if (!l.length && !z.length) continue; const d = `${B}leitung/${Z}/${i}`, s = JSON.stringify({ q: "© OpenStreetMap contributors, ODbL", l, z }); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(`${d}/${j}.json`, s); byte += s.length; }
  fs.writeFileSync(`${B}leitung/index.json`, JSON.stringify({ z: Z, k: [...kacheln.values()].filter((k) => k.l.length || k.z.length).map((k) => `${k.i}/${k.j}`) })); console.log(g, JSON.stringify(zahl), kacheln.size, "Kacheln,", (byte / 1e6).toFixed(2), "MB");
}
