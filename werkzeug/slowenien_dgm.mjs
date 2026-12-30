// slowenien_dgm.mjs – Geländemodell Slowenien (20 m, aus dem 1-m-Lidar der Umweltagentur ARSO, zusammengefasst von Sonny, CC BY 4.0) auf dasselbe
// Raster legen wie die Gitter der anderen Länder.
// Aufruf: node werkzeug/slowenien_dgm.mjs <gebiet>        Gebietsdatei: "hoehenAusland": [… "slowenien"]
// Voraussetzung: quellen/sonny/slowenien_20m.tif (https://sonny.4lima.de, „DTM Slovenia 20m“, EPSG:32633). Nennung: Sonny, sonny.4lima.de; Daten ARSO.
// Ergebnis unter quellen/slowenien-dgm/: <gebiet>-10m (Hülle der z13-Stufe) und <gebiet>-40m (Hülle der z11-Stufe), Float32 in UTM 32 (EPSG:25832),
// Zeile 0 = Nord, NaN = keine Daten. Der Name „-10m“ folgt den anderen Ländern; die Zellen haben hier 20 m (steht als res in der .json).
import "./rohdaten.mjs";
import { fromArrayBuffer } from "geotiff";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { wgsZuUtm, utmZuWgs, kachelZuLat, kachelZuLon, latZuKachel, lonZuKachel } from "./geo.mjs";

