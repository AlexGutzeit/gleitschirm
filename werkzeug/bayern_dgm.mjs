// bayern_dgm.mjs – Digitales Geländemodell 1 m (DGM1) der Bayerischen Vermessungsverwaltung, CC BY 4.0, je Kachel 1 × 1 km (EPSG:25832).
// Aufruf: node werkzeug/bayern_dgm.mjs holen <paket>      Kacheln der Landkreise im Rechteck holen, auf 5 m mitteln, ablegen
//         node werkzeug/bayern_dgm.mjs gitter <gebiet>    daraus <gebiet>-10m und <gebiet>-40m bauen (Format wie trentino_dgm.mjs)
// Das 1-m-Bild (≈ 2,4 MB) bleibt nur im Speicher: Prüfsumme aus der amtlichen Kachelliste, 5 × 5 Mittel, Ablage als Uint16
// (h + 500)·10, 200 × 200, Zeile 0 = Nord, 0 = keine Daten → quellen/bayern-dgm/5m/<E km>_<N km>.u16 (80 kB je km²).
// Eine Anfrage nach der anderen; ein abgebrochener Lauf macht dort weiter, wo er war.
import "./rohdaten.mjs";
import { fromArrayBuffer } from "geotiff";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from "node:fs";
import { wgsZuUtm, kachelZuLat, kachelZuLon, latZuKachel, lonZuKachel } from "./geo.mjs";

const ZIEL = `${process.env.HOME}/.local/share/gleitschirm-daten/quellen/bayern-dgm`;
const LISTE = "https://geodaten.bayern.de/odd/a/dgm/dgm1/meta/metalink/";
const UA = { "User-Agent": "gleitschirm-sim-datenkette" };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
/** Pakete: Landkreise (amtlicher Schlüssel) und Rechteck in UTM-Kilometern [Ost von, bis), [Nord von, bis) */
const PAKETE = {
  allgaeu: { kreise: ["09776", "09777", "09780", "09180", "09190", "09173"], e: [560, 682], n: [5230, 5293] },   // Lindau, Ost-/Oberallgäu, Garmisch, Weilheim, Tölz (West)
  tegernsee: { kreise: ["09182", "09173", "09187", "09180", "09190"], e: [674, 736], n: [5240, 5300] },   // Miesbach, Tölz, Rosenheim, Garmisch, Weilheim: zwischen Allgäu und Kössen
  koessen: { kreise: ["09187", "09163", "09189", "09172", "09182"], e: [728, 795], n: [5250, 5311] },   // Rosenheim (Land, Stadt), Traunstein, Berchtesgadener Land, Miesbach
  salzburg: { kreise: ["09172", "09189"], e: [784, 814], n: [5250, 5323] },   // Berchtesgadener Land und Traunstein östlich von Kössen, bis zur Salzach
  bodensee: { kreise: ["09776", "09780", "09778", "09764"], e: [540, 579], n: [5264, 5344] },   // Lindau und die Ränder von Oberallgäu, Unterallgäu, Memmingen an der Iller
  vorarlberg: { kreise: ["09776", "09780"], e: [540, 577], n: [5255, 5290] },   // Lindau und Westrand Oberallgäu; östlich davon hilft das Allgäu-Gitter ("bayernNachbar")
};

async function hole(url, art) {
  for (let versuch = 0; ; versuch++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(60000) });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error("HTTP " + r.status);
      return art === "text" ? await r.text() : await r.arrayBuffer();
    } catch (e) { if (versuch >= 5) throw e; await pause(3000 * 2 ** versuch); }
  }
}

