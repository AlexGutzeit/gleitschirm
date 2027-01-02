// talwind.mjs – Talachsen und Talwind für den ganzen Alpenraum aus dem Höhenmodell, danach Ausschnitt je Gebiet.
// Aufruf: node --max-old-space-size=1200 werkzeug/talwind.mjs relief          einmal: grobes Relief aus Copernicus GLO-30 (≈ 500 m)
//         node werkzeug/talwind.mjs <gebiet[,gebiet…]> [--orte]                 Ausschnitt fürs Spiel: kacheln/<gebiet>/luft/talwind.bin
//
// Physik (Vergeiner & Dreiseitl 1987, Steinacker 1984, Zardi & Whiteman 2013): Tagsüber steigt die erwärmte Luft an den Hängen aus
// dem Tal. Was oben hinausgeht, muss unten durch den Talquerschnitt nachströmen, deshalb weht es talauf. Wie stark, sagt die Messung
// (grundwert, fuehreNach): Eine reine Massenbilanz macht große Täler viel zu windig, weil ein Teil der Luft über den Hängen im Tal umläuft.
// Talauf heißt gegen das fließende Wasser. Damit stimmen Wasserscheiden (Toblach: Rienz nach Westen, Drau nach Osten → dort treffen
// sich zwei Talwinde) und Täler, die nach Norden entwässern (Kössen: „Bayrischer Wind“ aus Norden), von selbst.
import "./rohdaten.mjs";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { kachelZuLat, kachelZuLon, latZuKachel, lonZuKachel, stufenHuelle } from "./geo.mjs";