const gebiet = process.argv[2]; if (!gebiet) throw new Error("Aufruf: node werkzeug/slowenien_dgm.mjs <gebiet>");
const G = JSON.parse(readFileSync(new URL(`./gebiete/${gebiet}.json`, import.meta.url)));
const Q = `${process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`}/quellen`, ZIEL = `${Q}/slowenien-dgm`; mkdirSync(ZIEL, { recursive: true });
const datei = readFileSync(`${Q}/sonny/slowenien_20m.tif`);      // einmal ganz lesen: 8141 Streifen einzeln über das Netz dauern zehn Minuten je Gitter
const tif = await fromArrayBuffer(datei.buffer.slice(datei.byteOffset, datei.byteOffset + datei.length)), im = await tif.getImage(), W = im.getWidth(), H = im.getHeight(), [ox, oy] = im.getOrigin(), [rx] = im.getResolution(), leerWert = im.getGDALNoData(), t0 = Date.now();
console.log(`Vorlage ${W}×${H}, ${rx} m, Ecke ${ox.toFixed(0)} ${oy.toFixed(0)}, leer = ${leerWert}`); if (Math.abs(rx - 20) > 0.01) throw new Error("unerwartete Zellgröße " + rx);
const rund = (v, auf) => (auf ? Math.ceil(v / 1000) : Math.floor(v / 1000)) * 1000;
/** Umriss einer Fläche [Funktion (u, v) → lat, lon] in UTM 32 */
function huelle(f) { let e0 = Infinity, e1 = -Infinity, n0 = Infinity, n1 = -Infinity; for (let i = 0; i <= 40; i++) for (let j = 0; j <= 40; j++) { const [E, N] = wgsZuUtm(...f(i / 40, j / 40)); e0 = Math.min(e0, E); e1 = Math.max(e1, E); n0 = Math.min(n0, N); n1 = Math.max(n1, N); } return { e0, e1, n0, n1 }; }
const land = huelle((u, v) => utmZuWgs(ox + u * W * rx, oy - v * H * rx, 33));
function fenster(z) {
  const r = G.stufen.filter((s) => s.z === z), x0 = Math.floor(lonZuKachel(Math.min(...r.map((s) => s.lon[0])), z)), x1 = Math.floor(lonZuKachel(Math.max(...r.map((s) => s.lon[1])), z)) + 1, y0 = Math.floor(latZuKachel(Math.max(...r.map((s) => s.lat[1])), z)), y1 = Math.floor(latZuKachel(Math.min(...r.map((s) => s.lat[0])), z)) + 1;
  const f = huelle((u, v) => [kachelZuLat(y0 + v * (y1 - y0), z), kachelZuLon(x0 + u * (x1 - x0), z)]);
  return { e0: rund(Math.max(f.e0, land.e0) - 500), e1: rund(Math.min(f.e1, land.e1) + 500, true), n0: rund(Math.max(f.n0, land.n0) - 500), n1: rund(Math.min(f.n1, land.n1) + 500, true) };
}
/** Umrechnen in Streifen: bilinear aus der Vorlage; je Zelle k×k Stützstellen gemittelt (k = res / 20) */
async function gitter(f, res, name) {
  const B = (f.e1 - f.e0) / res, Hz = (f.n1 - f.n0) / res; if (!(B > 0 && Hz > 0)) { console.log(name, "liegt außerhalb Sloweniens"); return; }
  const g = new Float32Array(B * Hz).fill(NaN), k = Math.max(1, Math.round(res / 20)), STREIFEN = 200;
  for (let j0 = 0; j0 < Hz; j0 += STREIFEN) {
    const j1 = Math.min(Hz, j0 + STREIFEN), P = new Float32Array(B * (j1 - j0) * k * k * 2); let ca = Infinity, cb = -Infinity, ra = Infinity, rb = -Infinity, p = 0;
    // Lage in der Vorlage alle 25 Zellen genau, dazwischen linear (Fehler weit unter 1 m)
    const GS = 25, nx = Math.ceil(B / GS) + 1, ny = Math.ceil((j1 - j0) / GS) + 1, L = new Float64Array(nx * ny * 2);
    for (let b = 0; b < ny; b++) for (let a = 0; a < nx; a++) { const [la, lo] = utmZuWgs(f.e0 + a * GS * res, f.n1 - (j0 + b * GS) * res), [E, N] = wgsZuUtm(la, lo, 33), q = (b * nx + a) * 2; L[q] = (E - ox) / rx - 0.5; L[q + 1] = (oy - N) / rx - 0.5; }
    for (let j = j0; j < j1; j++) for (let i = 0; i < B; i++) for (let b = 0; b < k; b++) for (let a = 0; a < k; a++) {
      const u = (i + (a + 0.5) / k) / GS, v = (j - j0 + (b + 0.5) / k) / GS, m = Math.min(nx - 2, Math.floor(u)), n = Math.min(ny - 2, Math.floor(v)), s = u - m, t = v - n, q = (n * nx + m) * 2, w = 2 * nx;
      const c = (L[q] * (1 - s) + L[q + 2] * s) * (1 - t) + (L[q + w] * (1 - s) + L[q + w + 2] * s) * t, r = (L[q + 1] * (1 - s) + L[q + 3] * s) * (1 - t) + (L[q + w + 1] * (1 - s) + L[q + w + 3] * s) * t; P[p++] = c; P[p++] = r;
      if (c < ca) ca = c; if (c > cb) cb = c; if (r < ra) ra = r; if (r > rb) rb = r;
    }
    ca = Math.max(0, Math.floor(ca)); ra = Math.max(0, Math.floor(ra)); cb = Math.min(W, Math.ceil(cb) + 2); rb = Math.min(H, Math.ceil(rb) + 2); if (cb - ca < 2 || rb - ra < 2) continue;
    const [d] = await im.readRasters({ window: [ca, ra, cb, rb] }), w = cb - ca, h = rb - ra, gut = (v) => v > -400 && v < 4000 && v !== leerWert; p = 0;
    for (let j = j0; j < j1; j++) for (let i = 0; i < B; i++) {
      let s = 0, n = 0;
      for (let q = 0; q < k * k; q++) {
        const x = P[p++] - ca, y = P[p++] - ra, xi = Math.floor(x), yi = Math.floor(y); if (xi < 0 || yi < 0 || xi >= w - 1 || yi >= h - 1) continue;
        const o = yi * w + xi, u = x - xi, v = y - yi, A = d[o], C = d[o + 1], D = d[o + w], F = d[o + w + 1]; if (!gut(A) || !gut(C) || !gut(D) || !gut(F)) continue;
        s += (A * (1 - u) + C * u) * (1 - v) + (D * (1 - u) + F * u) * v; n++;
      }
      if (n * 2 >= k * k) g[j * B + i] = s / n;
    }
  }
  let leer = 0, hoch = -Infinity, wo = 0; for (let i = 0; i < g.length; i++) { const v = g[i]; if (v !== v) leer++; else if (v > hoch) { hoch = v; wo = i; } }
  const [la, lo] = utmZuWgs(f.e0 + (wo % B + 0.5) * res, f.n1 - (Math.floor(wo / B) + 0.5) * res);
  writeFileSync(`${ZIEL}/${name}.bin`, Buffer.from(g.buffer));
  writeFileSync(`${ZIEL}/${name}.json`, JSON.stringify({ e0: f.e0, n1: f.n1, res, breite: B, hoehe: Hz, crs: "EPSG:25832", quelle: "https://sonny.4lima.de (DTM Slovenia 20m v1), Daten: ARSO", lizenz: "CC BY 4.0", erzeugt: new Date().toISOString(), leer: +(leer / g.length).toFixed(4) }));
  console.log(`${name}: ${B}×${Hz}, ${(leer / g.length * 100).toFixed(1)} % ohne Daten, höchster Punkt ${hoch.toFixed(0)} m bei ${la.toFixed(4)} ${lo.toFixed(4)}, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
await gitter(fenster(13), 20, `${gebiet}-10m`);
await gitter(fenster(Math.min(...G.stufen.map((s) => s.z))), 40, `${gebiet}-40m`);
