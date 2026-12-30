// wiesen.mjs – Hilfe beim Aussuchen von Plätzen für ein neues Gebiet (schreibt nichts).
//   node werkzeug/wiesen.mjs wiesen <auszug> "Name;lat;lon;Umkreis m;Start-lat;Start-lon" …     ebene, freie Landewiesen im Umkreis, beste zuerst
//   node werkzeug/wiesen.mjs start "Name;lat;lon" …                                              Höhe, Gefälle und Richtung an einem Startplatz
//   node werkzeug/wiesen.mjs hang "Name;lat;lon;Umkreis m;Höhe von;Höhe bis;Richtung von;bis" …  geeignete Startstellen (14–32° steil, gleichmäßig) in Höhe und Richtung
// Karte: OSM-Auszug (ODbL), Höhen: Österreich-DGM 10 m, in Bayern DGM1 (5-m-Mittel aus bayern_dgm.mjs), in der Schweiz und Liechtenstein swissALTIRegio 10 m
// (Gitter aus schweiz_dgm.mjs), in Südtirol DTM (suedtirol_dgm.mjs). Ausgesuchte Plätze in der Gebietsdatei als ANNAHME kennzeichnen.
import "./rohdaten.mjs";
import { fromFile } from "geotiff";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { flaechen } from "./osm_pbf.mjs";
import { wgsZuLambert, lambertZuWgs, wgsZuUtm } from "./geo.mjs";
const Q = `${process.env.HOME}/.local/share/gleitschirm-daten/quellen/`, OSM = process.env.OSM_ORDNER || Q + "osm/";
const im = await (await fromFile(Q + "dhm_at_lamb_10m_2018.tif")).getImage(), [OX, OY] = im.getOrigin(), W = im.getWidth(), H = im.getHeight();

