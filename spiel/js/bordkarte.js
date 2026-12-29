// bordkarte.js – das „Pausenmenü“ im Flug: Der Schirm fliegt weiter (im echten Leben gibt es auch keine Pausentaste), währenddessen zeigt die 3D-Karte
// den eigenen Ort, die bisherige Spur und die anderen; hier wird die weitere Strecke geplant. Nach der Landung stehen hier Auswertung und Flugdatei.
import { steigFarbe } from "./instrument.js";
import { zielText } from "./planung.js";

const zahl = (x, n = 0, plus = false) => (x < 0 ? "−" : plus ? "+" : "") + Math.abs(x).toFixed(n).replace(".", ","), GERADE = "#ff56d6";
const el = (art, klasse, text) => { const e = document.createElement(art); if (klasse) e.className = klasse; if (text != null) e.textContent = text; return e; };
const farbe = (v) => steigFarbe(v).match(/\d+/g).map((q) => q / 255);
const SCHIRM = '<svg viewBox="-16 -16 32 32"><path d="M-14 3 Q-9 -8 0 -9 Q9 -8 14 3 Q7 -2 0 -2.5 Q-7 -2 -14 3Z" fill="currentColor" stroke="#000" stroke-width="1.6"/><path d="M0 -15 L3.4 -9.6 L-3.4 -9.6Z" fill="currentColor" stroke="#000" stroke-width="1.2"/></svg>';

export class Bordkarte {
  /**
   * w: { karte: Karte3D, H, tafel: Element, flug: () => laufender Flug, plan: { fliege(), neu() } …, wechsle(): Plan geändert, zuPlatz(schild) }
   * Der Flug bringt mit: z (Zustand), m (Messwerte), vario, hb (Boden), schrieb (Flugschreiber), plan (Flugplan), schwarm, freunde
   */
  constructor(w) {
    this.w = w; this.art = "flug"; this.tafel = w.tafel; const q = this.q = (s) => w.tafel.querySelector(s);
    q("#btVorschlag").onclick = () => this.vorschlag(); q("#btRueck").onclick = () => this.aendere((l) => l.slice(0, -1)); q("#btLeer").onclick = () => this.aendere(() => []);
    q("#btMitte").onclick = () => this.zuMir();
  }
  get flug() { return this.w.flug(); }
  rand() { const r = this.tafel.getBoundingClientRect(); return this.tafel.hidden || !r.width ? { l: 0, r: 0, o: 0, u: 0 } : r.width > innerWidth * 0.7 ? { l: 0, r: 0, o: 0, u: r.height } : { l: 0, r: innerWidth - r.left, o: 0, u: 0 }; }
  ort(p) { const g = this.w.H.weltZuGeo(p.x, p.z), o = this.w.karte.insel.geoZuOrt(g.lat, g.lon); return { x: o.x, z: o.z, y: p.y }; }

