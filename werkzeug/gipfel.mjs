// gipfel.mjs – benannte Gipfel aus OpenStreetMap (leitungen_holen.mjs) auf das Gelände setzen und nach Eigenständigkeit ordnen.
// Eigenständigkeit = Abstand zum nächsten höheren Gelände mit Namen (km). Gebraucht für Wendepunkte der Streckenplanung und Namen auf der Karte.
// Ergebnis: kacheln/uebersicht/gipfel.json  { gipfel: [[Name, Breite, Länge, Höhe, Eigenständigkeit in km], …] } – die eigenständigsten zuerst
// Aufruf: node werkzeug/gipfel.mjs        Daten: © OpenStreetMap-Mitwirkende, ODbL 1.0; Höhen aus den Geländekacheln
import "./rohdaten.mjs";
import { GEBIETE } from "./gebietsliste.mjs";
import fs from "node:fs";
import { Hoehen } from "../spiel/js/kern/gelaende-daten.js";
const DATEN = process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`, alle = new Map();
const VORAN = ["pustertal", "grappa", "allgaeu", "tegernsee", "salzburg", "koessen", "vorarlberg", "tauern", "meran", "gardasee", "kaernten", "julisch"];      // feste Reihenfolge der ersten zwölf, alle weiteren aus der Gebietsliste
for (const g of [...VORAN.filter((g) => GEBIETE.includes(g)), ...GEBIETE.filter((g) => !VORAN.includes(g))]) {
  const B = `${DATEN}/kacheln/${g}/`, G = JSON.parse(fs.readFileSync(B + "gebiet.json")), H = new Hoehen(G, async (p) => { const b = fs.readFileSync(B + p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); });
  const roh = JSON.parse(fs.readFileSync(`${DATEN}/quellen/osm/${g}-gipfel.json`)).elements.filter((e) => e.tags?.natural === "peak" && e.tags.name);
  let n = 0;
  for (const e of roh) {
    if (alle.has(e.id)) continue; const w = H.geoZuWelt(e.lat, e.lon);
    const z = [13, 12].find((s) => { const k = H.weltZuKachel(w.x, w.z, s); return H.gibt(s, Math.floor(k.fx), Math.floor(k.fy)); }); if (!z) continue;
    const k = H.weltZuKachel(w.x, w.z, z); try { await H.laden(z, Math.floor(k.fx), Math.floor(k.fy)); } catch { continue; }
    let h = -1e9; for (const a of [-60, -30, 0, 30, 60]) for (const b of [-60, -30, 0, 30, 60]) { const v = H.hoehe(w.x + a, w.z + b); if (v > h) h = v; }
    // deutscher Name zuerst (Südtirol: „Sass Rigais – …“), sonst der Teil vor dem Schrägstrich
    const name = (e.tags["name:de"] || e.tags.name).split(/ [-–/] |\//)[0].trim(); if (!(h > 0) || name.length < 3 || name.length > 28) continue;
    // amtliche Höhe aus OSM, wenn sie zum Gelände passt: Das Gitter schneidet Spitzen ab, sonst gewinnt ein Nebengipfel (Monte Generoso 1701 m gegen Baraghetto 1694 m)
    const amtlich = parseFloat(String(e.tags.ele || "").replace(",", ".")); if (Math.abs(amtlich - h) < 160) h = amtlich;
    alle.set(e.id, { name, lat: e.lat, lon: e.lon, h: Math.round(h), g }); n++;
  }
  console.log(g, roh.length, "Gipfel, davon neu", n); H.daten.clear();
}
const L = [...alle.values()].sort((a, b) => b.h - a.h), KM = 111.2, aus = [];
for (let i = 0; i < L.length; i++) { const p = L[i], c = Math.cos(p.lat * Math.PI / 180); let d = 80; for (let j = 0; j < i; j++) { const q = L[j], y = (q.lat - p.lat) * KM; if (y > d || y < -d) continue; const s = Math.hypot(y, (q.lon - p.lon) * KM * c); if (s < d) d = s; } p.frei = d; if (d >= 1.5) aus.push(p); }
aus.sort((a, b) => b.frei - a.frei);
fs.writeFileSync(`${DATEN}/kacheln/uebersicht/gipfel.json`, JSON.stringify({ quelle: "© OpenStreetMap-Mitwirkende (ODbL)", gipfel: aus.map((p) => [p.name, +p.lat.toFixed(5), +p.lon.toFixed(5), p.h, +p.frei.toFixed(1)]) }));
console.log(aus.length, "von", L.length, "behalten;", aus.slice(0, 25).map((p) => `${p.name} ${p.h}`).join(", "));
