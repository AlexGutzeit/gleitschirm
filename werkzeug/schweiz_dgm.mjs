// schweiz_dgm.mjs – swissALTIRegio (swisstopo, Geländemodell 10 m ohne Wald und Häuser; Schweiz, Liechtenstein und Streifen der Nachbarländer) per
// HTTP-Teilabruf holen und auf dasselbe Raster legen wie die Gitter der anderen Länder.
// Aufruf: node werkzeug/schweiz_dgm.mjs <gebiet>        Gebietsdatei: "hoehenAusland": [… "schweiz"], "schweizFein": { "lon": [9.2, 9.85] } begrenzt das feine Gitter
// Ergebnis unter quellen/schweiz-dgm/:
//   <gebiet>-10m.bin/.json   Hülle der z13-Stufe (begrenzt auf schweizFein), 10 m, für z13–z15
//   <gebiet>-40m.bin/.json   Hülle der z11-Stufe, 40 m (aus der 40-m-Verkleinerung der Datei), für z11/z12
// Gitter wie bei trentino_dgm.mjs: Float32 in UTM 32 (EPSG:25832), Zeile 0 = Nord, NaN = keine Daten, Ecken auf vollen 1000 m.
// Ausgewertet wird nur, was innerhalb der Schweiz und Liechtensteins liegt (quellen/grenzen/schweiz.json, liechtenstein.json aus
// grenze_auszug.mjs): dafür ist die Lizenz klar; die Streifen der Nachbarländer in der Datei stammen von anderen Ämtern.
// Die Datei (10 GB, LV95, gekachelt) liegt beim Bund; geotiff.js holt nur die Kacheln der Fenster, streifenweise der Reihe nach.
import "./rohdaten.mjs";
import { fromUrl } from "geotiff";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { wgsZuUtm, wgsZuLv95, utmZuWgs, kachelZuLat, kachelZuLon, latZuKachel, lonZuKachel } from "./geo.mjs";

const gebiet = process.argv[2];
if (!gebiet) throw new Error("Aufruf: node werkzeug/schweiz_dgm.mjs <gebiet>");
const G = JSON.parse(readFileSync(new URL(`./gebiete/${gebiet}.json`, import.meta.url)));
const ZIEL = `${process.env.HOME}/.local/share/gleitschirm-daten/quellen/schweiz-dgm`;
mkdirSync(ZIEL, { recursive: true });
const URL_REGIO = "https://data.geo.admin.ch/ch.swisstopo.swissaltiregio/swissaltiregio/swissaltiregio_2056_5728.tif";
const pause = (ms) => new Promise((r) => setTimeout(r, ms)), rund = (v, auf) => (auf ? Math.ceil(v / 1000) : Math.floor(v / 1000)) * 1000;

/** UTM-Fenster der Hülle aller Rechtecke einer Stufe, auf 1000 m gerundet, mit 500 m Rand */
function fenster(z, grenze = {}) {
  const r = G.stufen.filter((s) => s.z === z), lon = [Math.min(...r.map((s) => s.lon[0])), Math.max(...r.map((s) => s.lon[1]))], lat = [Math.min(...r.map((s) => s.lat[0])), Math.max(...r.map((s) => s.lat[1]))];
  let x0 = Math.floor(lonZuKachel(lon[0], z)), x1 = Math.floor(lonZuKachel(lon[1], z)) + 1; const y0 = Math.floor(latZuKachel(lat[1], z)), y1 = Math.floor(latZuKachel(lat[0], z)) + 1;
  if (grenze.lon) { x0 = Math.max(x0, lonZuKachel(grenze.lon[0], z)); x1 = Math.min(x1, lonZuKachel(grenze.lon[1], z)); }
  let e0 = Infinity, e1 = -Infinity, n0 = Infinity, n1 = -Infinity;
  for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1], [(x0 + x1) / 2, y0], [(x0 + x1) / 2, y1]]) { const [E, N] = wgsZuUtm(kachelZuLat(y, z), kachelZuLon(x, z)); e0 = Math.min(e0, E); e1 = Math.max(e1, E); n0 = Math.min(n0, N); n1 = Math.max(n1, N); }
  return { e0: rund(e0 - 500), e1: rund(e1 + 500, true), n0: rund(n0 - 500), n1: rund(n1 + 500, true) };
}

