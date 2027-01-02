// wetterabruf.js – holt die Messwerte für „echtes Wetter eines Tages“ und merkt sie sich auf dem Gerät (IndexedDB): Ein Tag, den man schon geflogen ist, geht auch ohne Netz.
// Gefragt wird direkt bei GeoSphere Austria, NOAA und (Vorhersage für heute und morgen) Open-Meteo, und nur, wenn jemand diesen Modus wählt; ein eigener Server ist dafür nicht nötig (läuft auch in der Fassung von GitHub).
// Beide Dienste sind frei, bitten aber um Maß (GeoSphere: höchstens 5 Abrufe je Sekunde und 240 je Stunde): Zwischen zwei Abrufen liegen darum mindestens 250 ms.
const ABSTAND = 250, STILLE = 40000, HOECHST = 120e6, warte = (ms) => new Promise((r) => setTimeout(r, ms));
const versprich = (a) => new Promise((ja, nein) => { a.onsuccess = () => ja(a.result); a.onerror = () => nein(a.error); });

let offen = null; const db = () => offen ??= (() => { const a = indexedDB.open("gleitschirm-wetter", 1); a.onupgradeneeded = () => { a.result.createObjectStore("datei"); a.result.createObjectStore("zettel"); }; return versprich(a).then((d) => { d.onversionchange = () => { d.close(); offen = null; }; return d; }, (e) => { offen = null; throw e; }); })();
// frisch: nur, wenn es höchstens so alt ist (ms)
async function lies(k, frisch = Infinity) { try { const t = (await db()).transaction(["datei", "zettel"], "readwrite"), Z = t.objectStore("zettel"), z = await versprich(Z.get(k)); if (frisch < Infinity && !(Date.now() - (z?.von ?? 0) < frisch)) return null; const b = await versprich(t.objectStore("datei").get(k)); if (b) Z.put({ ...z, n: b.byteLength, zeit: Date.now() }, k); return b ?? null; } catch { return null; } }
async function lege(k, b) {
  try {
    const t = (await db()).transaction(["datei", "zettel"], "readwrite"), D = t.objectStore("datei"), Z = t.objectStore("zettel"); D.put(b, k); Z.put({ n: b.byteLength, zeit: Date.now(), von: Date.now() }, k);
    // räumt sich selbst auf: die am längsten nicht benutzten zuerst
    const [namen, werte] = await Promise.all([versprich(Z.getAllKeys()), versprich(Z.getAll())]); let n = werte.reduce((s, w) => s + w.n, 0); if (n > HOECHST) for (const [w, q] of werte.map((w, i) => [w, namen[i]]).sort((a, c) => a[0].zeit - c[0].zeit)) { if (n < 0.75 * HOECHST) break; if (q === k) continue; D.delete(q); Z.delete(q); n -= w.n; }
  } catch (e) { console.info("Wetter nicht gemerkt:", e?.message || e); }      // privates Fenster, Speicher voll: dann eben jedes Mal neu holen
}

let schlange = Promise.resolve(), pauseBis = new Map(); const reihe = () => { const r = schlange; schlange = r.then(() => warte(ABSTAND)); return r; };
// Stundengrenze erreicht: eine Minute lang gar nicht mehr fragen
const genug = () => Object.assign(new Error("Der Wetterdienst bittet um eine Pause"), { pause: true });
// Datensätze, die eben die ganze Frist geschwiegen haben oder gestört sind: eine Minute lang gleich absagen, sonst wartet man bei jeder weiteren Kachel von vorn
const stumm = new Map(), gestoert = (was) => Object.assign(new Error(`${was} vom Wetterdienst`), { dienst: true });
/** Rückgabe: ArrayBuffer, null = gibt es dort nicht; Fehler = Netz oder Dienst gerade nicht erreichbar. Wer die ganze Frist schweigt, wird nicht gleich noch einmal gefragt: Im Menü wartet jemand */
async function netz(url, eigen, frist = STILLE) {
  const satz = url.split("?")[0], dienst = satz.split("/")[2]; if (Date.now() < (stumm.get(satz) ?? 0)) throw gestoert("keine Antwort");
  for (let i = 1; ; i++) {
    if (!eigen) { await reihe(); if (Date.now() < (pauseBis.get(dienst) ?? 0)) throw genug(); } const ab = new AbortController(), uhr = setTimeout(() => { stumm.set(satz, Date.now() + 60000); ab.abort(gestoert("keine Antwort")); }, frist); let r = null;
    try { r = await fetch(url, { signal: ab.signal, ...(!eigen && { credentials: "omit", referrerPolicy: "no-referrer" }) }); if (r.ok) return await r.arrayBuffer(); } catch (e) { if (i >= 2 || navigator.onLine === false || ab.signal.aborted) throw e; } finally { clearTimeout(uhr); }
    if (r && (r.status === 404 || r.status === 400 || r.status === 422)) return null; if (r?.status === 429 && i >= 3) { pauseBis.set(dienst, Date.now() + 60000); throw genug(); } if (r && i >= 3) { stumm.set(satz, Date.now() + 60000); throw gestoert(r.status); }
    await warte((r?.status === 429 ? 1800 : 1200) * i);
  }
}
const laeuft = new Map(), einmal = (k, tu) => { let l = laeuft.get(k); if (!l) { l = tu().finally(() => laeuft.delete(k)); laeuft.set(k, l); } return l; };
/** Messwerte von außen: erst vom Gerät, sonst aus dem Netz (frist: so lange darf der Dienst schweigen, ms). Was sich noch ändert (heute, Vorhersage), bringt einen Namen und frisch mit: Älteres wird neu geholt, und nur ohne Netz gilt es weiter */
export const holeWetter = (url, { name = url, frisch = Infinity, frist = STILLE } = {}) => einmal(name, async () => {
  const da = await lies(name, frisch); if (da) return da; let b; try { b = await netz(url, false, frist); } catch (e) { const alt = frisch < Infinity && await lies(name); if (alt) return alt; throw e; } if (b) await lege(name, b.slice(0)); return b; });
/** Dateien des Spiels (sonden/…): frisch aus dem Netz, ohne Netz vom Gerät */
export const holeSonden = (pfad) => einmal(pfad, async () => { try { const b = await netz(new URL(`../${pfad}`, import.meta.url).href, true); if (b) await lege(pfad, b.slice(0)); return b; } catch (e) { const da = await lies(pfad); if (da) return da; throw e; } });
/** { n, bytes } für die Speicheranzeige */
export async function wetterspeicher() { try { const w = await versprich((await db()).transaction("zettel").objectStore("zettel").getAll()); return { n: w.length, bytes: w.reduce((s, q) => s + q.n, 0) }; } catch { return { n: 0, bytes: 0 }; } }
