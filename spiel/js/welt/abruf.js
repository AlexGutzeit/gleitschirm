// abruf.js – Dateien holen, mit Zeitgrenze und Wiederholung bei Funkaussetzern (Handy am Berg).
// Ergebnis: Inhalt in der gewünschten Form, oder null, wenn es die Datei nicht gibt (404). Alles andere (kein Netz, Serverfehler,
// Zeitgrenze) wird nach drei Versuchen zum Fehler – wer ruft, merkt sich das nicht als „leer“, sondern versucht es später wieder.
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

export async function abruf(url, form = "arrayBuffer", versuche = 3) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (r.ok) return await r[form]();
      if (r.status === 404 || r.status === 410) return null;
      throw new Error(`${r.status} bei ${url}`);
    } catch (e) {
      if (i >= versuche) throw e;
      await warte(500 * 3 ** (i - 1));
    }
  }
}
export const PAUSE_NACH_FEHLER = 6000;   // ms, bis eine fehlgeschlagene Kachel wieder angefordert wird