const DATEN = process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`;
const RELIEF = `${DATEN}/quellen/talwind`;
// grobes Gitter: Zeilen von Nord nach Süd, 15″ Breite (463 m) × 24″ Länge (≈ 505 m)
const N = 49, S = 45, W = 8, O = 15, PY = 15, PX = 24, NX = (O - W) * 3600 / PX, NY = (N - S) * 3600 / PY;
const DY = 111320 * PY / 3600, dxBei = (lat) => 111320 * Math.cos(lat * Math.PI / 180) * PX / 3600;
const latVon = (j) => N - (j + 0.5) * PY / 3600, lonVon = (i) => W + (i + 0.5) * PX / 3600;

async function relief() {
  const { fromFile } = await import("geotiff");
  // je Feld: Talboden (10-%-Wert), Mittel, Kamm (größter Wert)
  const tief = new Float32Array(NX * NY).fill(NaN), mittel = new Float32Array(NX * NY).fill(NaN), hoch = new Float32Array(NX * NY).fill(NaN);
  for (let lat = S; lat < N; lat++) for (let lon = W; lon < O; lon++) {
    const p = `${DATEN}/quellen/copernicus/N${lat}_E${String(lon).padStart(3, "0")}.tif`;
    if (!existsSync(p)) { console.log("fehlt:", p.split("/").pop()); continue; }
    const im = await (await fromFile(p)).getImage(), w = im.getWidth(), h = im.getHeight(), d = (await im.readRasters())[0];
    const probe = new Float32Array(PX * PY);
    for (let j = 0; j < 3600 / PY; j++) for (let i = 0; i < 3600 / PX; i++) {
      let n = 0, s = 0, m = -1e9;
      for (let b = 0; b < PY; b++) for (let a = 0; a < PX; a++) { const v = d[Math.min(h - 1, j * PY + b) * w + Math.min(w - 1, i * PX + a)]; probe[n++] = v; s += v; if (v > m) m = v; }
      probe.sort();
      const k = ((N - 1 - lat) * 3600 / PY + j) * NX + (lon - W) * 3600 / PX + i;
      tief[k] = probe[Math.floor(n * 0.1)]; mittel[k] = s / n; hoch[k] = m;
    }
    console.log(`N${lat} E${lon} fertig`);
  }
  mkdirSync(RELIEF, { recursive: true });
  writeFileSync(`${RELIEF}/alpen.bin`, Buffer.concat([tief, mittel, hoch].map((a) => Buffer.from(a.buffer))));
  writeFileSync(`${RELIEF}/alpen.json`, JSON.stringify({ N, S, W, O, NX, NY, PX, PY, felder: ["tief", "mittel", "hoch"] }));
}

// ------------------------------------------------------------------ Gewässernetz: Senken füllen (Priority Flood), Abfluss, Einzugsgebiet
const glatt = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function netz() {
  const roh = readFileSync(`${RELIEF}/alpen.bin`), f = new Float32Array(roh.buffer, roh.byteOffset, roh.byteLength / 4), n = NX * NY;
  const tief = f.subarray(0, n), mittel = f.subarray(n, 2 * n), hoch = f.subarray(2 * n, 3 * n);
  const ab = new Int32Array(n).fill(-1), fertig = new Uint8Array(n), reihe = new Int32Array(n);
  // Halde (kleinste Höhe zuerst)
  const hk = new Float64Array(n + 1), hi = new Int32Array(n + 1); let hn = 0;
  const rein = (key, i) => { let k = ++hn; while (k > 1 && hk[k >> 1] > key) { hk[k] = hk[k >> 1]; hi[k] = hi[k >> 1]; k >>= 1; } hk[k] = key; hi[k] = i; };
  const raus = () => { const i = hi[1], key = hk[hn], x = hi[hn--]; let k = 1; for (;;) { let c = 2 * k; if (c > hn) break; if (c < hn && hk[c + 1] < hk[c]) c++; if (hk[c] >= key) break; hk[k] = hk[c]; hi[k] = hi[c]; k = c; } hk[k] = key; hi[k] = x; return i; };
  const hoeheF = new Float64Array(n);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const k = j * NX + i; if (!(tief[k] === tief[k])) { fertig[k] = 1; continue; }
    let rand = i === 0 || j === 0 || i === NX - 1 || j === NY - 1;
    if (!rand) for (const d of [-1, 1, -NX, NX]) if (!(tief[k + d] === tief[k + d])) rand = true;
    if (rand) { fertig[k] = 1; hoeheF[k] = tief[k]; rein(tief[k], k); }
  }
  let m = 0;
  while (hn) {
    const k = raus(); reihe[m++] = k; const i = k % NX, j = (k - i) / NX;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      if (!a && !b) continue; const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= NX || y >= NY) continue;
      const q = y * NX + x; if (fertig[q]) continue;
      fertig[q] = 1; ab[q] = k; hoeheF[q] = Math.max(tief[q], hoeheF[k] + 0.01); rein(hoeheF[q], q);
    }
  }
  // Relief in der Umgebung (≈ 2,5 km): Hügelland und Ebene liefern kaum Hangwind
  const einzug = new Float64Array(n);
  for (let j = 0; j < NY; j++) { const fl = DY * dxBei(latVon(j)); for (let i = 0; i < NX; i++) {
    const k = j * NX + i; let lo = 1e9, hi2 = -1e9;
    for (let b = -5; b <= 5; b += 1) for (let a = -5; a <= 5; a += 1) { const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= NX || y >= NY) continue; const q = y * NX + x; if (tief[q] < lo) lo = tief[q]; if (hoch[q] > hi2) hi2 = hoch[q]; }
    einzug[k] = fl * glatt(250, 900, hi2 - lo);
  } }
  const oben = Int32Array.from({ length: n }, () => -1);   // Hauptast talauf (größtes Einzugsgebiet)
  for (let q = m - 1; q >= 0; q--) { const k = reihe[q], z = ab[k]; if (z >= 0) { einzug[z] += einzug[k]; if (oben[z] < 0 || einzug[k] > einzug[oben[z]]) oben[z] = k; } }
  return { tief, mittel, hoch, ab, oben, einzug };
}

// ------------------------------------------------------------------ Tallinien: Richtung, Querschnitt, Wind bei vollem Tagesgang
function taeler(R, minKm2 = 8) {
  const liste = [];
  for (let j = 8; j < NY - 8; j++) for (let i = 8; i < NX - 8; i++) {
    const k = j * NX + i; if (!(R.einzug[k] > minKm2 * 1e6)) continue;
    // Richtung talauf: von 4 Feldern talab bis 4 Felder talauf
    let a = k, b = k; for (let s = 0; s < 4; s++) { if (R.ab[a] >= 0) a = R.ab[a]; if (R.oben[b] >= 0) b = R.oben[b]; }
    const dx = dxBei(latVon(j)), ex = ((b % NX) - (a % NX)) * dx, ey = -(Math.floor(b / NX) - Math.floor(a / NX)) * DY, l = Math.hypot(ex, ey);   // Ost, Nord
    if (l < 700) continue;
    const ux = ex / l, uy = ey / l, zf = R.tief[k];
    // Kammhöhe: beiderseits quer zum Tal bis 7 km der höchste Punkt je Seite, davon der niedrigere (dort läuft die Luft über)
    const seite = (s) => { let hm = 0; for (let d = 1; d <= 14; d++) { const x = Math.round(i + s * -uy * d * 500 / dx), y = Math.round(j - s * ux * d * 500 / DY); if (x < 0 || y < 0 || x >= NX || y >= NY) break; hm = Math.max(hm, R.hoch[y * NX + x]); if (hm > zf + 700 && R.mittel[y * NX + x] < hm - 700) break; } return hm; };
    const tiefe = Math.max(0, Math.min(seite(1), seite(-1)) - zf);
    if (tiefe < 150) continue;
    // Querschnitt bis zum 0,7-fachen der Taltiefe
    let quer = 0, breite = 0; const nS = 7;
    for (let s = 0; s < nS; s++) {
      const h = zf + (s + 0.5) / nS * 0.7 * tiefe; let b2 = 500;
      for (const v of [1, -1]) for (let d = 1; d <= 16; d++) { const x = Math.round(i + v * -uy * d * 500 / dx), y = Math.round(j - v * ux * d * 500 / DY); if (x < 0 || y < 0 || x >= NX || y >= NY) break; const m = R.mittel[y * NX + x]; if (m > h) { break; } b2 += 500; }
      quer += b2 * 0.7 * tiefe / nS; breite += b2 / nS;
    }
    const U = grundwert(R.einzug[k] / 1e6, tiefe, lonVon(i)) * glatt(150, 450, tiefe);
    liste.push({ lat: latVon(j), lon: lonVon(i), ux, uy, zf, tiefe, quer, breite, U, km2: R.einzug[k] / 1e6 });
  }
  for (const t of liste) for (const a of VERKEHRT) {
    const { d, s } = abstandZug(t.lat, t.lon, a.zug); if (d > a.breit) continue;
    const u = a.kmh / 3.6 * (1 - glatt(0.75, 1, s)) * (1 - glatt(0.6, 1, d / a.breit)), alt = t.U; t.U = u - alt * (1 - (u * 3.6) / a.kmh); if (t.U < 0) { t.U = -t.U; } else { t.ux = -t.ux; t.uy = -t.uy; }
  }
  for (const a of VERKEHRT) if (a.punkte) for (let i = 1; i < a.zug.length; i++) {
    const [la0, lo0] = a.zug[i - 1], [la1, lo1] = a.zug[i], kx = 111320 * Math.cos(la0 * Math.PI / 180), x = (lo1 - lo0) * kx, y = (la1 - la0) * 111320, l = Math.hypot(x, y), m = Math.ceil(l / 400);
    for (let q = 0; q < m; q++) { const lat = la0 + (la1 - la0) * q / m, lon = lo0 + (lo1 - lo0) * q / m, k = Math.floor((N - lat) * 3600 / PY) * NX + Math.floor((lon - W) * 3600 / PX), { s } = abstandZug(lat, lon, a.zug); liste.push({ lat, lon, ux: x / l, uy: y / l, zf: R.tief[k], tiefe: a.punkte, quer: 0.7 * a.punkte * 1500, breite: 1500, U: a.kmh / 3.6 * (1 - glatt(0.75, 1, s)), km2: 0 }); }
  }
  fuehreNach(liste);
  return liste;
}

/**
 * Talwind im Kern bei vollem Tagesgang (m/s). An 164 Talstationen (Stundenwerte trockener Sonnentage 2022–2026: MeteoSchweiz, GeoSphere Austria, DWD, Land Südtirol, ARPA Lombardia;
 * 16 Uhr MESZ, Juni–August) hilft die Massenbilanz (Einzugsgebiet durch Querschnitt) nicht weiter: Er hängt von der Taltiefe ab, kaum vom Einzugsgebiet, und nimmt nach Osten ab.
 * Fehler 2,1 statt 3,0 m/s wie mit der Bilanz; der Rest ist örtliche Eigenart (Engstellen, Mündungen), die nur eine Messung vor Ort zeigt.
 */
const grundwert = (km2, tiefe, lon) => 3.6 * Math.pow(Math.max(12, km2) / 300, 0.05) * Math.sqrt(Math.max(300, tiefe) / 1200) * Math.exp(-0.12 * (Math.min(14, Math.max(8, lon)) - 11));

/**
 * Nachführen an den Messungen (werkzeug/talwind-mess.json): „ziel“ ist der Kartenwert, mit dem das Spiel an der Station in 10 m Höhe den gemessenen Wind trifft (in mehreren
 * Durchgängen aus dem Vergleich Spiel/Messung bestimmt). Um jede Station zieht sich der gerechnete Wind darauf zu, im selben Tal rund 4 km weit, darüber hinaus gilt die
 * Rechnung (Probe mit weggelassenen Stationen: Weiter weg sagt eine Station nichts mehr über den Wind). Wo gemessen talab statt talauf weht (Galtür, St. Anton, Bruneck …), dreht er um.
 */
const WEIT = 4000, WEIT_DREHT = 5000;
function fuehreNach(liste) {
  const p = new URL("./talwind-mess.json", import.meta.url); if (!existsSync(p)) { console.log("ohne Messwerte (talwind-mess.json fehlt)"); return; }
  const S = []; for (const s of JSON.parse(readFileSync(p)).stationen) {
    if (!s.ziel) continue; const kx = 111320 * Math.cos(s.lat * Math.PI / 180); let t = null, w = 0;
    for (const q of liste) { const d = Math.hypot((q.lat - s.lat) * 111320, (q.lon - s.lon) * kx); if (d > 0.5 * q.breite + 700 || d > 2500) continue; const g = Math.sqrt(q.quer) * (0.3 + q.U) ** 1.5 * Math.exp(-((d / (0.5 * q.breite + 450)) ** 2)); if (g > w) { w = g; t = q; } }
    if (!t || s.h && s.h - t.zf > 150) continue;
    const a = s.aus * Math.PI / 180, auf = -(Math.sin(a) * t.ux + Math.cos(a) * t.uy) * s.kmh; if (Math.abs(auf) < 0.5 * s.kmh && s.kmh > 4) continue;      // quer zum Tal: örtlicher Hangwind, sagt nichts über das Tal
    // im Kern der Talluft höchstens gut doppelt so stark wie am Boden (i-Box im Unterinntal: 5–7 m/s im Kern, 3–4 m/s in Bodennähe)
    const grenze = Math.min(30, 2.2 * s.kmh + 3) / 3.6, z = (s.ziel[0] * t.ux - s.ziel[1] * t.uy) / 3.6; S.push({ ...s, kx, ux: t.ux, uy: t.uy, zf: t.zf, plus: Math.max(-grenze, Math.min(grenze, z)) - t.U });
  }
  const neu = liste.map((t) => { let sw = 0, sp = 0; for (const s of S) {
    const d = Math.hypot((t.lat - s.lat) * 111320, (t.lon - s.lon) * s.kx); if (d > 3 * WEIT) continue;
    const gleich = t.ux * s.ux + t.uy * s.uy, dreht = s.plus < -4, w = Math.exp(-((d / (dreht ? WEIT_DREHT : WEIT)) ** 2) - (((t.zf - s.zf) / 220) ** 2)) * (dreht ? glatt(0.3, 0.8, gleich) : 0.4 + 0.6 * glatt(-0.2, 0.6, gleich)); sw += w; sp += w * s.plus; }
    return t.U + sp / (sw + 0.15); });
  liste.forEach((t, k) => { t.vorher = t.U; t.U = Math.max(-9, Math.min(9, neu[k])); if (t.U < 0) { t.U = -t.U; t.ux = -t.ux; t.uy = -t.uy; t.kehrt = true; } });
}

// Verkehrte Talwinde: Über einen niedrigen Pass am Talschluss schwappt tagsüber die Luft des tieferen, stärker heizenden Nachbartals herüber und
// weht talab. Zug: Linie vom Pass talab, am Ende läuft der Wind auf den gewöhnlichen Talwind aus. Alles andere rechnet das Einzugsgebiet.
const VERKEHRT = [
  // Malojawind (SRF Meteo „Der verlässlichste Engadiner kommt aus dem Bergell“, wetterdienst.de 02.08.: Mittelwind 4–5 Bft an den Seen, talab über Silvaplana hinaus)
  { name: "Maloja", kmh: 26, breit: 2500, zug: [[46.402, 9.695], [46.430, 9.760], [46.462, 9.805], [46.497, 9.845], [46.535, 9.875], [46.575, 9.920]] },
  // ANNAHME: Davos bekommt den Prättigauer Talwind über den Wolfgangpass (Windfinder-Jahresmittel Davos: Nordost, 5 kn; das Landwasser fließt nach Südwesten)
  { name: "Wolfgang", kmh: 13, breit: 1800, zug: [[46.835, 9.853], [46.815, 9.850], [46.795, 9.825], [46.775, 9.810], [46.750, 9.785]] },
  // Überströmte Sättel ohne eigene Tallinie („punkte“: der Zug bringt seine Tallinie selbst mit). Gemessen an Sonnentagen gegen 16 Uhr in 10 m Höhe: Valbella 19 km/h aus 352°, Sterzing 12 km/h aus 338°
  { name: "Lenzerheide", kmh: 30, breit: 1500, punkte: 450, zug: [[46.785, 9.545], [46.765, 9.555], [46.745, 9.553], [46.725, 9.557], [46.700, 9.565], [46.675, 9.575]] },
  { name: "Brenner–Sterzing", kmh: 19, breit: 1300, punkte: 700, zug: [[46.965, 11.478], [46.935, 11.443], [46.900, 11.432], [46.870, 11.455]] },
];
/** Abstand eines Punkts vom Linienzug in Metern und Lage darauf 0…1 */
function abstandZug(lat, lon, zug) {
  const kx = 111320 * Math.cos(lat * Math.PI / 180), P = zug.map(([la, lo]) => [(lo - lon) * kx, (la - lat) * 111320]), L = [0]; for (let i = 1; i < P.length; i++) L.push(L[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  let d = Infinity, s = 0; for (let i = 1; i < P.length; i++) { const [x0, y0] = P[i - 1], [x1, y1] = P[i], l = L[i] - L[i - 1], u = Math.max(0, Math.min(1, -(x0 * (x1 - x0) + y0 * (y1 - y0)) / (l * l))), e = Math.hypot(x0 + u * (x1 - x0), y0 + u * (y1 - y0)); if (e < d) { d = e; s = (L[i - 1] + u * l) / L.at(-1); } }
  return { d, s };
}

/**
 * Seewind: Über dem flachen Ufer eines großen Sees weht es tagsüber vom Wasser aufs Land, nachts schwächer zurück. Gemessen am Bodensee (133 trockene Sonnentage mit schwachem Höhenwind,
 * Juni–August 2022–2026, gerichtetes Mittel in 10 m Höhe um 14 Uhr): Friedrichshafen 8 km/h aus 241°, gegenüber Güttingen 7 aus 53°, Steckborn 6 aus 51°, Altenrhein 7,5 aus 293°, Lindau 12 aus 274°;
 * Konstanz zwischen zwei Seeteilen nur 1,6; Weingarten, 17 km landein, nichts mehr davon. Chieming am Chiemsee zeigt keinen Seewind, deshalb steht hier nur der Bodensee.
 * Richtung und Stärke: Gefälle des geglätteten Seeanteils, zur Seemitte und landein auslaufend, in zwei Maßstäben: 2,2 km für das nahe Ufer, 9 km für den Zug längs des Sees zum Ostende.
 * Angepasst an elf Stationen (Vektorfehler 3,7 statt 6,0 km/h ohne Seewind), nach Abzug des großräumigen Zugs zu den Alpen (Weingarten: 2,4 km/h aus 323°). Die Schicht ist flach (bis ≈ 300 m) [A].
 */
const SEEN = [{ name: "Bodensee", kmh: 4, glatt: 2200, lang: 9000, laengs: 4, tiefe: 600, saat: [[47.60, 9.40], [47.76, 9.12], [47.69, 8.99]] }];
let SEEWIND = null;
export function seewinde(R, liste = SEEN) {
  if (SEEWIND && liste === SEEN) return SEEWIND; const fertig = [];
  for (const see of liste) {
    const k0 = Math.floor((N - see.saat[0][0]) * 3600 / PY) * NX + Math.floor((see.saat[0][1] - W) * 3600 / PX), zs = R.mittel[k0], nass = new Uint8Array(NX * NY), stapel = see.saat.map(([la, lo]) => Math.floor((N - la) * 3600 / PY) * NX + Math.floor((lo - W) * 3600 / PX));
    let m = 0; while (stapel.length) { const k = stapel.pop(); if (nass[k] || Math.abs(R.mittel[k] - zs) > 1.5 || R.hoch[k] - R.tief[k] > 4) continue; nass[k] = 1; m++; stapel.push(k - 1, k + 1, k - NX, k + NX); }
    let i0 = NX, i1 = 0, j0 = NY, j1 = 0; for (let k = 0; k < nass.length; k++) if (nass[k]) { const i = k % NX, j = (k - i) / NX; i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j); }
    const rand = Math.ceil(3.2 * see.lang / 450); i0 = Math.max(0, i0 - rand); j0 = Math.max(0, j0 - rand); i1 = Math.min(NX - 1, i1 + rand); j1 = Math.min(NY - 1, j1 + rand); const nx = i1 - i0 + 1, ny = j1 - j0 + 1, dx = dxBei(latVon((j0 + j1) >> 1));
    const weich = (S) => { let A = new Float64Array(nx * ny); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) A[j * nx + i] = nass[(j + j0) * NX + i + i0];
    for (const [schritt, d, laenge, weite] of [[1, dx, nx, ny], [nx, DY, ny, nx]]) { const B = new Float64Array(nx * ny), r = Math.ceil(3 * S / d), g = Array.from({ length: 2 * r + 1 }, (_, q) => Math.exp(-(((q - r) * d / S) ** 2) / 2)), sg = g.reduce((a, b) => a + b);
      for (let q = 0; q < weite; q++) for (let p = 0; p < laenge; p++) { let sum = 0; for (let v = Math.max(-r, -p); v <= Math.min(r, laenge - 1 - p); v++) sum += g[v + r] * A[(schritt === 1 ? q * nx + p + v : (p + v) * nx + q)]; B[schritt === 1 ? q * nx + p : p * nx + q] = (schritt === 1 ? S : 1) * sum / sg; } A = B; } return A; };
    const A = weich(see.glatt), A2 = weich(see.lang); for (let k = 0; k < A.length; k++) A[k] += see.laengs * A2[k];
    fertig.push({ ...see, zs, nx, ny, flaeche: m * dx * DY / 1e6, bei(lat, lon, aus) {     // aus: [Ost, Nord] in m/s (Kartenwert), zum Land hin
      const fx = (lon - W) * 3600 / PX - 0.5 - i0, fy = (N - lat) * 3600 / PY - 0.5 - j0; aus[0] = aus[1] = 0; if (fx < 1 || fy < 1 || fx > nx - 2.001 || fy > ny - 2.001) return aus; const i = Math.floor(fx), j = Math.floor(fy), a = fx - i, b = fy - j;
      const an = (x, y) => A[y * nx + x], gx = (x, y) => (an(x + 1, y) - an(x - 1, y)) / (2 * dx), gy = (x, y) => (an(x, y - 1) - an(x, y + 1)) / (2 * DY), misch = (f) => (f(i, j) * (1 - a) + f(i + 1, j) * a) * (1 - b) + (f(i, j + 1) * (1 - a) + f(i + 1, j + 1) * a) * b, mal = -Math.sqrt(2 * Math.PI) * see.kmh / 3.6;
      if (i < 1 || j < 1 || i > nx - 3 || j > ny - 3) return aus; aus[0] = misch(gx) * mal; aus[1] = misch(gy) * mal; return aus; } });
  }
  if (liste === SEEN) SEEWIND = fertig; return fertig;
}

// ------------------------------------------------------------------ Ausschnitt je Gebiet: Raster auf dem Kachelnetz (32 Felder je z11-Kachel ≈ 420 m)
let LINIEN = null, NETZ = null;
function gebiet(name) {
  const AUS = process.env.AUS ? `${process.env.AUS}/${name}` : `${DATEN}/kacheln/${name}`, st = stufenHuelle(JSON.parse(readFileSync(`${DATEN}/kacheln/${name}/stufen.json`, "utf8")), 11);
  const K = 32, nx = (st.x[1] - st.x[0] + 1) * K, ny = (st.y[1] - st.y[0] + 1) * K;
  const R0 = NETZ ??= netz(), linien = LINIEN ??= taeler(R0), seen = seewinde(R0);
  const lat1 = kachelZuLat(st.y[0], 11) + 0.08, lat0 = kachelZuLat(st.y[1] + 1, 11) - 0.08, lon0 = kachelZuLon(st.x[0], 11) - 0.1, lon1 = kachelZuLon(st.x[1] + 1, 11) + 0.1;
  const nah = linien.filter((t) => t.lat > lat0 && t.lat < lat1 && t.lon > lon0 && t.lon < lon1);
  const fx = (lon) => (lonZuKachel(lon, 11) - st.x[0]) * K, fy = (lat) => (latZuKachel(lat, 11) - st.y[0]) * K;
  const latM = (lat0 + lat1) / 2, zelle = 40075016.686 * Math.cos(latM * Math.PI / 180) / 2048 / K;
  const roh = readFileSync(`${RELIEF}/alpen.bin`), f = new Float32Array(roh.buffer, roh.byteOffset, roh.byteLength / 4), mittel = f.subarray(NX * NY, 2 * NX * NY);
  const g = Array.from({ length: 6 }, () => new Float64Array(nx * ny));   // Σw, Σw·Ux, Σw·Uy, Σw·zf, Σw·tiefe, max w
  const R = Math.ceil(5000 / zelle);
  for (const t of nah) {
    const cx = fx(t.lon), cy = fy(t.lat), s = 0.5 * t.breite + 450, stark = Math.sqrt(t.quer) * (0.3 + t.U) ** 1.5;   // der Hauptstrom setzt sich gegen schwache Seitentäler durch
    for (let y = Math.max(0, Math.floor(cy) - R); y <= Math.min(ny - 1, Math.floor(cy) + R); y++) for (let x = Math.max(0, Math.floor(cx) - R); x <= Math.min(nx - 1, Math.floor(cx) + R); x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) * zelle, nahW = Math.exp(-((d / s) ** 2)); if (nahW < 0.004) continue;
      const lat = kachelZuLat(st.y[0] + (y + 0.5) / K, 11), lon = kachelZuLon(st.x[0] + (x + 0.5) / K, 11);
      const j = Math.floor((N - lat) * 3600 / PY), i = Math.floor((lon - W) * 3600 / PX), h = i >= 0 && j >= 0 && i < NX && j < NY ? mittel[j * NX + i] : NaN;
      const tor = 1 - glatt(0.6, 1.1, (h - t.zf) / t.tiefe);   // über dem Kamm gehört die Stelle nicht mehr zu diesem Tal
      const w = stark * nahW * tor; if (!(w > 0)) continue;
      const k = y * nx + x; g[0][k] += w; g[1][k] += w * t.U * t.ux; g[2][k] += w * t.U * t.uy; g[3][k] += w * t.zf; g[4][k] += w * t.tiefe; g[5][k] = Math.max(g[5][k], nahW * tor);
    }
  }
  // Ausgabe: je Feld vier Bytes: Wind nach Osten und nach Süden (Schritt 1/14 m/s, 128 = still; talauf bei vollem Tagesgang),
  // Talboden (16 m), Taltiefe bis zum niedrigeren Kamm (10 m; 0 = kein Tal)
  const aus = new Uint8Array(nx * ny * 4), byte = (v) => Math.max(0, Math.min(255, Math.round(v)));
  const sw = [0, 0]; let amSee = 0;
  for (let k = 0; k < nx * ny; k++) {
    aus[k * 4] = aus[k * 4 + 1] = 128;
    const s = g[0][k] > 0 ? glatt(0, 0.35, g[5][k]) : 0; let u = 0, v = 0, zf = 0, tiefe = 0;
    if (g[0][k] > 0) { u = g[1][k] / g[0][k] * s; v = g[2][k] / g[0][k] * s; zf = g[3][k] / g[0][k]; tiefe = g[4][k] / g[0][k]; }
    // Seewind nur, soweit dort kein Tal seinen eigenen Wind hat (matte Tallinien quer über den See und flache Mulden halten ihn nicht auf)
    const frei = 1 - glatt(0.5, 2, Math.hypot(u, v)); if (frei > 0) for (const see of seen) { see.bei(kachelZuLat(st.y[0] + (Math.floor(k / nx) + 0.5) / K, 11), kachelZuLon(st.x[0] + (k % nx + 0.5) / K, 11), sw); const U = Math.hypot(sw[0], sw[1]) * frei; if (U < 0.12) continue;
      const eigen = Math.hypot(u, v); u += sw[0] * frei; v += sw[1] * frei; amSee++; if (eigen < U) { zf = see.zs; tiefe = see.tiefe; } }
    if (!tiefe) continue;
    aus[k * 4] = byte(128 + 14 * u); aus[k * 4 + 1] = byte(128 - 14 * v);
    aus[k * 4 + 2] = byte(zf / 16); aus[k * 4 + 3] = byte(tiefe / 10);
  }
  mkdirSync(`${AUS}/luft`, { recursive: true });
  writeFileSync(`${AUS}/luft/talwind.bin`, Buffer.from(aus.buffer));
  writeFileSync(`${AUS}/luft/talwind.json`, JSON.stringify({ z: 11, x: st.x[0], y: st.y[0], felder: K, nx, ny }));
  console.log(`${name}: ${nah.length} Tallinien-Punkte, Raster ${nx}×${ny} (${(aus.byteLength / 1024).toFixed(0)} KB), Zelle ${zelle.toFixed(0)} m${amSee ? `, Seewind in ${amSee} Feldern (${seen.map((q) => `${q.name} ${q.flaeche.toFixed(0)} km²`).join(", ")})` : ""}`);
  return nah;
}

if (process.argv[2] === "relief") await relief();
else if (process.argv[2]) {
  const namen = process.argv[2].split(","); for (const g of namen.slice(1)) gebiet(g); const nah = gebiet(namen[0]);
  if (process.argv.includes("--orte")) {
    const orte = { "Lenggries": [47.68, 11.575], "Flüelen (Urnersee)": [46.9, 8.625], "Altdorf": [46.88, 8.635], "Erstfeld": [46.82, 8.645], "Göschenen": [46.68, 8.59], "Andermatt": [46.635, 8.59], "Brunnen": [46.99, 8.605], "Schwyz": [47.01, 8.64], "Muotathal": [46.975, 8.76], "Linthal": [46.92, 8.995], "Glarus": [47.04, 9.07], "Näfels": [47.1, 9.065], "Weesen (Walensee)": [47.13, 9.1], "Walenstadt": [47.12, 9.31], "Unterwasser": [47.195, 9.31], "Ilanz": [46.775, 9.21], "Disentis": [46.7, 8.86], "Vals": [46.62, 9.18], "Biasca": [46.36, 8.97], "Faido": [46.475, 8.8], "Olivone": [46.53, 8.94], "Einsiedeln": [47.13, 8.75], "Bad Tölz": [47.76, 11.555], "Rottach-Egern": [47.68, 11.765], "Schliersee": [47.715, 11.865], "Bayrischzell": [47.673, 12.005], "Achenkirch": [47.525, 11.705], "Pertisau": [47.435, 11.71], "Oberaudorf": [47.645, 12.18], "Brannenburg": [47.735, 12.11], "Kössen": [47.655, 12.40], "St. Johann": [47.52, 12.42], "Walchsee": [47.65, 12.31], "Tannheim": [47.50, 10.52], "Reutte": [47.49, 10.72], "Pfronten": [47.58, 10.56], "Sonthofen": [47.51, 10.27], "Oberstdorf": [47.42, 10.27], "Bad Hindelang": [47.505, 10.37], "Füssen": [47.565, 10.69], "Oberammergau": [47.595, 11.06], "Farchant": [47.53, 11.12], "Garmisch (Grainau)": [47.48, 11.05], "Lermoos": [47.405, 10.88],
      "Greifenburg": [46.747, 13.18], "Oberdrauburg": [46.745, 12.97], "Lienz": [46.83, 12.77], "Sillian": [46.75, 12.42], "Innichen": [46.735, 12.28], "Toblach": [46.73, 12.22], "Welsberg": [46.755, 12.105], "Bruneck": [46.795, 11.94],
      "St. Lorenzen": [46.785, 11.90], "Campitello": [46.476, 11.742], "Predazzo": [46.31, 11.60], "St. Ulrich": [46.574, 11.672], "Obertilliach": [46.706, 12.617], "Bozen Süd": [46.45, 11.31],
      "Valstagna (Brenta)": [45.86, 11.665], "Bassano": [45.775, 11.73], "Primolano": [45.965, 11.70], "Quero (Piave)": [45.925, 11.94], "Valdobbiadene": [45.895, 11.99], "Feltre": [46.01, 11.90],
      "Belluno": [46.135, 12.21], "Longarone": [46.265, 12.30], "Vittorio Veneto": [45.99, 12.30], "Alpago": [46.12, 12.36], "Barcis (Cellina)": [46.19, 12.56], "Meduno": [46.215, 12.79],
      "Gemona (Tagliamento)": [46.27, 13.09], "Tolmezzo": [46.39, 13.02], "Agordo": [46.28, 12.03], "Fiera di Primiero": [46.175, 11.83],
      "Lustenau": [47.43, 9.65], "Altstätten": [47.37, 9.56], "Feldkirch": [47.25, 9.60], "Buchs": [47.165, 9.49], "Sargans": [47.05, 9.45], "Flums (Seez)": [47.10, 9.34], "Bludenz": [47.15, 9.81], "Schruns": [47.075, 9.915],
      "Klostertal (Dalaas)": [47.125, 9.99], "Andelsbuch": [47.41, 9.89], "Bezau": [47.385, 9.905], "Au": [47.32, 9.985], "Appenzell": [47.33, 9.41], "Wildhaus": [47.205, 9.35], "Damüls": [47.28, 9.89],
      "Klosters": [46.88, 9.88], "Davos": [46.795, 9.825], "Frauenkirch": [46.765, 9.80], "Silvaplana": [46.46, 9.795], "Samedan": [46.535, 9.875], "Zernez": [46.70, 10.09], "Scuol": [46.795, 10.295], "Nauders": [46.885, 10.50], "Reschen": [46.835, 10.515],
      "Mals": [46.685, 10.56], "Schlanders": [46.625, 10.77], "Naturns": [46.65, 11.00], "Meran": [46.66, 11.155], "Sölden": [46.965, 11.005], "Längenfeld": [47.07, 10.97], "St. Leonhard": [46.81, 11.245], "Sterzing": [46.89, 11.435],
      "Kaltern": [46.40, 11.255], "Trient": [46.07, 11.11], "Rovereto": [45.89, 11.035], "Torbole": [45.87, 10.875], "Dro": [45.96, 10.91], "Malcesine": [45.765, 10.805], "Levico": [46.005, 11.30], "Pinzolo": [46.155, 10.765], "Idro": [45.78, 10.52] };
    for (const [n, [la, lo]] of Object.entries(orte)) {
      const t = nah.filter((q) => Math.hypot((q.lat - la) * 111320, (q.lon - lo) * 76000) < 1600).sort((a, b) => b.km2 - a.km2)[0]; if (!t) continue;
      const aus = (Math.atan2(-t.ux, -t.uy) * 180 / Math.PI + 360) % 360;
      console.log(`${n.padEnd(14)} Einzugsgebiet ${t.km2.toFixed(0).padStart(5)} km² · Taltiefe ${t.tiefe.toFixed(0)} m · mittlere Breite ${(t.breite / 1000).toFixed(1)} km · Talwind ${(t.U * 3.6).toFixed(0).padStart(3)} km/h aus ${aus.toFixed(0).padStart(3)}°`);
    }
  }
}
