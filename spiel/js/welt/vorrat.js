// vorrat.js – einmal geladenes Gelände bleibt auf dem Gerät (IndexedDB). Wunsch Alex, 30.12.2026: über schon geladenem Gelände ohne Datenverbrauch und auch ganz ohne Netz fliegen.
//
// Alles unter kacheln/ geht durch abruf.js und damit hier durch. Liegt eine Datei im Vorrat und ist sie noch aktuell, wird das Netz gar nicht erst gefragt.
// Ob sie aktuell ist, sagt kacheln/stand.json: je Gebiet und Kachelart eine Kennung, die sich ändert, sobald dort etwas neu gerechnet wurde (werkzeug/stand.py schreibt sie beim
// Einspielen). Passt die Kennung nicht mehr, fragt abruf.js mit der gemerkten Marke (ETag) nach; ist die Datei doch dieselbe, antwortet der Server mit ein paar Bytes (304).
// Ohne stand.json (schlichter Webserver) wird nach sieben Tagen nachgefragt. Es braucht also weder einen bestimmten Server noch einen Service Worker, nur einen Browser mit IndexedDB.
// Eigene Datenbank statt Cache API: Die gibt es nur mit https, und eine Seite drumherum mit eigenem Service Worker darf fremde Zwischenspeicher derselben Adresse löschen.
const ORT = "kacheln/", ALTER = 7, TAG = 864e5, STAND_WARTEN = 2500, BUENDEL = 700, UEBERSICHT = "uebersicht";
const versprich = (a) => new Promise((ja, nein) => { a.onsuccess = () => ja(a.result); a.onerror = () => nein(a.error); }), fertig = (t) => new Promise((ja, nein) => { t.oncomplete = ja; t.onerror = t.onabort = () => nein(t.error); });
const heute = () => Math.floor(Date.now() / TAG);
/** "koessen/bild/15/17512/11433.jpg" → "bild/15"; "koessen/gebiet.json" → "gebiet.json" */
const art = (k) => { const r = k.slice(k.indexOf("/") + 1), m = /^(.+)\/\d+\/\d+\.\w+$/.exec(r); return m ? m[1] : r; };
const gebietVon = (k) => k.slice(0, k.indexOf("/")), KACHEL = /\/\d+\/\d+\.\w+$/;

