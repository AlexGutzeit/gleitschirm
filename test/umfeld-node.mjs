// umfeld-node.mjs – Hilfe für Flugtests in Node: baut mit dem echten Wald- und Hauscode (welt/wald.js, welt/haeuser.js) dieselben Bäume und Häuser wie das Spiel
// und legt sie in ein Umfeld (kern/umfeld.js). Luftbilder entpackt nebenher ein Python-Prozess (Pillow). Fertige Kacheln liegen unter arbeit/umfeld-<Prüfsumme>/ und
// werden wiederverwendet, solange sich wald.js, haeuser.js, umriss.js, umfeld.js und die gebiet.json nicht ändern (danach alte Ordner von Hand löschen).
import { GEBIETE } from "../werkzeug/gebietsliste.mjs";
import fs from "node:fs"; import v8 from "node:v8"; import { createHash } from "node:crypto"; import { spawn } from "node:child_process";
const DATEN = process.env.GLEITSCHIRM_DATEN || process.env.HOME + "/.local/share/gleitschirm-daten", WURZEL = new URL("../spiel/js/", import.meta.url);
const PY = `import sys,io
from PIL import Image
while z := sys.stdin.buffer.readline():
    b=Image.open(io.BytesIO(sys.stdin.buffer.read(int(z)))).convert("RGBA").resize((256,256),Image.BOX).tobytes(); sys.stdout.buffer.write(b); sys.stdout.buffer.flush()`;
let py = null; const wartet = []; let rest = [], da = 0; const GR = 256 * 256 * 4;
function bildAuf(bytes) {
  if (!py) { py = spawn("python3", ["-I", "-c", PY], { stdio: ["pipe", "pipe", "inherit"] }); py.stdout.on("data", (b) => { rest.push(b); da += b.length; while (da >= GR && wartet.length) { const a = Buffer.concat(rest); wartet.shift()(new Uint8ClampedArray(a.subarray(0, GR))); rest = [a.subarray(GR)]; da -= GR; } }); }
  return new Promise((r) => { wartet.push(r); py.stdin.write(bytes.length + "\n"); py.stdin.write(bytes); });
}
const ROH = !!process.env.ROH;      // ROH=1: Gebiet, dessen Luftbilder noch nicht eingefärbt sind (bild-roh statt bild); eigenes Lager
globalThis.fetch = async (u) => { try { const b = fs.readFileSync(ROH ? u.replace("/bild/", "/bild-roh/") : u); return { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), headers: new Headers() }; } catch { return { ok: false, status: 404 }; } };
globalThis.createImageBitmap = async (b) => ({ daten: await bildAuf(Buffer.from(await b.arrayBuffer())), close() {} });
globalThis.OffscreenCanvas = class { getContext() { let b; return { drawImage(q) { b = q.daten; }, getImageData: () => ({ data: b }) }; } };
const { Wald } = await import(new URL("welt/wald.js", WURZEL)), { Haeuser } = await import(new URL("welt/haeuser.js", WURZEL)), { Umfeld, freihalten } = await import(new URL("kern/umfeld.js", WURZEL));
const summe = createHash("sha256"); for (const f of ["welt/wald.js", "welt/haeuser.js", "kern/umriss.js", "kern/umfeld.js"]) summe.update(fs.readFileSync(new URL(f, WURZEL))); for (const g of GEBIETE) summe.update(fs.readFileSync(`${DATEN}/kacheln/${g}/gebiet.json`)); const LAGER = `${DATEN}/arbeit/umfeld-${summe.digest("hex").slice(0, 10)}${ROH ? "-roh" : ""}`;

/** Umfeld mit allen Bäumen und Häusern im Umkreis r. H: Höhen des Gebiets, geb: Gebiet, leitungen: Leitungen (Trassen bleiben frei) oder null */
export async function umfeldUm(H, geb, leitungen, x, z, r = 1500, U = new Umfeld(H)) {
  const basis = `${DATEN}/kacheln/${geb}/`, a = H.weltZuKachel(x - r, z - r, 15), b = H.weltZuKachel(x + r, z + r, 15); fs.mkdirSync(`${LAGER}/${geb}`, { recursive: true });
  const G = JSON.parse(fs.readFileSync(basis + "gebiet.json")), frei = freihalten(H, G.startplaetze, G.landeplaetze);
  const haus = { H, basis, roh: new Map(), daten: Haeuser.prototype.daten, baue: Haeuser.prototype.baue };
  for (let ty = Math.floor(a.fy); ty <= Math.floor(b.fy); ty++) for (let tx = Math.floor(a.fx); tx <= Math.floor(b.fx); tx++) {
    const key = tx * 100000 + ty; if (!H.gibt(15, tx, ty) || U.wald.has(key) || U.haeuser.has(key)) continue; const datei = `${LAGER}/${geb}/${tx}-${ty}.v8`; let k;
    try { k = v8.deserialize(fs.readFileSync(datei)); } catch {
      const w = await Wald.prototype.baue.call({ H, basis, leitungen, haeuser: haus, frei }, { x: tx, y: ty, key }), h = await haus.baue({ x: tx, y: ty, key }), kurz = (l) => { const n = new Float32Array(l.length / 2); for (let i = 0, j = 0; i < l.length; i += 10) for (let q = 0; q < 5; q++) n[j++] = l[i + q]; return n; };
      h?.geo.dispose(); k = { nadel: kurz(w.nadel), laub: kurz(w.laub), haeuser: h?.koerper || [] }; fs.writeFileSync(datei, v8.serialize(k));
    }
    U.setzeBaeume(key, H.kachelEcke(15, tx, ty), H.kachelGroesse(15), k.nadel, k.laub, 5); U.setzeHaeuser(key, k.haeuser);
  }
  return U;
}
export const umfeldEnde = () => { py?.kill(); py = null; };