  beiOeffnen() {
    const K = this.w.karte, f = this.flug; this.tSpur = this.tEnde = this.tWerte = this.tFreunde = 0; this.nSpur = 0; this.stand = null; K.geschoben = false; this.pins = [];
    const o = this.ort(f.z.p), s = K.soll; if (f.gelandet) { this.ganzerFlug(); } else Object.assign(s, { x: o.x, z: o.z, a: this.weite(), n: 0.72 });
    s.g = Math.round(K.ist.g / (2 * Math.PI)) * 2 * Math.PI; Object.assign(K.ist, s, { a: s.a * 2.6, n: 0.95 });
    this.hinweis(f.gelandet ? "" : "Karte antippen = Zwischenziel setzen, Fähnchen antippen = entfernen", 12);
  }
  beiSchliessen() { this.pins = []; this.warten = 0; this.hinweis(""); }
  /** Abstand der Kamera, bei dem im freien Teil des Bilds rund zehn Kilometer zu sehen sind – hochkant am Handy also weiter weg als am Rechner */
  weite() { const r = this.rand(); return Math.max(15000, 10000 / Math.max(120, Math.min(innerWidth - r.l - r.r, innerHeight - r.o - r.u)) * innerHeight / (2 * Math.tan(this.w.karte.kam.fov * Math.PI / 360))); }
  zuMir() { const K = this.w.karte; K.geschoben = false; if (K.insel) { const o = this.ort(this.flug.z.p); K.fliegeZu(o.x, o.z, Math.min(K.soll.a, this.weite())); } }
  ganzerFlug() {
    const K = this.w.karte, S = this.flug.schrieb; if (!S.n) return; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < S.n; i += 10) { const o = K.insel.geoZuOrt(S.lat[i], S.lon[i]); x0 = Math.min(x0, o.x); x1 = Math.max(x1, o.x); z0 = Math.min(z0, o.z); z1 = Math.max(z1, o.z); }
    Object.assign(K.soll, { x: (x0 + x1) / 2, z: (z0 + z1) / 2, a: Math.max(9000, Math.hypot(x1 - x0, z1 - z0) * 1.9), n: 0.8 }); K.geschoben = true;
  }
  /** Kurze Zeile auf der Karte selbst, über der Tafel (in der Tafel läge sie am Handy unter dem Rand); dauer in s, 0 = bleibt stehen */
  hinweis(t, dauer = 0) { const h = this.w.karte.q("#kartenwort"); h.textContent = t; h.hidden = !t; clearTimeout(this.tWort); if (t && dauer) this.tWort = setTimeout(() => { h.hidden = true; }, dauer * 1000); }
  /** Ring unter dem Finger: Der Tipp ist angekommen */
  ring(px, py) { const e = el("i", "tippRing"); e.style.left = `${px}px`; e.style.top = `${py}px`; e.onanimationend = () => e.remove(); this.w.karte.q("#marken").append(e); }

  // ---- je Bild, solange die Karte offen ist
  bild(dt, jetzt) {
    const K = this.w.karte, I = K.insel, L = K.linien, f = this.flug; if (!f) return; const z = f.z, o = this.ort(z.p);
    const R = this.rand(), lage = `${Math.round(R.u + 10)}px ${Math.round(R.r)}px`; if (lage !== this.lage) { this.lage = lage; const h = K.q("#kartenwort").style; h.bottom = `calc(${Math.round(R.u + 10)}px + env(safe-area-inset-bottom))`; h.left = `${(innerWidth - R.r + R.l) / 2}px`; h.maxWidth = `${innerWidth - R.r - R.l - 28}px`; }
    if (!K.geschoben && !f.gelandet) { K.soll.x = o.x; K.soll.z = o.z; }
    if (!this.ich) { this.ich = el("div", "marke ich"); this.ich.innerHTML = SCHIRM; } K.setzeMarke("ich", this.ich, o.x, o.z, o.y, { kurs: f.m?.kurs ?? f.kurs, frei: true });
    this.zeigeAndere(K);
    const S = f.schrieb;
    if (jetzt > this.tSpur) {                                                 // die ganze Spur: alle 4 s neu, lange Flüge ausgedünnt
      this.tSpur = jetzt + 4000; const n = S.n, m = Math.max(1, Math.ceil(n / 5000)), l = [], v = []; for (let i = 0; i < n; i += m) { l.push({ ...I.geoZuOrt(S.lat[i], S.lon[i]), y: S.h[i] }); v.push(S.k.vario[i]); }
      this.letzte = l.at(-1); this.nSpur = n; L.setze("spur", l, { farbe: (i) => farbe(v[i]), breite: K.w.touch ? 5 : 4, vorhang: true });
    }
    if (jetzt > this.tEnde) {
      this.tEnde = jetzt + 200; const l = this.letzte ? [this.letzte] : []; for (let i = this.nSpur; i < S.n; i++) l.push({ ...I.geoZuOrt(S.lat[i], S.lon[i]), y: S.h[i] }); l.push(o); L.setze("spurEnde", l, { farbe: () => farbe(f.vario), breite: K.w.touch ? 5 : 4 });
      L.setze("lot", [o, { ...o, y: I.hoehe(o.x, o.z) }], { farbe: "#ffffff", breite: 2, deck: 0.8 });
    }
    this.zeigePlan(K, jetzt, o);
  }
  zeigeAndere(K) {
    const f = this.flug, da = new Set(); for (const a of [...(f.freunde ?? []), ...(f.schwarm?.alle ?? [])]) {
      if (a.gelandet) continue; const id = a.name ? `f${a.id}` : `m${a.nr}`; da.add(id); let m = K.marken.get(id)?.e; if (!m) { m = el("div", a.name ? "marke freund" : "marke bot"); m.innerHTML = SCHIRM; if (a.name) { m.append(el("span", null, a.name)); m.style.color = a.kennfarbe; } }
      const o = this.ort(a.p); K.setzeMarke(id, m, o.x, o.z, o.y, { kurs: Math.atan2(a.v.x, -a.v.z) * 180 / Math.PI });
    }
    for (const id of [...K.marken.keys()]) if (/^[fm]\d/.test(id) && !da.has(id)) K.nimmMarke(id);
    // Flugspuren der Freunde, alle 4 s; auch die eines schon Gelandeten bleibt stehen
    const jetzt = performance.now(); if (jetzt < (this.tFreunde || 0)) return; this.tFreunde = jetzt + 4000; const spuren = new Set();
    for (const a of f.freunde ?? []) { if (!a.spur?.length) continue; const id = `freund${a.id}`; spuren.add(id); K.linien.setze(id, [...a.spur, a.p].map((p) => this.ort(p)), { farbe: a.kennfarbe, breite: K.w.touch ? 4 : 3, deck: 0.85 }); }
    for (const id of [...K.linien.linien.keys()]) if (id.startsWith("freund") && !spuren.has(id)) K.linien.weg(id);
  }
  zeigePlan(K, jetzt, o) {
    const P = this.flug.plan, W = P?.da ? P.weg : null, stand = `${P?.stand}/${W?.naechste ?? -1}/${W?.punkte.length ?? 0}`; if (stand === this.stand && !(W && jetzt > this.tPlan)) return; this.tPlan = jetzt + 3000; const neu = stand !== this.stand; this.stand = stand;
    const I = K.insel; if (!W) K.linien.weg("plan"); else { const l = [{ ...o, y: Math.max(I.hoehe(o.x, o.z) + 150, o.y - 200) }]; for (let k = 1; k <= W.letzter(); k++) { const q = this.ort({ ...W.ab(k), y: 0 }); q.y = I.hoehe(q.x, q.z) + 180; l.push(q); } K.linien.setze("plan", l, { farbe: GERADE, breite: K.w.touch ? 5 : 4, deck: 0.95, vor: 0.001 }); }
    if (!neu) return; for (const p of this.pins ?? []) K.nimmMarke(p.id); this.pins = [];
    if (P?.punkte.length) P.punkte.forEach((w, i) => { if (!W || i < W.naechste) return; const e = el("div", "marke pin"); e.append(el("i", null, String(i + 1)), el("span", null, w.name || `Punkt ${i + 1}`)); const q = this.ort({ ...w, y: 0 }), id = `p${i}`; K.setzeMarke(id, e, q.x, q.z, I.hoehe(q.x, q.z), { mitte: [0, 1], frei: true }); this.pins.push({ id, i }); });
    this.zeigeListe();
  }

  // ---- Planung
  /** Angetippt: Wendepunkt weg, Platz oder Stelle dazu */
  tippe(px, py, schild) {
    const K = this.w.karte, f = this.flug; if (!f || f.gelandet) return true;
    const j = performance.now(), v = this.vorTipp; this.vorTipp = { px, py, t: j }; if (v && j - v.t < 450 && Math.hypot(px - v.px, py - v.py) < 40) return true;      // Doppeltipp: der zweite nähme das eben gesetzte Ziel wieder weg
    for (const p of this.pins) { const m = K.marken.get(p.id); if (m?.da && px > m.sx - 16 && px < m.sx + 22 && py > m.sy - 34 && py < m.sy + 14) { const w = f.plan.punkte[p.i]; this.ring(px, py); this.aendere((l) => { const k = l.findIndex((q) => q.x === w.x && q.z === w.z); return l.filter((_, i) => i !== k); }); return true; } }
    if (schild?.art === "gebiet") return false;
    this.ring(px, py); if (schild?.nr != null) { const s = schild.p, w = this.w.H.geoZuWelt(s.lat, s.lon); this.setzeZiel({ x: w.x, z: w.z, name: s.name, h: s.hoehe }, schild); return true; }
    const t = K.treffer(px, py); if (!t) { this.hinweis("Dort ist kein Gelände. Tippe auf die Karte, oder schiebe sie mit zwei Fingern.", 5); return true; }
    // Ein Gipfel fängt den Punkt nur, wenn er auch im Bild gleich daneben liegt (28 Pixel)
    const g = K.insel.ortZuGeo(t.x, t.z), w = this.w.H.geoZuWelt(g.lat, g.lon), fang = 28 * 2 * t.t * Math.tan(K.kam.fov * Math.PI / 360) / innerHeight;
    f.plan.benenne(w.x, w.z, fang).then((p) => this.setzeZiel({ ...p, h: p.h > -400 ? p.h : Math.round(t.y ?? 0) }, p.name ? null : t)); return true;
  }
  /** Ziel anhängen: Das Fähnchen steht sofort, der Weg dorthin wird danach gerechnet. o: Ort auf der Karte, falls schon bekannt */
  setzeZiel(p, o) {
    const K = this.w.karte, f = this.flug; if (!f || !K.offen || !K.insel) return; const q = o ?? this.ort({ x: p.x, y: 0, z: p.z }), id = `w${this.warten = (this.warten || 0) + 1}`, e = el("div", "marke pin wartet"); e.append(el("i"), el("span", null, p.name || "…"));
    K.setzeMarke(id, e, q.x, q.z, K.insel.hoehe(q.x, q.z), { mitte: [0, 1] }); this.aendere((l) => [...l, { ...p, name: p.name || `Punkt ${l.length + 1 + (f.plan.da ? f.plan.weg.naechste : 0)}` }]);
  }
  /** Ziele ändern. Die neue Liste gilt sofort, gerechnet wird immer der neueste Stand: So geht kein Tipp verloren, solange der Weg noch rechnet */
  async aendere(wie) {
    const f = this.flug, P = f?.plan, K = this.w.karte; if (!P || f.gelandet) return; if (this.fuer !== f) { this.fuer = f; this.wunsch = null; this.rechnet = false; }
    const raeume = () => { for (const id of [...K.marken.keys()]) if (/^w\d/.test(id)) K.nimmMarke(id); }, vorher = this.wunsch ?? P.offen(), neu = wie(vorher); if (neu.length > 12) { if (!this.rechnet) raeume(); this.hinweis("Mehr als zwölf Zwischenziele gehen nicht.", 5); return; }
    this.wunsch = neu; this.hinweis("Rechne den Weg …"); if (this.rechnet) return; this.rechnet = true; let ok = false, w;
    try { do { w = this.wunsch; ok = await P.setze(f.z, w); } while (this.fuer === f && this.flug === f && w !== this.wunsch); } finally { if (this.fuer === f) { this.rechnet = false; this.wunsch = null; } }
    if (this.flug !== f) return; raeume();
    if (!ok) this.hinweis(P.arbeitet ? "Rechne den Weg …" : "Dorthin finde ich heute keinen Weg – zu weit oder Berge über der Basis dazwischen.", P.arbeitet ? 0 : 7);
    else this.hinweis(w.length ? w.length < vorher.length ? "" : `${w.at(-1).name}: ${w.length === 1 ? "Ziel" : `Ziel ${w.length}`} gesetzt. ${f.auto ? "Der Autopilot fliegt hin." : "Im Flug zeigt dir der Pfeil den Weg."}` : "Strecke gelöscht.", 5);
    this.w.wechsle(); this.zeigeListe();
  }
  async vorschlag() {
    const f = this.flug; if (!f || f.gelandet) return; this.hinweis("Suche eine schöne Runde …"); const ok = await f.plan.vorschlag(f.z, "gross"); if (this.flug !== f) return;
    this.hinweis(ok ? "" : "Für heute finde ich keine Runde mehr: zu spät oder zu schwache Thermik.", 7); this.w.wechsle(); this.zeigeListe();
  }
  zeigeListe() {
    const f = this.flug, P = f?.plan, l = this.q("#btPunkte"); l.textContent = ""; const da = !!P?.da; this.q("#btRueck").hidden = this.q("#btLeer").hidden = !da; this.q("#btVorschlag").textContent = da ? "Andere Runde" : "Runde vorschlagen"; if (!da) { this.q("#btPlanText").textContent = "Keine Strecke geplant."; return; }
    P.punkte.forEach((w, i) => { const e = el("li", i < P.weg.naechste ? "fertig" : i === P.weg.naechste ? "jetzt" : ""); e.append(el("b", null, w.name || `Punkt ${i + 1}`), el("span")); l.append(e); }); this.tWerte = 0;
  }

  // ---- Werte in der Tafel (läuft auch, solange die Karte noch lädt)
  werte(jetzt, uhrText) {
    if (jetzt < (this.tWerte || 0)) return; this.tWerte = jetzt + 250; const f = this.flug, m = f?.m; if (!m || f.gelandet) return; const agl = f.hb > -100 ? f.z.p.y - f.hb : null, set = (id, t) => { const e = this.q(id); if (e.textContent !== t) e.textContent = t; };
    set("#btHoehe", zahl(Math.round(f.z.p.y))); set("#btAgl", agl === null ? "–" : zahl(Math.round(agl))); set("#btVario", zahl(f.vario, 1, f.vario > 0.05)); set("#btFahrt", zahl(Math.round(m.grund * 3.6))); set("#btUhr", uhrText);
    this.q("#btVario").parentElement.className = f.vario > 0.2 ? "steigt" : f.vario < -1.8 ? "sinkt" : "";
    const warn = agl !== null && agl < 120 && !f.auto; this.q("#btWarnung").hidden = !warn; if (warn) set("#btWarnung", `Nur noch ${zahl(Math.round(agl))} m über Grund – zurück an die Leinen!`);
    set("#btStand", f.drache ? "Der Drache fliegt ruhig geradeaus weiter." : f.auto ? "Der Autopilot fliegt weiter." : "Du fliegst weiter, Hände oben, geradeaus.");
    const P = f.plan; if (P?.da) { const n = P.naechste(f.z.p, f.wind, this.w.trimm(), this.w.gleiten()), e = this.q("#btPunkte").children[P.weg.naechste]?.lastElementChild; if (e && n) { const t = zielText(n); if (e.textContent !== t) e.textContent = t; }
      const v = P.weg.route; set("#btPlanText", `${P.eigen ? "Eigene Strecke" : v.art}: noch ${zahl(P.weg.rest / 1000)} km, etwa ${zahl(P.weg.rest / 1000 / 18, 1)} h`); }
  }
}