class Vorrat {
  constructor() { this.zettel = new Map(); this.offen = new Map(); this.stand = null; this.ohneNetz = false; this.voll = false; this.beiNetz = null; this.nr = 0; }
  /** true, sobald der Vorrat benutzt werden kann; false, wenn der Browser keinen Speicher hergibt */
  bereit() { return this._bereit ??= this.oeffne().then(() => true, (e) => { console.info("Geländevorrat nicht möglich:", e?.message || e); this.db = null; return false; }); }
  async oeffne() {
    const a = indexedDB.open("gleitschirm-gelaende", 1); a.onupgradeneeded = () => { for (const n of ["daten", "zettel", "merk"]) a.result.createObjectStore(n); };
    this.db = await versprich(a); this.db.onversionchange = () => this.db.close();
    const t = this.db.transaction(["zettel", "merk"]), z = t.objectStore("zettel"), [k, w, gemerkt] = await Promise.all([versprich(z.getAllKeys()), versprich(z.getAll()), versprich(t.objectStore("merk").get("stand"))]);
    for (let i = 0; i < k.length; i++) this.zettel.set(k[i], w[i]);
    this.stand = gemerkt ?? null;
    const frage = this.frageStand(); await (this.zettel.size ? Promise.race([frage, new Promise((r) => setTimeout(r, STAND_WARTEN))]) : frage);      // Mit Vorrat wird nicht auf ein lahmes Netz gewartet
  }
  async frageStand() {
    try {
      const a = await fetch(`${ORT}stand.json`, { cache: "no-store" }); this.melde(false); if (!a.ok) { if (a.status === 404) this.stand = null; return; }
      const s = await a.json(), alt = JSON.stringify(this.stand); this.stand = s; if (JSON.stringify(s) !== alt) { const t = this.db.transaction("merk", "readwrite"); t.objectStore("merk").put(s, "stand"); }
    } catch { this.melde(true); }
  }
  melde(weg) { this.ohneNetz = weg; this.beiNetz?.(weg); }
  schluessel(url) { return url.startsWith(ORT) ? url.slice(ORT.length) : null; }
  soll(k) { return this.stand?.[gebietVon(k)]?.[art(k)] ?? ""; }
  /** Was liegt da? null | { frisch, marke }. Ohne Netz gilt alles als frisch. „Gibt es nicht“ ohne Kennung vom Server gilt nur ohne Netz (vielleicht hat jemand das Gebiet inzwischen dazugelegt) */
  schau(k) {
    const z = this.zettel.get(k); if (!z) return null; const s = this.soll(k);
    return { frisch: this.ohneNetz || (s ? z.s === s : z.n > 0 && heute() - z.t < ALTER), marke: z.e };
  }
  hat(url) { const k = this.schluessel(url), z = k && this.zettel.get(k); return !!z && z.n > 0; }
  vergiss(k) { this.zettel.delete(k); this.offen.delete(k); this.nr++; }
  /** Inhalt: ArrayBuffer · null: Der Server hat diese Datei nicht (auch das ist gemerkt) · undefined: doch nicht da */
  async lies(k) {
    const o = this.offen.get(k); if (o) return o.b && o.b.slice(0); const z = this.zettel.get(k); if (!z) return undefined; if (!z.n) return null;
    try { const b = await versprich(this.db.transaction("daten").objectStore("daten").get(k)); if (b === undefined) this.zettel.delete(k); return b; } catch { return undefined; }
  }
  /** b: ArrayBuffer (gehört danach dem Vorrat) oder null */
  lege(k, b, marke = "") {
    if (!this.db || this.voll) return; const z = { n: b ? b.byteLength : 0, s: this.soll(k), e: marke, t: heute() };
    this.offen.set(k, { b, z }); this.zettel.set(k, z); this.nr++; this.uhr ??= setTimeout(() => this.schreibe(), BUENDEL);
  }
  /** Der Server sagt: unverändert */
  bestaetige(k) { const z = this.zettel.get(k); if (!z || !this.db) return; Object.assign(z, { s: this.soll(k), t: heute() }); this.nurZettel ??= new Set(); this.nurZettel.add(k); this.uhr ??= setTimeout(() => this.schreibe(), BUENDEL); }
  async schreibe() {
    clearTimeout(this.uhr); this.uhr = null; if (!this.db) return; const neu = [...this.offen], nur = this.nurZettel; this.nurZettel = null; if (!neu.length && !nur?.size) return;
    try {
      const t = this.db.transaction(["daten", "zettel"], "readwrite", { durability: "relaxed" }), d = t.objectStore("daten"), z = t.objectStore("zettel");
      for (const [k, o] of neu) { if (o.b) d.put(o.b, k); else d.delete(k); z.put(o.z, k); } for (const k of nur ?? []) if (this.zettel.has(k)) z.put(this.zettel.get(k), k);
      await fertig(t);
    } catch (e) { if (/Quota/i.test(e?.name || "")) this.voll = true; else console.warn("Geländevorrat", e); for (const [k, o] of neu) if (this.zettel.get(k) === o.z) this.zettel.delete(k); }      // Kein Platz: weiter wie ohne Vorrat; platz.js meldet es
    for (const [k, o] of neu) if (this.offen.get(k) === o) this.offen.delete(k);
  }
  /** je Gebiet Zahl und Bytes der Kacheln; grund: was das Menü für alle Gebiete ohnehin braucht (Übersichtskarte, Startplätze, Verzeichnisse, Talwind) */
  uebersicht() {
    const je = new Map(); let n = 0, bytes = 0, grund = 0;
    for (const [k, z] of this.zettel) { const g = gebietVon(k); if (g === UEBERSICHT || !KACHEL.test(k)) { grund += z.n; continue; } let e = je.get(g); if (!e) je.set(g, e = { n: 0, bytes: 0 }); e.n++; e.bytes += z.n; n++; bytes += z.n; }
    return { n, bytes, je, grund };
  }
  /** löscht die Kacheln der Gebiete, für die welche(gebiet) gilt. Rückgabe: Zahl der Dateien */
  async loesche(weiter = () => {}, welche = () => true) {
    if (!(await this.bereit())) return 0; await this.schreibe(); const alle = [...this.zettel.keys()].filter((k) => KACHEL.test(k) && gebietVon(k) !== UEBERSICHT && welche(gebietVon(k))); let n = 0;
    for (let i = 0; i < alle.length; i += 400) { const teil = alle.slice(i, i + 400), t = this.db.transaction(["daten", "zettel"], "readwrite"); for (const k of teil) { t.objectStore("daten").delete(k); t.objectStore("zettel").delete(k); } await fertig(t); for (const k of teil) this.zettel.delete(k); this.nr++; weiter(n += teil.length); }
    this.voll = false; return n;
  }
  /** Welche Luftbildkacheln liegen da? Ruft f(z, x, y, gebiet) für jede */
  bilder(f) { for (const [k, z] of this.zettel) { if (!z.n) continue; const m = /^[^/]+\/bild\/(\d+)\/(\d+)\/(\d+)\./.exec(k); if (m) f(+m[1], +m[2], +m[3], gebietVon(k)); } }

  /** Bis 30.12.2026 lag geladenes Gelände im Zwischenspeicher der Seite drumherum. Was davon noch da ist, zieht um und wird dort gelöscht; sonst läge alles doppelt */
  async umzug() {
    if (!("caches" in window) || !(await this.bereit())) return 0; const wurzel = new URL(ORT, document.baseURI).href; let n = 0;
    for (const name of await caches.keys()) {
      const c = await caches.open(name), alle = (await c.keys()).filter((r) => r.url.startsWith(wurzel) && !r.url.includes("?"));
      for (const r of alle) {
        const k = r.url.slice(wurzel.length); if (!this.zettel.has(k) && !this.voll) { const a = await c.match(r); if (a?.ok) { const b = await a.arrayBuffer(); this.lege(k, b, a.headers.get("etag") || ""); const z = this.zettel.get(k); if (z) { z.s = "umzug"; z.t = 0; n++; } } }      // Stand unbekannt: beim ersten Gebrauch wird einmal nachgefragt
        if (this.offen.size > 80) await this.schreibe(); await c.delete(r);
      }
    }
    await this.schreibe(); return n;
  }
}
export const vorrat = new Vorrat();
globalThis.addEventListener?.("pagehide", () => vorrat.schreibe()); globalThis.document?.addEventListener("visibilitychange", () => { if (document.hidden) vorrat.schreibe(); });      // sonst ginge beim Schließen die letzte Dreiviertelsekunde verloren
