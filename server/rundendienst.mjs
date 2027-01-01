// rundendienst.mjs – gemeinsam fliegen: vermittelt zwischen den Browsern einer Runde. Rechnet selbst nichts: Jeder Browser fliegt seinen Schirm (und seinen Teil
// der übrigen Piloten) selbst und meldet nur die Lage; der Dienst reicht sie an die anderen weiter, Nahes oft, Fernes selten.
// Nur im Speicher, keine Dateien, keine Protokolle über Personen. Protokoll: PROTOKOLL.md. Ideen (Runden mit Namen, Anfragen, Lebenszeichen,
// Rückkehr mit Schlüssel) aus der Drachenwacht.
import http from "node:http";
import { randomBytes } from "node:crypto";
import { WebSocketServer } from "ws";

export const VERSION = 1;                                          // Stand des Protokolls; muss zu spiel/js/netz/funkstrecke.js passen
const U = (n, d) => Number(process.env[n] ?? d);
const PORT = U("PORT", 8791), HOST = process.env.HOST || "127.0.0.1", PFAD = "/ws";
const MAX_RUNDEN = U("GS_RUNDEN", 8), MAX_PILOTEN = U("GS_PILOTEN", 16), MAX_FLIEGER = U("GS_FLIEGER", 32);
const MAX_VERBINDUNGEN = U("GS_VERBINDUNGEN", 200), MAX_PRO_ADRESSE = U("GS_PRO_ADRESSE", 20), RUNDEN_PRO_ADRESSE = U("GS_RUNDEN_PRO_ADRESSE", 3);
const PROXY = process.env.GS_PROXY === "1", HERKUNFT = (process.env.GS_HERKUNFT || "").split(",").map((s) => s.trim()).filter(Boolean);
const MAX_BAERTE = U("GS_BAERTE", 40000);      // gut 10 je km² und mit der Sonne mehr: reicht für lange Strecken
const GNADE = U("GS_GNADE", 120) * 1000, LEER = U("GS_LEER", 300) * 1000, HERZ = U("GS_HERZ", 15000), TAKT = 100;      // ms
export const EINTRAG = 40;                                                // Byte je Lagemeldung

const runden = new Map(), leitungen = new Map(), schluessel = new Map();        // id → Runde, ws → Leitung, Schlüssel → { runde, nr }
const zeichen = (o) => JSON.stringify(o), sende = (ws, o) => { if (ws?.readyState === 1) ws.send(typeof o === "string" ? o : zeichen(o)); };
const neueId = (n) => randomBytes(n).toString("hex");

