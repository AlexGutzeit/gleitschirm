// abruf.js – Dateien holen, mit Zeitgrenze und Wiederholung bei Funkaussetzern (Handy am Berg).
// Ergebnis: Inhalt in der gewünschten Form, oder null, wenn es die Datei nicht gibt (404). Alles andere (kein Netz, Serverfehler,
// Zeitgrenze) wird nach drei Versuchen zum Fehler – wer ruft, merkt sich das nicht als „leer“, sondern versucht es später wieder.
// Die Zeitgrenze zählt nur Stille: Solange Daten ankommen, darf es dauern. Eine Grenze für die ganze Datei brach bei 1,5 Mbit/s die Talwindkarten
// ab, und man flog ohne Talwind (gemessen 29.12.2026, test/leitung.mjs).
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

let weiche = null;
/** Umlenkung für Kacheln, die in einem anderen Gebietsordner liegen (kern/verbund.js) */
export function setzeWeiche(f) { weiche = f; }

const STILLE = 25000;                    // ms ohne ein einziges Byte, dann gilt die Leitung als tot

async function hole(url, form) {
  const abbruch = new AbortController(); let uhr; const weiter = () => { clearTimeout(uhr); uhr = setTimeout(() => abbruch.abort(new Error(`keine Daten mehr von ${url}`)), STILLE); };
  weiter();
  try {
    const r = await fetch(url, { signal: abbruch.signal });
    if (r.status === 404 || r.status === 410) return null;
    if (!r.ok) throw new Error(`${r.status} bei ${url}`);
    if (!r.body?.getReader) return await r[form]();
    const teile = [], leser = r.body.getReader();
    for (;;) { const { done, value } = await leser.read(); if (done) break; teile.push(value); weiter(); }
    const b = new Blob(teile, { type: r.headers.get("content-type") || "" });
    return form === "blob" ? b : form === "json" ? JSON.parse(await b.text()) : await b[form]();
  } finally { clearTimeout(uhr); }
}

export async function abruf(url, form = "arrayBuffer", versuche = 3) {
  if (weiche) url = weiche(url);
  for (let i = 1; ; i++) {
    try { return await hole(url, form); } catch (e) {
      if (i >= versuche) throw e;
      await warte(500 * 3 ** (i - 1));
    }
  }
}
export const PAUSE_NACH_FEHLER = 6000;   // ms, bis eine fehlgeschlagene Kachel wieder angefordert wird