/** Schweizer und Südtiroler Gitter, erst bei Bedarf geladen: Höhe an UTM-Lage (e, n) oder NaN */
let CH = null; function schweiz(e, n) {
  CH ??= ["schweiz-dgm/", "suedtirol-dgm/"].flatMap((o) => (existsSync(Q + o) ? readdirSync(Q + o) : []).filter((f) => f.endsWith("-10m.json") && existsSync(Q + o + f.replace(".json", ".bin"))).map((f) => o + f)).map((f) => { const b = readFileSync(Q + f.replace(".json", ".bin")); return { ...JSON.parse(readFileSync(Q + f)), g: new Float32Array(b.buffer, b.byteOffset, b.length / 4) }; });
  for (const k of CH) {
    const x = (e - k.e0) / k.res - 0.5, y = (k.n1 - n) / k.res - 0.5, i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j; if (i < 0 || j < 0 || i >= k.breite - 1 || j >= k.hoehe - 1) continue;
    const o = j * k.breite + i, h = (k.g[o] * (1 - u) + k.g[o + 1] * u) * (1 - v) + (k.g[o + k.breite] * (1 - u) + k.g[o + k.breite + 1] * u) * v; if (h === h) return h;
  }
  return NaN;
}
/** Höhenfeld in Lambert um einen Punkt: h(x, y), NaN ohne Daten */
async function feld(cx, cy, R) {
  const c0 = Math.max(0, Math.floor((cx - R - OX) / 10)), c1 = Math.min(W, Math.ceil((cx + R - OX) / 10)), r0 = Math.max(0, Math.floor((OY - cy - R) / 10)), r1 = Math.min(H, Math.ceil((OY - cy + R) / 10));
  const d = c1 > c0 && r1 > r0 ? (await im.readRasters({ window: [c0, r0, c1, r1] }))[0] : null, w = c1 - c0, hh = r1 - r0, by = new Map();
  const oe = (c, r) => { if (!d || c < 0 || r < 0 || c >= w || r >= hh) return NaN; const v = d[r * w + c]; return v > -1000 ? v : NaN; };
  const bayern = (x, y) => {
    const [la, lo] = lambertZuWgs(x, y), [e, n] = wgsZuUtm(la, lo), E = Math.floor(e / 1000), N = Math.floor(n / 1000), k = `${E}_${N}`;
    if (!by.has(k)) { const p = `${Q}bayern-dgm/5m/${k}.u16`; let b = null; if (existsSync(p)) { b = readFileSync(p); b = new Uint16Array(b.buffer.slice(b.byteOffset, b.byteOffset + 80000)); } by.set(k, b); }
    const g = by.get(k); if (!g) return schweiz(e, n); const v = g[Math.min(199, Math.floor((1000 - (n - N * 1000)) / 5)) * 200 + Math.floor((e - E * 1000) / 5)]; return v ? v / 10 - 500 : schweiz(e, n);
  };
  return (x, y) => {
    const fx = (x - OX) / 10 - c0 - 0.5, fy = (OY - y) / 10 - r0 - 0.5, c = Math.floor(fx), r = Math.floor(fy), u = fx - c, v = fy - r;
    const h = (oe(c, r) * (1 - u) + oe(c + 1, r) * u) * (1 - v) + (oe(c, r + 1) * (1 - u) + oe(c + 1, r + 1) * u) * v; return h === h ? h : bayern(x, y);
  };
}
/** Gefälle in Grad, Hangrichtung (wohin es bergab geht, Grad), Unebenheit über r Meter */
function hang(h, x, y, r) {
  const m = h(x, y), a = h(x + r, y), b = h(x - r, y), c = h(x, y + r), d = h(x, y - r), gO = (a - b) / (2 * r), gN = (c - d) / (2 * r);
  return { h: m, grad: Math.atan(Math.hypot(gO, gN)) * 180 / Math.PI, richtung: (Math.atan2(-gO, -gN) * 180 / Math.PI + 360) % 360, uneben: Math.max(Math.abs(a + b - 2 * m), Math.abs(c + d - 2 * m)) / 2 };
}
const NAME = ["N", "NO", "O", "SO", "S", "SW", "W", "NW"], wind = (g) => NAME[Math.round(g / 45) % 8];
const [was, ...rest] = process.argv.slice(2);

