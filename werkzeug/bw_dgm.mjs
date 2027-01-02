// bw_dgm.mjs – Digitales Geländemodell 1 m (DGM1) des LGL Baden-Württemberg, Datenlizenz Deutschland – Namensnennung 2.0, Zip-Kacheln 2 × 2 km (EPSG:25832).
// Aufruf: node werkzeug/bw_dgm.mjs holen <paket>      alle Kacheln im Rechteck holen (404 = außerhalb des Landes), auf 5 m mitteln, ablegen
//         node werkzeug/bw_dgm.mjs gitter <gebiet>    daraus <gebiet>-10m und <gebiet>-40m bauen (Format wie bayern_dgm.mjs)
// Im Zip liegen bis zu vier Textdateien „Ost Nord Höhe“ je 1 × 1 km (Bildpunktmitten, Zeile für Zeile von Nord nach Süd); sie bleiben nur im Speicher.
// Ablage wie bei Bayern: Uint16 (h + 500)·10, 200 × 200, Zeile 0 = Nord, 0 = keine Daten → quellen/bw-dgm/5m/<E km>_<N km>.u16.
// Eine Anfrage nach der anderen; ein abgebrochener Lauf macht dort weiter, wo er war (fertig.txt merkt sich auch leere Kacheln).
import "./rohdaten.mjs";
import { inflateRawSync } from "node:zlib";
import { readFileSync, writeFileSync, appendFileSync, mkdirSync, existsSync, renameSync } from "node:fs";
import { gitterBauen } from "./bayern_dgm.mjs";

const ZIEL = `${process.env.HOME}/.local/share/gleitschirm-daten/quellen/bw-dgm`;
const URL_ = (e, n) => `https://opengeodata.lgl-bw.de/data/dgm/dgm1_32_${e}_${n}_2_bw.zip`;   // e ungerade, n gerade
const UA = { "User-Agent": "gleitschirm-sim-datenkette" };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
/** Pakete: Rechteck in UTM-Kilometern [Ost von, bis), [Nord von, bis) */
const PAKETE = {
  bodensee: { e: [457, 579], n: [5264, 5344] },   // z13 x 4288–4323, y 2840–2862: Hegau, Linzgau, Oberschwaben bis Lindau
};

