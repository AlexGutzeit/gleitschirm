// suedtirol_dgm.mjs – Südtiroler Geländemodell (DTM 2,5 m, Autonome Provinz Bozen – Südtirol, CC0) per WCS holen und als Gitter ablegen.
// Aufruf: node werkzeug/suedtirol_dgm.mjs <gebiet>
// Ergebnis unter quellen/suedtirol-dgm/:
//   <gebiet>-10m.bin/.json   Ausdehnung der z13-Stufe ∩ Südtirol, 10 m (für z13–z15)
//   provinz-40m.bin/.json    ganz Südtirol, 40 m (für die groben Stufen z11/z12), einmal für alle Gebiete
// Gitter: Float32, Zeile 0 = Nord, NaN = keine Daten. JSON: { e0, n1 (Nordwest-Ecke), res, breite, hoehe, crs: "EPSG:25832" }.
// Der Dienst verkleinert per Nächster-Nachbar (scalefactor) und verschiebt den Ursprung um einige Meter; deshalb wird jedes
// Teilstück mit seiner eigenen Lage (aus dem GeoTIFF) bilinear auf das glatte 10-/40-m-Gitter umgerechnet.
import "./rohdaten.mjs";
import { fromArrayBuffer } from "geotiff";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { wgsZuUtm, kachelZuLat, kachelZuLon, latZuKachel, lonZuKachel } from "./geo.mjs";

const gebiet = process.argv[2];
if (!gebiet) throw new Error("Aufruf: node werkzeug/suedtirol_dgm.mjs <gebiet>");
const G = JSON.parse(readFileSync(new URL(`./gebiete/${gebiet}.json`, import.meta.url)));
const ZIEL = `${process.env.HOME}/.local/share/gleitschirm-daten/quellen/suedtirol-dgm`;
const WCS = "https://geoservices9.civis.bz.it/geoserver/ows?service=WCS&version=2.0.1&request=GetCoverage"
  + "&coverageId=p_bz-Elevation__DigitalTerrainModel-2.5m&format=image/tiff&geotiff:compression=Deflate";
const HUELLE = { e0: 605000, e1: 768200, n0: 5120000, n1: 5220800 };   // laut DescribeCoverage (EPSG:25832)
const UA = { "User-Agent": "gleitschirm-sim-datenkette" };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function holen(url) {
  for (let v = 0; v < 5; v++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(180000) });
      if (r.ok && (r.headers.get("content-type") || "").includes("tiff")) return await r.arrayBuffer();
      console.warn("  Antwort", r.status, (await r.text()).slice(0, 200));
    } catch (e) { console.warn("  Fehler", e.message); }
    await pause(2000 * 2 ** v);
  }
  throw new Error("WCS liefert nicht: " + url);
}

