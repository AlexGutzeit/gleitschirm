// hoehen.mjs – Höhenkacheln für ein Gebiet rechnen.
// Aufruf: node werkzeug/hoehen.mjs koessen
// Je Web-Mercator-Kachel 65×65 Höhen (Kachelecken eingeschlossen, Nachbarn teilen den Rand), Uint16 = (h + 500)·10.
// Quelle: Österreich-DGM 10 m (EPSG:31287); wo es fehlt, die amtlichen Geländemodelle aus „hoehenAusland“: "suedtirol" (DTM 2,5 m,
// vorab mit werkzeug/suedtirol_dgm.mjs geholt), "trentino" (LiDAR-DTM 5 m, werkzeug/trentino_dgm.mjs) und "bayern" (DGM1, werkzeug/bayern_dgm.mjs) und "bw" (Baden-Württemberg, DGM1, werkzeug/bw_dgm.mjs) und "schweiz" (swissALTIRegio, werkzeug/schweiz_dgm.mjs), zellgenau zu einem Gitter
// vereint; darunter, wo verlangt ("tinitaly"), TINITALY 1.1 (INGV, 10 m, ganz Italien, werkzeug/tinitaly_dgm.mjs); sonst Copernicus GLO-30 (Oberflächenmodell, 1″). Copernicus ist an steilen Felstürmen grob falsch (Große Zinne 2595
// statt 2999 m), deshalb lohnt jedes amtliche Geländemodell.
// Grobe Stufen werden vor dem Abtasten blockweise gemittelt (sonst flimmern Grate und Täler fallen durch).
// Eine Stufe darf aus mehreren Rechtecken bestehen (zusammenhängende Region: fein an den Startplätzen, mittel entlang der Täler);
// jede Kachel wird nur einmal gerechnet, stufen.json enthält alle Rechtecke.
import "./rohdaten.mjs";
import { fromFile } from "geotiff";
import { readFileSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { wgsZuLambert, wgsZuUtm, kachelZuLat, kachelZuLon, latZuKachel, lonZuKachel, stufenKacheln, stufenHuelle } from "./geo.mjs";

const gebiet = process.argv[2] || "koessen";
const G = JSON.parse(readFileSync(new URL(`./gebiete/${gebiet}.json`, import.meta.url)));
const QUELLEN = process.env.HOME + "/.local/share/gleitschirm-daten/quellen";
const ZIEL = process.env.HOME + `/.local/share/gleitschirm-daten/kacheln/${gebiet}/h`;
const N = 65, M = 128;   // Höhenpunkte je Kachelseite, Pixel der Österreich-Maske
const masken = {};      // "z/x/y" → a (ganz Österreich), x (ganz Ausland), m (gemischt, Maske liegt in maske/)

const dgmTif = await fromFile(QUELLEN + "/dhm_at_lamb_10m_2018.tif");
const dgm = await dgmTif.getImage();
const [dOx, dOy] = dgm.getOrigin(), DW = dgm.getWidth(), DH = dgm.getHeight();

// Copernicus-Kacheln (3600² Float32 je Grad) erst laden, wenn eine Höhenkachel sie braucht
const cop = new Map();
async function copLaden(lat, lon) {
  const key = lat * 1000 + lon;
  if (cop.has(key)) return;
  const name = `N${lat}_E${String(lon).padStart(3, "0")}`;
  try {
    const t = await fromFile(`${QUELLEN}/copernicus/${name}.tif`), im = await t.getImage();
    const [ox, oy] = im.getOrigin(), [rx, ry] = im.getResolution();
    const punkt = im.getGeoKeys().GTRasterTypeGeoKey === 2 ? 0 : 0.5;   // Copernicus: PixelIsPoint, Ursprung = Mitte des ersten Pixels
    cop.set(key, { ox, oy, rx, ry, punkt, w: im.getWidth(), h: im.getHeight(), d: (await im.readRasters())[0] });
  } catch (e) { console.warn("Copernicus fehlt:", name, e.message); cop.set(key, null); }
}
// Copernicus ist ein Oberflächenmodell (Wald, Häuser): im Kössener Gebiet im Mittel 7,4 m über dem DGM (Streuung 12 m, gemessen
// mit --karte auf 2 Mio. Punkten). Pauschal abziehen, damit an der Staatsgrenze keine Stufe entsteht. Annahme: gilt auch in Bayern.
// Auf offenen Feldern der Ebene und auf dem Meer steht kein Wald: Abzug unter 250 m auslaufend, ab 40 m keiner (Poebene, Adria = 0 m).
const COP_KORR = -7;
const copKorr = (h) => { const t = Math.min(1, Math.max(0, (h - 40) / 210)); return COP_KORR * t * t * (3 - 2 * t); };
function copHoehe(lat, lon) {
  const c = cop.get(Math.floor(lat) * 1000 + Math.floor(lon));
  if (!c) return NaN;
  // am Gradrand wird auf die Kachel geklemmt (fehlt höchstens ein Pixel)
  const fx = Math.min(c.w - 1, Math.max(0, (lon - c.ox) / c.rx - c.punkt)), fy = Math.min(c.h - 1, Math.max(0, (lat - c.oy) / c.ry - c.punkt));
  const x = Math.floor(fx), y = Math.floor(fy), u = fx - x, v = fy - y, x1 = Math.min(x + 1, c.w - 1), y1 = Math.min(y + 1, c.h - 1);
  const a = c.d[y * c.w + x], b = c.d[y * c.w + x1], e = c.d[y1 * c.w + x], f = c.d[y1 * c.w + x1];
  const h = (a * (1 - u) + b * u) * (1 - v) + (e * (1 - u) + f * u) * v;
  return h + copKorr(h);
}

// TINITALY: Felder zu 10 × 10 km (UTM 32), bei Bedarf geladen, höchstens 40 im Speicher. Ersetzt Copernicus als Grundlage, wo es Daten hat;
// damit läuft auch der Außenrand von Südtirol/Trentino weich darauf aus.
const TINI = (G.hoehenAusland || []).includes("tinitaly") ? new Map() : null;
let tiniTreffer = 0, tiniFehl = new Set();
function tiniFeld(e, n) {
  const k = `E${e * 10}_N${n * 10}`; let f = TINI.get(k);
  if (f === undefined) {
    const p = `${QUELLEN}/tinitaly/${k}.u16`; if (existsSync(p)) { const b = readFileSync(p); f = new Uint16Array(b.buffer, b.byteOffset, b.length / 2); } else { f = null; tiniFehl.add(k); }
    TINI.set(k, f); if (TINI.size > 40) TINI.delete(TINI.keys().next().value);
  }
  return f;
}
/** Zelle (Spalte, Zeile von Süden, je 10 m); NaN ohne Daten */
function tiniZelle(i, j) { const e = Math.floor(i / 1000), n = Math.floor(j / 1000), f = tiniFeld(e, n); if (!f) return NaN; const v = f[(999 - (j - n * 1000)) * 1000 + i - e * 1000]; return v ? v / 10 - 500 : NaN; }
function tiniHoehe(lat, lon, abstand) {
  const [E, N] = wgsZuUtm(lat, lon), fx = E / 10 - 0.5, fy = N / 10 - 0.5, k = Math.max(1, Math.floor(abstand / 10 / 1.5));
  if (k === 1) {
    const x = Math.floor(fx), y = Math.floor(fy), u = fx - x, v = fy - y; let s = 0, sw = 0;
    for (const [i, j, g] of [[x, y, (1 - u) * (1 - v)], [x + 1, y, u * (1 - v)], [x, y + 1, (1 - u) * v], [x + 1, y + 1, u * v]]) { const w = tiniZelle(i, j); if (w === w) { s += w * g; sw += g; } }
    return sw > 0.5 ? s / sw : NaN;
  }
  const x0 = Math.round(fx - (k - 1) / 2), y0 = Math.round(fy - (k - 1) / 2), sch = k > 8 ? 2 : 1; let s = 0, n = 0, m = 0;       // grobe Stufen: jede zweite Zelle genügt
  for (let j = 0; j < k; j += sch) for (let i = 0; i < k; i += sch) { const w = tiniZelle(x0 + i, y0 + j); m++; if (w === w) { s += w; n++; } }
  return n > m / 2 ? s / n : NaN;
}

// Südtirol/Trentino: Gitter in UTM 32 (EPSG:25832), Float32, NaN = keine Daten. Fein (10 m) für z13–z15, grob (40 m) für z11/z12.
// Beide Provinzen liegen auf demselben Raster und werden vor dem Randgewicht vereint: Ihre gemeinsame Grenze läuft über Sella,
// Langkofel und Marmolada, dort darf nicht auf Copernicus übergeblendet werden. Nur am Außenrand der vereinten Daten (Venetien,
// Lombardei, Schweiz, Lücken) wird über RAND Meter weich auf Copernicus übergeblendet, sonst entstünde dort eine Stufe.
const RAND = 250;
function randGewicht(g, B, H, n) {
  // Schachbrett-Abstand (3-4-Fase) jeder Zelle zur nächsten Zelle ohne Daten, in Zellen; daraus 0…255 (weich ab n Zellen)
  const d = new Uint16Array(B * H);   // Werte ≤ 3·n, spart gegenüber Float32 die Hälfte (Region: 50 Mio. Zellen)
  for (let i = 0; i < d.length; i++) d[i] = g[i] === g[i] ? 3 * n : 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < B; x++) {
    const k = y * B + x; let v = d[k];
    if (x > 0) v = Math.min(v, d[k - 1] + 3);
    if (y > 0) { v = Math.min(v, d[k - B] + 3); if (x > 0) v = Math.min(v, d[k - B - 1] + 4); if (x < B - 1) v = Math.min(v, d[k - B + 1] + 4); }
    d[k] = v;
  }
  for (let y = H - 1; y >= 0; y--) for (let x = B - 1; x >= 0; x--) {
    const k = y * B + x; let v = d[k];
    if (x < B - 1) v = Math.min(v, d[k + 1] + 3);
    if (y < H - 1) { v = Math.min(v, d[k + B] + 3); if (x < B - 1) v = Math.min(v, d[k + B + 1] + 4); if (x > 0) v = Math.min(v, d[k + B - 1] + 4); }
    d[k] = v;
  }
  const w = new Uint8Array(B * H);
  for (let i = 0; i < w.length; i++) { const t = Math.min(1, d[i] / 3 / n); w[i] = Math.round(255 * t * t * (3 - 2 * t)); }
  return w;
}
function ladeGitter(quelle, name) {
  const p = `${QUELLEN}/${quelle}-dgm/${name}`;
  if (!existsSync(p + ".bin")) { console.warn(`Gitter fehlt: ${quelle}/${name} – erst werkzeug/${quelle}_dgm.mjs laufen lassen`); return null; }
  const m = JSON.parse(readFileSync(p + ".json")), b = readFileSync(p + ".bin");
  m.g = new Float32Array(b.buffer, b.byteOffset, b.length / 4);
  return m;
}
/** Gitter gleicher Auflösung auf gemeinsamem Raster zu einem vereinen (die erste Quelle hat Vorrang), dann Randgewicht */
function vereine(liste) {
  const da = liste.filter(Boolean);
  if (!da.length) return null;
  const res = da[0].res;
  const e0 = Math.min(...da.map((m) => m.e0)), n1 = Math.max(...da.map((m) => m.n1));
  const e1 = Math.max(...da.map((m) => m.e0 + m.breite * res)), n0 = Math.min(...da.map((m) => m.n1 - m.hoehe * res));
  const B = Math.round((e1 - e0) / res), H = Math.round((n1 - n0) / res);
  // umschließt ein Gitter alle anderen (Region: Südtirol fein ⊇ Trentino fein), wird direkt in seine Lücken gefüllt (spart 280 MB)
  const traeger = da.find((m) => m.breite === B && m.hoehe === H);
  const g = traeger ? traeger.g : new Float32Array(B * H).fill(NaN);
  for (const m of da) {
    if (m === traeger) continue;
    const ox = (m.e0 - e0) / res, oy = (n1 - m.n1) / res;
    if (m.res !== res || !Number.isInteger(ox) || !Number.isInteger(oy)) throw new Error("Gitter liegen nicht auf demselben Raster");
    for (let y = 0; y < m.hoehe; y++) for (let x = 0; x < m.breite; x++) {
      const v = m.g[y * m.breite + x], k = (y + oy) * B + x + ox;
      if (v === v && g[k] !== g[k]) g[k] = v;
    }
  }
  return { e0, n1, res, breite: B, hoehe: H, g, w: randGewicht(g, B, H, Math.max(2, Math.round(RAND / res))) };
}
const AUSLAND_H = G.hoehenAusland || [];
// Amtliche Gitter je Quelle: Datei fein, Datei grob (Südtirol: grob einmal für die ganze Provinz)
const GITTER = { suedtirol: [`${gebiet}-10m`, "provinz-40m"], trentino: [`${gebiet}-10m`, `${gebiet}-40m`], bayern: [`${gebiet}-10m`, `${gebiet}-40m`], schweiz: [`${gebiet}-10m`, `${gebiet}-40m`], slowenien: [`${gebiet}-10m`, `${gebiet}-40m`], bw: [`${gebiet}-10m`, `${gebiet}-40m`] };
const gitterQuellen = AUSLAND_H.filter((q) => GITTER[q]);
const ST = gitterQuellen.length ? { fein: vereine(gitterQuellen.map((q) => ladeGitter(q, GITTER[q][0]))), grob: vereine(gitterQuellen.map((q) => ladeGitter(q, GITTER[q][1]))) } : null;
/** Höhe aus Südtirol/Trentino [h, Gewicht 0…1] am Punkt; gemittelt über einen Block passend zum Punktabstand (wie beim DGM). */
function stHoehe(lat, lon, abstand, z) {
  if (z >= 13 && ST.fein) { const r = stGitter(ST.fein, lat, lon, abstand); if (r[0] === r[0]) return r; }   // außerhalb: grob
  return ST.grob ? stGitter(ST.grob, lat, lon, abstand) : [NaN, 0];
}
function stGitter(m, lat, lon, abstand) {
  const [E, N] = wgsZuUtm(lat, lon), fx = (E - m.e0) / m.res - 0.5, fy = (m.n1 - N) / m.res - 0.5;
  const ix = Math.round(fx), iy = Math.round(fy);
  if (ix < 1 || iy < 1 || ix >= m.breite - 1 || iy >= m.hoehe - 1) return [NaN, 0];
  const w = m.w[iy * m.breite + ix] / 255, k = Math.max(1, Math.floor(abstand / m.res / 1.5));
  if (k === 1) {
    const x = Math.floor(fx), y = Math.floor(fy), u = fx - x, v = fy - y, g = m.g, B = m.breite;
    let s = 0, sw = 0;
    for (const [val, gw] of [[g[y * B + x], (1 - u) * (1 - v)], [g[y * B + x + 1], u * (1 - v)], [g[(y + 1) * B + x], (1 - u) * v], [g[(y + 1) * B + x + 1], u * v]])
      if (val === val) { s += val * gw; sw += gw; }
    return sw > 0.5 ? [s / sw, w] : [NaN, 0];
  }
  const x0 = Math.round(fx - (k - 1) / 2), y0 = Math.round(fy - (k - 1) / 2);
  let s = 0, n = 0;
  for (let y = Math.max(0, y0); y < Math.min(m.hoehe, y0 + k); y++) for (let x = Math.max(0, x0); x < Math.min(m.breite, x0 + k); x++) {
    const val = m.g[y * m.breite + x]; if (val === val) { s += val; n++; }
  }
  return n > k * k / 2 ? [s / n, w] : [NaN, 0];
}

