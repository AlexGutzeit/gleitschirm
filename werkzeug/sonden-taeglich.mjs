// sonden-taeglich.mjs – hält spiel/sonden/ auf dem Webserver aktuell: holt einmal am Tag die neuesten Ballonaufstiege (IGRA v2, NOAA) und ergänzt die Monatsdateien.
// Aufruf: node sonden-taeglich.mjs <Ordner sonden/> [--probe]      Muss nicht laufen: Was hier fehlt, holt das Spiel im Browser selbst (langsamer, und nur solange die NOAA die Datei führt).
// Vorhandene Aufstiege bleiben immer stehen; jede Datei wird neu angelegt und dann umbenannt (Sicherungen mit harten Verweisen und laufende Abrufe sehen nie etwas Halbes).
import { readFileSync, writeFileSync, renameSync, existsSync, unlinkSync } from "node:fs"; import { join } from "node:path";
const { STATIONEN, lesIgra, ausZip, packe, entpacke, SATZ } = await import(existsSync(new URL("./sonden.js", import.meta.url)) ? "./sonden.js" : "../spiel/js/kern/wetter/sonden.js");
const ziel = process.argv[2], probe = process.argv.includes("--probe"), WO = "https://www.ncei.noaa.gov/pub/data/igra/data/data-y2d/", warte = (ms) => new Promise((r) => setTimeout(r, ms)), TAG = 864e5; if (!ziel || !existsSync(ziel)) { console.error("Ordner fehlt"); process.exit(2); }
const hole = async (u, art) => { for (let i = 1; ; i++) { try { const r = await fetch(u, { headers: { "user-agent": "gleitschirm-sim-datenkette" }, signal: AbortSignal.timeout(90000) }); if (r.status === 404) return null; if (!r.ok) throw new Error(`HTTP ${r.status}`); return await r[art](); } catch (e) { if (i >= 3) throw e; await warte(20000 * i); } } };
const index = JSON.parse(readFileSync(join(ziel, "index.json"), "utf8")); if (index.satz !== SATZ) { console.error(`Dateien haben ein anderes Format (${index.satz} statt ${SATZ}): nichts angefasst`); process.exit(3); }
const zahl = (t) => { const d = new Date(t); return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(); }, ab = zahl(Date.parse(index.bis) - 10 * TAG), liste = await hole(WO, "text"), neu = []; let byte = 0, gut = 0;
for (let i = 0; i < STATIONEN.length; i++) {
  const s = STATIONEN[i], namen = [...new Set(liste.match(new RegExp(`${s.id}-data-beg\\d{4}\\.txt\\.zip`, "g")) ?? [])]; let n = 0;      // Am Jahreswechsel heißt die Datei anders; genommen wird, was da ist
  for (const f of namen) { await warte(1500); try { const b = await hole(WO + f, "arrayBuffer"); if (!b) continue; byte += b.byteLength; const L = lesIgra(await ausZip(b), ab, 99999999, s.hoehe); gut++; n += L.length; for (const a of L) neu.push({ ...a, station: i }); } catch (e) { console.warn(`${s.name}: ${e.message}`); } }
  console.log(`${s.name.padEnd(20)} ${namen.length ? `${n} Aufstiege seit ${ab}` : "keine Datei"}`);
}
if (!gut) { console.error("Keine Station erreichbar, alles bleibt, wie es war"); process.exit(1); }
const lege = (name, inhalt) => { if (probe) return; const t = join(ziel, `.${name}.neu`); try { writeFileSync(t, inhalt, { mode: 0o644 }); renameSync(t, join(ziel, name)); } catch (e) { if (existsSync(t)) unlinkSync(t); throw e; } };
const monate = new Map(), fertig = new Map(); for (const a of neu) { const k = `${a.jahr}-${String(a.monat + 1).padStart(2, "0")}`; if (!monate.has(k)) monate.set(k, []); monate.get(k).push(a); }
for (const [k, L] of monate) {
  const p = join(ziel, `${k}.bin`), alt = existsSync(p) ? readFileSync(p) : Buffer.alloc(0), [j, m] = k.split("-").map(Number), A = entpacke(alt, j, m - 1), M = new Map([...A, ...L].map((a) => [`${a.station}/${a.tag}/${a.minute}`, a])), alle = [...M.values()].sort((a, b) => a.tag - b.tag || a.minute - b.minute || a.station - b.station), d = packe(alle);
  for (const a of alle) if (a.minute >= 540) { const t = Date.UTC(a.jahr, a.monat, a.tag); if (!fertig.has(t)) fertig.set(t, new Set()); fertig.get(t).add(a.station); }
  const gleich = Buffer.compare(alt, Buffer.from(d)) === 0; if (!gleich) lege(`${k}.bin`, d); console.log(`${k}: ${A.length} → ${alle.length} Aufstiege${gleich ? ", unverändert" : `, ${d.length} Byte`}`);
}
// „bis“: der letzte Tag, an dem auch die Mittagsaufstiege von mindestens zwei Stationen da sind. Jüngere Tage fragt das Spiel weiter selbst bei der NOAA an
const bis = Math.max(Date.parse(index.bis), ...[...fertig].filter(([, s]) => s.size >= 2).map(([t]) => t)), wort = new Date(bis).toISOString().slice(0, 10); if (wort !== index.bis) lege("index.json", JSON.stringify({ bis: wort, satz: SATZ }));
console.log(`${probe ? "Probe: " : ""}vollständig bis ${wort} (vorher ${index.bis}), ${(byte / 1e6).toFixed(1)} MB geholt`);
