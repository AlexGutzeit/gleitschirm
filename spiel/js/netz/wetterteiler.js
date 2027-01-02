// wetterteiler.js – echtes Wetter in einer Runde: alle fliegen mit denselben Dateien. Jedes Gerät holt sie selbst beim Wetterdienst und meldet die Prüfsumme; die erste Meldung gilt.
// Bekommt es keine (Dienst antwortet nicht, Stundengrenze) oder eine andere (die Vorhersage ändert sich alle drei Stunden), schickt sie ein Mitflieger über den Rundendienst
// (server/rundendienst.mjs). Ohne einen Dienst, der das kann, gilt wie allein die eigene Datei. Ohne DOM.
const EILIG = 4000, ANTWORT = 6000, LIEFERUNG = 45000, STUECK = 16384, HOECHST = 3e6;      // ms bis zur Frage an die anderen, wenn der Wetterdienst trödelt; ms auf eine Antwort, auf das nächste Stück einer Datei; Byte

/** Prüfsumme (64 Bit, als Text); dieselbe Rechnung im Rundendienst */
export function summe(b) { let x = 0xdeadbeef, y = 0x41c6ce57; for (let i = 0; i < b.length; i++) { x = Math.imul(x ^ b[i], 2654435761); y = Math.imul(y ^ b[i], 1597334677); } x = Math.imul(x ^ (x >>> 16), 2246822507) ^ Math.imul(y ^ (y >>> 13), 3266489909); y = Math.imul(y ^ (y >>> 16), 2246822507) ^ Math.imul(x ^ (x >>> 13), 3266489909); return `${(y >>> 0).toString(16).padStart(8, "0")}${(x >>> 0).toString(16).padStart(8, "0")}`; }
const schluessel = (name) => encodeURI(name).slice(0, 500);      // nur druckbare Zeichen

export class Wetterteiler {
  /** sende(o): Nachricht oder Bytes an den Dienst, false = Leitung weg; hole(url, angaben): wie holeWetter (ArrayBuffer, null = gibt es nicht, Fehler = nicht erreichbar); leitet(): führt dieses Gerät die Runde? */
  constructor({ sende, hole, leitet = () => false }) { this.sende = sende; this.hole = hole; this.leitet = leitet; this.leeren(); }
  /** neue Runde oder Runde verlassen */
  leeren() { for (const w of this.warter?.values() ?? []) w.forEach((f) => f(undefined)); this.warter = new Map(); this.haben = new Map(); this.kommt = new Map(); this.kann = false; this.anders = new Set(); this.geliefert = 0; this.letztes = 0; this.fehlt = new Set(); }      // letztes: wann zuletzt ein Stück ankam. Solange etwas kommt, wird auf die übrigen Dateien gewartet
  // wartet auf die nächste Nachricht zu einer Datei: art "h" (gültige Prüfsumme) oder "d" (die Datei); undefined = keine Antwort
  warte(art, k, frist) { return new Promise((ja) => { const key = `${art}|${k}`, L = this.warter.get(key) ?? []; this.warter.set(key, L); let uhr = setTimeout(() => pruefe(), frist); const ab = Date.now(), pruefe = () => { const rest = (art === "d" ? Math.max(ab, this.letztes) : ab) + frist - Date.now(); if (rest > 0) uhr = setTimeout(pruefe, rest); else fertig(undefined); }, fertig = (w) => { clearTimeout(uhr); const i = L.indexOf(fertig); if (i >= 0) L.splice(i, 1); ja(w); }; L.push(fertig); }); }
  sage(art, k, w) { for (const f of [...(this.warter.get(`${art}|${k}`) ?? [])]) f(w); }