// Quellenkarte und Abweichung DGM − Copernicus (nur zur Prüfung)
const KARTE = process.argv.includes("--karte");
const diff = { n: 0, s: 0, ss: 0 }, diffSt = { n: 0, s: 0, ss: 0 };

async function kachel(z, kx, ky) {
  // Abtastpunkte
  const pts = new Float64Array(N * N * 4);   // lat, lon, lx, ly
  let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const lat = kachelZuLat(ky + j / (N - 1), z), lon = kachelZuLon(kx + i / (N - 1), z), [lx, ly] = wgsZuLambert(lat, lon), k = (j * N + i) * 4;
    pts[k] = lat; pts[k + 1] = lon; pts[k + 2] = lx; pts[k + 3] = ly;
    xmin = Math.min(xmin, lx); xmax = Math.max(xmax, lx); ymin = Math.min(ymin, ly); ymax = Math.max(ymax, ly);
  }
  for (let la = Math.floor(kachelZuLat(ky + 1, z)); la <= Math.floor(kachelZuLat(ky, z)); la++)
    for (let lo = Math.floor(kachelZuLon(kx, z)); lo <= Math.floor(kachelZuLon(kx + 1, z)); lo++) await copLaden(la, lo);
  const abstand = (xmax - xmin) / (N - 1);                  // Punktabstand in m
  const f = Math.max(1, Math.floor(abstand / 10 / 1.5));   // Mittelungsblock in DGM-Pixeln
  const rand = 2 * f + 2;
  const c0 = Math.max(0, Math.floor((xmin - dOx) / 10) - rand), c1 = Math.min(DW, Math.ceil((xmax - dOx) / 10) + rand);
  const r0 = Math.max(0, Math.floor((dOy - ymax) / 10) - rand), r1 = Math.min(DH, Math.ceil((dOy - ymin) / 10) + rand);
  let win = null, ww = 0, wh = 0;
  const maske = new Uint8Array(M * M);   // 255 = Österreich-DGM vorhanden (fürs Luftbild: basemap.at deckt genau Österreich)
  if (c1 > c0 && r1 > r0) {
    const raw = (await dgm.readRasters({ window: [c0, r0, c1, r1] }))[0], rw = c1 - c0, rh = r1 - r0;
    for (let pj = 0; pj < M; pj++) for (let pi = 0; pi < M; pi++) {
      // Lambert-Lage der Pixelmitte bilinear aus dem 65er-Gitter (die Kachel ist klein genug)
      const gi = (pi + 0.5) / M * (N - 1), gj = (pj + 0.5) / M * (N - 1), i = Math.min(N - 2, Math.floor(gi)), j = Math.min(N - 2, Math.floor(gj)), u = gi - i, v = gj - j;
      const q = (ii, jj, o) => pts[(jj * N + ii) * 4 + o];
      const lx = (q(i, j, 2) * (1 - u) + q(i + 1, j, 2) * u) * (1 - v) + (q(i, j + 1, 2) * (1 - u) + q(i + 1, j + 1, 2) * u) * v;
      const ly = (q(i, j, 3) * (1 - u) + q(i + 1, j, 3) * u) * (1 - v) + (q(i, j + 1, 3) * (1 - u) + q(i + 1, j + 1, 3) * u) * v;
      const c = Math.floor((lx - dOx) / 10) - c0, r = Math.floor((dOy - ly) / 10) - r0;
      if (c >= 0 && r >= 0 && c < rw && r < rh && raw[r * rw + c] > -1000) maske[pj * M + pi] = 255;
    }
    ww = Math.floor(rw / f); wh = Math.floor(rh / f); win = new Float32Array(ww * wh);
    for (let y = 0; y < wh; y++) for (let x = 0; x < ww; x++) {
      let s = 0, n = 0;
      for (let b = 0; b < f; b++) for (let a = 0; a < f; a++) { const val = raw[(y * f + b) * rw + x * f + a]; if (val > -1000) { s += val; n++; } }
      win[y * ww + x] = n > f * f / 2 ? s / n : NaN;
    }
  }
  const out = new Uint16Array(N * N), quelle = new Uint8Array(N * N);
  let nCop = 0, nSt = 0, nLeer = 0, hmin = Infinity, hmax = -Infinity;
  for (let p = 0; p < N * N; p++) {
    const k = p * 4; let h = NaN;
    if (win) {
      // Pixelmitte des gemittelten Blocks (x, y) liegt bei Lambert dOx + (c0 + (x + 0.5)·f)·10
      const fx = ((pts[k + 2] - dOx) / 10 - c0) / f - 0.5, fy = ((dOy - pts[k + 3]) / 10 - r0) / f - 0.5;
      const x = Math.floor(fx), y = Math.floor(fy);
      if (x >= 0 && y >= 0 && x < ww - 1 && y < wh - 1) {
        const u = fx - x, v = fy - y;
        const a = win[y * ww + x], b = win[y * ww + x + 1], e = win[(y + 1) * ww + x], g = win[(y + 1) * ww + x + 1];
        h = (a * (1 - u) + b * u) * (1 - v) + (e * (1 - u) + g * u) * v;
      }
    }
    if (h > -500) {
      if (KARTE && z >= 13) { const c = copHoehe(pts[k], pts[k + 1]); if (c > -500) { diff.n++; diff.s += h - c; diff.ss += (h - c) ** 2; } }
    } else {
      const [hs, w] = ST ? stHoehe(pts[k], pts[k + 1], abstand, z) : [NaN, 0], ti = TINI && !(hs === hs && w >= 1) ? tiniHoehe(pts[k], pts[k + 1], abstand) : NaN, c = ti > -500 ? ti : copHoehe(pts[k], pts[k + 1]);
      if (hs === hs) {
        if (KARTE && z >= 13 && w >= 1 && c > -500) { diffSt.n++; diffSt.s += hs - c; diffSt.ss += (hs - c) ** 2; }
        h = w < 1 && c > -500 ? hs * w + c * (1 - w) : hs; nSt++; quelle[p] = 3;
      } else if (ti > -500) { h = ti; tiniTreffer++; quelle[p] = 4; } else { h = c; nCop++; quelle[p] = 1; }
    }
    if (!(h > -500)) { h = 0; nLeer++; quelle[p] = 2; }
    hmin = Math.min(hmin, h); hmax = Math.max(hmax, h);
    out[p] = Math.round((h + 500) * 10);
  }
  mkdirSync(`${ZIEL}/${z}/${kx}`, { recursive: true });
  writeFileSync(`${ZIEL}/${z}/${kx}/${ky}.u16`, Buffer.from(out.buffer));
  let nAt = 0; for (let p = 0; p < M * M; p++) nAt += maske[p] ? 1 : 0;
  const art = nAt === M * M ? "a" : nAt === 0 ? "x" : "m";
  masken[`${z}/${kx}/${ky}`] = art;
  if (art === "m") {
    mkdirSync(`${ZIEL}/../maske/${z}/${kx}`, { recursive: true });
    writeFileSync(`${ZIEL}/../maske/${z}/${kx}/${ky}.pgm`, Buffer.concat([Buffer.from(`P5 ${M} ${M} 255\n`), Buffer.from(maske)]));
  }
  return { nCop, nSt, nLeer, hmin, hmax, f, quelle };
}

