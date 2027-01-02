// runde.js – mit Freunden fliegen: Runden finden und eröffnen, Anfragen, Mitfliegerliste, Namensschilder, Funk; meldet den eigenen Schirm und den eigenen Anteil
// der übrigen Piloten an die anderen Rechner. Verbindung: funkstrecke.js, Schirme der anderen: mitpiloten.js, gemeinsame Luft: kern/atmosphaere.js.
import { Funkstrecke, dienstAdresse } from "./funkstrecke.js";
import { Mitpiloten, schreibe, EINTRAG } from "./mitpiloten.js";
import { MitZeiger } from "./mitzeiger.js";
import { flugWort } from "./rundenkarte.js"; import { Wetterteiler } from "./wetterteiler.js"; import { dreh } from "../kern/mathe.js";

const SPRUECHE = ["Hier steigt’s!", "Ich warte auf dich", "Flieg weiter, ich komme nach", "Hier geht nichts", "Ich lande", "Schöner Flug!"], NAME = "gleitschirm.name", BEITRITT = "gleitschirm.beitritt";
const el = (art, klasse, text) => { const e = document.createElement(art); if (klasse) e.className = klasse; if (text != null) e.textContent = text; return e; };
const zahl = (x, n = 0) => x.toFixed(n).replace(".", ",").replace("-", "−"), weit = (d) => (d < 995 ? `${Math.round(d / 10) * 10} m` : `${zahl(d / 1000, 1)} km`);
const uhr = (h) => { const m = Math.floor(h * 60 + 1e-6); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`; };

export class Runde {
  /** w: { gebiet, gebiete, H, touch, test, wetter(): eigene Menü-Einstellungen, ort(): Name des Startplatzes, wo(p): Lage in Worten, zeigeKarte(): 3D-Karte öffnen, wechsle(): Runde betreten oder verlassen (Menü anpassen),
   *       stellen(L): neue Ablösestellen, notiz(text, s), waehleGebiet(g) } */
  constructor(w) {
    this.w = w; this.mit = new Mitpiloten(); this.stellen = new Map(); this.wolken = new Map(); this.liste = []; this.piloten = []; this.leiter = null; this.anfragen = []; this.bots = new Map(); this.unterwegs = []; this.flug = null; this.anteil = 0; this.akku = 0; this.nr = 0; this.tHud = 0; this.zeiger = new MitZeiger(this.q("#mitNamen"), (x, zz) => { const h = w.H.hoehe(x, zz); return h > -400 ? h : -1e9; }, w.klar); this.fassung = null;
    this.wetterdateien = new Wetterteiler({ sende: (o) => this.funk.stand === "drin" && this.funk.sende(o), hole: w.holeWetter, leitet: () => this.leiter === this.du }); this.felder = { gleich: 0, anders: 0, offen: new Map() };      // gleich, anders: verglichene Strömungsfelder
    this.funk = new Funkstrecke({ adresse: dienstAdresse(), hoere: { nachricht: (n) => this.nimm(n), lagen: (d) => (d.getUint8(0) === 3 ? this.nimmWolken(d) : d.byteLength > 12 && d.getUint8(0) === 2 ? this.wetterdateien.stueck(d) : this.mit.nimm(d, this.ms())), stand: () => this.zeige() } }); this.funk.kraft = w.touch ? 1 : 2;
    this.baue(); const g = this.funk.gemerkt(), b = this.beitritt(); if (g && g.gebiet !== w.gebiet) this.funk.vergiss(); if (b || (g && g.gebiet === w.gebiet)) { if (b) this.oeffne(); this.funk.oeffne(); }
  }
  get drin() { return !!this.fassung; }                 // bleibt über einen kurzen Verbindungsabriss hinweg wahr
  get wetter() { return this.fassung?.wetter; }
  ms() { return this.funk.rundenMs(); }
  /** Ortszeit der Runde in Stunden */
  zeit() { return this.wetter.zeit + this.ms() / 3.6e6; }
  /** Zeitpunkt (ms), zu dem die Runde eröffnet wurde: Danach richtet sich, was in ihr Messung und was Vorhersage ist */
  get ab() { return this.fassung ? this.fassung.ab ?? Date.now() - this.ms() : null; }
  /** kann der Dienst Wetterdateien weiterreichen? Nur dann fliegen alle in derselben Vorhersage */
  get teiltWetter() { return !!this.kann?.includes("wetter"); }
  /** Kennzahlen eines fertigen Strömungsfelds melden; kommt zurück, was der Erste gerechnet hat, wird verglichen */
  meldeFeld(k, w) { if (!this.teiltWetter || this.funk.stand !== "drin") return; this.felder.offen.set(k, w); if (this.felder.offen.size > 60) this.felder.offen.delete(this.felder.offen.keys().next().value); this.funk.sende({ t: "feld", k, w }); }
  vergleicheFeld({ k, w }) {
    const F = this.felder, m = F.offen.get(k); if (!m || !Array.isArray(w)) return; F.offen.delete(k); const gleich = m.length === w.length && m.every((x, i) => Math.abs(x - w[i]) <= 1e-4 * Math.max(1, Math.abs(x))); if (gleich) { F.gleich++; F.reihe = 0; return; }
    F.anders++; F.reihe = (F.reihe || 0) + 1; console.warn("Strömungsfeld anders als beim Ersten in der Runde:", k, m, w); if (F.reihe === 3) this.zeile(null, "Dein Gerät rechnet die Luft gerade etwas anders als die übrigen");
  }
  /** für baueAtmosphaere: gemeinsame Zeitstufen und Ablösestellen */
  luft() { return { uhr0: this.wetter.zeit, feld: (k, w) => this.meldeFeld(k, w), stellen: this.stellen, jetzt: () => this.ms() / 1000, melde: (L) => { this.unterwegs.push(...L); this.meldeStellen(); }, wolken: (nimm) => { this.wolkenZiel = nimm; for (const L of this.wolken.values()) for (const d of L) nimm(d); }, ...(this.kann?.includes("wolken") && { teile: (b) => { if (this.funk.stand === "drin") this.funk.sende(b); } }), halte: (ids, bis) => { if (this.funk.stand === "drin" && this.funk.offen) for (let i = 0; i < ids.length; i += 400) this.funk.sende({ t: "halten", ids: ids.slice(i, i + 400), bis }); } }; }
  /** Wolken einer Kachel vom Gerät eines anderen: für den laufenden Flug (auch schon, während er noch lädt), und gemerkt für den nächsten Start (je Kachel die zwei neuesten: Eine davon gilt oft erst ab der nächsten Stufe) */
  nimmWolken(d) { if (d.byteLength < 16) return; const k = `${d.getUint8(1)}/${d.getUint32(4, true)}`, L = this.wolken.get(k) || [], st = (q) => q.getUint16(2, true); if (L.some((q) => st(q) === st(d))) return; this.wolken.set(k, [d, ...L].sort((a, b) => st(b) - st(a)).slice(0, 2)); if (this.wolken.size > 600) this.wolken.delete(this.wolken.keys().next().value); this.wolkenZiel?.(d); }
  meldeStellen() { while (this.unterwegs.length && this.funk.stand === "drin" && this.funk.offen) this.funk.sende({ t: "baerte", neu: this.unterwegs.splice(0, 150).map((s) => [s.id, s.x, s.z, s.h, s.umkehr ? 1 : 0, s.stufe, s.takt]) }); }

  // ---------------------------------------------------------------- Nachrichten
  nimm(n) {
    if (this.wetterdateien.nimm(n)) return; if (n.t === "feld") return this.vergleicheFeld(n); if (n.kann || n.t === "runden") this.kann = n.kann;
    const T = {
      runden: () => { this.liste = n.liste; this.trittBei(); }, drin: () => this.betritt(n), piloten: () => { this.piloten = n.liste; this.leiter = n.leiter; },
      flieger: () => { for (const f of n.neu) this.mit.melde(f); }, fort: () => this.mit.fort(n.nr), anteil: () => { this.anteil = n.bots; this.stelleBots(); },
      baerte: () => this.nimmStellen(n.neu), halten: () => { for (const id of n.ids) { const s = this.stellen.get(id); if (s && s.bis < n.bis) s.bis = n.bis; } }, anfrage: () => { if (!this.anfragen.some((a) => a.id === n.id)) this.anfragen.push(n); }, anfrageWeg: () => { this.anfragen = this.anfragen.filter((a) => a.id !== n.id); },
      warte: () => { this.wartet = n.runde; }, absage: () => { this.wartet = null; this.sage(n.text); this.funk.oeffne(); }, fehler: () => { this.wartet = null; this.sage(n.text); },
      melde: () => this.zeile(null, n.text), funk: () => this.zeile(n.von, n.text), vorbei: () => this.verlassen("Die Runde ist zu Ende."), ersetzt: () => this.verlassen("Die Runde läuft jetzt in einem anderen Fenster."),
    }; T[n.t]?.(); this.zeige();
  }
  nimmStellen(L) { const S = L.map(([id, x, z, h, um, stufe, takt, bis]) => ({ id, x, z, h, umkehr: !!um, stufe, takt, bis })); for (const s of S) this.stellen.set(s.id, s); this.w.stellen(S); }
  betritt(n) {
    const neu = this.fassung?.id !== n.runde.id; this.fassung = n.runde; this.du = n.du; this.name = n.name; this.piloten = n.liste; this.leiter = n.leiter; this.wartet = null; this.anfragen = []; sessionStorage.removeItem(BEITRITT);
    if (neu) { this.stellen.clear(); this.wolken.clear(); this.wolkenZiel = null; this.unterwegs = []; this.wetterdateien.leeren(); Object.assign(this.felder, { gleich: 0, anders: 0, reihe: 0 }); this.felder.offen.clear(); } this.wetterdateien.kann = this.teiltWetter; this.mit.leeren(); for (const f of n.flieger) this.mit.melde(f); this.nimmStellen(n.baerte); this.meldeStellen(); this.bots.clear();
    if (this.flug) this.meldeFlug(); if (neu) { this.w.wechsle(true); this.sage(""); } else this.zeile(null, "Verbindung wieder da");
  }
  /** selbst gehen: beim Dienst abmelden (die anderen sehen den eigenen Schirm sofort nicht mehr), dann hier aufräumen */
  trenne() { if (!this.fassung) return; this.funk.verlasse(); this.verlassen("Runde verlassen."); if (!this.offenTafel) this.funk.schliesse(); }
  verlassen(text) { if (!this.fassung) return; this.fassung = null; this.wetterdateien.leeren(); this.mit.leeren(); this.anfragen = []; this.piloten = []; this.bots.clear(); this.anteil = 0; this.sage(text); if (this.flug) this.w.notiz(`${text} Du fliegst allein weiter.`, 8); this.w.wechsle(false); }

  // ---------------------------------------------------------------- Eigener Flug
  /** Flug beginnt: f wie in haupt.js, S Schirm, art: Kennung des Schirms */
  beginne(f, S, art) { this.flug = f; this.S = S; this.art = art; this.bots.clear(); this.meldeFlug(true); }
  meldeFlug(ab = false) { const F = this.S.d.farben; this.funk.sende({ t: "flieger", neu: [{ k: 0, ab, start: { gebiet: this.flug.startGebiet, ort: this.flug.startText }, bot: false, schirm: this.art, farben: F, helm: 0.1, jacke: this.du }] }); if (this.flug.gelandet) this.funk.sende({ t: "rechnet", an: false }); }
  gelandet() { this.gleich = 3; this.zeige(); this.funk.sende({ t: "rechnet", an: false }); this.funk.sende({ t: "fort", k: [...this.bots.values()] }); this.bots.clear(); this.anteil = 0; }
  beende() { if (!this.flug) return; this.flug = null; this.funk.sende({ t: "fort", k: [0, ...this.bots.values()] }); this.bots.clear(); this.anteil = 0; }
  stelleBots() { const s = this.flug?.schwarm; if (!s || this.flug.gelandet) return; s.anzahl = this.anteil; if (!s.alle.length && this.anteil) s.besetze(); }

  /** je Bild: Schirme der anderen nachführen, eigene Lagen senden (zehnmal je Sekunde, die Bots fünfmal; nach der Landung dreimal gleich, dann einmal je Sekunde). kurbelt: kreist der eigene Schirm? */
  takt(dt, kurbelt) {
    if (!this.fassung) return; const j = this.ms(), f = this.flug; this.mit.stelle(j, dt, (a) => { const h = this.w.H.hoehe(a.p.x, a.p.z); return h > -400 ? h : null; });
    this.akku += dt; if (!f || this.akku < 0.1) return; this.akku = Math.min(0.1, this.akku - 0.1); this.nr++; if (this.funk.stand !== "drin") return;
    const L = []; if (!f.gelandet || this.gleich-- > 0 || this.nr % 10 === 0) L.push([0, this.S, f.z, { v: f.gelandet ? { x: 0, y: 0, z: 0 } : dreh(f.z.qq, f.z.vb), steigen: f.gelandet ? 0 : f.vario, kurbelt, gelandet: f.gelandet, auto: !!f.auto }]);
    const da = new Set(), neu = []; if (!f.gelandet) for (const a of f.schwarm?.alle ?? []) {
      let k = this.bots.get(a); if (k == null) { const belegt = new Set(this.bots.values()); k = 1; while (belegt.has(k)) k++; if (k > 31) continue; this.bots.set(a, k); neu.push({ k, bot: true, schirm: a.id, farben: a.farben, helm: a.helm, jacke: a.nr % 7 }); }
      da.add(a); if ((this.nr + k) % 2 === 0) L.push([k, a.S, a.z, a]);
    }
    const weg = [...this.bots].filter(([a]) => !da.has(a)); if (weg.length) { for (const [a] of weg) this.bots.delete(a); this.funk.sende({ t: "fort", k: weg.map(([, k]) => k) }); } if (neu.length) this.funk.sende({ t: "flieger", neu });
    if (!L.length) return; const d = new DataView(new ArrayBuffer(2 + L.length * EINTRAG)); d.setUint8(0, 1); d.setUint8(1, L.length); L.forEach(([k, S, z, e], i) => schreibe(d, 2 + i * EINTRAG, this.du * 32 + k, j, S, z, e)); this.funk.sende(d);
  }

  // ---------------------------------------------------------------- Anzeige im Flug
  /** Liste der Freunde, dazu Namensschilder und Randpfeile (mitzeiger.js); kam: Kamera, z: eigener Zustand, kurs: eigener Kurs (°) */
  hud(jetzt, kam, z, kurs, sichtbar) {
    const L = sichtbar && this.fassung ? this.mit.piloten() : [], unten = (q) => { const e = this.q(q); return e && !e.hidden ? e.getBoundingClientRect().bottom : 0; }; if (jetzt >= this.tHud) this.hudOben = { l: Math.max(unten("#spalte"), unten("#werte"), L.length ? unten("#mitListe") : 0), r: Math.max(unten("#windfeld"), unten("#knoepfe")) };
    this.zeiger.zeige(L, kam, z.p, jetzt, this.hudOben);
    if (jetzt < this.tHud) return; this.tHud = jetzt + 250; const M = this.q("#mitListe"); M.hidden = !L.length; if (!L.length) return;
    const R = L.map((a) => ({ a, d: Math.hypot(a.p.x - z.p.x, a.p.z - z.p.z) })).sort((a, b) => a.d - b.d).slice(0, this.w.touch ? 4 : 7); while (M.children.length < R.length) { const e = el("div"); e.append(el("i"), el("b"), el("span"), el("em")); M.append(e); } while (M.children.length > R.length) M.lastChild.remove();
    R.forEach(({ a, d }, i) => {
      const [pf, n, t, s] = M.children[i].children, h = a.p.y - z.p.y; pf.style.transform = `rotate(${(Math.atan2(a.p.x - z.p.x, -(a.p.z - z.p.z)) * 57.2958 - kurs).toFixed(0)}deg)`; n.textContent = a.name; pf.style.borderBottomColor = a.kennfarbe;
      t.textContent = `${weit(d)} · ${h >= 0 ? "↑" : "↓"} ${Math.round(Math.abs(h) / 10) * 10} m`; const st = `${a.steigen >= 0.05 ? "+" : ""}${zahl(a.steigen, 1)}`; s.textContent = a.gelandet ? "gelandet" : a.kurbelt ? `kreist ${st}` : st; s.className = !a.gelandet && a.steigen > 0.3 ? "steigt" : "";
    });
  }
  zeile(von, text) {                                              // Funk und Meldungen: die letzten vier, jede zwölf Sekunden
    for (const F of [this.q("#mitFunk"), this.q("#pFunkBuch")]) { const e = el("div"); if (von) e.append(el("b", null, `${von}: `)); e.append(text); F.append(e); while (F.children.length > (F.id === "mitFunk" ? 4 : 12)) F.firstChild.remove(); if (F.id === "mitFunk") setTimeout(() => e.remove(), 12000); else F.scrollTop = 1e6; }
  }
  sprich(text) { const t = text.trim().slice(0, 80), j = performance.now(); if (!t || !this.drin || j < (this.tFunk || 0)) return false; this.tFunk = j + 1600; if (this.funk.sende({ t: "funk", text: t })) this.zeile("Du", t); return true; }
  /** Taste im Flug: J/N beantwortet die oberste Anfrage, 1–6 sind Funksprüche. true, wenn sie hier verbraucht ist */
  taste(code) {
    if (!this.drin) return false; const m = /^(?:Digit|Numpad)([1-6])$/.exec(code); if (m) { this.sprich(SPRUECHE[m[1] - 1]); return true; }
    if ((code === "KeyJ" || code === "KeyN") && this.anfragen.length && this.leiter === this.du) { this.antworte(this.anfragen[0], code === "KeyJ"); return true; } return false;
  }
  antworte(a, ja) { this.funk.sende({ t: "antwort", id: a.id, ja }); this.anfragen = this.anfragen.filter((b) => b !== a); this.zeige(); }

  // ---------------------------------------------------------------- Menü
  q(s) { return document.querySelector(s); }
  beitritt() { const id = new URLSearchParams(location.search).get("runde"); if (id && /^[0-9a-f]{4,20}$/.test(id)) { const u = new URL(location.href); u.searchParams.delete("runde"); history.replaceState(null, "", u); sessionStorage.setItem(BEITRITT, JSON.stringify({ id, bis: Date.now() + 9e5 })); } const b = JSON.parse(sessionStorage.getItem(BEITRITT) || "null"); return b && b.bis > Date.now() ? b : null; }
  baue() {
    const q = this.q; q("#rName").value = localStorage.getItem(NAME) || ""; q("#rName").addEventListener("input", () => { localStorage.setItem(NAME, q("#rName").value.trim()); this.zeige(); }); q("#rName").addEventListener("change", () => this.trittBei());
    q("#rundeAuf").onclick = q("#rbAuf").onclick = () => this.oeffne(); q("#rZu").onclick = () => this.schliesse(); q("#rundentafel").addEventListener("keydown", (e) => { e.stopPropagation(); if (e.code === "Escape") this.schliesse(); });
    q("#rNeu").onclick = () => { if (this.brauchtName()) return; const w = this.w.wetter(); if (w.vorhersage && !this.teiltWetter) return this.sage("Dieser Rundendienst kann das Wetter von heute und morgen noch nicht weiterreichen. Nimm einen vergangenen Tag oder stell das Wetter selbst ein."); this.funk.sende({ t: "erstelle", name: this.eigen(), gebiet: this.w.gebiet, ort: this.w.ort(), wetter: w, bots: +q("#rBots").value, offen: q("#rOffen").checked, kraft: this.funk.kraft }); };
    q("#rVerlassen").onclick = q("#rbVerlassen").onclick = () => this.trenne(); q("#rLink").onclick = () => this.teile(); q("#rFertig").onclick = () => this.schliesse(); q("#rKarte").onclick = () => { this.schliesse(); this.w.zeigeKarte(); }; q("#rZurueck").onclick = () => { this.funk.sende({ t: "zuruecknehmen" }); this.wartet = null; this.zeige(); };
    for (const id of ["#rJederDarf", "#pJederDarf"]) q(id).addEventListener("change", (e) => { this.funk.sende({ t: "offen", an: e.target.checked }); this.fassung.offen = e.target.checked; this.zeige(); });
    const S = q("#pSprueche"); SPRUECHE.forEach((t, i) => { const b = el("button", null, t); b.title = `Taste ${i + 1}`; b.onclick = () => this.sprich(t); S.append(b); }); const F = q("#pFunkText"); F.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); if (this.sprich(F.value)) F.value = ""; } }); q("#pFunkAb").onclick = () => { if (this.sprich(F.value)) F.value = ""; };
    q("#anfrageJa").onclick = () => this.anfragen[0] && this.antworte(this.anfragen[0], true); q("#anfrageNein").onclick = () => this.anfragen[0] && this.antworte(this.anfragen[0], false);
    setInterval(() => { if (this.drin && (!q("#menue").hidden || !q("#pausemenue").hidden)) this.zeige(); }, 3000);
  }
  eigen() { return this.q("#rName").value.trim(); }
  brauchtName() { if (this.eigen()) return false; this.sage("Wie heißt du? Bitte zuerst einen Namen eintragen."); this.q("#rName").focus(); return true; }
  sage(text) { this.hinweis = text; const h = this.q("#rHinweis"); h.textContent = text || ""; h.hidden = !text; }
  oeffne() { this.offenTafel = true; this.q("#rundentafel").hidden = false; this.sage(""); this.funk.oeffne(); this.zeige(); }
  schliesse() { this.offenTafel = false; this.q("#rundentafel").hidden = true; if (!this.drin && !this.wartet) this.funk.schliesse(); }
  /** Mitfliegen: andere Gegend → Seite mit diesem Gebiet neu laden, der Beitritt ist gemerkt */
  frage(r) {
    if (this.brauchtName()) return; sessionStorage.setItem(BEITRITT, JSON.stringify({ id: r.id, bis: Date.now() + 9e5 })); if (r.gebiet !== this.w.gebiet) { this.sage("Gebiet wird geladen …"); return this.w.waehleGebiet(r.gebiet); }
    this.gefragt = r.id; this.funk.sende({ t: "anfragen", runde: r.id, name: this.eigen(), kraft: this.funk.kraft });
  }
  trittBei() {                                                      // über den Link gekommen oder nach dem Gebietswechsel
    const b = this.beitritt(); if (!b || this.drin || this.wartet || this.gefragt === b.id) return; const r = this.liste.find((l) => l.id === b.id);
    if (!r) { if (this.funk.stand === "offen") { sessionStorage.removeItem(BEITRITT); this.sage("Diese Runde gibt es nicht mehr."); } return; } if (!this.eigen()) return this.sage(`Einladung zu „${r.name}“: Trag deinen Namen ein, dann geht es los.`); this.frage(r);
  }
  async teile() {
    const u = new URL(location.href.split(/[?#]/)[0]); u.searchParams.set("runde", this.fassung.id); const b = this.q("#rLink");
    try { if (this.w.touch && navigator.share) await navigator.share({ title: "Gleitschirm", text: `Flieg mit: ${this.fassung.name}`, url: u.href }); else { await navigator.clipboard.writeText(u.href); b.textContent = "Link kopiert"; setTimeout(() => { b.textContent = "Freunde einladen"; }, 2500); } }
    catch (e) { if (e?.name !== "AbortError") this.sage(`Link zum Weitergeben: ${u.href}`); }
  }
  /** „Kössen und Chiemgau, Unterberghorn 1 und 2“ und die Uhrzeit des Starts */
  startWort(s) { const g = this.w.gebiete[s.gebiet]?.split(" (")[0]; return `${s.ort}${g && !/neben/.test(s.ort) ? ` (${g})` : ""}${s.uhr != null ? `, ${uhr(this.wetter.zeit + s.uhr / 3.6e6)} Uhr` : ""}`; }
  /** Startort in der Luft: neben diesem Freund (oder null: am Startplatz) */
  neben() { const nr = this.q("#rNeben").value; return this.drin && nr !== "" ? this.mit.piloten().find((a) => String(a.id) === nr && !a.gelandet) ?? null : null; }
  zeige() {
    const q = this.q, F = this.funk, drin = this.fassung, leiter = drin && this.leiter === this.du, da = this.piloten.filter((p) => p.da);
    q("#rWahl").hidden = !!drin || !!this.wartet; q("#rWarten").hidden = !this.wartet; q("#rDrin").hidden = !drin; if (this.wartet) q("#rWarteText").textContent = `Anfrage an „${this.wartet}“ ist unterwegs. Sobald jemand zustimmt, bist du dabei.`;
    q("#rStand").textContent = { verbindet: "Verbinde …", fehlt: "Der Dienst für gemeinsame Flüge antwortet gerade nicht.", weg: "Verbindung weg, ich versuche es wieder …" }[F.stand] || ""; q("#rStand").hidden = !q("#rStand").textContent; q("#rNeu").disabled = F.stand !== "offen";
    if (!drin) {
      const L = q("#rListe"); L.textContent = ""; for (const r of this.liste) {
        const e = el("div", "rZeile"), t = el("div"); t.append(el("b", null, r.name), el("span", null, `${r.ort || this.w.gebiete[r.gebiet] || r.gebiet} · ${uhr(r.wetter.zeit + r.uhr / 3.6e6)} Uhr${r.wetter.datum ? `, Wetter vom ${r.wetter.datum.split("-").reverse().map(Number).join(".")}` : ""} · ${r.piloten === 1 ? "eine Person" : `${r.piloten} Leute`}${r.bots ? ` und ${r.bots} andere Schirme` : ""}`));
        const b = el("button", null, r.piloten >= r.max ? "voll" : r.offen ? "Mitfliegen" : "Anfragen"); b.disabled = r.piloten >= r.max || !(r.gebiet in this.w.gebiete); b.onclick = () => this.frage(r); e.append(t, b); L.append(e);
      } if (!this.liste.length && F.stand === "offen") L.append(el("p", "grau", "Gerade fliegt niemand. Eröffne eine Runde und schick deinen Freunden den Link."));
    }
    q("#rundenband").hidden = !drin; if (drin) {
      const text = `${uhr(this.zeit())} Uhr · ${da.length === 1 ? "nur du" : `${da.length} dabei`}`; q("#rbText").textContent = drin.name; q("#rbZahl").textContent = `${text}${F.stand === "weg" ? " · Verbindung weg …" : ""}`; q("#rDrinName").textContent = drin.name; q("#rDrinText").textContent = `${drin.ort} · ${text}${drin.bots ? ` · ${drin.bots} andere Schirme` : ""}`;
      for (const id of ["#rPiloten", "#pPiloten"]) { const P = q(id); P.textContent = ""; for (const p of this.piloten) { const a = this.mit.piloten().find((b) => b.id >> 5 === p.nr); const ich = p.nr === this.du, e = el("li", p.da ? "" : "grau", `${p.name}${ich ? " (du)" : ""}${p.nr === this.leiter ? " · leitet" : ""}${!p.da ? " · Verbindung weg" : (ich ? this.flug : a)?.gelandet ? " · gelandet" : a || p.start || (ich && this.flug) ? " · fliegt" : " · noch im Menü"}`); if (p.da && p.start) e.append(el("small", null, `gestartet: ${this.startWort(p.start)}${a ? ` · jetzt ${a.gelandet ? "" : `${flugWort(a)}, `}${this.w.wo(a.p)}` : ""}`)); P.append(e); } }
      const N = q("#rNeben"), alt = N.value; if (document.activeElement !== N) { N.textContent = ""; N.append(new Option("am gewählten Startplatz", "")); for (const a of this.mit.piloten()) if (!a.gelandet) N.append(new Option(`in der Luft neben ${a.name} (${Math.round(a.p.y / 10) * 10} m)`, a.id)); N.value = [...N.options].some((o) => o.value === alt) ? alt : ""; q("#rNebenFeld").hidden = N.options.length < 2; }
      for (const id of ["#rJederDarf", "#pJederDarf"]) { q(id).checked = drin.offen; q(id).parentElement.hidden = !leiter; }
    }
    q("#pRunde").hidden = q("#pVerlassen").hidden = !drin; const a = leiter ? this.anfragen[0] : null; q("#anfrage").hidden = !a; if (a) q("#anfrageText").textContent = `${a.name} möchte mitfliegen`;
  }
}
