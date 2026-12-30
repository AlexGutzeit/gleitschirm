// flugspeicher.js – das Flugbuch auf diesem Gerät (IndexedDB): Flüge als gepackte IGC-Dateien. Nichts davon verlässt den Browser.
import { liesIGC, werteAus } from "./kern/flugdatei.js";

const packe = async (text) => ("CompressionStream" in window ? new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer() : text);
const entpacke = async (d) => (typeof d === "string" ? d : new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
const versprich = (anfrage) => new Promise((ja, nein) => { anfrage.onsuccess = () => ja(anfrage.result); anfrage.onerror = () => nein(anfrage.error); });

/** Eckwerte für die Liste, ohne die Datei wieder zu öffnen */
export function eckwerte(f) { const w = f.wert || werteAus(f).wert, W = w.wertung; return { pilot: f.kopf.pilot, schirm: f.kopf.schirm, ort: f.kopf.ort, sim: !!f.kopf.sim, beginn: f.kopf.tag + f.t[f.von ?? 0] * 1000, versatz: f.kopf.versatz, dauer: w.dauer, hMax: w.hMax, km: Math.max(W.frei.km, W.dreieck.km), fai: W.fai.km }; }

export class Flugspeicher {
  async db() { return this._db ??= new Promise((ja, nein) => { const a = indexedDB.open("gleitschirm-flugbuch", 1); a.onupgradeneeded = () => { a.result.createObjectStore("kopf", { keyPath: "id" }); a.result.createObjectStore("datei"); }; a.onsuccess = () => ja(a.result); a.onerror = () => nein(a.error); }); }
  /** Flug ablegen; igc: Dateiinhalt. Rückgabe: Kennung (derselbe Flug nur einmal) */
  async lege(f, igc) {
    const k = eckwerte(f), id = `${Math.round(k.beginn / 1000)}-${Math.round(k.dauer)}-${Math.round(f.lat[0] * 1e4)}-${Math.round(f.lon[0] * 1e4)}`, daten = await packe(igc), t = (await this.db()).transaction(["kopf", "datei"], "readwrite");
    t.objectStore("kopf").put({ id, ...k, gespeichert: Date.now() }); t.objectStore("datei").put(daten, id); await new Promise((ja, nein) => { t.oncomplete = ja; t.onerror = t.onabort = () => nein(t.error); }); this.halte(); return id;
  }
  /** Wird der Platz am Gerät knapp, räumen Browser ganze Seiten samt Flugbuch weg. Wer einen Flug gespeichert hat, bittet deshalb um festen Speicher (Chrome entscheidet still; andere würden fragen, dort lassen wir es) */
  halte() { if (navigator.userAgentData && !this.gehalten) { this.gehalten = true; navigator.storage?.persist?.().catch(() => {}); } }
  // Laufender Flug: roh unter „laufend-…“ bei den Dateien (die Liste kennt nur „kopf“ und zeigt ihn deshalb nicht). Eine Sperre (Web Locks) sagt anderen Fenstern, dass er noch fliegt
  async schreibe(tu) { const t = (await this.db()).transaction("datei", "readwrite"); tu(t.objectStore("datei")); await new Promise((ja, nein) => { t.oncomplete = ja; t.onerror = t.onabort = () => nein(t.error); }); }
  async merkeLaufend(f) {
    if (!this.laufend) { this.laufend = `laufend-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`; navigator.locks?.request(this.laufend, () => new Promise(() => {})).catch(() => {}); }
    await this.schreibe((s) => s.put(f, this.laufend));
  }
  async vergissLaufend() { if (this.laufend) await this.schreibe((s) => s.delete(this.laufend)); }
  /** Flüge, deren Fenster mitten im Flug verschwand, ins Flugbuch übernehmen; zuIGC(f) → Dateiinhalt. Rückgabe: Anzahl */
  async holeLiegengebliebene(zuIGC) {
    const s = () => this.db().then((d) => d.transaction("datei").objectStore("datei")), alle = (await versprich((await s()).getAllKeys(IDBKeyRange.bound("laufend-", "laufend-~")))); if (!alle.length) return 0;
    const fliegt = new Set(((await navigator.locks?.query())?.held ?? []).map((l) => l.name)); let n = 0;
    for (const k of alle) { if (fliegt.has(k) || k === this.laufend) continue; const f = await versprich((await s()).get(k)); if (f?.n >= 60) { await this.lege(f, zuIGC(f)); n++; } await this.schreibe((q) => q.delete(k)); }
    return n;
  }
  /** alle Flüge, zuletzt gespeicherte zuerst */
  async liste() { return (await versprich((await this.db()).transaction("kopf").objectStore("kopf").getAll())).sort((a, b) => b.gespeichert - a.gespeichert); }
  /** Zahl der Flüge und Platz, den ihre Dateien brauchen; einzeln gelesen, damit ein volles Flugbuch nicht auf einmal im Arbeitsspeicher liegt */
  async groesse() {
    const s = (await this.db()).transaction("datei").objectStore("datei"); let n = 0, bytes = 0;
    await new Promise((ja, nein) => { const a = s.openCursor(); a.onerror = () => nein(a.error); a.onsuccess = () => { const c = a.result; if (!c) return ja(); const v = c.value; if (!String(c.key).startsWith("laufend-")) { n++; bytes += v?.byteLength ?? v?.length ?? 0; } c.continue(); }; }); return { n, bytes };
  }
  async text(id) { const d = await versprich((await this.db()).transaction("datei").objectStore("datei").get(id)); if (d === undefined) throw new Error("Diesen Flug gibt es nicht mehr."); return entpacke(d); }
  async hole(id) { return werteAus(liesIGC(await this.text(id))); }
  async loesche(id) { const t = (await this.db()).transaction(["kopf", "datei"], "readwrite"); t.objectStore("kopf").delete(id); t.objectStore("datei").delete(id); await new Promise((ja, nein) => { t.oncomplete = ja; t.onerror = () => nein(t.error); }); }
}

const nn = (n) => String(n).padStart(2, "0");
/** z. B. 2026-07-15-1330-Seceda-Sued.igc */
export function dateiname(f) {
  const d = new Date(f.kopf.tag + (f.t[0] + f.kopf.versatz * 3600) * 1000), ort = (f.kopf.ort || "Flug").replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32);
  return `${d.getUTCFullYear()}-${nn(d.getUTCMonth() + 1)}-${nn(d.getUTCDate())}-${nn(d.getUTCHours())}${nn(d.getUTCMinutes())}-${ort}.igc`;
}
export function ladeHerunter(name, text) {
  const u = URL.createObjectURL(new Blob([text], { type: "application/vnd.fai.igc" })), a = document.createElement("a"); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 20000);
}
