// uebersicht.mjs – Daten für die 3D-Karte im Menü: alle Gebiete zusammen als ein Relief.
// Aufruf: node werkzeug/uebersicht.mjs     danach: python3 -I werkzeug/uebersicht_bild.py
// Schreibt kacheln/uebersicht/hoehe.gz (Höhen in Metern, Zeilenunterschiede, erst alle hohen, dann alle niedrigen Bytes, gzip) und
// uebersicht.json (Ausschnitt in z11-Kacheln, Gebiete mit Start- und Landeplätzen samt Höhe und Startrichtung).
// Höhen: vorhandene z11-Kacheln der Gebiete; Lücken im Rechteck aus Copernicus GLO-30 (blockweise gemittelt, gleicher Abzug wie hoehen.mjs).
import "./rohdaten.mjs";
import { GEBIETE, KURZ } from "./gebietsliste.mjs";
import { fromFile } from "geotiff";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { kachelZuLat, kachelZuLon } from "./geo.mjs";
import { Hoehen } from "../spiel/js/kern/gelaende-daten.js";
import { Verbund } from "../spiel/js/kern/verbund.js";

const DATEN = process.env.HOME + "/.local/share/gleitschirm-daten", K = DATEN + "/kacheln/", ZIEL = K + "uebersicht/";
const Z = 11, N = 64;
mkdirSync(ZIEL, { recursive: true });
const alle = GEBIETE.map((id) => ({ id, ordner: K + id + "/", gebiet: JSON.parse(readFileSync(K + id + "/gebiet.json")) }));
const verbund = new Verbund(alle);
const s11 = alle.flatMap((g) => g.gebiet.stufen.filter((s) => s.z === Z));
// Fester Rahmen (31.12.2026): Die Insel ist das Ziel („ganze Insel befliegbar“) und darf nicht mit der Fernsicht jedes neuen Randgebiets weiterwachsen.
// Vergrößern nur mit Absicht (nächstes Mal für die Westschweiz), dann auch die Zählung in NOTIZEN.md erneuern.
const RAHMEN = { x: [1072, 1107], y: [710, 736] };
const x0 = Math.max(RAHMEN.x[0], Math.min(...s11.map((s) => s.x[0]))), x1 = Math.min(RAHMEN.x[1], Math.max(...s11.map((s) => s.x[1])));
const y0 = Math.max(RAHMEN.y[0], Math.min(...s11.map((s) => s.y[0]))), y1 = Math.min(RAHMEN.y[1], Math.max(...s11.map((s) => s.y[1])));
for (const g of alle) for (const s of g.gebiet.stufen.filter((q) => q.z === 13)) if (s.x[0] >> 2 < x0 || s.x[1] >> 2 > x1 || s.y[0] >> 2 < y0 || s.y[1] >> 2 > y1) throw new Error(`${g.id} ragt aus dem Rahmen der Insel: RAHMEN vergrößern`);
const nx = x1 - x0 + 1, ny = y1 - y0 + 1, W = nx * N + 1, H = ny * N + 1, h = new Float32Array(W * H).fill(NaN);
console.log(`Ausschnitt z${Z}: x ${x0}–${x1}, y ${y0}–${y1} → ${W} × ${H} Höhen`);
const luecken = [];
for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
  const o = verbund.ordner(Z, x, y); if (!o) { luecken.push([x, y]); continue; }
  const b = readFileSync(`${o}h/${Z}/${x}/${y}.u16`), d = new Uint16Array(b.buffer, b.byteOffset, b.length / 2);
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) h[((y - y0) * N + j) * W + (x - x0) * N + i] = d[j * (N + 1) + i] / 10 - 500;
}
console.log(`Lücken: ${luecken.length} Kacheln aus Copernicus`);
// Lücken nach Gradfeldern sammeln, je Feld einmal laden (3600² Float32)
const copKorr = (v) => { const t = Math.min(1, Math.max(0, (v - 40) / 210)); return -7 * t * t * (3 - 2 * t); };
const felder = new Map();
for (const [x, y] of luecken) for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
  const k = ((y - y0) * N + j) * W + (x - x0) * N + i; if (h[k] === h[k]) continue;
  const lon = kachelZuLon(x + i / N, Z), lat = kachelZuLat(y + j / N, Z), f = `N${Math.floor(lat)}_E${String(Math.floor(lon)).padStart(3, "0")}`;
  if (!felder.has(f)) felder.set(f, []); felder.get(f).push([k, lat, lon]);
}
for (const [f, punkte] of felder) {
  const p = `${DATEN}/quellen/copernicus/${f}.tif`; if (!existsSync(p)) { console.warn("fehlt:", f, punkte.length, "Punkte"); continue; }
  const im = await (await fromFile(p)).getImage(), d = (await im.readRasters())[0], [ox, oy] = im.getOrigin(), [rx, ry] = im.getResolution(), w = im.getWidth(), hh = im.getHeight();
  for (const [k, lat, lon] of punkte) {
    const cx = Math.round((lon - ox) / rx), cy = Math.round((lat - oy) / ry); let s = 0, n = 0;
    for (let b = -3; b <= 3; b++) for (let a = -4; a <= 4; a++) { const X = cx + a, Y = cy + b; if (X >= 0 && Y >= 0 && X < w && Y < hh) { s += d[Y * w + X]; n++; } }
    if (n) { s /= n; h[k] = s + copKorr(s); }
  }
  console.log(" ", f, punkte.length, "Punkte");
}
let fehlt = 0, hMax = -1e9, hMin = 1e9; for (let k = 0; k < h.length; k++) { if (h[k] !== h[k]) { fehlt++; h[k] = 0; } hMax = Math.max(hMax, h[k]); hMin = Math.min(hMin, h[k]); }
console.log(`fehlende Punkte ${fehlt}, Höhen ${hMin.toFixed(0)} … ${hMax.toFixed(0)} m`);
const n = W * H, aus = new Uint8Array(2 * n);
for (let j = 0; j < H; j++) { let vor = 0; for (let i = 0; i < W; i++) { const v = Math.round(h[j * W + i]), d = (v - vor) & 65535, k = j * W + i; aus[k] = d >> 8; aus[n + k] = d & 255; vor = v; } }
const gz = gzipSync(aus, { level: 9 }); writeFileSync(ZIEL + "hoehe.gz", gz);

