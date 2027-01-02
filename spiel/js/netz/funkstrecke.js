// funkstrecke.js – Verbindung zum Rundendienst (server/rundendienst.mjs): Nachrichten, gemeinsame Uhr, Rückkehr nach einem Abriss.
// Lagen gehen als Bytes hin und her, alles andere als JSON. Ohne DOM; WebSocket und Speicher lassen sich zum Prüfen unterschieben.
export const VERSION = 2;                                          // muss zum Dienst passen
const SCHLUESSEL = "gleitschirm.runde", PAUSEN = [1, 2, 4, 6, 10, 15, 20, 20, 20, 20];      // s bis zum nächsten Versuch

/** Adresse des Dienstes: neben der Seite unter …/ws; am eigenen Rechner Port 8791 (oder ?server=ws://…) */
export function dienstAdresse(ort = location) {
  const daheim = ["localhost", "127.0.0.1", "[::1]"].includes(ort.hostname), p = new URLSearchParams(ort.search).get("server");
  if (daheim) return p && /^wss?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\//.test(p) ? p : "ws://127.0.0.1:8791/ws";
  const u = new URL("ws", ort.href.split(/[?#]/)[0]); u.protocol = u.protocol === "https:" ? "wss:" : "ws:"; return u.href;
}

export class Funkstrecke {
  /** hoere: { nachricht: function (n) für jede JSON-Nachricht, lagen: function (DataView), stand: function () bei jedem Wechsel des Zustands } */
  constructor({ adresse, hoere, WS = globalThis.WebSocket, lager = globalThis.sessionStorage, jetzt = () => performance.now() }) {
    Object.assign(this, { adresse, hoere, WS, lager, jetzt }); this.ws = null; this.stand = "zu"; this.runde = null; this.versuch = 0; this.uhr = 0; this.versatz = 0; this.proben = []; this.puls = 0;
  }
  /** "zu" (niemand hat gefragt), "verbindet", "offen", "drin" (in einer Runde), "weg" (abgerissen, versucht es wieder), "fehlt" (Dienst antwortet nicht) */
  setze(s) { if (this.stand === s) return; this.stand = s; this.hoere.stand?.(s); }
  get offen() { return this.ws?.readyState === 1; }

  verbinde() {
    if (this.ws && this.ws.readyState < 2) return; clearTimeout(this.wecker); if (this.stand !== "weg") this.setze("verbindet");
    let ws; try { ws = new this.WS(this.adresse); } catch { return this.abgerissen(null); } ws.binaryType = "arraybuffer"; this.ws = ws; const frist = setTimeout(() => { if (ws.readyState === 0) ws.close(); }, 8000);
    ws.onopen = () => {
      clearTimeout(frist); if (this.ws !== ws) return; const m = this.gemerkt(); this.proben = [];
      if (m) this.sende({ t: "zurueck", schluessel: m.schluessel, kraft: this.kraft }); else { this.setze("offen"); this.versuch = 0; this.sende({ t: "liste", v: VERSION }); }
      clearInterval(this.puls); this.puls = setInterval(() => this.frageUhr(), 8000);
    };
    ws.onmessage = ({ data }) => { if (this.ws !== ws) return; if (typeof data !== "string") return this.hoere.lagen?.(new DataView(data)); let n; try { n = JSON.parse(data); } catch { return; } this.nimm(n); };
    ws.onclose = (e) => { clearTimeout(frist); if (this.ws === ws) this.abgerissen(e); };
    ws.onerror = () => {};
  }
  abgerissen(e) {
    this.ws = null; clearInterval(this.puls); if (e?.code === 4001) { this.runde = null; this.setze("zu"); this.hoere.nachricht({ t: "ersetzt" }); return; }      // dieselbe Runde ist in einem anderen Fenster offen
    if (this.gemerkt()) { this.setze("weg"); if (this.versuch < PAUSEN.length) { this.wecker = setTimeout(() => this.verbinde(), PAUSEN[this.versuch++] * 1000); return; } this.vergiss(); this.hoere.nachricht({ t: "vorbei" }); }
    this.runde = null; this.setze(this.gewollt ? "fehlt" : "zu");
  }
  /** Menü auf: verbinden und die Liste mitlesen */
  oeffne() { this.gewollt = true; if (this.offen) { if (!this.runde) this.sende({ t: "liste", v: VERSION }); } else this.verbinde(); }
  /** Menü zu und in keiner Runde: Leitung schließen */
  schliesse() { this.gewollt = false; if (this.runde || this.gemerkt()) return; const w = this.ws; this.ws = null; clearInterval(this.puls); clearTimeout(this.wecker); w?.close(); this.setze("zu"); }

  nimm(n) {
    if (n.t === "uhr") return this.stelleUhr(n);
    if (n.t === "drin") { this.runde = n.runde; this.du = n.du; this.versuch = 0; this.lager?.setItem(SCHLUESSEL, JSON.stringify({ schluessel: n.schluessel, gebiet: n.runde.gebiet, id: n.runde.id })); this.versatz = n.uhr - this.jetzt(); this.proben = []; this.setze("drin"); this.frageUhr(); setTimeout(() => this.frageUhr(), 700); setTimeout(() => this.frageUhr(), 1500); }
    if (n.t === "vorbei") { this.vergiss(); this.runde = null; this.setze("offen"); this.sende({ t: "liste", v: VERSION }); }
    this.hoere.nachricht(n);
  }
  sende(o) { if (!this.offen) return false; this.ws.send(typeof o === "object" && !(o instanceof ArrayBuffer) && !ArrayBuffer.isView(o) ? JSON.stringify(o) : o); return true; }
  gemerkt() { try { return JSON.parse(this.lager?.getItem(SCHLUESSEL) || "null"); } catch { return null; } }
  vergiss() { this.lager?.removeItem(SCHLUESSEL); }
  verlasse() { this.vergiss(); this.runde = null; if (this.offen) { this.sende({ t: "verlasse" }); this.setze("offen"); } else { clearTimeout(this.wecker); this.setze("zu"); } }

  // ---- gemeinsame Uhr: ms seit Beginn der Runde. Aus mehreren Proben gilt die mit dem kürzesten Hin und Her
  frageUhr() { this.sende({ t: "uhr", c: Math.round(this.jetzt()) }); }
  stelleUhr(n) { const j = this.jetzt(), hin = j - n.c; if (!this.runde || hin < 0 || hin > 5000) return; this.proben.push({ hin, v: n.s + hin / 2 - j }); if (this.proben.length > 8) this.proben.shift(); this.versatz = this.proben.reduce((a, b) => (b.hin < a.hin ? b : a)).v; this.laufzeit = this.proben.reduce((a, b) => Math.min(a, b.hin), 1e9); }
  rundenMs() { return this.jetzt() + this.versatz; }
}
