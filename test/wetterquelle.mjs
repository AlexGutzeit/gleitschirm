// wetterquelle.mjs – holt Wetterdaten für Prüfungen in Node und legt sie im Zwischenspeicher ab (schont den Dienst: höchstens drei Abrufe je Sekunde)
import { createHash } from "node:crypto"; import { mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs"; import { homedir } from "node:os";
const LAGER = process.env.WETTERLAGER || `${homedir()}/.local/share/gleitschirm-daten/arbeit/wetterlager`; mkdirSync(LAGER, { recursive: true }); let frei = 0; export const zaehler = { netz: 0, byte: 0, ms: 0 };
export async function holen(url, { frisch } = {}) {      // was sich noch ändert (heute, Vorhersage), gilt hier eine Stunde
  const p = `${LAGER}/${createHash("sha1").update(frisch ? `${url}#${Math.floor(Date.now() / 36e5)}` : url).digest("hex")}`; if (existsSync(p)) { const b = readFileSync(p); return b.length ? b.buffer.slice(b.byteOffset, b.byteOffset + b.length) : null; }
  const jetzt = Date.now(), warte = Math.max(0, frei - jetzt); frei = Math.max(frei, jetzt) + 350; if (warte) await new Promise((r) => setTimeout(r, warte));
  const t0 = Date.now(), r = await fetch(url, { headers: { "User-Agent": "gleitschirm-sim-datenkette" }, signal: AbortSignal.timeout(60000) }); if (r.status === 429 || r.status >= 500) throw new Error(`HTTP ${r.status}`);
  const d = r.ok ? await r.arrayBuffer() : null; if (!r.ok) console.warn("HTTP", r.status, url.slice(0, 160), (await r.text()).slice(0, 200)); writeFileSync(p, d ? Buffer.from(d) : ""); zaehler.netz++; zaehler.byte += d?.byteLength || 0; zaehler.ms += Date.now() - t0; return d;
}
/** Dateien des Spiels (sonden/…) */
export async function holenEigen(pfad) { const p = new URL(`../spiel/${pfad}`, import.meta.url); if (!existsSync(p)) return null; const b = readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); }