if (was === "start") for (const s of rest) {
  const [name, la, lo] = s.split(";"), [x, y] = wgsZuLambert(+la, +lo), h = await feld(x, y, 200), p = hang(h, x, y, 15), q = hang(h, x, y, 45);
  console.log(`${name}: ${p.h.toFixed(0)} m, Gefälle ${p.grad.toFixed(0)}° nach ${p.richtung.toFixed(0)}° (${wind(p.richtung)}), weiter ${q.grad.toFixed(0)}° nach ${q.richtung.toFixed(0)}° (${wind(q.richtung)})`);
}
if (was === "hang") for (const s of rest) {
  const [name, la, lo, R, h0, h1, r0, r1] = s.split(";").map((v, i) => (i ? +v : v)), [cx, cy] = wgsZuLambert(la, lo), h = await feld(cx, cy, R + 200), L = [];
  for (let y = cy - R; y <= cy + R; y += 10) for (let x = cx - R; x <= cx + R; x += 10) {
    if (Math.hypot(x - cx, y - cy) > R) continue; const p = hang(h, x, y, 20); if (!(p.h >= h0 && p.h <= h1 && p.grad >= 14 && p.grad <= 32)) continue;
    const drin = r0 <= r1 ? p.richtung >= r0 && p.richtung <= r1 : p.richtung >= r0 || p.richtung <= r1; if (!drin) continue;
    const a = p.richtung * Math.PI / 180, sx = Math.sin(a), sy = Math.cos(a), v100 = p.h - h(x + sx * 100, y + sy * 100), v200 = p.h - h(x + sx * 200, y + sy * 200); if (!(v100 > 25 && v200 > 55)) continue;
    L.push({ x, y, ...p, v200, wert: -Math.abs(p.grad - 23) - p.uneben * 4 - Math.hypot(x - cx, y - cy) / 60 + Math.min(v200, 120) / 12 });
  }
  L.sort((a, b) => b.wert - a.wert); const T = []; for (const q of L) { if (T.every((t) => Math.hypot(t.x - q.x, t.y - q.y) > 60)) T.push(q); if (T.length >= 6) break; }
  console.log(`== ${name}: ${L.length} Stellen`); for (const q of T) console.log(`${lambertZuWgs(q.x, q.y).slice(0, 2).map((v) => v.toFixed(5)).join(", ")}  ${q.h.toFixed(0)} m, ${q.grad.toFixed(0)}° nach ${q.richtung.toFixed(0)}° (${wind(q.richtung)}), uneben ${q.uneben.toFixed(1)} m, 200 m weiter ${q.v200.toFixed(0)} m tiefer, ${Math.hypot(q.x - cx, q.y - cy).toFixed(0)} m vom Suchpunkt`);
}
if (was === "wiesen") {
  const [auszug, ...orte] = rest;
  // ein Durchgang je Schlüssel über den ganzen Auszug (je ≈ 20 s) für alle Orte zusammen
  const L0 = orte.map((s) => { const [name, la, lo, R, sla, slo] = s.split(";").map((v, i) => (i ? +v : v)), dl = (R + 600) / 111250, db = dl / Math.cos(la * Math.PI / 180); return { name, la, lo, R, sla, slo, k: [la - dl, lo - db, la + dl, lo + db], O: [] }; });
  const huelle = [0, 1, 2, 3].map((i) => (i < 2 ? Math.min : Math.max)(...L0.map((o) => o.k[i])));
  for (const k of ["building", "natural", "landuse", "highway", "power", "aerialway", "waterway", "railway", "leisure"]) flaechen(`${OSM}${auszug}-latest.osm.pbf`, huelle, k, [], (art, id, t, ring) => {
    let a = 90, b = 180, c = -90, d = -180; for (let i = 0; i < ring.length; i += 2) { b = Math.min(b, ring[i]); d = Math.max(d, ring[i]); a = Math.min(a, ring[i + 1]); c = Math.max(c, ring[i + 1]); }
    for (const o of L0) if (a <= o.k[2] && c >= o.k[0] && b <= o.k[3] && d >= o.k[1]) o.O.push([k, t[k], ring]);
  });
  for (const { name, la, lo, R, sla, slo, O } of L0) {
    const [cx, cy] = wgsZuLambert(la, lo), [sx, sy] = wgsZuLambert(sla, slo), sh = (await feld(sx, sy, 100))(sx, sy), h = await feld(cx, cy, R + 200), Z = 5, n = Math.ceil(2 * R / Z), ab = new Float32Array(n * n).fill(1e6), wiese = new Uint8Array(n * n), x0 = cx - R, y0 = cy - R;
    const punkt = (e, m) => { const i = Math.floor((e - x0) / Z), j = Math.floor((m - y0) / Z); if (i >= 0 && j >= 0 && i < n && j < n) ab[j * n + i] = 0; };
    for (const [k, wert, ring] of O) {
      const u = []; for (let i = 0; i < ring.length; i += 2) u.push(wgsZuLambert(ring[i + 1], ring[i]));
      const gut = k === "landuse" && /meadow|grass|farmland/.test(wert) || k === "natural" && wert === "grassland", voll = k === "building" || k === "natural" && /wood|scrub|water|wetland/.test(wert) || k === "landuse" && /forest|residential|farmyard|industrial|commercial|retail/.test(wert) || k === "leisure" && /pitch|golf|park|garden/.test(wert);
      const linie = k === "highway" && !/path|footway|track/.test(wert) || k === "power" && /line/.test(wert) || k === "aerialway" || k === "waterway" || k === "railway" || k === "natural" && wert === "tree_row"; if (!gut && !voll && !linie) continue;
      if (linie || voll) for (let i = 1; i < u.length; i++) { const l = Math.hypot(u[i][0] - u[i - 1][0], u[i][1] - u[i - 1][1]), q = Math.max(1, Math.ceil(l / 3)); for (let p = 0; p <= q; p++) punkt(u[i - 1][0] + (u[i][0] - u[i - 1][0]) * p / q, u[i - 1][1] + (u[i][1] - u[i - 1][1]) * p / q); }
      if (gut || voll) {
        let c = 1e12, d = -1e12; for (const [, m] of u) { c = Math.min(c, m); d = Math.max(d, m); }
        for (let j = Math.max(0, Math.floor((c - y0) / Z)); j < Math.min(n, (d - y0) / Z); j++) {
          const m = y0 + (j + 0.5) * Z, x = []; for (let i = 0, v = u.length - 1; i < u.length; v = i++) if ((u[i][1] > m) !== (u[v][1] > m)) x.push(u[v][0] + (m - u[v][1]) * (u[i][0] - u[v][0]) / (u[i][1] - u[v][1])); x.sort((p, q) => p - q);
          for (let q = 0; q + 1 < x.length; q += 2) for (let i = Math.max(0, Math.ceil((x[q] - x0) / Z - 0.5)); i < Math.min(n, (x[q + 1] - x0) / Z - 0.5); i++) if (voll) ab[j * n + i] = 0; else wiese[j * n + i] = 1;
        }
      }
    }
    // Abstand jeder Zelle zum nächsten Hindernis (Zellen)
    const w2 = Math.SQRT2;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = j * n + i; let v = ab[k]; if (i) v = Math.min(v, ab[k - 1] + 1); if (j) { v = Math.min(v, ab[k - n] + 1); if (i) v = Math.min(v, ab[k - n - 1] + w2); if (i < n - 1) v = Math.min(v, ab[k - n + 1] + w2); } ab[k] = v; }
    for (let j = n - 1; j >= 0; j--) for (let i = n - 1; i >= 0; i--) { const k = j * n + i; let v = ab[k]; if (i < n - 1) v = Math.min(v, ab[k + 1] + 1); if (j < n - 1) { v = Math.min(v, ab[k + n] + 1); if (i < n - 1) v = Math.min(v, ab[k + n + 1] + w2); if (i) v = Math.min(v, ab[k + n - 1] + w2); } ab[k] = v; }
    const L = [];
    for (let j = 4; j < n - 4; j += 2) for (let i = 4; i < n - 4; i += 2) {
      const k = j * n + i, frei = ab[k] * Z; if (!wiese[k] || frei < 40 || frei > 5e5) continue; const x = x0 + (i + 0.5) * Z, y = y0 + (j + 0.5) * Z, p = hang(h, x, y, 50); if (!(p.grad < 4)) continue;
      const dist = Math.hypot(x - sx, y - sy); L.push({ x, y, ...p, frei, dist, gz: dist / (sh - p.h), wert: Math.min(frei, 110) - p.grad * 14 - p.uneben * 4 - dist / 120 });
    }
    L.sort((a, b) => b.wert - a.wert); const T = []; for (const q of L) { if (T.every((t) => Math.hypot(t.x - q.x, t.y - q.y) > 200)) T.push(q); if (T.length >= 5) break; }
    console.log(`== ${name}: Start ${sh.toFixed(0)} m, ${L.length} passende Zellen`);
    for (const q of T) console.log(`${lambertZuWgs(q.x, q.y).slice(0, 2).map((v) => v.toFixed(5)).join(", ")}  ${q.h.toFixed(0)} m, frei ${q.frei.toFixed(0)} m, Gefälle ${q.grad.toFixed(1)}°, uneben ${q.uneben.toFixed(1)} m, vom Start ${(q.dist / 1000).toFixed(1)} km, Gleitzahl ${q.gz.toFixed(1)}`);
  }
}
