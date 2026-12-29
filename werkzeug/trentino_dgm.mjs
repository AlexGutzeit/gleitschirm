// trentino_dgm.mjs – Trentiner Geländemodell (LiDAR-DTM 2014/2018, Provincia autonoma di Trento, CC BY 4.0) per HTTP-Teilabruf
// aus den amtlichen GeoTIFF-Mosaiken holen und auf dasselbe Raster wie die Südtiroler Gitter legen.
// Aufruf: node werkzeug/trentino_dgm.mjs <gebiet>
// Ergebnis unter quellen/trentino-dgm/:
//   <gebiet>-10m.bin/.json   Hülle der z13-Stufe ∩ Trentino, 10 m (2×2-Mittel aus dem 5-m-Mosaik), für z13–z15
//   <gebiet>-40m.bin/.json   Hülle der z11-Stufe ∩ Trentino, 40 m (4×4-Mittel aus dem 10-m-Mosaik), für z11/z12
// Gitter wie bei suedtirol_dgm.mjs: Float32, Zeile 0 = Nord, NaN = keine Daten, JSON { e0, n1 (Nordwest-Ecke), res, breite, hoehe }.
// Die Ecken liegen auf vollen 1000 m, also auf demselben 10-/40-m-Raster wie Südtirol: hoehen.mjs legt beide zellgenau zusammen.
// Die Mosaike sind gekachelt (128², LZW, Ursprung 612000/5157500, EPSG:25832); geotiff.js holt per Range-Anfrage nur die Kacheln
// des Fensters (statt 810 MB für die ganze Provinz). Streifenweise der Reihe nach, damit der Dienst nicht überrannt wird.
import "./rohdaten.mjs";
import { fromUrl } from "geotiff";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { wgsZuUtm, kachelZuLat, kachelZuLon, latZuKachel, lonZuKachel } from "./geo.mjs";

const gebiet = process.argv[2];
if (!gebiet) throw new Error("Aufruf: node werkzeug/trentino_dgm.mjs <gebiet>");
const G = JSON.parse(readFileSync(new URL(`./gebiete/${gebiet}.json`, import.meta.url)));
const ZIEL = `${process.env.HOME}/.local/share/gleitschirm-daten/quellen/trentino-dgm`;
const BASIS = "https://siatservices.provincia.tn.it/stemdata";
const MOSAIK = { 5: `${BASIS}/2014_lidar_dtm5m_tif/2014_2018_dtm_5m_bilinear.tif`, 10: `${BASIS}/2014_lidar_dtm10m_tif/2014_2018_dtm_10m_bilinear.tif` };
const PROVINZ = { e0: 612000, e1: 729000, n0: 5059500, n1: 5157500 };   // Ausdehnung der Mosaike (laut GeoTIFF)
const UA = { "User-Agent": "gleitschirm-sim-datenkette" };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const rund = (v, auf) => (auf ? Math.ceil(v / 1000) : Math.floor(v / 1000)) * 1000;

/** UTM-Fenster der Hülle aller Rechtecke einer Stufe, auf 1000 m gerundet, mit 500 m Rand, auf die Provinz beschnitten */
function fenster(z) {
  const r = G.stufen.filter((s) => s.z === z);
  const lon = [Math.min(...r.map((s) => s.lon[0])), Math.max(...r.map((s) => s.lon[1]))];
  const lat = [Math.min(...r.map((s) => s.lat[0])), Math.max(...r.map((s) => s.lat[1]))];
  const x0 = Math.floor(lonZuKachel(lon[0], z)), x1 = Math.floor(lonZuKachel(lon[1], z)) + 1;
  const y0 = Math.floor(latZuKachel(lat[1], z)), y1 = Math.floor(latZuKachel(lat[0], z)) + 1;
  let e0 = Infinity, e1 = -Infinity, n0 = Infinity, n1 = -Infinity;
  for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1], [(x0 + x1) / 2, y0], [(x0 + x1) / 2, y1]]) {
    const [E, N] = wgsZuUtm(kachelZuLat(y, z), kachelZuLon(x, z));
    e0 = Math.min(e0, E); e1 = Math.max(e1, E); n0 = Math.min(n0, N); n1 = Math.max(n1, N);
  }
  return { e0: Math.max(rund(PROVINZ.e0), rund(e0 - 500)), e1: Math.min(rund(PROVINZ.e1, true), rund(e1 + 500, true)),
    n0: Math.max(rund(PROVINZ.n0), rund(n0 - 500)), n1: Math.min(rund(PROVINZ.n1, true), rund(n1 + 500, true)) };
}