const t0 = Date.now();
for (const s of G.stufen) {
  s.x = [Math.floor(lonZuKachel(s.lon[0], s.z)), Math.floor(lonZuKachel(s.lon[1], s.z))];
  s.y = [Math.floor(latZuKachel(s.lat[1], s.z)), Math.floor(latZuKachel(s.lat[0], s.z))];
}
const NUR = process.argv.find((v) => v.startsWith("--nur="))?.slice(6).split(",").map(Number);      // --nur=11: nur diese Stufen neu (z. B. nach nachgeladenen Copernicus-Kacheln)
for (const z of [...new Set(G.stufen.map((s) => s.z))].filter((z) => !NUR || NUR.includes(z)).sort((a, b) => a - b)) {
  const liste = stufenKacheln(G.stufen, z), hu = stufenHuelle(G.stufen, z), rechtecke = G.stufen.filter((s) => s.z === z).length;
  // jede feine Kachel braucht ihre Elternkachel, sonst erreicht die Verfeinerung im Spiel sie nie
  if (z > Math.min(...G.stufen.map((s) => s.z))) {
    const eltern = new Set(stufenKacheln(G.stufen, z - 1).map(([x, y]) => x * 65536 + y));
    const waisen = liste.filter(([x, y]) => !eltern.has((x >> 1) * 65536 + (y >> 1))).length;
    if (waisen) console.warn(`WARNUNG z${z}: ${waisen} Kacheln ohne Elternkachel in z${z - 1} – Rechtecke verschachteln!`);
  }
  let n = 0, nc = 0, ns = 0, leer = 0, hmin = Infinity, hmax = -Infinity, f = 0;
  const KW = (hu.x[1] - hu.x[0] + 1) * 64, KH = (hu.y[1] - hu.y[0] + 1) * 64, karte = KARTE ? new Uint8Array(KW * KH) : null;
  for (const [kx, ky] of liste) {
    const r = await kachel(z, kx, ky); n++; nc += r.nCop; ns += r.nSt; leer += r.nLeer; hmin = Math.min(hmin, r.hmin); hmax = Math.max(hmax, r.hmax); f = r.f;
    if (karte) for (let j = 0; j < 64; j++) for (let i = 0; i < 64; i++) karte[((ky - hu.y[0]) * 64 + j) * KW + (kx - hu.x[0]) * 64 + i] = [0, 128, 255, 64, 32][r.quelle[j * N + i]];
  }
  if (karte) writeFileSync(`${ZIEL}/../quelle-z${z}.pgm`, Buffer.concat([Buffer.from(`P5 ${KW} ${KH} 255\n`), Buffer.from(karte)]));
  console.log(`z${z}: ${n} Kacheln${rechtecke > 1 ? ` in ${rechtecke} Rechtecken` : ""}, Höhe ${hmin.toFixed(0)}…${hmax.toFixed(0)} m, Copernicus ${(nc / n / N / N * 100).toFixed(1)} %, amtlich Ausland ${(ns / n / N / N * 100).toFixed(1)} %, leer ${leer}, Mittelung ${f}×${f}, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
if (diff.n) { const m = diff.s / diff.n; console.log(`DGM − Copernicus (z13–15): Mittel ${m.toFixed(1)} m, Streuung ${Math.sqrt(diff.ss / diff.n - m * m).toFixed(1)} m, ${diff.n} Punkte`); }
if (diffSt.n) { const m = diffSt.s / diffSt.n; console.log(`amtlich Ausland − Copernicus (z13–15, abseits vom Rand): Mittel ${m.toFixed(1)} m, Streuung ${Math.sqrt(diffSt.ss / diffSt.n - m * m).toFixed(1)} m, ${diffSt.n} Punkte`); }
if (TINI) console.log(`TINITALY: ${tiniTreffer} Punkte; Felder nicht geholt (dort Copernicus): ${tiniFehl.size}`);
if (NUR) process.exit(0);        // Verzeichnisse und gebiet.json stehen schon
writeFileSync(`${ZIEL}/../masken.json`, JSON.stringify(masken));
writeFileSync(`${ZIEL}/../stufen.json`, JSON.stringify(G.stufen.map(({ z, x, y }) => ({ z, x, y }))));
// Gebietsbeschreibung fürs Spiel
writeFileSync(`${ZIEL}/../gebiet.json`, JSON.stringify({ ...G, stufen: G.stufen.map(({ z, x, y }) => ({ z, x, y })) }, null, 1));