async function hole(url) {
  for (let versuch = 0; ; versuch++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(120000) });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error("HTTP " + r.status);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) { if (versuch >= 5) throw e; await pause(4000 * 2 ** versuch); }
  }
}
/** Dateien eines Zips über das Inhaltsverzeichnis am Ende */
function* dateien(b) {
  let i = b.length - 22; while (i >= 0 && b.readUInt32LE(i) !== 0x06054b50) i--;
  if (i < 0) throw new Error("kein Zip");
  let p = b.readUInt32LE(i + 16);
  for (let k = b.readUInt16LE(i + 10); k > 0; k--) {
    if (b.readUInt32LE(p) !== 0x02014b50) throw new Error("Zip-Verzeichnis");
    const art = b.readUInt16LE(p + 10), gepackt = b.readUInt32LE(p + 20), roh = b.readUInt32LE(p + 24), nl = b.readUInt16LE(p + 28), ort = b.readUInt32LE(p + 42);
    const name = b.toString("latin1", p + 46, p + 46 + nl);
    yield { name, roh, lies: () => { const a = ort + 30 + b.readUInt16LE(ort + 26) + b.readUInt16LE(ort + 28), d = b.subarray(a, a + gepackt); return art === 0 ? d : inflateRawSync(d, { maxOutputLength: 64e6 }); } };
    p += 46 + nl + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
}
/** Textdatei → 200 × 200 Mittel; liefert null, wenn nichts darin steht */
function mittel(t, e, n) {
  const s = new Float64Array(40000), m = new Uint8Array(40000); let p = 0, punkte = 0;
  const zahl = () => {
    while (p < t.length && (t[p] === 32 || t[p] === 13 || t[p] === 10 || t[p] === 9)) p++;
    let v = 0, f = 0, neg = false; if (t[p] === 45) { neg = true; p++; }
    for (; p < t.length; p++) { const c = t[p]; if (c === 46) f = 1; else if (c >= 48 && c <= 57) { v = v * 10 + c - 48; if (f) f *= 10; } else break; }
    if (f) v /= f; return neg ? -v : v;
  };
  while (p < t.length) {
    const E = zahl(), N = zahl(), h = zahl(); if (!E) break;
    const i = Math.floor((E - e * 1000) / 5), j = Math.floor(((n + 1) * 1000 - N) / 5);
    if (i < 0 || j < 0 || i > 199 || j > 199) throw new Error(`Punkt außerhalb ${E} ${N}`);
    if (h > -400 && h < 3000) { s[j * 200 + i] += h; m[j * 200 + i]++; punkte++; }
  }
  if (!punkte) return null;
  const g = new Uint16Array(40000); for (let k = 0; k < 40000; k++) if (m[k] > 12) g[k] = Math.round((s[k] / m[k] + 500) * 10);
  return g;
}
async function holen(paket) {
  const P = PAKETE[paket]; if (!P) throw new Error("Pakete: " + Object.keys(PAKETE).join(", "));
  mkdirSync(ZIEL + "/5m", { recursive: true });
  const merk = ZIEL + "/fertig.txt", schon = new Set(existsSync(merk) ? readFileSync(merk, "utf8").split("\n").map((z) => z.split(" ")[0]) : []), offen = [];
  for (let n = P.n[0]; n < P.n[1]; n += 2) for (let e = P.e[0]; e < P.e[1]; e += 2) if (!schon.has(`${e}_${n}`)) offen.push([e, n]);
  const t0 = Date.now(); let fertig = 0, leer = 0, mb = 0; const fehl = [];
  console.log(`${paket}: ${offen.length} Kacheln offen, ${schon.size} schon erledigt`);
  for (const [e, n] of offen) {
    try {
      const b = await hole(URL_(e, n)); let k = 0;
      if (b) {
        mb += b.length / 1e6;
        for (const d of dateien(b)) {
          const q = d.name.match(/dgm1_32_(\d+)_(\d+)_1_bw[^/]*\.xyz$/); if (!q) continue;
          const g = mittel(d.lies(), +q[1], +q[2]); if (!g) continue;
          const ziel = `${ZIEL}/5m/${+q[1]}_${+q[2]}.u16`; writeFileSync(ziel + ".neu", Buffer.from(g.buffer)); renameSync(ziel + ".neu", ziel); k++;
        }
        if (!k) console.log(`ohne Höhen: ${e}_${n}`);
      } else leer++;
      appendFileSync(merk, `${e}_${n} ${b ? k : "-"}\n`);
    } catch (f) { fehl.push(`${e}_${n}: ${f.message}`); console.log("FEHLER", fehl.at(-1)); if (fehl.length > 30) throw new Error("zu viele Fehler"); }
    if (++fertig % 50 === 0) { const s = (Date.now() - t0) / 1000; console.log(`${fertig}/${offen.length}, ${s.toFixed(0)} s, ${mb.toFixed(0)} MB, leer ${leer}, noch etwa ${(s / fertig * (offen.length - fertig) / 60).toFixed(0)} min, Fehler ${fehl.length}`); }
    await pause(300);
  }
  writeFileSync(`${ZIEL}/QUELLE.txt`, `DGM1, LGL-BW (2026) Datenlizenz Deutschland - Namensnennung - Version 2.0, www.lgl-bw.de, https://www.govdata.de/dl-de/by-2-0\nabgerufen ${new Date().toISOString()} über https://opengeodata.lgl-bw.de, auf 5 m gemittelt\n`);
  console.log(`FERTIG ${paket}: ${fertig - fehl.length - leer} geholt, ${leer} außerhalb, ${fehl.length} Fehler`);
}
const [was, name] = process.argv.slice(2);
if (was === "holen") await holen(name);
else if (was === "gitter") gitterBauen(name, { ziel: ZIEL, nachbarn: "bwNachbar", quelle: "DGM1 Baden-Württemberg", lizenz: "dl-de/by-2-0, LGL-BW, www.lgl-bw.de" });
else console.log("Aufruf: holen <paket> | gitter <gebiet>");