/** Zeilenweise Schnittpunkte der Landesgrenzen mit den Zellmitten: je Land und Zeile eine sortierte Liste von Spaltenwerten (gerade/ungerade = drin) */
function grenzzeilen(f, res) {
  const Hz = (f.n1 - f.n0) / res, laender = [];
  for (const name of ["schweiz", "liechtenstein"]) {
    const zeilen = Array.from({ length: Hz }, () => []);
    for (const { punkte } of JSON.parse(readFileSync(`${ZIEL}/../grenzen/${name}.json`)).ringe) {
      const p = punkte.map(([lo, la]) => { const [E, N] = wgsZuUtm(la, lo); return [(E - f.e0) / res - 0.5, (f.n1 - N) / res - 0.5]; });
      for (let i = 1; i < p.length; i++) {
        const [a, b] = p[i - 1][1] <= p[i][1] ? [p[i - 1], p[i]] : [p[i], p[i - 1]];
        for (let r = Math.max(0, Math.ceil(a[1])); r < b[1] && r < Hz; r++) zeilen[r].push(a[0] + ((r - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
    }
    for (const z of zeilen) z.sort((a, b) => a - b); laender.push(zeilen);
  }
  return laender;
}

const tif = await fromUrl(URL_REGIO, { headers: { "User-Agent": "gleitschirm-sim-datenkette" } }), voll = await tif.getImage(0), [ox, oy] = voll.getOrigin();
async function gitter(f, res, stufe, name) {
  const datei = `${ZIEL}/${name}`; if (existsSync(datei + ".bin") && existsSync(datei + ".json")) { console.log(name, "liegt schon vor"); return; }
  const im = await tif.getImage(stufe), W = im.getWidth(), H = im.getHeight(), qr = voll.getWidth() * 10 / W, B = (f.e1 - f.e0) / res, Hz = (f.n1 - f.n0) / res, laender = grenzzeilen(f, res), g = new Float32Array(B * Hz).fill(NaN), STREIFEN = 200, SCHRITT = 25, t0 = Date.now();
  if (Math.abs(qr - res) > 0.01) throw new Error(`Verkleinerung ${stufe} hat ${qr} m statt ${res} m`);
  for (let j0 = 0; j0 < Hz; j0 += STREIFEN) {
    // LV95-Lage an einem groben Gitter genau, dazwischen linear (Fehler auf 25 Zellen weit unter 1 cm)
    const j1 = Math.min(Hz, j0 + STREIFEN), nx = Math.ceil(B / SCHRITT) + 1, ny = Math.ceil((j1 - j0) / SCHRITT) + 1, L = new Float64Array(nx * ny * 2); let ca = Infinity, cb = -Infinity, ra = Infinity, rb = -Infinity;
    for (let b = 0; b < ny; b++) for (let a = 0; a < nx; a++) { const [la, lo] = utmZuWgs(f.e0 + (a * SCHRITT + 0.5) * res, f.n1 - (j0 + b * SCHRITT + 0.5) * res), [E, N] = wgsZuLv95(la, lo), c = (E - ox) / res - 0.5, r = (oy - N) / res - 0.5, k = (b * nx + a) * 2; L[k] = c; L[k + 1] = r; ca = Math.min(ca, c); cb = Math.max(cb, c); ra = Math.min(ra, r); rb = Math.max(rb, r); }
    ca = Math.max(0, Math.floor(ca) - 1); ra = Math.max(0, Math.floor(ra) - 1); cb = Math.min(W, Math.ceil(cb) + 3); rb = Math.min(H, Math.ceil(rb) + 3); if (cb <= ca || rb <= ra) continue;
    const [d] = await im.readRasters({ window: [ca, ra, cb, rb] }), w = cb - ca, h = rb - ra;
    for (let j = j0; j < j1; j++) for (let i = 0; i < B; i++) {
      const u = i / SCHRITT, v = (j - j0) / SCHRITT, a = Math.min(nx - 2, Math.floor(u)), b = Math.min(ny - 2, Math.floor(v)), s = u - a, t = v - b, k = (b * nx + a) * 2, m = (o) => (L[k + o] * (1 - s) + L[k + 2 + o] * s) * (1 - t) + (L[k + 2 * nx + o] * (1 - s) + L[k + 2 * nx + 2 + o] * s) * t;
      const x = m(0) - ca, y = m(1) - ra, xi = Math.floor(x), yi = Math.floor(y); if (xi < 0 || yi < 0 || xi >= w - 1 || yi >= h - 1) continue;
      const p = yi * w + xi, q = [d[p], d[p + 1], d[p + w], d[p + w + 1]]; if (q.some((e) => !(e > -500 && e < 5000))) continue;
      const fx = x - xi, fy = y - yi; g[j * B + i] = (q[0] * (1 - fx) + q[1] * fx) * (1 - fy) + (q[2] * (1 - fx) + q[3] * fx) * fy;
    }
    if ((j0 / STREIFEN) % 8 === 0 || j1 === Hz) console.log(`  ${name}: Zeile ${j1}/${Hz}, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    await pause(150);
  }
  for (let j = 0; j < Hz; j++) {
    const drin = new Uint8Array(B);
    for (const zeilen of laender) for (let k = 0, z = zeilen[j]; k + 1 < z.length; k += 2) drin.fill(1, Math.max(0, Math.ceil(z[k])), Math.max(0, Math.min(B, Math.ceil(z[k + 1]))));
    for (let i = 0; i < B; i++) if (!drin[i]) g[j * B + i] = NaN;
  }
  let leer = 0; for (const v of g) if (v !== v) leer++;
  writeFileSync(datei + ".bin", Buffer.from(g.buffer));
  writeFileSync(datei + ".json", JSON.stringify({ e0: f.e0, n1: f.n1, res, breite: B, hoehe: Hz, crs: "EPSG:25832", quelle: URL_REGIO, lizenz: "swisstopo, freie Geobasisdaten (OGD), Quellenangabe Pflicht", abgerufen: new Date().toISOString(), leer: +(leer / g.length).toFixed(3) }, null, 1));
  console.log(name, `${B}×${Hz}, ${(leer / g.length * 100).toFixed(1)} % ohne Daten, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
await gitter(fenster(13, G.schweizFein), 10, 0, `${gebiet}-10m`);
await gitter(fenster(Math.min(...G.stufen.map((s) => s.z))), 40, 1, `${gebiet}-40m`);