async function holen(paket) {
  const P = PAKETE[paket]; if (!P) throw new Error("Pakete: " + Object.keys(PAKETE).join(", "));
  mkdirSync(ZIEL + "/5m", { recursive: true });
  const k = new Map();
  for (const kreis of P.kreise) {
    const xml = await hole(`${LISTE}${kreis}.meta4`, "text"); if (!xml) throw new Error("Kachelliste fehlt: " + kreis);
    for (const [, name, summe, url] of xml.matchAll(/<file name="(\d+_\d+)\.tif">[\s\S]*?<hash type="sha-256">([0-9a-f]{64})<\/hash>\s*<url>([^<]+)<\/url>/g)) {
      const [e, n] = name.split("_").map(Number);
      if (e >= P.e[0] && e < P.e[1] && n >= P.n[0] && n < P.n[1]) k.set(name, { summe, url });
    }
    await pause(400);
  }
  const offen = [...k].filter(([n]) => !existsSync(`${ZIEL}/5m/${n}.u16`)), t0 = Date.now();
  console.log(`${paket}: ${k.size} Kacheln, ${offen.length} offen`);
  let fertig = 0, fehl = [];
  for (const [name, { summe, url }] of offen) {
    try {
      const b = await hole(url); if (!b) throw new Error("404");
      if (createHash("sha256").update(Buffer.from(b)).digest("hex") !== summe) throw new Error("Prüfsumme");
      const im = await (await fromArrayBuffer(b)).getImage(), [ox, oy] = im.getOrigin(), [e, n] = name.split("_").map(Number);
      // Randkacheln an der Landesgrenze sind auf den Ausschnitt mit Daten beschnitten: an ihre Stelle im 1000er-Raster setzen
      const w = im.getWidth(), h = im.getHeight(), sx = Math.round(ox - e * 1000), sy = Math.round((n + 1) * 1000 - oy), [rx, ry] = im.getResolution();
      if (rx !== 1 || Math.abs(ry) !== 1 || sx < 0 || sy < 0 || sx + w > 1000 || sy + h > 1000 || Math.abs(ox - e * 1000 - sx) > 0.01) throw new Error(`unerwartetes Raster ${ox}/${oy} ${w}×${h}`);
      const roh = (await im.readRasters())[0], d = w === 1000 && h === 1000 ? roh : new Float32Array(1e6).fill(-9999), g = new Uint16Array(40000);
      if (d !== roh) for (let j = 0; j < h; j++) d.set(roh.subarray(j * w, j * w + w), (sy + j) * 1000 + sx);
      for (let j = 0; j < 200; j++) for (let i = 0; i < 200; i++) {
        let s = 0, m = 0;
        for (let q = 0; q < 5; q++) for (let p = 0; p < 5; p++) { const v = d[(j * 5 + q) * 1000 + i * 5 + p]; if (v > -400) { s += v; m++; } }
        if (m > 12) g[j * 200 + i] = Math.round((s / m + 500) * 10);
      }
      const ziel = `${ZIEL}/5m/${name}.u16`; writeFileSync(ziel + ".neu", Buffer.from(g.buffer)); renameSync(ziel + ".neu", ziel);
    } catch (e) { fehl.push(name + ": " + e.message); console.log("FEHLER", fehl.at(-1)); if (fehl.length > 60) throw new Error("zu viele Fehler: " + fehl.slice(-3).join("; ")); }
    if (++fertig % 100 === 0) { const s = (Date.now() - t0) / 1000; console.log(`${fertig}/${offen.length}, ${s.toFixed(0)} s, noch etwa ${(s / fertig * (offen.length - fertig) / 60).toFixed(0)} min, Fehler ${fehl.length}`); }
    await pause(250);
  }
  writeFileSync(`${ZIEL}/QUELLE.txt`, `DGM1, Bayerische Vermessungsverwaltung – www.geodaten.bayern.de, CC BY 4.0, https://geodaten.bayern.de/opengeodata/\nabgerufen ${new Date().toISOString()}, auf 5 m gemittelt\n`);
  console.log(`FERTIG ${paket}: ${fertig - fehl.length} geholt, ${fehl.length} Fehler`, fehl.slice(0, 20).join("; "));
}