async function gitter(f, res, quelleRes, name) {
  const datei = `${ZIEL}/${name}`;
  if (existsSync(datei + ".bin") && existsSync(datei + ".json")) { console.log(name, "liegt schon vor"); return; }
  if (f.e1 <= f.e0 || f.n1 <= f.n0) { console.log(name, ": Gebiet berührt das Trentino nicht"); return; }
  const tif = await fromUrl(MOSAIK[quelleRes], { headers: UA }), im = await tif.getImage();
  const [ox, oy] = im.getOrigin(), W = im.getWidth(), H = im.getHeight(), [rx] = im.getResolution();
  if (rx !== quelleRes) throw new Error(`Mosaik hat ${rx} m statt ${quelleRes} m`);
  const k = res / quelleRes;                                   // Quellpixel je Zielzelle und Richtung
  const B = (f.e1 - f.e0) / res, Hz = (f.n1 - f.n0) / res, g = new Float32Array(B * Hz).fill(NaN);
  const c0 = (f.e0 - ox) / quelleRes, r0 = (oy - f.n1) / quelleRes;   // Quellspalte/-zeile der Nordwest-Ecke (ganzzahlig, evtl. < 0)
  if (!Number.isInteger(c0) || !Number.isInteger(r0)) throw new Error("Fenster liegt nicht auf dem Raster des Mosaiks");
  const STREIFEN = Math.max(1, Math.floor(256 / k));          // Zielzeilen je Abruf (≈ 2 Kachelreihen der Quelle)
  const t0 = Date.now();
  for (let j0 = 0; j0 < Hz; j0 += STREIFEN) {
    const j1 = Math.min(Hz, j0 + STREIFEN);
    const ra = Math.max(0, r0 + j0 * k), rb = Math.min(H, r0 + j1 * k), ca = Math.max(0, c0), cb = Math.min(W, c0 + B * k);
    if (rb <= ra || cb <= ca) continue;
    const [d] = await im.readRasters({ window: [ca, ra, cb, rb] }), w = cb - ca;
    for (let j = j0; j < j1; j++) for (let i = 0; i < B; i++) {
      let s = 0, n = 0;
      for (let b = 0; b < k; b++) {
        const r = r0 + j * k + b; if (r < ra || r >= rb) continue;
        for (let a = 0; a < k; a++) {
          const c = c0 + i * k + a; if (c < ca || c >= cb) continue;
          const v = d[(r - ra) * w + (c - ca)]; if (v > -1000) { s += v; n++; }
        }
      }
      if (n > k * k / 2) g[j * B + i] = s / n;
    }
    if ((j0 / STREIFEN) % 5 === 0 || j1 === Hz) console.log(`  ${name}: Zeile ${j1}/${Hz}, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    await pause(150);
  }
  let leer = 0; for (const v of g) if (v !== v) leer++;
  mkdirSync(ZIEL, { recursive: true });
  writeFileSync(datei + ".bin", Buffer.from(g.buffer));
  writeFileSync(datei + ".json", JSON.stringify({ e0: f.e0, n1: f.n1, res, breite: B, hoehe: Hz, crs: "EPSG:25832", quelle: MOSAIK[quelleRes],
    lizenz: "CC BY 4.0, Provincia autonoma di Trento", abgerufen: new Date().toISOString(), leer: +(leer / g.length).toFixed(3) }, null, 1));
  console.log(name, `${B}×${Hz}, ${(leer / g.length * 100).toFixed(1)} % ohne Daten, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

await gitter(fenster(13), 10, 5, `${gebiet}-10m`);
await gitter(fenster(Math.min(...G.stufen.map((s) => s.z))), 40, 10, `${gebiet}-40m`);
