// betrachter.js – das Flugbuch: gespeicherte Flüge und geladene IGC-Dateien ansehen und bis zu sechs nebeneinander vergleichen. Die Spuren liegen auf der
// 3D-Karte (karte3d.js, „Aufsatz“ mit der Art „buch“), darunter Kurven, Werte am Fadenkreuz und Auswertung. Alle Flüge laufen auf derselben Achse:
// Zeit seit dem Start (gemeinsamer Startschuss), Uhrzeit (gleiche Thermik) oder geflogener Weg. Dateien bleiben im Browser.
import { liesIGC, werteAus } from "./kern/flugdatei.js";
import { steigFarbe } from "./instrument.js";
import { ladeHerunter, dateiname } from "./flugspeicher.js";
import { Kurven, GROESSEN, ACHSEN, stelle, zahl } from "./kurven.js";

const FARBEN = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23"], MONAT = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"], ROSE = ["N", "NO", "O", "SO", "S", "SW", "W", "NW"];
const el = (art, klasse, text) => { const e = document.createElement(art); if (klasse) e.className = klasse; if (text != null) e.textContent = text; return e; }, nn = (n) => String(n).padStart(2, "0"), klemme = (v, a, b) => Math.min(b, Math.max(a, v));
const dauer = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}:${nn(Math.floor(s / 60) % 60)} h` : `${Math.floor(s / 60)} min`), SCHIRM = '<svg viewBox="-16 -16 32 32"><path d="M-14 3 Q-9 -8 0 -9 Q9 -8 14 3 Q7 -2 0 -2.5 Q-7 -2 -14 3Z" fill="currentColor" stroke="#000" stroke-width="1.6"/><path d="M0 -15 L3.4 -9.6 L-3.4 -9.6Z" fill="currentColor" stroke="#000" stroke-width="1.2"/></svg>';
const ortszeit = (k) => new Date(k.beginn + k.versatz * 3600e3), rgb = (v) => steigFarbe(v).match(/\d+/g).map((q) => q / 255);
const wann = (k) => { const d = ortszeit(k), z = `${d.getUTCHours()}:${nn(d.getUTCMinutes())}`; return k.sim ? `${MONAT[d.getUTCMonth()]}, ${z} Uhr` : `${d.getUTCDate()}.${d.getUTCMonth() + 1}.${d.getUTCFullYear()}, ${z} Uhr`; };

export class Betrachter {
  /** w: { feld, karte: Karte3D, speicher: Flugspeicher, touch, orte: [{ name, lat, lon }], zu(): wurde geschlossen } */
  constructor(w) {
    this.w = w; this.art = "buch"; this.offen = false; this.da = []; this.aktiv = null; this.u = 0; this.laeuft = false; this.folgt = false; this.marken = []; this.reiter = "kurven"; const q = this.q = (s) => w.feld.querySelector(s);
    this.kurven = new Kurven(q("#fbKurven"), (x) => { this.u = x; }); q("#fbY").append(...Object.entries(GROESSEN).map(([id, g]) => new Option(g.name, id))); q("#fbX").append(...Object.entries(ACHSEN).map(([id, a]) => new Option(a.name, id)));
    this.schmal = matchMedia("(max-width: 1000px), (max-height: 520px)"); this.schmal.addEventListener("change", () => this.stelleGroesse()); q("#fbY").value = this.schmal.matches ? "hoehe" : "vario";
    q("#fbY").onchange = () => this.stelleGroesse(); q("#fbX").onchange = () => this.stelleAchse(q("#fbX").value); q("#fbZu").onclick = () => this.schliesse(); q("#fbFluege").onclick = () => { q("#fbListe").hidden = !q("#fbListe").hidden; };
    q("#fbLade").onclick = () => q("#fbDatei").click(); q("#fbDatei").onchange = async () => { const l = [...q("#fbDatei").files]; q("#fbDatei").value = ""; await this.nimmDateien(l); };
    q("#fbSpiel").onclick = () => this.spiele(!this.laeuft); q("#fbGanz").onclick = () => { this.folgt = false; this.ganz(); }; q("#fbFolge").onclick = () => { this.folgt = !this.folgt; this.stelleKnoepfe(); if (this.folgt) { w.karte.geschoben = false; w.karte.soll.a = Math.min(w.karte.soll.a, 9000); } };
    q("#fbKlein").onclick = () => { w.feld.classList.toggle("klein"); this.stelleKnoepfe(); }; for (const b of w.feld.querySelectorAll("[data-r]")) b.onclick = () => { this.reiter = b.dataset.r; this.stelleReiter(); };
    addEventListener("keydown", (e) => { if (!this.offen || e.target.closest?.("input, select, button")) return; if (e.code === "Space") { e.preventDefault(); this.spiele(!this.laeuft); } });
    addEventListener("dragover", (e) => { if (this.offen) { e.preventDefault(); w.feld.classList.add("drueber"); } }); addEventListener("dragleave", (e) => { if (!e.relatedTarget) w.feld.classList.remove("drueber"); });
    addEventListener("drop", (e) => { if (!this.offen) return; e.preventDefault(); w.feld.classList.remove("drueber"); this.nimmDateien([...e.dataTransfer.files]); });
  }

  // ---- auf und zu
  /** id: diesen Flug gleich zeigen, sonst den zuletzt gespeicherten */
  async oeffne(id = null) {
    if (this.offen) return; this.offen = true; this.w.feld.hidden = false; this.meldung(""); this.stelleReiter(); this.stelleKnoepfe(); this.w.karte.oeffne(this);
    const l = await this.liste(); if (!this.offen) return; this.q("#fbListe").hidden = this.schmal.matches && l.length > 0; const erst = id ?? (this.da.length ? null : l[0]?.id); if (erst && !this.da.some((d) => d.id === erst)) await this.zeige(erst); else if (erst) this.waehle(erst);
  }
  schliesse() { if (!this.offen) return; this.offen = false; this.laeuft = false; this.w.feld.hidden = true; if (this.w.karte.aufsatz === this) this.w.karte.schliesse(); this.w.zu(); }
  beiSchliessen() { this.marken = []; this.gitter = false; if (this.offen) this.schliesse(); }
  meldung(t, schlimm = false) { const h = this.q("#fbHinweis"); h.textContent = t; h.hidden = !t; h.classList.toggle("schlimm", schlimm); clearTimeout(this.tMeldung); if (t) this.tMeldung = setTimeout(() => { h.hidden = true; }, 9000); }
  get frei() { return !!this.aktiv?.draussen; }                                 // Flug außerhalb der Insel: Die Kamera darf hinaus
  grund() { return this.aktiv?.draussen ? this.aktiv.f.wert.hMin : null; }
  rand() { const u = this.q("#fbUnten").getBoundingClientRect(), l = this.q("#fbListe").getBoundingClientRect(); return { l: this.schmal.matches || !l.width ? 0 : l.right, r: 0, o: 48, u: u.height ? innerHeight - u.top : 0 }; }

  // ---- Flugliste
  async liste() {
    const L = this.q("#fbListe"); let l = []; try { l = await this.w.speicher.liste(); } catch (e) { console.warn("Flugbuch", e); this.meldung("Dieser Browser erlaubt hier keinen Speicher – IGC-Dateien lassen sich trotzdem ansehen.", true); }
    const alle = [...this.da.filter((d) => !l.some((k) => k.id === d.id)).map((d) => ({ ...d.eck, id: d.id, lose: true })), ...l]; L.textContent = "";
    if (!alle.length) { L.append(el("p", "leer", "Noch kein Flug. Jeder Flug ab einer Minute landet von selbst hier. Eigene IGC-Dateien kannst du oben laden oder ins Fenster ziehen – sie bleiben auf diesem Gerät.")); }
    for (const k of alle) {
      const d = this.da.find((q) => q.id === k.id), z = el("div", `fbFlug${d ? " an" : ""}${d && d === this.aktiv ? " aktiv" : ""}`), auf = el("button", "fbWahl"), t = el("span"); if (d) z.style.setProperty("--f", d.farbe); auf.title = d ? "Ausblenden" : "Dazunehmen"; auf.setAttribute("aria-pressed", !!d);
      t.append(el("b", null, this.titel(k)), el("small", null, `${wann(k)} · ${dauer(k.dauer)} · ${k.km >= 10 ? Math.round(k.km) : zahl(k.km, 1)} km`), el("small", "leise", [k.sim ? "Simulation" : "echter Flug", k.schirm, k.sim ? null : k.pilot].filter(Boolean).join(" · "))); auf.append(el("i"), t); auf.onclick = () => (d ? this.nimmWeg(k.id) : this.zeige(k.id)); z.append(auf);
      const mehr = el("div", "fbMehr"), laden = el("button", null, "Datei"), weg = el("button", null, "Löschen"); laden.title = "IGC-Datei herunterladen"; laden.onclick = async () => { const f = d?.f ?? await this.w.speicher.hole(k.id).catch(() => null); if (f) ladeHerunter(dateiname(f), d?.text ?? await this.w.speicher.text(k.id)); };
      weg.onclick = async () => { if (weg.dataset.sicher !== "1") { weg.dataset.sicher = "1"; weg.textContent = "Wirklich?"; setTimeout(() => { weg.dataset.sicher = ""; weg.textContent = "Löschen"; }, 4000); return; } if (!k.lose) await this.w.speicher.loesche(k.id); this.nimmWeg(k.id); }; mehr.append(laden, weg); z.append(mehr); L.append(z);
    }
    this.alle = alle; return alle;
  }
  titel(k) { if (k.ort) return k.ort; const d = ortszeit(k); return k.sim ? "Flug" : `Flug vom ${d.getUTCDate()}.${d.getUTCMonth() + 1}.${d.getUTCFullYear()}`; }
  async nimmDateien(dateien) {
    let gut = 0; const schlecht = []; for (const d of dateien) {
      try {
        if (d.size > 4e7) throw new Error("zu groß"); const b = await d.arrayBuffer(); let text; try { text = new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { text = new TextDecoder("windows-1252").decode(b); }
        const f = werteAus(liesIGC(text)); if (!f.kopf.ort) f.kopf.ort = this.naechsterOrt(f) ?? ""; let id; try { id = await this.w.speicher.lege(f, text); } catch { id = `lose-${d.name}-${d.size}`; } await this.zeige(id, f, text); gut++;
      } catch (e) { console.warn(d.name, e); schlecht.push(d.name); }
    }
    if (schlecht.length) this.meldung(`Nicht lesbar: ${schlecht.slice(0, 3).join(", ")}${schlecht.length > 3 ? " …" : ""} – ist das eine IGC-Datei?`, true); else if (gut > 1) this.meldung(`${gut} Flüge geladen.`); await this.liste();
  }
  naechsterOrt(f) { let best = null, d0 = 2.5; const i = f.von, c = Math.cos(f.lat[i] * Math.PI / 180); for (const o of this.w.orte) { const d = 111.2 * Math.hypot(o.lat - f.lat[i], (o.lon - f.lon[i]) * c); if (d < d0) { d0 = d; best = o; } } return best?.name; }

  // ---- Auswahl
  async zeige(id, f = null, text = null) {
    if (this.da.some((d) => d.id === id)) { this.waehle(id); return; } if (this.da.length >= FARBEN.length) { this.meldung("Sechs Flüge auf einmal sind genug – blende erst einen aus."); return; }
    try { if (!f) { f = await this.w.speicher.hole(id); const k = this.alle?.find((q) => q.id === id); if (!f.kopf.ort) f.kopf.ort = k?.ort || this.naechsterOrt(f) || ""; } } catch (e) { console.warn(e); this.meldung("Dieser Flug lässt sich nicht öffnen.", true); return; }
    if (!this.offen || this.da.some((d) => d.id === id)) return; const platz = FARBEN.findIndex((_, i) => !this.da.some((d) => d.platz === i)), k = { pilot: f.kopf.pilot, schirm: f.kopf.schirm, ort: f.kopf.ort, sim: f.kopf.sim, beginn: f.kopf.tag + f.t[f.von] * 1000, versatz: f.kopf.versatz, dauer: f.wert.dauer, km: Math.max(f.wert.wertung.frei.km, f.wert.wertung.dreieck.km) };
    const erster = !this.da.length; this.da.push({ id, f, text, platz, farbe: FARBEN[platz], eck: k, name: this.titel(k), X: ACHSEN[this.kurven.achse].x(f) }); this.da.sort((a, b) => a.platz - b.platz); this.lage(this.da.find((d) => d.id === id)); this.waehle(id, true);
    if (erster) this.u = this.kurven.ganz[0]; await this.liste();
  }
  nimmWeg(id) { const war = this.aktiv?.id === id; this.da = this.da.filter((d) => d.id !== id); if (war) this.aktiv = this.da[0] ?? null; if (!this.da.length) this.spiele(false); this.neu(); this.liste(); }
  waehle(id, hin = false) { this.aktiv = this.da.find((d) => d.id === id) ?? null; this.neu(); if (hin) this.ganz(); for (const z of this.q("#fbListe").children) z.classList.toggle("aktiv", false); this.liste(); }
  /** kurze, eindeutige Namen: ohne Klammer, gleiche Plätze mit Abflugzeit */
  benenne() { const kurz = (d) => this.titel(d.eck).replace(/\s*\(.*\)$/, ""), zeit = (d) => ACHSEN.uhr.kurz((d.f.t[d.f.von] + d.f.kopf.versatz * 3600) % 86400); for (const d of this.da) { const g = this.da.filter((q) => kurz(q) === kurz(d)), z = g.filter((q) => zeit(q) === zeit(d)); d.name = kurz(d) + (g.length > 1 ? ` ${zeit(d)}` : "") + (z.length > 1 ? ` (${z.indexOf(d) + 1})` : ""); } }
  neu() { this.benenne(); this.spurNeu = true; this.stelleGroesse(); this.schluessel(); this.auswertung(); this.tWerte = 0; }
  stelleGroesse() { const g = this.q("#fbY").value, eng = this.schmal.matches; this.kurven.setze({ groessen: eng || g === "hoehe" ? [g] : ["hoehe", g], fluege: this.da.map((d) => ({ f: d.f, X: d.X, farbe: d.farbe, aktiv: d === this.aktiv })) }); this.tWerte = 0; this.schluessel(); }
  /** andere Achse: der Zeiger bleibt an derselben Stelle des gewählten Flugs */
  stelleAchse(a) { const d = this.aktiv, i = d ? stelle(d.X, this.u) : 0; for (const q of this.da) q.X = ACHSEN[a].x(q.f); this.kurven.setze({ achse: a, fluege: [] }); this.stelleGroesse(); this.u = d ? d.X[klemme(i, d.f.von, d.f.bis)] : 0; }
  stelleKnoepfe() { const s = this.q("#fbSpiel"); s.textContent = this.laeuft ? "❚❚" : "▶"; s.title = this.laeuft ? "Anhalten (Leertaste)" : "Abspielen (Leertaste)"; this.q("#fbFolge").classList.toggle("an", this.folgt); this.q("#fbKlein").textContent = this.w.feld.classList.contains("klein") ? "▴" : "▾"; }
  stelleReiter() { this.w.feld.dataset.reiter = this.reiter; for (const b of this.w.feld.querySelectorAll("[data-r]")) b.classList.toggle("an", b.dataset.r === this.reiter); this.tWerte = 0; this.spurNeu = true; }
  spiele(an) { this.laeuft = an && this.da.length > 0; this.kurven.laeuft = this.laeuft; if (this.laeuft && this.u >= this.kurven.ganz[1] - 1e-6) this.u = this.kurven.ganz[0]; this.stelleKnoepfe(); }

  // ---- je Bild
  schritt(dt, jetzt) {
    if (!this.offen) return; const K = this.kurven; if (this.laeuft) {
      const v = +this.q("#fbTempo").value * dt; if (K.achse !== "weg") this.u += v; else { const d = this.aktiv, i = klemme(stelle(d.X, this.u), 1, d.f.n - 1); this.u += Math.max(0.002, d.f.k.grund[i] / 1000) * v; }
      if (this.u >= K.ganz[1]) { this.u = K.ganz[1]; this.spiele(false); } K.folge(this.u);
    }
    K.zeiger = this.u; K.zeichne(); if (jetzt > (this.tWerte || 0)) { this.tWerte = jetzt + 120; this.werte(); }
  }
  /** Stelle des Flugs am Zeiger: { i, k (Anteil zum nächsten Punkt), vor, nach } */
  bei(d) { const { f, X } = d, vor = this.u < X[f.von], nach = this.u > X[f.bis], j = klemme(stelle(X, this.u), f.von + 1, f.bis), i = j - 1; return { i, j, k: klemme((this.u - X[i]) / (X[j] - X[i] || 1), 0, 1), vor, nach }; }

  // ---- Werte und Auswertung
  schluessel() {                                                                // Farbschlüssel: wer ist wer, dazu der abgelesene Wert der gewählten Größe
    const S = this.q("#fbSchluessel"); S.textContent = ""; for (const d of this.da) { const b = el("button", d === this.aktiv ? "an" : ""); b.style.setProperty("--f", d.farbe); b.append(el("i"), el("span", null, d.name), el("b")); b.onclick = () => this.waehle(d.id, true); b.title = `${d.name}, ${wann(d.eck)}`; S.append(b); d.chip = b.lastElementChild; }
  }
  werte() {
    const g = this.q("#fbY").value, setze = (e, t) => { if (e.textContent !== t) e.textContent = t; }; setze(this.q("#fbZeit"), this.da.length ? ACHSEN[this.kurven.achse].text(this.u) : "");
    const st = this.da.map((d) => ({ d, s: this.bei(d) })), lies = (d, s, n) => { const q = d.f.k[n], D = GROESSEN[n]; if (!q) return "–"; const v = q[s.k > 0.5 ? s.j : s.i]; return v !== v ? "–" : `${zahl(v * (D.f ?? 1), D.n, D.plus)}${D.einheit ? ` ${D.einheit}` : ""}`; };
    for (const { d, s } of st) if (d.chip) setze(d.chip, s.vor || s.nach ? "" : lies(d, s, g));
    const T = this.q("#fbWerte"); if (!T.clientWidth) return; const uhr = (d, s) => ACHSEN.uhr.text((d.f.t[s.i] + d.f.kopf.versatz * 3600) % 86400), seit = (d, s) => ACHSEN.start.text(Math.max(0, d.f.t[s.i] - d.f.t[d.f.von]));
    const zeilen = [["Uhrzeit", uhr], ["Flugzeit", seit], ...["hoehe", "agl", "vario", "grund", "fahrt", "gleit"].map((n) => [GROESSEN[n].name.replace("Höhe über Grund", "über Grund").replace("Fahrt über Grund", "Fahrt Grund").replace("Fahrt in der Luft", "Fahrt Luft").replace("Gleitzahl über Grund", "Gleitzahl"), (d, s) => lies(d, s, n), n]),
      ["Wind", (d, s) => { const w = d.f.k.wind, a = d.f.k.windAus; if (!w) return "–"; return `${zahl(w[s.i] * 3.6)} km/h${a ? ` ${ROSE[Math.round(a[s.i] / 45) % 8]}` : ""}`; }, "wind"], ["Weg", (d, s) => lies(d, s, "weg")], ["Bremsen", (d, s) => (d.f.k.bremseL ? `${zahl(d.f.k.bremseL[s.i] * 100)} | ${zahl(d.f.k.bremseR[s.i] * 100)} %` : "–"), "bremseL"], ["Autopilot", (d, s) => (d.f.k.auto ? (d.f.k.auto[s.i] ? "an" : "aus") : "–"), "auto"]]
      .filter(([, , n]) => !n || this.da.some((d) => d.f.k[n])); this.tabelle(T, zeilen.map(([n, w]) => [n, st.map(({ d, s }) => (s.vor ? "–" : s.nach ? (n === "Uhrzeit" ? "gelandet" : "–") : w(d, s)))]));
  }
  auswertung() {
    const W = (f) => (d) => f(d.f.wert, d.f), z = [["Abheben", W((w, f) => ACHSEN.uhr.kurz((f.t[f.von] + f.kopf.versatz * 3600) % 86400)), null], ["Flugzeit", W((w) => dauer(w.dauer)), W((w) => w.dauer)], ["Größte Höhe", W((w) => `${zahl(w.hMax)} m`), W((w) => w.hMax)], ["Höhengewinn", W((w) => `${zahl(w.gewinn)} m`), W((w) => w.gewinn)], ["Bestes Steigen (20 s)", W((w) => `${zahl(w.bestes, 1)} m/s`), W((w) => w.bestes)], ["Stärkstes Sinken (20 s)", W((w) => `${zahl(w.schlechtestes, 1)} m/s`), null],
      ["Gekreist", W((w) => `${Math.round(100 * w.kurbelZeit / Math.max(1, w.dauer))} %`), null], ["Steigen im Kreis", W((w) => (w.kurbelSteigen === w.kurbelSteigen ? `${zahl(w.kurbelSteigen, 1, true)} m/s` : "–")), W((w) => w.kurbelSteigen)], ["Geflogener Weg", W((w) => `${zahl(w.weg / 1000, 1)} km`), W((w) => w.weg)], ["Schnitt über Grund", W((w) => `${zahl(w.schnitt, 1)} km/h`), W((w) => w.schnitt)],
      ["Freie Strecke", W((w) => `${zahl(w.wertung.frei.km, 1)} km`), W((w) => w.wertung.frei.km)], ["Flaches Dreieck", W((w) => (w.wertung.dreieck.km > 1 ? `${zahl(w.wertung.dreieck.km, 1)} km` : "–")), W((w) => w.wertung.dreieck.km)], ["FAI-Dreieck", W((w) => (w.wertung.fai.km > 1 ? `${zahl(w.wertung.fai.km, 1)} km` : "–")), W((w) => w.wertung.fai.km)]];
    this.tabelle(this.q("#fbAuswertung"), z.map(([n, t, w]) => { const v = w ? this.da.map(w) : [], m = Math.max(...v.filter((x) => x > 0)); return [n, this.da.map(t), this.da.length > 1 && w ? v.map((x) => x === m) : null]; }), "a");
  }
  tabelle(T, zeilen, art = "w") {
    const stand = `${art}${this.da.map((d) => d.id + d.name + (d === this.aktiv)).join()}/${zeilen.length}`; let t = T.firstElementChild; if (T.dataset.stand !== stand || !t) {
      T.dataset.stand = stand; T.textContent = ""; if (!this.da.length) return; t = el("table"); const k = el("tr"); k.append(el("th")); for (const d of this.da) { const h = el("th", d === this.aktiv ? "an" : ""); h.style.setProperty("--f", d.farbe); h.append(el("i"), el("span", null, d.name)); h.title = `${d.name}, ${wann(d.eck)}`; k.append(h); } t.append(k); for (const [n] of zeilen) { const r = el("tr"); r.append(el("th", null, n), ...this.da.map(() => el("td"))); t.append(r); } T.append(t);
    }
    if (!this.da.length) return; zeilen.forEach(([, w, best], i) => { const r = t.children[i + 1]; w.forEach((v, j) => { const c = r.children[j + 1]; if (c.textContent !== v) c.textContent = v; c.classList.toggle("best", !!best?.[j]); }); });
  }

  // ---- Karte
  lage(d) {                                                                     // Kartenlage; ohne Insel später
    const I = this.w.karte.insel; if (!I || !d || d.orte) return; const { f } = d, m = Math.max(1, Math.ceil((f.bis - f.von) / 5000)), l = []; for (let i = f.von; i <= f.bis; i += m) l.push({ ...I.geoZuOrt(f.lat[i], f.lon[i]), y: f.h[i], i }); if (l.at(-1).i !== f.bis) l.push({ ...I.geoZuOrt(f.lat[f.bis], f.lon[f.bis]), y: f.h[f.bis], i: f.bis });
    d.orte = l; const X = l.map((o) => o.x), Z = l.map((o) => o.z); d.box = { x0: Math.min(...X), x1: Math.max(...X), z0: Math.min(...Z), z1: Math.max(...Z) }; const x = (d.box.x0 + d.box.x1) / 2, z = (d.box.z0 + d.box.z1) / 2; d.draussen = Math.hypot(x, z) > I.randBei(x, z);
  }
  beiOeffnen() { this.marken = []; this.gitter = false; this.spurNeu = true; for (const d of this.da) this.lage(d); const K = this.w.karte; if (this.da.length) { this.ganz(); Object.assign(K.ist, K.soll, { a: K.soll.a * 2.2, n: 0.95 }); } else K.ganz(true); }
  ganz() {
    const K = this.w.karte, a = this.aktiv; if (!K.insel || !a) return; this.lage(a); const b = { ...a.box }; for (const d of this.da) { this.lage(d); if (d === a || d.draussen !== a.draussen || Math.hypot(d.box.x0 - a.box.x0, d.box.z0 - a.box.z0) > 60000) continue; b.x0 = Math.min(b.x0, d.box.x0); b.x1 = Math.max(b.x1, d.box.x1); b.z0 = Math.min(b.z0, d.box.z0); b.z1 = Math.max(b.z1, d.box.z1); }
    // Abstand so, dass alle Ecken des Kastens im freien Teil des Bilds liegen (Blick nach Norden, Neigung n)
    const R = this.rand(), T = Math.tan(17 * Math.PI / 180), fb = 0.9 * Math.max(0.2, (innerWidth - R.l - R.r) / innerWidth) * T * innerWidth / innerHeight, fh = 0.82 * Math.max(0.2, (innerHeight - R.u - R.o) / innerHeight) * T, n = 0.86, dx = (b.x1 - b.x0) / 2 + 700, dz = (b.z1 - b.z0) / 2 + 700; let weit = 5000;
    for (const z of [-dz, dz]) for (const y of [-600, 2200]) { const tief = y * Math.sin(n) + z * Math.cos(n); weit = Math.max(weit, dx / fb + tief, Math.abs(y * Math.cos(n) - z * Math.sin(n)) / fh + tief); }
    Object.assign(K.soll, { x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, a: weit, n, g: Math.round(K.ist.g / (2 * Math.PI)) * 2 * Math.PI }); K.geschoben = false;
  }
  bild(dt, jetzt) {
    const K = this.w.karte, L = K.linien; if (this.spurNeu) { this.spurNeu = false; this.zeichneSpuren(K); }
    const da = new Set(); for (const d of this.da) {
      this.lage(d); const s = this.bei(d), { f } = d, I = K.insel, a = I.geoZuOrt(f.lat[s.i], f.lon[s.i]), b = I.geoZuOrt(f.lat[s.j], f.lon[s.j]), o = { x: a.x + (b.x - a.x) * s.k, z: a.z + (b.z - a.z) * s.k, y: f.h[s.i] + (f.h[s.j] - f.h[s.i]) * s.k }, id = `b${d.platz}`; da.add(id); let m = K.marken.get(id)?.e;
      if (!m) { m = el("div", "marke flieger"); m.innerHTML = SCHIRM; m.append(el("span")); this.marken.push(id); } m.style.color = d.farbe; m.classList.toggle("aktiv", d === this.aktiv); m.style.opacity = s.vor || s.nach ? 0.55 : 1; const t = `${this.da.length > 1 ? `${d.name} · ` : ""}${zahl(o.y)} m`; if (m.lastElementChild.textContent !== t) m.lastElementChild.textContent = t;
      const kurs = f.k.kurs ?? f.k.spur; K.setzeMarke(id, m, o.x, o.z, o.y, { kurs: kurs[s.i], frei: true }); if (d === this.aktiv) { d.jetzt = o; const g = this.grund() ?? I.hoehe(o.x, o.z); if (jetzt > (this.tLot || 0)) { this.tLot = jetzt + 60; L.setze("lot", [o, { ...o, y: g }], { farbe: "#ffffff", breite: 2, deck: 0.8 }); } }
    }
    for (const id of this.marken.filter((q) => !da.has(q))) K.nimmMarke(id); this.marken = [...da]; if (!this.aktiv) L.weg("lot");
    if (this.folgt && this.aktiv?.jetzt && !K.geschoben) { K.soll.x = this.aktiv.jetzt.x; K.soll.z = this.aktiv.jetzt.z; } else if (this.folgt && K.geschoben) { this.folgt = false; this.stelleKnoepfe(); }
  }
  zeichneSpuren(K) {
    const L = K.linien, allein = this.da.length === 1, dick = this.w.touch ? 5 : 4, a = this.aktiv; for (let i = 0; i < FARBEN.length; i++) if (!this.da.some((d) => d.platz === i)) L.weg(`s${i}`);
    for (const d of this.da) { this.lage(d); const v = d.f.k.vario; L.setze(`s${d.platz}`, d.orte, { farbe: allein ? (i) => rgb(v[d.orte[i].i]) : d.farbe, breite: d === a ? dick : dick - 1, vorhang: d === a, deck: d === a ? 1 : 0.85, boden: d.draussen ? () => d.f.wert.hMin : null }); }
    // Auswertung offen: das gewertete Dreieck (oder die freie Strecke) des gewählten Flugs
    L.weg("wertung"); if (a && this.reiter === "auswertung") { const W = a.f.wert.wertung, w = W.fai.km > 3 ? W.fai : W.dreieck.km > 0.6 * W.frei.km ? W.dreieck : W.frei, I = K.insel, p = w.punkte?.map((i) => ({ ...I.geoZuOrt(a.f.lat[i], a.f.lon[i]), y: a.f.h[i] })) ?? []; if (w !== W.frei && p.length) p.push(p[0]);
      const l = []; for (let i = 1; i < p.length; i++) { const A = p[i - 1], B = p[i], n = Math.max(2, 2 * Math.round(Math.hypot(B.x - A.x, B.z - A.z) / 900)); for (let j = 0; j < n; j++) { const t = j / n; l.push({ x: A.x + (B.x - A.x) * t, z: A.z + (B.z - A.z) * t, y: A.y + (B.y - A.y) * t }); } } if (l.length > 1) L.setze("wertung", l, { farbe: "#ffffff", breite: 3, strich: true, deck: 0.9 }); }
    // Flug außerhalb der gebauten Gegend: ein Gitter mit 1-km-Maschen auf Höhe des tiefsten Punkts, damit Lage und Höhe ablesbar bleiben
    L.weg("gitter"); if (a?.draussen) { const { x0, x1, z0, z1 } = a.box, m = Math.max(1000, 1000 * Math.ceil(Math.max(x1 - x0, z1 - z0) / 60000)), y = a.f.wert.hMin, u = Math.floor(x0 / m - 2) * m, o = Math.ceil(x1 / m + 2) * m, l = Math.floor(z0 / m - 2) * m, r = Math.ceil(z1 / m + 2) * m, g = []; for (let x = u; x <= o; x += m) g.push({ x, z: l, y }, { x, z: r, y }); for (let z = l; z <= r; z += m) g.push({ x: u, z, y }, { x: o, z, y }); L.setze("gitter", g, { farbe: "#dfe8f0", breite: 1.6, strich: true, deck: 0.45 }); if (this.gitter !== a.id) { this.gitter = a.id; this.meldung("Dieser Flug liegt außerhalb der gebauten Gegend: Spur ohne Gelände, das Gitter hat 1-km-Maschen."); } }
  }
  /** Spur angetippt: diesen Flug wählen und den Zeiger dorthin setzen */
  tippe(px, py) {
    const K = this.w.karte, I = K.insel, u = I.u.ueb.value, M = K.kam.matrixWorldInverse.clone().premultiply(K.kam.projectionMatrix).elements; let best = null, d0 = this.w.touch ? 28 : 16;
    for (const d of this.da) for (const o of d.orte ?? []) { const y = o.y * u + I.gruppe.position.y, w = M[3] * o.x + M[7] * y + M[11] * o.z + M[15]; if (w <= 0) continue; const sx = ((M[0] * o.x + M[4] * y + M[8] * o.z + M[12]) / w * 0.5 + 0.5) * innerWidth, sy = (0.5 - (M[1] * o.x + M[5] * y + M[9] * o.z + M[13]) / w * 0.5) * innerHeight, e = Math.hypot(sx - px, sy - py); if (e < d0) { d0 = e; best = { d, i: o.i }; } }
    if (best) { this.u = best.d.X[best.i]; if (best.d !== this.aktiv) this.waehle(best.d.id); } return true;
  }
}