// ---------------------------------------------------------------- Prüfen, was hereinkommt
const zahl = (x, a, b, d = null) => (typeof x === "number" && Number.isFinite(x) ? Math.min(b, Math.max(a, x)) : d);
// eslint-disable-next-line no-control-regex
const sauber = (t, max) => (typeof t === "string" ? t.normalize("NFC").replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff<>&"'`\\]/g, "").replace(/\s+/g, " ").trim().slice(0, max) : "");
const kennung = (t) => (typeof t === "string" && /^[a-z0-9_-]{1,32}$/i.test(t) ? t : null);
const farbe = (x) => (Number.isInteger(x) && x >= 0 && x <= 0xffffff ? x : 0xffffff);
function pruefeWetter(w) {
  const o = w && typeof w === "object" ? w : {}; const windaus = o.windaus === "auto" ? "auto" : zahl(+o.windaus, 0, 360);
  const r = { monat: zahl(o.monat, 0, 11), zeit: zahl(o.zeit, 6, 20), wind: zahl(o.wind, 0, 60), thermik: zahl(o.thermik, 0.3, 1.6), labil: zahl(o.labil, 0, 2, 0), windaus, windgrad: zahl(o.windgrad, 0, 360, 315), hoehe: zahl(o.hoehe, 0, 4000, 1500), datum: typeof o.datum === "string" && /^20\d\d-[01]\d-[0-3]\d$/.test(o.datum) ? o.datum : "" };      // datum: echtes Wetter dieses Tages, "" = eingestelltes
  return Object.values(r).some((x) => x === null) ? null : r;
}
const zeigeFlieger = (p, f) => ({ k: f.k, schirm: f.schirm, bot: f.bot, farben: f.farben, helm: f.helm, jacke: f.jacke, name: f.name, nr: p.nr * 32 + f.k, spur: f.k ? undefined : p.spur });
const pruefeFlieger = (f) => (f && typeof f === "object" && Number.isInteger(f.k) && f.k >= 0 && f.k < 32 && kennung(f.schirm)
  ? { k: f.k, schirm: f.schirm, bot: !!f.bot, farben: { a: farbe(f.farben?.a), b: farbe(f.farben?.b), c: farbe(f.farben?.c), muster: zahl(f.farben?.muster, 0, 7, 0) | 0 }, helm: zahl(f.helm, 0, 1, 0.5), jacke: zahl(f.jacke, 0, 99, 0) | 0 } : null);

// ---------------------------------------------------------------- Runden
const uhr = (R) => Date.now() - R.ab;                                       // ms seit Beginn der Runde
const da = (R) => [...R.piloten.values()].filter((p) => p.ws);
const anAlle = (R, o, ausser = null) => { const t = zeichen(o); for (const p of R.piloten.values()) if (p.ws && p !== ausser) sende(p.ws, t); };
const pilotenListe = (R) => ({ t: "piloten", leiter: R.leiter, liste: [...R.piloten.values()].map((p) => ({ nr: p.nr, name: p.name, da: !!p.ws, fliegt: p.fliegt })) });
const rundenListe = () => ({ t: "runden", v: VERSION, liste: [...runden.values()].filter((R) => da(R).length).map((R) => ({ id: R.id, name: R.name, gebiet: R.gebiet, ort: R.ort, wetter: R.wetter, uhr: uhr(R), piloten: da(R).length, max: MAX_PILOTEN, bots: R.bots, offen: R.offen })) });
let listeFaellig = false;
function meldeListe() { if (listeFaellig) return; listeFaellig = true; setTimeout(() => { listeFaellig = false; const t = zeichen(rundenListe()); for (const [ws, L] of leitungen) if (!L.runde && L.schaut) sende(ws, t); }, 200); }

// Die übrigen Piloten (Bots) rechnen die Browser: anteilig nach Kraft (Rechner 2, Handy 1), nur wer gerade fliegt
function verteile(R) {
  const P = da(R).filter((p) => p.fliegt), frei = Math.max(0, Math.min(R.bots, MAX_FLIEGER - da(R).length)); let rest = frei, kraft = P.reduce((s, p) => s + p.kraft, 0);
  for (const p of P.sort((a, b) => b.kraft - a.kraft || a.nr - b.nr)) { const n = Math.min(24, Math.round(rest * p.kraft / kraft)); rest -= n; kraft -= p.kraft; if (p.anteil !== n) { p.anteil = n; sende(p.ws, { t: "anteil", bots: n }); } }
}
function tritt(R, ws, L, name) {
  let nr = 0; while (R.piloten.has(nr)) nr++; const namen = new Set([...R.piloten.values()].map((p) => p.name)); let eigen = name; for (let i = 2; namen.has(eigen); i++) eigen = `${name} ${i}`;
  const p = { nr, name: eigen, ws, schluessel: neueId(18), flieger: new Map(), fliegt: false, kraft: L.kraft, anteil: 0, weg: 0, funk: 0, takt: 0, spur: [], spurAb: 0, spurTakt: 10000 };
  R.piloten.set(nr, p); schluessel.set(p.schluessel, { R, nr }); if (R.leiter === null) R.leiter = nr; R.leerAb = 0; begruesse(R, p, L); return p;
}
function begruesse(R, p, L) {
  L.runde = R; L.pilot = p; L.schaut = false; L.anfrage = null; p.takt = 0;
  sende(p.ws, { t: "drin", runde: { id: R.id, name: R.name, gebiet: R.gebiet, ort: R.ort, wetter: R.wetter, seed: R.seed, bots: R.bots, offen: R.offen }, du: p.nr, name: p.name, schluessel: p.schluessel, uhr: uhr(R),
    flieger: [...R.piloten.values()].filter((q) => q !== p).flatMap((q) => [...q.flieger.values()].map((f) => zeigeFlieger(q, f))), baerte: [...R.baerte.values()], ...pilotenListe(R), t: "drin" });
  if (R.leiter === p.nr) for (const a of R.anfragen.values()) sende(p.ws, { t: "anfrage", id: a.id, name: a.name });
  anAlle(R, pilotenListe(R)); p.anteil = -1; verteile(R); meldeListe();
}
function raeumeFlieger(R, p) { for (const k of p.flieger.keys()) anAlle(R, { t: "fort", nr: p.nr * 32 + k }, p); p.flieger.clear(); }
function geht(R, p, fuerImmer) {
  if (p.ws) { const L = leitungen.get(p.ws); if (L) { L.runde = L.pilot = null; } } p.ws = null; p.weg = Date.now(); p.fliegt = false; p.anteil = 0; raeumeFlieger(R, p);
  if (fuerImmer) { R.piloten.delete(p.nr); schluessel.delete(p.schluessel); anAlle(R, { t: "melde", text: `${p.name} ist nicht mehr dabei` }); }
  if (R.leiter === p.nr) { const n = da(R)[0]; if (n) { R.leiter = n.nr; for (const a of R.anfragen.values()) sende(n.ws, { t: "anfrage", id: a.id, name: a.name }); } else if (fuerImmer) R.leiter = null; }
  if (!da(R).length) { R.leerAb = Date.now(); for (const a of R.anfragen.values()) { sende(a.ws, { t: "absage", text: "Die Runde ist zu Ende." }); const l = leitungen.get(a.ws); if (l) l.anfrage = null; } R.anfragen.clear(); }
  anAlle(R, pilotenListe(R)); verteile(R); meldeListe();
}
function schliesse(R) { for (const p of R.piloten.values()) schluessel.delete(p.schluessel); runden.delete(R.id); meldeListe(); }

// ---------------------------------------------------------------- Nachrichten
const TUN = {
  liste(ws, L) { L.schaut = true; sende(ws, rundenListe()); },
  erstelle(ws, L, n) {
    if (L.runde) return; const name = sauber(n.name, 16), wetter = pruefeWetter(n.wetter), gebiet = kennung(n.gebiet); if (!name) return fehler(ws, "Bitte einen Namen eingeben."); if (!wetter || !gebiet) return fehler(ws, "Unvollständige Angaben.");
    if (runden.size >= MAX_RUNDEN || [...runden.values()].filter((R) => R.adresse === L.adresse).length >= RUNDEN_PRO_ADRESSE) return fehler(ws, "Gerade sind schon zu viele Runden offen.");
    const R = { id: neueId(5), name: sauber(n.runde, 28) || `Runde von ${name}`, gebiet, ort: sauber(n.ort, 60), wetter, seed: 1 + randomBytes(2).readUInt16LE(0), bots: zahl(n.bots, 0, 24, 0) | 0, offen: !!n.offen, ab: Date.now(), piloten: new Map(), anfragen: new Map(), baerte: new Map(), leiter: null, leerAb: 0, adresse: L.adresse, takt: 0 };
    runden.set(R.id, R); L.kraft = zahl(n.kraft, 1, 2, 1); tritt(R, ws, L, name);
  },
  anfragen(ws, L, n) {
    const R = runden.get(n.runde), name = sauber(n.name, 16); if (L.runde || L.anfrage) return; if (!name) return fehler(ws, "Bitte einen Namen eingeben."); if (!R || !da(R).length) return fehler(ws, "Diese Runde gibt es nicht mehr.");
    if (R.piloten.size + R.anfragen.size >= MAX_PILOTEN) return fehler(ws, "Diese Runde ist voll."); L.kraft = zahl(n.kraft, 1, 2, 1);
    if (R.offen) { const p = tritt(R, ws, L, name); anAlle(R, { t: "melde", text: `${p.name} fliegt mit` }, p); return; }
    const a = { id: neueId(4), name, ws, seit: Date.now() }; R.anfragen.set(a.id, a); L.anfrage = { R, id: a.id }; sende(ws, { t: "warte", runde: R.name }); sende(R.piloten.get(R.leiter)?.ws, { t: "anfrage", id: a.id, name });
  },
  zuruecknehmen(ws, L) { nimmAnfrageWeg(L); },
  antwort(ws, L, n) {
    const R = L.runde; if (!R || R.leiter !== L.pilot.nr) return; const a = R.anfragen.get(n.id); if (!a) return; R.anfragen.delete(a.id); const l = leitungen.get(a.ws); if (!l) return; l.anfrage = null;
    if (!n.ja) return sende(a.ws, { t: "absage", text: "Diesmal hat es leider nicht geklappt." }); const p = tritt(R, a.ws, l, a.name); anAlle(R, { t: "melde", text: `${p.name} fliegt mit` }, p);
  },
  offen(ws, L, n) { const R = L.runde; if (R && R.leiter === L.pilot.nr) { R.offen = !!n.an; meldeListe(); } },
  zurueck(ws, L, n) {
    if (L.runde) return; const s = typeof n.schluessel === "string" ? schluessel.get(n.schluessel) : null, p = s?.R.piloten.get(s.nr); if (!p) return sende(ws, { t: "vorbei" });
    if (p.ws) { const alt = p.ws, l = leitungen.get(alt); if (l) l.runde = l.pilot = null; raeumeFlieger(s.R, p); alt.close(4001, "ersetzt"); } L.kraft = zahl(n.kraft, 1, 2, p.kraft); p.kraft = L.kraft; p.ws = ws; p.weg = 0; s.R.leerAb = 0; if (s.R.leiter === null || !s.R.piloten.get(s.R.leiter)?.ws) s.R.leiter = p.nr; begruesse(s.R, p, L);
  },
  flieger(ws, L, n) {                                                       // Schirme anmelden: k = 0 der eigene, 1–31 von diesem Browser gerechnete Piloten
    const R = L.runde, p = L.pilot; if (!R || !Array.isArray(n.neu)) return;
    for (const roh of n.neu.slice(0, 32)) { const f = pruefeFlieger(roh); if (!f || (f.k === 0) === f.bot) continue; f.name = f.k === 0 ? p.name : ""; p.flieger.set(f.k, f); if (f.k === 0) { p.fliegt = true; if (roh.ab) { p.spur = []; p.spurTakt = 10000; p.spurAb = 0; } } anAlle(R, { t: "flieger", neu: [zeigeFlieger(p, f)] }, p); }
    anAlle(R, pilotenListe(R)); verteile(R);
  },
  fort(ws, L, n) { const R = L.runde, p = L.pilot; if (!R || !Array.isArray(n.k)) return; for (const k of n.k.slice(0, 32)) if (p.flieger.delete(k)) { anAlle(R, { t: "fort", nr: p.nr * 32 + k }, p); if (k === 0) { p.fliegt = false; p.anteil = 0; verteile(R); anAlle(R, pilotenListe(R)); } } },
  rechnet(ws, L, n) { const R = L.runde, p = L.pilot; if (!R || p.fliegt === !!n.an) return; p.fliegt = !!n.an && p.flieger.has(0); if (!p.fliegt) p.anteil = 0; verteile(R); anAlle(R, pilotenListe(R)); },      // gelandet: rechnet keine Bots mehr
  funk(ws, L, n) { const R = L.runde, p = L.pilot, text = sauber(n.text, 80), j = Date.now(); if (!R || !text || j - p.funk < 1500) return; p.funk = j; anAlle(R, { t: "funk", nr: p.nr, von: p.name, text }, p); },
  // Ablösestellen der Thermik: Wer eine findet, meldet sie; die erste Meldung gilt für alle, damit alle dieselben Bärte haben
  baerte(ws, L, n) {
    const R = L.runde; if (!R || !Array.isArray(n.neu)) return; const neu = [], schon = [];
    for (const b of n.neu.slice(0, 200)) {
      if (!Array.isArray(b)) continue; const [id, x, z, h, um, stufe, takt] = b; if (!Number.isInteger(id) || id < 0 || id > 0xffffffff || [x, z, h, stufe, takt].some((q) => typeof q !== "number" || !Number.isFinite(q) || Math.abs(q) > 2e6)) continue;
      const da = R.baerte.get(id); if (da) { if (da[6] !== takt || da[5] !== stufe) schon.push(da); continue; } if (R.baerte.size >= MAX_BAERTE) continue; const e = [id, x, z, h, um ? 1 : 0, Math.max(0, Math.floor(stufe)), Math.max(100, takt)]; R.baerte.set(id, e); neu.push(e);
    }
    if (neu.length) anAlle(R, { t: "baerte", neu }, L.pilot); if (schon.length) sende(ws, { t: "baerte", neu: schon });      // zwei zugleich gefunden: Die erste Fassung gilt
  },
  uhr(ws, L, n) { sende(ws, { t: "uhr", c: zahl(n.c, 0, 1e15, 0), s: L.runde ? uhr(L.runde) : 0 }); },
  verlasse(ws, L) { if (L.runde) geht(L.runde, L.pilot, true); L.schaut = true; sende(ws, rundenListe()); },
};
const fehler = (ws, text, o = {}) => sende(ws, { t: "fehler", text, ...o });
function nimmAnfrageWeg(L) { const a = L.anfrage; if (!a) return; L.anfrage = null; a.R.anfragen.delete(a.id); sende(a.R.piloten.get(a.R.leiter)?.ws, { t: "anfrageWeg", id: a.id }); }

/** Lagen: 0x01, Anzahl, dann je 40 Byte (Nummer, Zeit, Ort, Fahrt, Lage, Bremsen …). Der Dienst prüft Nummer und Ort und hält je Schirm die letzte Meldung */
function nimmLagen(L, d) {
  const R = L.runde, p = L.pilot; if (!R || d.length < 2 || d[0] !== 1 || d.length !== 2 + d[1] * EINTRAG) return;
  for (let o = 2; o < d.length; o += EINTRAG) { const nr = d.readUInt16LE(o); if (nr >> 5 !== p.nr) continue; const f = p.flieger.get(nr & 31); if (!f) continue; const x = d.readInt32LE(o + 4), z = d.readInt32LE(o + 12); if (Math.abs(x) > 1.5e8 || Math.abs(z) > 1.5e8) continue; f.lage = Buffer.from(d.subarray(o, o + EINTRAG)); f.x = x / 100; f.z = z / 100; f.stand = (f.stand || 0) + 1; if (!f.k) merkeSpur(p, x, d.readInt32LE(o + 8), z); }
}
/** Flugspur (m) für die Karte der anderen: alle 10 s ein Punkt, bei langen Flügen nur noch jeder zweite */
function merkeSpur(p, x, y, z) {
  const j = Date.now(); if (j - p.spurAb < p.spurTakt) return; p.spurAb = j; p.spur.push([Math.round(x / 100), Math.round(y / 100), Math.round(z / 100)]);
  if (p.spur.length > 720) { p.spur = p.spur.filter((_, i) => i % 2 === 0); p.spurTakt *= 2; }
}
Object.defineProperty(TUN, "lagen", { value: nimmLagen, enumerable: false });
// alle 100 ms: Nahes jedes Mal, bis 4 km dreimal je Sekunde, Fernes einmal je Sekunde
function reiche() {
  for (const R of runden.values()) {
    R.takt++; const alle = []; for (const q of R.piloten.values()) if (q.ws) for (const f of q.flieger.values()) if (f.lage) alle.push([q, f]); if (alle.length < 2) continue;
    for (const p of R.piloten.values()) {
      if (!p.ws || p.ws.bufferedAmount > 60000) continue;                      // lahme Leitung: Bilder auslassen statt stauen
      const ich = p.flieger.get(0), aus = [];
      for (const [q, f] of alle) { if (q === p) continue; const d = ich?.lage ? Math.hypot(f.x - ich.x, f.z - ich.z) : 3000, alleN = d < 1000 ? 1 : d < 4000 ? 3 : 10; if ((R.takt + f.k) % alleN === 0) { const s = p.gesehen ??= new Map(), nr = q.nr * 32 + f.k; if (s.get(nr) !== f.stand) { s.set(nr, f.stand); aus.push(f.lage); } } }
      if (aus.length) p.ws.send(Buffer.concat([Buffer.from([1, aus.length]), ...aus]));
    }
  }
}

// ---------------------------------------------------------------- Netz
const dienst = http.createServer((req, res) => {
  if (req.method === "GET" && req.url === "/gesund") { res.writeHead(200, { "content-type": "application/json" }); return res.end(zeichen({ runden: runden.size, piloten: [...runden.values()].reduce((s, R) => s + da(R).length, 0), verbindungen: leitungen.size, speicherMB: Math.round(process.memoryUsage().rss / 1048576), v: VERSION })); }
  res.writeHead(404).end();
});
const wss = new WebSocketServer({ noServer: true, maxPayload: 24576, perMessageDeflate: false });
const adresse = (req) => (PROXY && String(req.headers["x-forwarded-for"] || "").split(",").pop().trim()) || req.socket.remoteAddress || "?";
dienst.on("upgrade", (req, s, kopf) => {
  const zu = (c) => { s.write(`HTTP/1.1 ${c}\r\nConnection: close\r\n\r\n`); s.destroy(); }, a = adresse(req); if (!new URL(req.url, "http://x").pathname.endsWith(PFAD)) return zu("404 Not Found");
  if (HERKUNFT.length && !HERKUNFT.includes(req.headers.origin)) return zu("403 Forbidden"); let n = 0; for (const L of leitungen.values()) if (L.adresse === a) n++; if (leitungen.size >= MAX_VERBINDUNGEN || n >= MAX_PRO_ADRESSE) return zu("503 Service Unavailable");
  wss.handleUpgrade(req, s, kopf, (ws) => verbunden(ws, a));
});
function verbunden(ws, a) {
  const L = { adresse: a, runde: null, pilot: null, anfrage: null, schaut: false, kraft: 1, lebt: 2, fenster: 0, zahl: 0, byte: 0 }; leitungen.set(ws, L); ws.on("pong", () => { L.lebt = 2; }); ws.on("error", () => {});
  ws.on("message", (d, binaer) => {
    const j = Date.now(); if (j - L.fenster > 1000) { L.fenster = j; L.zahl = L.byte = 0; } L.byte += d.length; if (++L.zahl > 60 || L.byte > 60000) return;      // Flutbremse
    try { if (binaer) return nimmLagen(L, d); const n = JSON.parse(d.toString()); if (!n || typeof n.t !== "string" || !Object.hasOwn(TUN, n.t)) return; if ("v" in n && n.v !== VERSION) return fehler(ws, "Es gibt eine neue Fassung des Spiels – bitte die Seite neu laden.", { neuladen: true }); TUN[n.t](ws, L, n); } catch (e) { if (!(e instanceof SyntaxError)) console.error("Nachricht:", e.message); }
  });
  ws.on("close", () => { leitungen.delete(ws); nimmAnfrageWeg(L); if (L.runde && L.pilot.ws === ws) { const R = L.runde, p = L.pilot; geht(R, p, false); anAlle(R, { t: "melde", text: `${p.name}: Verbindung weg` }); } });
}
setInterval(reiche, TAKT);
setInterval(() => { for (const [ws, L] of leitungen) { if (--L.lebt < 0) ws.terminate(); else ws.ping(); } }, HERZ);
setInterval(() => {
  const j = Date.now();
  for (const R of runden.values()) { for (const p of [...R.piloten.values()]) if (!p.ws && j - p.weg > GNADE && (da(R).length || j - R.leerAb > LEER)) geht(R, p, true); if (!da(R).length && R.leerAb && j - R.leerAb > LEER) schliesse(R); }
}, 5000);
dienst.listen(PORT, HOST, () => console.log(`Rundendienst auf ${HOST}:${PORT}${PFAD}, Protokoll ${VERSION}`));
for (const s of ["SIGTERM", "SIGINT"]) process.on(s, () => { for (const ws of leitungen.keys()) ws.close(1012, "Neustart"); dienst.close(); setTimeout(() => process.exit(0), 300); });