// Start- und Landeplätze: Höhe und Startrichtung wie im Spiel (haupt.js), aus den feinsten Kacheln
const SEKTOR = { N: 0, NO: 45, O: 90, SO: 135, S: 180, SW: 225, W: 270, NW: 315 }, rund = (v, n = 0) => +v.toFixed(n);
const gebiete = [];
for (const g of alle) {
  const Ho = new Hoehen(g.gebiet, async (p) => { const b = readFileSync(g.ordner + p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); });
  const ort = async (s, start) => {
    const p = Ho.geoZuWelt(s.lat, s.lon); await Ho.ladeUm(p.x, p.z, 600, Ho.feinsteStufe(p.x, p.z));
    const e = { name: s.name, lat: s.lat, lon: s.lon, hoehe: rund(Ho.hoehe(p.x, p.z)) }; if (!start) return e;
    const gf = Ho.gefaelle(p.x, p.z, 40), sek = SEKTOR[s.richtung]; let ri = Math.atan2(-gf.x, gf.z) * 180 / Math.PI;
    if (sek != null) ri = sek + Math.max(-35, Math.min(35, ((ri - sek + 540) % 360) - 180));
    return { ...e, richtung: rund((ri + 360) % 360) };
  };
  const st = [], la = []; for (const s of g.gebiet.startplaetze) st.push(await ort(s, true)); for (const s of g.gebiet.landeplaetze || []) la.push(await ort(s, false));
  gebiete.push({ id: g.id, name: g.gebiet.name, kurz: KURZ[g.id] ?? g.gebiet.name, untertitel: g.gebiet.untertitel, startplaetze: st, landeplaetze: la });
}
writeFileSync(ZIEL + "uebersicht.json", JSON.stringify({ z: Z, x: x0, y: y0, nx, ny, breite: W, hoehe: H, luecken, gebiete }));
console.log(`hoehe.gz ${(gz.length / 1e6).toFixed(2)} MB, ${gebiete.reduce((s, g) => s + g.startplaetze.length, 0)} Startplätze, ${gebiete.reduce((s, g) => s + g.landeplaetze.length, 0)} Landeplätze`);