async function gitter(e0, e1, n0, n1, res, stueck, name) {
  const datei = `${ZIEL}/${name}`;
  if (existsSync(datei + ".bin") && existsSync(datei + ".json")) { console.log(name, "liegt schon vor"); return; }
  const B = Math.round((e1 - e0) / res), H = Math.round((n1 - n0) / res), g = new Float32Array(B * H).fill(NaN);
  const t0 = Date.now(); let n = 0;
  const gesamt = Math.ceil((e1 - e0) / stueck) * Math.ceil((n1 - n0) / stueck);
  for (let ea = e0; ea < e1; ea += stueck) for (let na = n0; na < n1; na += stueck) {
    const eb = Math.min(e1, ea + stueck), nb = Math.min(n1, na + stueck);
    // eine Zelle Rand mehr, damit die bilineare Umrechnung an den Stückgrenzen Nachbarn hat
    const url = `${WCS}&subset=E(${ea - res},${eb + res})&subset=N(${na - res},${nb + res})&scalefactor=${2.5 / res}`;
    const im = await (await fromArrayBuffer(await holen(url))).getImage();
    const [ox, oy] = im.getOrigin(), [rx, ry] = im.getResolution().map(Math.abs), w = im.getWidth(), h = im.getHeight();
    const [d] = await im.readRasters();
    const wert = (x, y) => { const v = d[y * w + x]; return v > -1000 ? v : NaN; };
    for (let j = Math.round((n1 - nb) / res); j < Math.round((n1 - na) / res); j++) for (let i = Math.round((ea - e0) / res); i < Math.round((eb - e0) / res); i++) {
      const E = e0 + (i + 0.5) * res, N = n1 - (j + 0.5) * res;
      const fx = (E - ox) / rx - 0.5, fy = (oy - N) / ry - 0.5, x = Math.floor(fx), y = Math.floor(fy);
      if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) continue;
      const u = fx - x, v = fy - y, a = wert(x, y), b = wert(x + 1, y), c = wert(x, y + 1), e = wert(x + 1, y + 1);
      let s = 0, sw = 0;
      for (const [val, gw] of [[a, (1 - u) * (1 - v)], [b, u * (1 - v)], [c, (1 - u) * v], [e, u * v]]) if (val === val) { s += val * gw; sw += gw; }
      if (sw > 0.5) g[j * B + i] = s / sw;   // höchstens am Datenrand fehlt eine Ecke
    }
    n++;
    if (n % 10 === 0 || n === gesamt) console.log(`  ${name}: ${n}/${gesamt} Stücke, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    await pause(300);
  }
  let leer = 0; for (const v of g) if (v !== v) leer++;
  mkdirSync(ZIEL, { recursive: true });
  writeFileSync(datei + ".bin", Buffer.from(g.buffer));
  writeFileSync(datei + ".json", JSON.stringify({ e0, n1, res, breite: B, hoehe: H, crs: "EPSG:25832", quelle: WCS, abgerufen: new Date().toISOString(),
    leer: +(leer / g.length).toFixed(3) }, null, 1));
  console.log(name, `${B}×${H}, ${(leer / g.length * 100).toFixed(1)} % ohne Daten`);
}

// Fenster der z13-Stufe in UTM 32 (bei mehreren Rechtecken ihre Hülle)
const r13 = G.stufen.filter((s) => s.z === 13);
const s13 = { lon: [Math.min(...r13.map((s) => s.lon[0])), Math.max(...r13.map((s) => s.lon[1]))],
  lat: [Math.min(...r13.map((s) => s.lat[0])), Math.max(...r13.map((s) => s.lat[1]))] };
const x0 = Math.floor(lonZuKachel(s13.lon[0], 13)), x1 = Math.floor(lonZuKachel(s13.lon[1], 13)) + 1;
const y0 = Math.floor(latZuKachel(s13.lat[1], 13)), y1 = Math.floor(latZuKachel(s13.lat[0], 13)) + 1;
let e0 = Infinity, e1 = -Infinity, n0 = Infinity, n1 = -Infinity;
for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1], [(x0 + x1) / 2, y0], [(x0 + x1) / 2, y1]]) {
  const [E, N] = wgsZuUtm(kachelZuLat(y, 13), kachelZuLon(x, 13));
  e0 = Math.min(e0, E); e1 = Math.max(e1, E); n0 = Math.min(n0, N); n1 = Math.max(n1, N);
}
const R10 = 10, rund = (v, auf) => (auf ? Math.ceil(v / 1000) : Math.floor(v / 1000)) * 1000;
e0 = Math.max(HUELLE.e0, rund(e0 - 500)); e1 = Math.min(HUELLE.e1, rund(e1 + 500, true));
n0 = Math.max(HUELLE.n0, rund(n0 - 500)); n1 = Math.min(HUELLE.n1, rund(n1 + 500, true));
if (e1 <= e0 || n1 <= n0) console.log("Gebiet berührt Südtirol nicht – nur die grobe Provinzkarte");
else await gitter(e0, e1 - ((e1 - e0) % R10), n0, n1, R10, 5000, `${gebiet}-10m`);
await gitter(HUELLE.e0, HUELLE.e1, HUELLE.n0, HUELLE.n1, 40, 40000, "provinz-40m");