/** UTM-Fenster der Hülle aller Rechtecke einer Stufe, auf 1000 m gerundet, 500 m Rand */
function fenster(G, z) {
  const r = G.stufen.filter((s) => s.z === z);
  const lon = [Math.min(...r.map((s) => s.lon[0])), Math.max(...r.map((s) => s.lon[1]))], lat = [Math.min(...r.map((s) => s.lat[0])), Math.max(...r.map((s) => s.lat[1]))];
  const x0 = Math.floor(lonZuKachel(lon[0], z)), x1 = Math.floor(lonZuKachel(lon[1], z)) + 1, y0 = Math.floor(latZuKachel(lat[1], z)), y1 = Math.floor(latZuKachel(lat[0], z)) + 1;
  let e0 = Infinity, e1 = -Infinity, n0 = Infinity, n1 = -Infinity;
  for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1], [(x0 + x1) / 2, y0], [(x0 + x1) / 2, y1]]) {
    const [E, N] = wgsZuUtm(kachelZuLat(y, z), kachelZuLon(x, z)); e0 = Math.min(e0, E); e1 = Math.max(e1, E); n0 = Math.min(n0, N); n1 = Math.max(n1, N);
  }
  return { e0: Math.floor((e0 - 500) / 1000), e1: Math.ceil((e1 + 500) / 1000), n0: Math.floor((n0 - 500) / 1000), n1: Math.ceil((n1 + 500) / 1000) };   // km
}
/** Gitter eines Gebiets aus 5-m-Kacheln; auch für andere Länder mit derselben Ablage (bw_dgm.mjs) */
export function gitterBauen(gebiet, { ziel: ZIEL, nachbarn, quelle, lizenz }) {
  const G = JSON.parse(readFileSync(new URL(`./gebiete/${gebiet}.json`, import.meta.url)));
  for (const [z, res] of [[13, 10], [Math.min(...G.stufen.map((s) => s.z)), 40]]) {
    let f = fenster(G, z), da = [];
    for (let n = f.n0; n < f.n1; n++) for (let e = f.e0; e < f.e1; e++) if (existsSync(`${ZIEL}/5m/${e}_${n}.u16`)) da.push([e, n]);
    // fertige Gitter der Nachbargebiete ("bayernNachbar": [Namen]) füllen, was an Kacheln fehlt
    const nachbar = (G[nachbarn] || []).map((q) => { const k = JSON.parse(readFileSync(`${ZIEL}/${q}-${res}m.json`)), b = readFileSync(`${ZIEL}/${q}-${res}m.bin`); return { k, g: new Float32Array(b.buffer, b.byteOffset, b.length / 4), e0: k.e0 / 1000, e1: k.e0 / 1000 + k.breite * res / 1000, n0: k.n1 / 1000 - k.hoehe * res / 1000, n1: k.n1 / 1000 }; });
    if (!da.length && !nachbar.length) { console.log(gebiet, res + " m: keine Kacheln von", quelle); continue; }
    const teile = [...da.map(([e, n]) => ({ e0: e, e1: e + 1, n0: n, n1: n + 1 })), ...nachbar.map((q) => ({ e0: Math.max(f.e0, q.e0), e1: Math.min(f.e1, q.e1), n0: Math.max(f.n0, q.n0), n1: Math.min(f.n1, q.n1) })).filter((q) => q.e1 > q.e0 && q.n1 > q.n0)];
    f = { e0: Math.min(...teile.map((d) => d.e0)), e1: Math.max(...teile.map((d) => d.e1)), n0: Math.min(...teile.map((d) => d.n0)), n1: Math.max(...teile.map((d) => d.n1)) };
    const K = 1000 / res, k = res / 5, B = (f.e1 - f.e0) * K, H = (f.n1 - f.n0) * K, g = new Float32Array(B * H).fill(NaN);
    for (const q of nachbar) for (let j = 0; j < H; j++) for (let i = 0; i < B; i++) {
      const a = Math.round((f.e0 - q.e0) * K) + i, b = Math.round((q.n1 - f.n1) * K) + j; if (a >= 0 && b >= 0 && a < q.k.breite && b < q.k.hoehe) g[j * B + i] = q.g[b * q.k.breite + a];
    }
    for (const [e, n] of da) {
      const b = readFileSync(`${ZIEL}/5m/${e}_${n}.u16`), d = new Uint16Array(b.buffer, b.byteOffset, 40000), ox = (e - f.e0) * K, oy = (f.n1 - 1 - n) * K;
      for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) {
        let s = 0, m = 0; for (let q = 0; q < k; q++) for (let p = 0; p < k; p++) { const v = d[(j * k + q) * 200 + i * k + p]; if (v) { s += v; m++; } }
        if (m > k * k / 2) g[(oy + j) * B + ox + i] = s / m / 10 - 500;
      }
    }
    writeFileSync(`${ZIEL}/${gebiet}-${res}m.bin`, Buffer.from(g.buffer));
    writeFileSync(`${ZIEL}/${gebiet}-${res}m.json`, JSON.stringify({ e0: f.e0 * 1000, n1: f.n1 * 1000, res, breite: B, hoehe: H, crs: "EPSG:25832", quelle, lizenz }, null, 1));
    console.log(gebiet, res + " m:", `${B}×${H}, ${da.length} Kacheln`);
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [was, name] = process.argv.slice(2);
  if (was === "holen") await holen(name);
  else if (was === "gitter") gitterBauen(name, { ziel: ZIEL, nachbarn: "bayernNachbar", quelle: "DGM1 Bayern", lizenz: "CC BY 4.0, Bayerische Vermessungsverwaltung" });
  else console.log("Aufruf: holen <paket> | gitter <gebiet>");
}