  /** wie holeWetter, aber mit der Fassung, die in dieser Runde gilt. neben: Ohne diese Datei geht es auch (Ballone, Schneelage, Regenkarte). Bekommt sie nicht einmal das Gerät, das die Runde führt,
   *  fliegen alle ohne sie; fehlt sie nur einem Mitflieger, steht sie in fehlt, und er startet erst, wenn er sie hat */
  async holeDatei(url, angaben = {}, hole = this.hole, neben = false) {
    if (!this.kann) return hole(url, angaben); const k = schluessel(angaben.name ?? url); try { const b = await this.einig(url, angaben, hole, k, neben); this.fehlt.delete(k); return b; } catch (e) { this.fehlt.add(k); throw e; }
  }
  /** Prüfsumme melden, zurück kommt die gültige */
  async melde(k, h, n) { const w = this.warte("h", k, ANTWORT); return this.sende({ t: "wetter", k, h, n }) === false ? undefined : w; }
  async einig(url, angaben, hole, k, neben) {
    let fremd = null, fertig = false;
    const eigen = hole(url, angaben).then((b) => ({ b }), (fehler) => ({ fehler })).finally(() => { fertig = true; });
    // Trödelt der Wetterdienst, gleichzeitig die anderen fragen
    const eilig = new Promise((ja) => setTimeout(() => { if (fertig) return; fremd = this.bitte(k); fremd.then((d) => { if (d !== undefined) ja({ b: d, fremd: true }); }); }, EILIG));
    const r = await Promise.race([eigen, eilig]); if (r.fremd) return r.b;
    if (!r.fehler) {
      if (r.b?.byteLength > HOECHST) return r.b; const h = r.b ? summe(new Uint8Array(r.b)) : "0"; if (r.b) this.haben.set(k, { h, b: r.b.slice(0) }); const gilt = await this.melde(k, h, r.b?.byteLength ?? 0); if (gilt === undefined || gilt === null || gilt === h) return r.b; this.haben.delete(k);
    }
    const d = await (fremd ?? this.bitte(k)); if (d !== undefined) return d; if (r.fehler) { if (neben && this.leitet() && await this.melde(k, "0", 0) === "0") return null; throw r.fehler; }
    this.anders.add(k); console.warn("Wetter: andere Fassung als in der Runde, und niemand konnte sie schicken:", k); return r.b;
  }
  /** Datei von den anderen: ArrayBuffer, null = gibt es dort nicht, undefined = bekommt man nicht */
  async bitte(k) { const w = this.warte("d", k, LIEFERUNG); if (this.sende({ t: "wetterBitte", k }) === false) this.sage("d", k, undefined); const d = await w; if (d) this.geliefert++; return d ? d.slice(0) : d; }

  // ---------------------------------------------------------------- Nachrichten des Dienstes
  nimm(n) {
    if (n.t === "wetter") { if (n.h === "0") this.sage("d", n.k, null); else if (n.h === null) this.sage("d", n.k, undefined); if (!n.bitte) this.sage("h", n.k, n.h); return true; }
    if (n.t === "wetterKommt") { if (n.n > 0 && n.n <= HOECHST) this.kommt.set(n.nr, { k: n.k, h: n.h, b: new Uint8Array(n.n), da: 0 }); return true; }
    if (n.t === "wetterGib") { this.gib(n.k, n.nr); return true; } return false;
  }
  /** ein Stück einer Datei (DataView, erstes Byte 2) */
  stueck(d) {
    const nr = d.getUint16(2, true), K = this.kommt.get(nr), o = d.getUint32(8, true), n = d.byteLength - 12; if (!K || d.getUint32(4, true) !== K.b.length || o !== K.da || o + n > K.b.length) return; this.letztes = Date.now();
    K.b.set(new Uint8Array(d.buffer, d.byteOffset + 12, n), o); K.da += n; if (K.da < K.b.length) return; this.kommt.delete(nr); if (summe(K.b) !== K.h) return this.sage("d", K.k, undefined); this.haben.set(K.k, { h: K.h, b: K.b.buffer }); this.sage("d", K.k, K.b.buffer);
  }
  /** der Dienst bittet um eine Datei für andere: in Stücken, gut 600 kB je Sekunde */
  async gib(k, nr) {
    const H = this.haben.get(k); if (!H) return; const b = new Uint8Array(H.b); for (let o = 0, i = 1; o < b.length; o += STUECK, i++) { const t = b.subarray(o, o + STUECK), s = new Uint8Array(12 + t.length), v = new DataView(s.buffer); v.setUint8(0, 2); v.setUint16(2, nr, true); v.setUint32(4, b.length, true); v.setUint32(8, o, true); s.set(t, 12); if (this.sende(s) === false) return; if (i % 4 === 0) await new Promise((r) => setTimeout(r, 100)); }
  }
}
