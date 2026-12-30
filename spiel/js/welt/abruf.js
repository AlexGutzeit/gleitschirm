// abruf.js – Dateien holen, mit Vorrat auf dem Gerät (vorrat.js), Zeitgrenze und Wiederholung bei Funkaussetzern (Handy am Berg).
// Ergebnis: Inhalt in der gewünschten Form, oder null, wenn es die Datei nicht gibt (404). Alles andere (kein Netz, Serverfehler,
// Zeitgrenze) wird nach drei Versuchen zum Fehler – wer ruft, merkt sich das nicht als „leer“, sondern versucht es später wieder.
// Die Zeitgrenze zählt nur Stille: Solange Daten ankommen, darf es dauern. Eine Grenze für die ganze Datei brach bei 1,5 Mbit/s die Talwindkarten
// ab, und man flog ohne Talwind (gemessen 29.12.2026, test/leitung.mjs).
import { vorrat } from "./vorrat.js";
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

let weiche = null;
/** Umlenkung für Kacheln, die in einem anderen Gebietsordner liegen (kern/verbund.js) */
export function setzeWeiche(f) { weiche = f; }
/** Adresse, unter der eine Kachel wirklich liegt */
export const adresse = (url) => (weiche ? weiche(url) : url);

// Gibt es gerade Netz? Der Browser weiß sicher nur, wann es keins gibt; sonst entscheidet der letzte Versuch
const hoerer = new Set();
export const netz = { weg: navigator.onLine === false, bei(f) { hoerer.add(f); }, setze(weg) { if (weg === netz.weg) return; netz.weg = weg; vorrat.ohneNetz = weg; for (const f of hoerer) f(weg); } };
vorrat.beiNetz = netz.setze; globalThis.addEventListener?.("offline", () => netz.setze(true)); globalThis.addEventListener?.("online", () => vorrat.frageStand());
setInterval(() => { if (netz.weg && navigator.onLine !== false) vorrat.frageStand(); }, 8000).unref?.();      // Funkloch oder Server weg: regelmäßig nachsehen, denn ohne Netz fragt sonst niemand mehr

const STILLE = 25000, STILLE_VORRAT = 6000;      // ms ohne ein einziges Byte, dann gilt die Leitung als tot; kürzer, wenn eine ältere Fassung bereitliegt
const TYP = { jpg: "image/jpeg", png: "image/png", json: "application/json" };
const forme = (b, url, form) => (b === null ? null : form === "arrayBuffer" ? b : form === "blob" ? new Blob([b], { type: TYP[url.split(".").pop()] || "" }) : JSON.parse(new TextDecoder().decode(b)));

/** Rückgabe: { b: ArrayBuffer | null, marke } oder { gleich: true }, wenn sich seit der Marke nichts geändert hat */
async function hole(url, marke, stille, eigen) {
  const abbruch = new AbortController(); let uhr; const weiter = () => { clearTimeout(uhr); uhr = setTimeout(() => abbruch.abort(new Error(`keine Daten mehr von ${url}`)), stille); };
  weiter();
  try {
    const r = await fetch(url, { signal: abbruch.signal, ...(eigen && { cache: "no-store" }), ...(marke && { headers: { "If-None-Match": marke } }) });      // „no-store“: sonst hebt der Browser dieselben Bilder noch einmal auf
    if (marke && r.status === 304) return { gleich: true };
    if (r.status === 404 || r.status === 410) return { b: null, marke: "" };
    if (!r.ok) throw Object.assign(new Error(`${r.status} bei ${url}`), { vomServer: true });
    const m = r.headers.get("etag") || ""; if (!r.body?.getReader) return { b: await r.arrayBuffer(), marke: m };
    const teile = [], leser = r.body.getReader(); let n = 0;
    for (;;) { const { done, value } = await leser.read(); if (done) break; teile.push(value); n += value.length; weiter(); }
    if (teile.length === 1 && teile[0].byteLength === teile[0].buffer.byteLength) return { b: teile[0].buffer, marke: m };
    const b = new Uint8Array(n); let o = 0; for (const t of teile) { b.set(t, o); o += t.length; } return { b: b.buffer, marke: m };
  } finally { clearTimeout(uhr); }
}

export async function abruf(url, form = "arrayBuffer", versuche = 3) {
  url = adresse(url); const eigen = await vorrat.bereit(), k = eigen ? vorrat.schluessel(url) : null, da = k && vorrat.schau(k);
  if (da?.frisch) { const b = await vorrat.lies(k); if (b !== undefined) try { return forme(b, url, form); } catch { vorrat.vergiss(k); } }      // beschädigt: neu holen
  for (let i = 1; ; i++) {
    try {
      if (navigator.onLine === false) throw new Error(`ohne Netz: ${url}`);
      const a = await hole(url, da?.marke, da ? STILLE_VORRAT : STILLE, k); netz.setze(false);
      if (a.gleich) { const b = await vorrat.lies(k); if (b !== undefined) { vorrat.bestaetige(k); return forme(b, url, form); } da.marke = ""; continue; }
      const r = forme(a.b, url, form); if (k) vorrat.lege(k, a.b && form === "arrayBuffer" ? a.b.slice(0) : a.b, a.marke); return r;      // erst lesen, dann ablegen: Unbrauchbares bleibt draußen
    } catch (e) {
      if (navigator.onLine === false || i >= versuche && !e.vomServer && !(e instanceof SyntaxError)) netz.setze(true);
      if (da) { const b = await vorrat.lies(k); if (b !== undefined) try { return forme(b, url, form); } catch { vorrat.vergiss(k); } }      // lieber die ältere Fassung als gar keine
      if (i >= (netz.weg ? 1 : versuche)) throw e;
      await warte(500 * 3 ** (i - 1));
    }
  }
}
export const PAUSE_NACH_FEHLER = 6000;   // ms, bis eine fehlgeschlagene Kachel wieder angefordert wird
