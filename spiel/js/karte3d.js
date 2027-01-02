// karte3d.js – 3D-Karte im Menü: alle Gebiete als schwebende Insel, Start- und Landeplätze als Fähnchen. Drehen, neigen, schieben, zoomen mit
// Maus, Finger oder Tasten; ein Fähnchen antippen zeigt den Platz, „Hier starten“ übernimmt ihn (auch in einem anderen Gebiet).
// Das Bild macht welt/insel.js, hier stecken Kamera, Bedienung, Beschriftung und Auswahl.
// Dieselbe Karte dient auch im Flug (bordkarte.js: eigener Ort, Spur, Flugplanung) und dem Flugbuch (betrachter.js): Beide hängen sich als „Aufsatz“ ein
// ({ art, rand(), beiOeffnen(), bild(dt, jetzt), tippe(px, py, schild) → true, wenn erledigt, beiSchliessen() }) und legen ihre Tafeln über das Bild.
import * as THREE from "../vendor/three.module.js";
import { Insel } from "./welt/insel.js";
import { Inselwind, WINDFARBEN, windfarbe } from "./welt/inselwind.js";
import { Fluglinien } from "./welt/fluglinien.js";
import { abruf } from "./welt/abruf.js";
import { KartenSuche } from "./kartensuche.js";

const G2R = Math.PI / 180, klemme = (v, a, b) => Math.min(b, Math.max(a, v)), glatt = (a, b, x) => { const t = klemme((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const NAH = 7000, ROSE = ["Nord", "Nordost", "Ost", "Südost", "Süd", "Südwest", "West", "Nordwest"];
// Zur Orientierung (Lage auf wenige hundert Meter genau, aus der Karte abgelesen)
const ORTE = [["München", 48.137, 11.575], ["Salzburg", 47.8, 13.045], ["Innsbruck", 47.268, 11.393], ["Bozen", 46.498, 11.354], ["Trient", 46.067, 11.121], ["Lienz", 46.83, 12.769], ["Belluno", 46.14, 12.217], ["Bassano", 45.767, 11.734],
  ["Udine", 46.064, 13.236], ["Venedig", 45.437, 12.335], ["Kufstein", 47.583, 12.166], ["Füssen", 47.571, 10.701], ["Bruneck", 46.796, 11.936], ["Cortina", 46.54, 12.135], ["Villach", 46.614, 13.846], ["Feltre", 46.017, 11.907]];
const GIPFEL = [["Großglockner", 47.0742, 12.6947], ["Marmolada", 46.4347, 11.8508], ["Zugspitze", 47.4211, 10.9853], ["Dachstein", 47.4753, 13.606], ["Großvenediger", 47.1094, 12.3464], ["Wildspitze", 46.8853, 10.8672], ["Triglav", 46.3783, 13.8367],
  ["Drei Zinnen", 46.6187, 12.3028], ["Langkofel", 46.5247, 11.7356], ["Monte Grappa", 45.8725, 11.8011], ["Wilder Kaiser", 47.5617, 12.3], ["Antelao", 46.4522, 12.2608]];

/** Vorschaubild im Menü (werkzeug/uebersicht_vorschau.mjs): Punkt auf den gewählten Startplatz setzen; knopf: Schaltfläche mit dem Bild als Hintergrund */
export async function vorschauPunkt(knopf, punkt, gebiet, start) {
  vorschauPunkt.bild ??= abruf("kacheln/uebersicht/vorschau.jpg", "blob").then((b) => { if (b) knopf.style.setProperty("--vorschau", `url(${URL.createObjectURL(b)})`); }, () => { vorschauPunkt.bild = null; });      // aus dem Vorrat, damit es auch ohne Netz da ist
  const v = await (vorschauPunkt.daten ||= abruf("kacheln/uebersicht/vorschau.json", "json").catch(() => null)), p = v?.punkte[gebiet]?.[start]; punkt.hidden = !p; if (!p) return;
  const b = knopf.clientWidth, h = knopf.clientHeight, k = Math.max(b / v.breite, h / v.hoehe);                                  // wie background-size: cover, mittig
  punkt.style.left = `${b / 2 + (p[0] - 0.5) * v.breite * k}px`; punkt.style.top = `${h / 2 + (p[1] - 0.5) * v.hoehe * k}px`;
}
const AUSWEICHEN = [0, -1, 1, -2, 2, -3, 3].flatMap((v) => [0, -0.2, 0.2, -0.4, 0.4, -0.6, 0.6, -0.8, 0.8, -1, 1].map((u) => [u, v]));      // Gebietsnamen: Breiten zur Seite, Zeilen nach unten
export class Karte3D {
  /** wahl: { feld (das Overlay), renderer, nachbild, verbund, touch, gebiet, start: () => Nummer, tag: () => { sonne, schnee, gruen }, nimm(gebiet, nr) } */
  constructor(w) {
    this.w = w; this.offen = false; this.insel = null; this.feld = w.feld; this.gewaehlt = -1; this.schilder = []; this.finger = new Map(); this.uhr = 0; this.tasten = new Set(); this.aufsatz = null; this.linien = null; this.marken = new Map(); this.rand = { l: 0, r: 0, o: 0, u: 0 };
    this.kam = new THREE.PerspectiveCamera(34, 1, 200, 4e6); this.kam.rotation.order = "YXZ";
    // Lage der Kamera: Ziel auf der Insel, Abstand, Richtung (0 = Blick nach Norden), Neigung (90° = senkrecht von oben); soll läuft voraus, ist gleitet nach
    this.ist = { x: 0, z: 0, y: 0, a: 6e5, g: 0, n: 0.6 }; this.soll = { ...this.ist };
    const q = (s) => this.feld.querySelector(s); this.q = q;
    q("#kZu").onclick = () => this.schliesse(); q("#kAlles").onclick = () => this.ganz(); q("#kStarten").onclick = () => this.fund ? this.geheZu(this.fund.start) : this.uebernimm(); q("#kKarteZu").onclick = () => this.zeigePlatz(-1);
    // Landeplätze nur auf Wunsch (Alex, 30.12.2026); im Flug und im Flugbuch hat die Karte keinen Schalter, dort erscheinen sie beim Heranzoomen
    try { this.landeAn = localStorage.getItem("gleitschirm.karteLande") === "1"; } catch { this.landeAn = false; }
    const lk = q("#kLande"), zeig = () => lk.setAttribute("aria-pressed", this.landeAn); zeig();
    lk.onclick = () => { this.landeAn = !this.landeAn; zeig(); try { localStorage.setItem("gleitschirm.karteLande", this.landeAn ? "1" : "0"); } catch { /* privates Fenster */ } if (this.landeAn && this.soll.a * this.schmal > 1.6e5) this.wort("Landeplätze erscheinen beim Hineinzoomen"); else this.wort(""); };
    // Was schon auf dem Gerät liegt, ist umrandet (Alex, 30.12.2026); der Schalter gilt auch für die Karte im Flug
    try { this.geladenAn = localStorage.getItem("gleitschirm.karteGeladen") !== "0"; } catch { this.geladenAn = true; } const gk = q("#kGeladen"); gk.setAttribute("aria-pressed", this.geladenAn);
    gk.onclick = () => { this.geladenAn = !this.geladenAn; gk.setAttribute("aria-pressed", this.geladenAn); try { localStorage.setItem("gleitschirm.karteGeladen", this.geladenAn ? "1" : "0"); } catch { /* privates Fenster */ } this.zeigeGeladen(); if (this.geladenAn) this.wort("Umrandet: schon auf diesem Gerät, dort fliegst du ohne neue Daten und auch ohne Netz"); };
    this.bindeWind(); this.bindeEingabe(); this.suche = new KartenSuche(this);
  }
  // ---- Filter für Startplätze (Alex, 02.01.2027): „Heute startbar“ = der Wind, der am Platz selbst anliegt (Hang-, Tal- und Höhenwind aus der
  // vorgerechneten Tafel), passt zur eingestellten Uhrzeit; dazu frei wählbar, wohin der Startplatz schaut. Beides zusammen oder einzeln, aus = alle Plätze
  get filterAn() { return this.heute || this.richt.size > 0; }
  passt(p) { if (this.richt.size && !this.richt.has(Math.round(p.richtung / 45) % 8)) return false; if (!this.heute) return true; const w = this.windBei(p); return !w || w.gut === 2; }
  windBei(p) { const T = this.startWetter; if (!T) return null; let w = T.merk.get(p); if (w === undefined) T.merk.set(p, w = T.an(p)); return w; }
  /** Wetter des Menüs oder der Runde (haupt.js, startwetter); null, solange die Messwerte noch laden: holt schreibe() nach */
  holeWind() { const w = this.w.wind?.() ?? null; this.wartetWind = !w; this.startWetter = !w ? null : this.startWetter?.key === w.key ? this.startWetter : { ...w, merk: new Map() }; return this.startWetter; }
  /** die Tafel ist da oder das Wetter hat sich geändert */
  windNeu() { if (!this.offen || !this.insel?.fertig) return; this.holeWind(); this.zeigeWind(); if (this.q("#kHoehe").value) this.zeigePfeile(); this.tOrdnen = 0; if (this.platz && !this.fund && !this.q("#platzkarte").hidden) this.zeigePlatz(this.gewaehlt); }
  bindeWind() {
    this.heute = false; this.richt = new Set(); const q = this.q, rose = q("#kRose"); ["N", "NO", "O", "SO", "S", "SW", "W", "NW"].forEach((t, i) => { const b = document.createElement("button"); b.type = "button"; b.textContent = t; b.dataset.nr = i; b.title = `Startplätze nach ${ROSE[i]}`; b.onclick = () => { if (!this.richt.delete(i)) this.richt.add(i); this.filterNeu(); }; rose.append(b); });
    q("#kWind").onclick = () => { const zu = q("#windfilter").hidden; q("#windfilter").hidden = !zu; if (zu && !this.filterAn) this.heute = true; this.filterNeu(); };
    q("#kHoehe").onchange = () => this.zeigePfeile(); q("#kHeute").onclick = () => { this.heute = !this.heute; this.filterNeu(); }; q("#kWindAlle").onclick = () => { this.heute = false; this.richt.clear(); q("#windfilter").hidden = true; this.filterNeu(); };
  }
  filterNeu() { this.zeigeWind(); this.tOrdnen = 0; }
  // ---- Windpfeile über der Insel (Alex, 02.01.2027): aus, in den Tälern oder in einer Höhe
  zeigePfeile() {
    const q = this.q, h = q("#kHoehe").value, an = h !== "" && !this.aufsatz, L = q("#kPfeiltext"); q("#kHoehe").classList.toggle("an", h !== ""); this.zeigeWindinfo(null); if (!an) { this.pfeile?.setze(null, null); L.hidden = true; return; }
    const w = this.holeWind(); this.pfeile ??= new Inselwind(this); this.pfeile.setze(h === "tal" ? "tal" : +h, w && { hoch: w.hochAn, tal: w.tal }); L.hidden = false;
    L.textContent = !w ? "Das Wetter dieses Tages wird noch geholt …" : `${h === "tal" ? "Wind in den Tälern" : `Wind in ${h} m`}, ${w.uhr} Uhr${w.passend ? ` (Höhenwind ${ROSE[Math.round((((w.grad % 360) + 360) % 360) / 45) % 8]}, passend zum gewählten Start)` : ""}, km/h`;
    if (!w) return; const s = document.createElement("span"), a = WINDFARBEN[0][0], b = WINDFARBEN.at(-1)[0], ort = (v) => `${((v - a) / (b - a) * 100).toFixed(1)}%`; s.className = "windskala"; s.style.backgroundImage = `linear-gradient(90deg, ${WINDFARBEN.map(([v, f]) => `${f} ${ort(v)}`).join(", ")})`;
    for (const [v] of WINDFARBEN) { const i = document.createElement("i"); i.style.left = ort(v); i.textContent = v === b ? `${v}+` : v; s.append(i); }
    const t = document.createElement("small"); t.textContent = this.w.touch ? "Pfeil gedrückt halten: Wind in allen Höhen" : "Maus auf einen Pfeil: Wind in allen Höhen"; L.append(s, t);
  }
  /** Wind in allen Höhen an einem Pfeil: Maus darauf oder Finger gedrückt halten (Alex, 02.01.2027). p: Eintrag aus Inselwind.liste oder null (weg damit) */
  zeigeWindinfo(p) {
    const e = this.q("#windinfo"); if (!p || !this.pfeile?.netz.visible) { e.hidden = true; this.windOrt = null; return; }
    if (this.windOrt !== p) {
      this.windOrt = p; const S = this.pfeile.schichten(p.x, p.z, p.k), o = this.insel.ortZuGeo(p.x, p.z), T = e.querySelector("tbody"); e.querySelector("b").textContent = this.w.ort?.(o.lat, o.lon) || "Wind nach Höhe"; T.textContent = "";
      for (const s of S) {
        const z = T.insertRow(), c = windfarbe(s.kmh).map(Math.round).join(), still = s.kmh < 2; z.classList.toggle("wahl", s.gewaehlt); z.insertCell().textContent = s.unten ? `${s.unten} ${s.hoehe} m` : `${s.hoehe} m`;
        z.insertCell().innerHTML = still ? "" : `<svg viewBox="-12 -12 24 24" style="transform:rotate(${(s.grad + 180 + this.ist.g * 180 / Math.PI).toFixed(0)}deg)"><path d="M0 -11 L6 -2 L2.2 -2 L2.2 10 L-2.2 10 L-2.2 -2 L-6 -2 Z" fill="rgb(${c})"/></svg>`;
        z.insertCell().textContent = still ? "still" : `${Math.round(s.kmh)} km/h`; z.insertCell().textContent = still ? "" : `aus ${["N", "NO", "O", "SO", "S", "SW", "W", "NW"][Math.round(s.grad / 45) % 8]}`;
      }
    }
    e.hidden = false; const k = e.firstElementChild.nextElementSibling, b = k.offsetWidth, h = k.offsetHeight, links = p.sx + 30 + b > innerWidth - 8, x = this.w.touch ? klemme(p.sx - b / 2, 8, innerWidth - b - 8) : links ? p.sx - 30 - b : p.sx + 30, y = this.w.touch ? (p.sy - 44 - h > 50 ? p.sy - 44 - h : p.sy + 44) : klemme(p.sy - h / 2, 8, innerHeight - h - 8);
    e.style.transform = `translate(${p.sx.toFixed(1)}px, ${p.sy.toFixed(1)}px)`; k.style.transform = `translate(${(Math.max(8, x) - p.sx).toFixed(1)}px, ${(y - p.sy).toFixed(1)}px)`;
  }
  /** Finger liegt still auf der Karte: nächster Pfeil, sonst die Stelle selbst */
  haltePfeil(px, py) { const W = this.pfeile; if (!W?.netz.visible) return false; let p = W.unter(px, py); if (!p) { const o = this.treffer(px, py); if (!o) return false; p = { sx: px, sy: py, x: o.x, z: o.z, k: W.feldBei(o.x, o.z) }; } this.zeigeWindinfo(p); return true; }
  zeigeWind() {
    const q = this.q, I = this.insel, w = this.holeWind(), an = this.filterAn, R = [...this.richt].sort(), kurz = R.map((i) => ["N", "NO", "O", "SO", "S", "SW", "W", "NW"][i]).join(", "), name = (g) => ROSE[Math.round((((g % 360) + 360) % 360) / 45) % 8];
    q("#kWind").setAttribute("aria-pressed", an); q("#kWind").textContent = !an ? "Startbar?" : this.heute ? `Heute startbar${kurz && `: ${kurz}`}` : `Startplätze ${kurz}`; q("#kWindAlle").hidden = !an; q("#kHeute").setAttribute("aria-pressed", this.heute);
    for (const b of q("#kRose").children) b.setAttribute("aria-pressed", this.richt.has(+b.dataset.nr)); if (!I?.fertig) return;
    const S = I.plaetze.filter((p) => p.art === "start"), n = S.filter((p) => this.passt(p)).length;
    const ohne = this.heute && w ? S.filter((p) => !this.windBei(p)?.tafel).length : 0;      // Plätze ohne vorgerechneten Wind (Tafel fehlt oder noch nicht geladen)
    q("#kWindText").textContent = !this.heute ? (R.length ? `${n} von ${S.length} Startplätzen schauen dorthin, egal wie der Wind steht.` : "Alle Startplätze sind zu sehen.")
      : !w ? "Das Wetter dieses Tages wird noch geholt …" : `${n} von ${S.length} Startplätzen sind um ${w.uhr} Uhr startbar. ${w.passend ? "Der Höhenwind steht auf „passend zum Start“, er dreht sich also nach jedem Platz. Für einen festen Wind im Menü eine Richtung wählen." : `${ohne === S.length ? "Beurteilt nur nach dem Höhenwind" : "Gerechnet mit dem Wind am Platz selbst: Hang- und Talwind, dazu der Höhenwind"} ${w.echt ? "dieses Tages" : `${w.runde ? "der Runde" : "aus dem Menü"} (${w.kmh < 2 ? "fast still" : `${name(w.grad)}, ${Math.round(w.kmh)} km/h`})`}.${ohne === S.length ? " Hang- und Talwind am Platz fehlen hier noch." : ""}`}`;
    for (const s of this.schilder) if (s.art === "gebiet") { const P = S.filter((p) => p.gebiet === s.id), m = P.filter((p) => this.passt(p)).length; s.zahl.textContent = an ? `${m} von ${P.length}` : `${P.length}`; s.e.classList.toggle("ohneWind", an && !m); s.b = s.e.offsetWidth; s.h = s.e.offsetHeight; }
  }
  /** Wind an einem Startplatz in Worten, für die Platzkarte */
  windWorte(p) {
    this.holeWind(); const T = this.startWetter, w = T && this.windBei(p); if (!w) return ""; const aus = (v) => (Math.atan2(-v.x, v.z) * 180 / Math.PI + 360) % 360, name = (g) => ROSE[Math.round((((g % 360) + 360) % 360) / 45) % 8];
    const U = Math.hypot(w.wind.x, w.wind.z) * 3.6, rel = Math.abs(((aus(w.wind) - p.richtung + 540) % 360) - 180), Z = w.tafel ? T.zeiten(p) : [], hoch = T.passend ? "" : ` · Höhenwind ${w.hoch.kmh < 3 ? "fast null" : `aus ${name(w.hoch.grad)}, ${Math.round(w.hoch.kmh)} km/h`}`;
    return (w.tafel ? ` · um ${T.uhr} Uhr am Start ${U < 2 ? "fast windstill" : `${Math.round(U)} km/h aus ${name(aus(w.wind))}, ${rel < 35 ? "von vorn" : rel < 80 ? "schräg von vorn" : rel < 125 ? "von der Seite" : "von hinten"}${U > 28 ? ", stark" : ""}`}` : "") + hoch + (w.tafel ? (Z.length ? ` · startbar ${Z.slice(0, 2).map(([a, b]) => `${a}–${b}`).join(" und ")} Uhr` : " · heute nicht gut startbar") : "");
  }

  wort(t) { const h = this.q("#kartenwort"); h.textContent = t; h.hidden = !t; h.style.bottom = ""; clearTimeout(this.tWort); if (t) { this.q("#karteHinweis").hidden = true; this.tWort = setTimeout(() => { h.hidden = true; }, 5000); } }
  zeigeGeladen() {
    if (!this.insel?.fertig || !this.w.geladen) return; const nr = this.w.geladen.nr; this.q("#kGeladen").hidden = !this.insel.zeigeGeladen(this.w.geladen, this.geladenAn);
    if (nr === this.w.geladen.nr && this.schildAn === this.geladenAn) return; this.schildAn = this.geladenAn; const km = this.w.geladen.flaechen(); for (const s of this.schilder) if (s.art === "gebiet") s.e.classList.toggle("geladen", this.geladenAn && km.get(s.id) >= 1);
  }
  /** Ist etwas zu sehen? (im Flug bleibt bis dahin der Blick aus dem Cockpit) */
  get bereit() { return this.offen && !!this.insel?.fertig; }
  async oeffne(aufsatz = null) {
    if (this.offen) return; this.offen = true; this.aufsatz = aufsatz; this.feld.dataset.art = aufsatz?.art ?? "wahl"; this.feld.hidden = false; document.body.classList.add("inKarte"); this.uhr = 0; this.q("#karteLaden").hidden = false; this.q("#karteLaden").textContent = "Lade die Insel …";
    if (!this.insel?.fertig) {
      try { await (this.ladet ||= this.ladeInsel()); } catch (e) { console.warn("3D-Karte", e); this.ladet = null; this.q("#karteLaden").textContent = "Die 3D-Karte lässt sich gerade nicht laden. Netz prüfen und noch einmal öffnen."; return; }
    }
    if (this.aufsatz !== aufsatz) return;
    if (!this.offen || !this.insel) return;                                     // inzwischen wieder zu
    this.zeigeGeladen(); this.q("#kMit").hidden = true; if (!aufsatz) { this.w.begleiter?.beiOeffnen(); this.zeigeWind(); } this.zeigePfeile(); const t = this.w.tag(); this.insel.setzeTag(t.sonne, t.schnee, t.gruen);
    if (aufsatz) { this.zeigePlatz(-1); this.q("#karteLaden").hidden = true; aufsatz.beiOeffnen(); return; }
    this.zeigePlatz(this.insel.plaetze.findIndex((p) => p.art === "start" && p.gebiet === this.w.gebiet && p.nr === this.w.start())); this.q("#platzkarte").hidden = true;
    this.ganz(true); this.q("#karteLaden").hidden = true; this.q("#karteHinweis").hidden = false; setTimeout(() => { this.q("#karteHinweis").hidden = true; }, 9000);
  }
  async ladeInsel() {
    const insel = new Insel(), nr = this.ladeNr = (this.ladeNr || 0) + 1;
    await insel.lade(this.w.verbund, { grob: this.w.touch ? 4 : 3, melde: (f) => { this.q("#karteLaden").textContent = `Lade die Insel … ${Math.round(f * 100)} %`; } });
    if (nr !== this.ladeNr) { insel.entferne(); return; }                       // inzwischen nicht mehr gebraucht
    this.insel = insel; this.linien = new Fluglinien(insel); this.beschrifte();
  }
  schliesse() { if (!this.offen) return; this.offen = false; this.aufsatz?.beiSchliessen?.(); this.aufsatz = null; this.linien?.leere(); for (const id of [...this.marken.keys()]) this.nimmMarke(id); this.feld.hidden = true; document.body.classList.remove("inKarte"); this.finger.clear(); this.tasten.clear(); this.fund = null; this.suche.leere(); }
  /** Speicher freigeben (Flug beginnt) */
  entferne() { this.schliesse(); this.ladeNr = (this.ladeNr || 0) + 1; this.ladet = null; this.pfeile?.entferne(); this.pfeile = null; this.insel?.entferne(); this.insel = null; this.linien = null; this.q("#schilder").textContent = ""; this.schilder = []; }

  // ---- Kamera
  /** ganze Insel ins Bild; mitFahrt: von weiter weg heranschweben */
  ganz(mitFahrt = false) {
    const s = this.soll, hoch = innerHeight > innerWidth;      // hochkant steiler von oben: die Insel füllt sonst nur einen schmalen Streifen
    s.x = 0; s.z = hoch ? 0 : 12000; s.g = Math.round(this.ist.g / (2 * Math.PI)) * 2 * Math.PI + (hoch ? 0.12 : 0.32); s.n = hoch ? 1.02 : 0.7; s.a = Math.max(3e5, this.ganzAbstand(s.x, s.z, s.g, s.n));
    if (mitFahrt) { Object.assign(this.ist, s); this.ist.a = Math.min(3.4e6, s.a * 1.7); this.ist.g = s.g - 0.7; this.ist.n = 0.35; }
  }
  /** Hochkant ist das Bild schmal: Dort gelten alle Zoomstufen erst aus größerer Entfernung (1 im Querformat) */
  get schmal() { return Math.min(1, innerWidth / innerHeight); }
  /** Abstand, aus dem der ganze Inselrand ins Bild passt (unter der Kopfzeile, mit etwas Luft) */
  ganzAbstand(x, z, g, n) {
    const I = this.insel, h = Math.tan(this.kam.fov * G2R / 2), asp = innerWidth / innerHeight, cg = Math.cos(g), sg = Math.sin(g), cn = Math.cos(n), sn = Math.sin(n), oben = 1 - 2 * (this.q("#karteSuche").getBoundingClientRect().bottom + 26) / innerHeight; let a = 0;
    for (let i = 0; i < 96; i++) { const t = i / 96 * 2 * Math.PI, c = Math.cos(t), s = Math.sin(t), r = I.randBei(c, s), vx = c * r - x, vz = s * r - z, tief = -(vx * sg + vz * cg) * cn, re = vx * cg - vz * sg, ho = -(vx * sg + vz * cg) * sn; a = Math.max(a, Math.abs(re) / (0.95 * h * asp) - tief, (ho > 0 ? ho / oben : -ho / 0.93) / h - tief); }
    return a;
  }
  fliegeZu(x, z, abstand, neigung = null) { const s = this.soll; s.x = x; s.z = z; s.a = abstand; if (neigung != null) s.n = neigung; }
  ueberhoehung(a) { return 1.25 + 1.65 * glatt(30000, 380000, a); }
  begrenze() {
    const s = this.soll, I = this.insel; if (this.fernFuer !== innerWidth / innerHeight) { this.fernFuer = innerWidth / innerHeight; this.fern = Math.min(3e6, Math.max(9e5, 1.35 * this.ganzAbstand(0, 26000, 0.32, 0.66))); }      // immer noch ein Stück weiter hinaus als „ganze Insel“
    s.a = klemme(s.a, this.aufsatz ? 2200 : NAH, this.fern);
    const r = Math.hypot(s.x, s.z), R = I.randBei(s.x, s.z) * 0.98; if (r > R && !this.aufsatz?.frei) { s.x *= R / r; s.z *= R / r; }
    s.n = klemme(s.n, (5 - 19 * glatt(260000, 420000, s.a - r)) * G2R, 89.4 * G2R);              // von weit draußen auch ein Stück von unten, nie auf dem Kopf
  }
  setzeKamera(dt) {
    const i = this.ist, s = this.soll, k = 1 - Math.exp(-dt * (this.finger.size ? 18 : 5.5)), I = this.insel, kam = this.kam; this.begrenze();
    for (const f of ["x", "z", "g", "n"]) i[f] += (s[f] - i[f]) * k; i.a *= (s.a / i.a) ** k;
    const u = I.u.ueb.value = this.ueberhoehung(i.a), schwebe = Math.sin(this.uhr * 0.55) * 1500 * glatt(2e5, 5e5, i.a);
    I.gruppe.position.y = schwebe; I.gruppe.updateMatrixWorld();
    i.y += ((this.aufsatz?.grund?.() ?? I.hoehe(i.x, i.z)) * u + schwebe - i.y) * (1 - Math.exp(-dt * 6));
    kam.rotation.set(-i.n, i.g, 0);
    kam.position.set(i.x + i.a * Math.cos(i.n) * Math.sin(i.g), i.y + i.a * Math.sin(i.n), i.z + i.a * Math.cos(i.n) * Math.cos(i.g));
    const p = kam.position; if (Math.hypot(p.x, p.z) < I.randBei(p.x, p.z) + 3000) p.y = Math.max(p.y, I.hoehe(p.x, p.z) * u + schwebe + (this.aufsatz ? 120 : 500) + i.a * 0.02);   // nicht in den Berg
    kam.aspect = innerWidth / innerHeight; kam.near = Math.max(this.aufsatz ? 40 : 100, i.a * 0.02);
    // Liegt am Rand eine Tafel, rückt die Bildmitte in den freien Teil
    const R = this.aufsatz?.rand?.() ?? this.rand, ox = (R.r - R.l) / 2, oy = (R.u - R.o) / 2; if (ox || oy) kam.setViewOffset(innerWidth, innerHeight, ox, oy, innerWidth, innerHeight); else if (kam.view) kam.clearViewOffset();
    kam.updateProjectionMatrix(); kam.updateMatrixWorld(); I.u.dunstWeite.value = i.a;
  }
  /** Punkt der Insel unter dem Bildschirmpunkt, oder null */
  treffer(px, py) {
    const I = this.insel, u = I.u.ueb.value, o = this.kam.position, r = new THREE.Vector3(px / innerWidth * 2 - 1, 1 - py / innerHeight * 2, 0.5).unproject(this.kam).sub(o).normalize(), oben = 4000 * u + I.gruppe.position.y;
    let t = r.y < 0 ? Math.max(0, (oben - o.y) / r.y) : 0; const weit = r.y < 0 ? (-2000 - o.y) / r.y : 1.6 * this.ist.a, n = 160, d = (weit - t) / n; if (!(d > 0)) return null;
    for (let i = 0; i <= n; i++, t += d) { const x = o.x + r.x * t, z = o.z + r.z * t, y = o.y + r.y * t - I.gruppe.position.y; if (Math.hypot(x, z) < I.randBei(x, z) && y < I.hoehe(x, z) * u) return { x, z, t, y: I.hoehe(x, z) }; }
    return null;
  }
  drehe(dx, dy) { this.soll.g -= dx * 0.0052; this.soll.n += dy * 0.0046; }
  schiebe(dx, dy) {
    this.geschoben = true;
    const s = this.soll, m = 2 * s.a * Math.tan(this.kam.fov * G2R / 2) / innerHeight, vor = m / Math.max(0.42, Math.sin(Math.abs(s.n))), c = Math.cos(s.g), si = Math.sin(s.g);
    s.x -= dx * m * c + dy * vor * si; s.z -= -dx * m * si + dy * vor * c;
  }
  /** f < 1 = näher; der Punkt unter dem Zeiger bleibt stehen */
  zoome(f, px, py) {
    const s = this.soll, a = klemme(s.a * f, this.aufsatz ? 2200 : NAH, this.fern), k = 1 - a / s.a, p = this.treffer(px, py); if (p) { s.x += (p.x - s.x) * k; s.z += (p.z - s.z) * k; } s.a = a;
  }

  // ---- Eingabe
  bindeEingabe() {
    // start: Auflagepunkt, solange es noch ein Tipp sein kann. Ein Daumen wackelt beim Tippen mehrere Pixel und bleibt gern etwas liegen; bis 29.12.2026 zählte
    // der Weg aller Bewegungen zusammen (8 Pixel), da wurde am Handy fast jeder Tipp zum Drehen. Jetzt zählt der Abstand vom Auflagepunkt
    const f = this.q("#karteFang"); let start = null, paar = null, halt = 0, lang = false; const SPIEL = { mouse: 5, pen: 9 };
    const mitte = () => { const [a, b] = [...this.finger.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y), w: Math.atan2(b.y - a.y, b.x - a.x) }; };
    f.addEventListener("contextmenu", (e) => e.preventDefault());
    f.addEventListener("pointerdown", (e) => { if (!this.insel) return; f.setPointerCapture(e.pointerId); this.finger.set(e.pointerId, { x: e.clientX, y: e.clientY, knopf: e.button, um: e.shiftKey || e.ctrlKey });
      clearTimeout(halt); lang = false; this.zeigeWindinfo(null);
      if (this.finger.size === 1) { start = { x: e.clientX, y: e.clientY, t: e.timeStamp }; if (e.pointerType !== "mouse") halt = setTimeout(() => { if (start && this.finger.size === 1 && this.haltePfeil(start.x, start.y)) { lang = true; start = null; } }, 420); } else { start = null; paar = this.finger.size === 2 ? mitte() : null; } this.q("#karteHinweis").hidden = true; });
    f.addEventListener("pointermove", (e) => {
      const p = this.finger.get(e.pointerId); if (!p) { if (this.insel && e.pointerType === "mouse") this.schwebe(e.clientX, e.clientY); return; }
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; if (lang) { if (Math.hypot(dx, dy) > 0) this.haltePfeil(p.x, p.y); return; }      // gedrückt gehalten: der Finger fährt von Pfeil zu Pfeil, die Karte bleibt stehen
      if (this.finger.size === 1) { if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > (SPIEL[e.pointerType] ?? 15)) start = null; if (!start) { if (p.knopf > 0 || p.um) this.schiebe(dx, dy); else this.drehe(dx, dy); } }
      else if (this.finger.size === 2 && paar) {
        const m = mitte(); this.schiebe(m.x - paar.x, m.y - paar.y); if (paar.d > 20 && m.d > 20) this.zoome(paar.d / m.d, m.x, m.y);
        const w = Math.atan2(Math.sin(m.w - paar.w), Math.cos(m.w - paar.w)); this.soll.g += w; paar = m;
      }
    });
    const los = (e) => { if (!this.finger.delete(e.pointerId)) return; clearTimeout(halt); lang = false; if (start && e.type === "pointerup" && e.button <= 0 && e.timeStamp - start.t < 3000) this.tippe(start.x, start.y); start = null; paar = this.finger.size === 2 ? mitte() : null; };
    f.addEventListener("pointerup", los); f.addEventListener("pointercancel", los);
    f.addEventListener("wheel", (e) => { e.preventDefault(); if (this.insel) this.zoome(Math.exp(klemme(e.deltaY * (e.deltaMode ? 30 : 1), -240, 240) * 0.0016), e.clientX, e.clientY); }, { passive: false });
    f.addEventListener("dblclick", (e) => { if (!this.insel) return; const p = this.treffer(e.clientX, e.clientY); if (p) this.fliegeZu(p.x, p.z, Math.max(NAH, this.soll.a * 0.4)); });
    addEventListener("keydown", (e) => { if (!this.offen) return; if (e.target.closest?.("input, select")) return; if (this.aufsatz?.art === "flug") return;      // im Flug gehören die Tasten der Steuerung
      if (e.code === "Escape") { this.schliesse(); e.stopPropagation(); return; } if (e.code === "Enter" && this.platz?.art === "start" && document.activeElement?.tagName !== "BUTTON") this.uebernimm(); this.tasten.add(e.code); });
    addEventListener("keyup", (e) => this.tasten.delete(e.code));
  }
  tastatur(dt) {
    const t = (c) => this.tasten.has(c) ? 1 : 0, k = 260 * dt; if (!this.tasten.size) return;
    this.drehe((t("KeyQ") - t("KeyE")) * k * 1.3, (t("PageUp") - t("PageDown")) * k); this.schiebe((t("ArrowLeft") + t("KeyA") - t("ArrowRight") - t("KeyD")) * k * 1.6, (t("ArrowUp") + t("KeyW") - t("ArrowDown") - t("KeyS")) * k * 1.6);
    const z = t("NumpadAdd") + t("BracketRight") - t("NumpadSubtract") - t("Slash"); if (z) this.zoome(Math.exp(-z * dt * 1.6), innerWidth / 2, innerHeight / 2);
  }
  /** Fähnchen oder Schild unter dem Zeiger */
  unter(px, py) {
    const rand = this.w.touch ? 13 : 5; let best = -1, wert = 1e9;
    for (const s of this.schilder) {
      if (!s.vorn) continue; const inSchild = s.an && px >= s.lx - 4 && px <= s.lx + s.b + 4 && py >= s.ly - 4 && py <= s.ly + s.h + 4;
      if (s.art === "gebiet" && inSchild) return s;
      if (s.nr == null || s.p.k < 0.4) continue; const g = this.gross * (s.p.art === "start" ? 1 : 0.74), ex = Math.max(0, s.sx - 4 - px, px - (s.sx + g * 0.66)), ey = Math.max(0, s.sy - g - py, py - s.sy - 4), d = Math.hypot(ex, ey);
      if (inSchild || d <= rand) { const w = (inSchild ? 0 : 1 + Math.hypot(px - s.sx - g * 0.3, py - s.sy + g * 0.6)) + (s.verdeckt ? 60 : 0) + (s.p.art === "start" ? 0 : 6); if (w < wert) { wert = w; best = s; } }
    }
    return best === -1 ? null : best;
  }
  schwebe(px, py) { const s = this.unter(px, py), n = s?.nr ?? -1; this.q("#karteFang").style.cursor = s ? "pointer" : "grab"; this.ueber = n; if (this.pfeile) this.zeigeWindinfo(s ? null : this.pfeile.unter(px, py)); }
  tippe(px, py) {
    const s = this.unter(px, py); if (this.aufsatz?.tippe?.(px, py, s)) return; if (!this.aufsatz && this.w.begleiter?.tippe(this, px, py)) return; if (!s) return;
    if (s.art === "gebiet") { this.fliegeZu(s.x, s.z, s.weit / this.schmal, 0.62); return; }
    this.geheZu(s.nr);
  }
  /** Platz auswählen und heranfliegen */
  geheZu(nr) {
    this.zeigePlatz(nr); const p = this.insel.plaetze[nr]; this.fliegeZu(p.x, p.z, Math.min(this.soll.a, Math.max(26000, this.soll.a * 0.45)), klemme(this.soll.n, 0.35, 0.95));
  }

  // ---- Marken: Schirme, Wendepunkte und Ähnliches als HTML über dem Bild, wandern mit
  /** e: Element; x, z, y: Karten-Meter und echte Höhe; mitte: Punkt des Elements, der auf dem Ort sitzt (Anteile); kurs: Grad, dreht das erste Kind mit; frei: Namen von Plätzen weichen ihr aus */
  setzeMarke(id, e, x, z, y, { mitte = [0.5, 0.5], kurs = null, frei = false } = {}) { let m = this.marken.get(id); if (!m) { m = { e }; this.marken.set(id, m); this.q("#marken").append(e); } if (frei && m.text !== e.textContent) { m.text = e.textContent; m.b = e.offsetWidth; m.h = e.offsetHeight; m.voll = Math.max(m.b, e.scrollWidth); } Object.assign(m, { x, z, y, mitte, kurs, frei }); return m; }
  nimmMarke(id) { this.marken.get(id)?.e.remove(); this.marken.delete(id); }
  schreibeMarken() {
    const I = this.insel, u = I.u.ueb.value, v = this._w || (this._w = new THREE.Vector3());
    for (const m of this.marken.values()) {
      v.set(m.x, m.y * u + I.gruppe.position.y, m.z).applyMatrix4(this.kam.matrixWorldInverse); const da = v.z < -this.kam.near; v.applyMatrix4(this.kam.projectionMatrix); m.sx = (v.x * 0.5 + 0.5) * innerWidth; m.sy = (0.5 - v.y * 0.5) * innerHeight; m.da = da;
      m.e.style.visibility = da ? "visible" : "hidden"; if (!da) continue;
      m.e.style.transform = `translate(${m.sx.toFixed(1)}px, ${m.sy.toFixed(1)}px) translate(${-100 * m.mitte[0]}%, ${-100 * m.mitte[1]}%)`; if (m.kurs !== null) m.e.firstElementChild.style.transform = `rotate(${(m.kurs * G2R + this.ist.g).toFixed(3)}rad)`;
    }
  }

  // ---- Auswahl
  zeigePlatz(nr) {
    const I = this.insel; this.fund = null; this.suche.weg(); this.gewaehlt = nr; this.platz = I.plaetze[nr]; I.waehle(nr); const p = this.platz; this.q("#platzkarte").hidden = !p; if (!p) return;
    const z = (x, n = 0) => x.toFixed(n).replace(".", ","), nah = I.plaetze.filter((l) => l.art === "lande").map((l) => ({ l, d: Math.hypot(l.x - p.x, l.z - p.z) })).sort((a, b) => a.d - b.d)[0];
    this.q("#platzName").textContent = p.name; this.q("#platzkarte").classList.toggle("lande", p.art === "lande");
    const istWahl = p.art === "start" && p.gebiet === this.w.gebiet && p.nr === this.w.start();
    this.q("#platzText").textContent = p.art === "lande" ? `Landeplatz · ${p.hoehe} m · ${p.gebietName}`
      : `Startplatz · ${p.hoehe} m · Startrichtung ${ROSE[Math.round(p.richtung / 45) % 8]}${this.windWorte(p)} · ${p.gebietName}` + (nah && nah.d < 25000 ? ` · nächste Landung ${nah.l.name}, ${z(nah.d / 1000, 1)} km, ${Math.round((p.hoehe - nah.l.hoehe) / 10) * 10} m tiefer` : "");
    this.q("#kStarten").hidden = p.art !== "start"; this.q("#kStarten").textContent = istWahl ? "Ist gewählt" : "Hier starten";
  }
  /** Fund der Suche, der kein Platz ist (Ort, Berg, See …): unten, was es ist und wo der nächste Startplatz liegt */
  zeigeFund(name, text, x, z) {
    const I = this.insel, nah = I.plaetze.map((p, nr) => ({ p, nr, d: p.art === "start" && this.passt(p) ? Math.hypot(p.x - x, p.z - z) : 1e9 })).sort((a, b) => a.d - b.d)[0]; this.fund = { start: nah.nr };
    this.q("#platzkarte").hidden = false; this.q("#platzkarte").classList.add("lande"); this.q("#platzName").textContent = name; this.q("#platzText").textContent = `${text} · nächster ${this.filterAn ? "passender " : ""}Startplatz ${nah.p.name}, ${(nah.d / 1000).toFixed(nah.d < 20000 ? 1 : 0).replace(".", ",")} km`;
    this.q("#kStarten").hidden = false; this.q("#kStarten").textContent = "Zum Startplatz";
  }
  uebernimm() { const p = this.platz; if (p?.art !== "start") return; this.schliesse(); this.w.nimm(p.gebiet, p.nr); }

  // ---- Beschriftung: HTML über dem Bild; was sich überdeckt, blendet nach Wichtigkeit aus
  beschrifte() {
    const wirt = this.q("#schilder"), I = this.insel; wirt.textContent = ""; this.schilder = []; this.zonen = new Map();
    const neu = (text, art, x, z, y, mehr) => { const e = document.createElement("span"); e.textContent = text; e.className = art; wirt.append(e); this.schilder.push({ e, art, x, z, y, b: e.offsetWidth, h: e.offsetHeight, an: false, ...mehr }); };
    for (const g of I.d.gebiete) {
      const P = I.plaetze.filter((p) => p.gebiet === g.id), x0 = Math.min(...P.map((p) => p.x)), x1 = Math.max(...P.map((p) => p.x)), z0 = Math.min(...P.map((p) => p.z)), z1 = Math.max(...P.map((p) => p.z)), x = (x0 + x1) / 2, z = (z0 + z1) / 2;
      const n = P.filter((p) => p.art === "start").length, weit = klemme(Math.hypot(x1 - x0, z1 - z0) * 1.35 + 22000, 38000, 1.45e5);      // höchstens so weit weg, dass die Startplätze schon stehen (stufeFahnen)
      neu("", "gebiet", x, z, I.hoehe(x, z), { weit, id: g.id, name: g.name }); const s = this.schilder.at(-1), e = document.createElement("small");
      for (const [art, text] of [["lang", g.name], ["kurz", g.kurz ?? g.name]]) s.e.append(Object.assign(document.createElement("b"), { className: art, textContent: text }));      // hochkant am Handy gilt der kurze Name (stil.css)
      e.append(s.zahl = document.createTextNode(`${n}`)); e.append(Object.assign(document.createElement("i"), { textContent: n === 1 ? " Startplatz" : " Startplätze" })); s.e.append(e); s.b = s.e.offsetWidth; s.h = s.e.offsetHeight;
      this.zonen.set(g.id, { x, z, k: 0 });
    }
    I.plaetze.forEach((p, nr) => neu(p.name, p.art, p.x, p.z, p.y, { p, nr }));
    for (const [l, art] of [[GIPFEL, "gipfel"], [ORTE, "ort"]]) for (const [n, la, lo] of l) { const o = I.geoZuOrt(la, lo); neu(n, art, o.x, o.z, I.hoehe(o.x, o.z), {}); }
  }
  /** Von weitem nur Gebiete, beim Heranzoomen wachsen die Startplätze heraus, Landeplätze nur mit dem Schalter (Alex, 30.12.2026). Was weit hinter dem angesehenen Ausschnitt liegt,
   *  bleibt Gebiet; Gewähltes steht immer */
  stufeFahnen() {
    const o = this.kam.position, a = this.ist.a, e = a * this.schmal, start = 1 - glatt(1.5e5, 1.75e5, e), lande = this.aufsatz ? 1 - glatt(7.2e4, 9e4, e) : this.landeAn ? start : 0, fern = (x, z) => 1 - glatt(1.35 * a, 1.6 * a, Math.hypot(o.x - x, o.y, o.z - z));
    for (const g of this.zonen.values()) g.k = start * fern(g.x, g.z);
    this.insel.groessen((p, nr) => p.k = nr === this.gewaehlt ? 1 : (p.art === "start" ? (this.aufsatz || this.passt(p) ? start : 0) : lande) * fern(p.x, p.z));
  }
  sichtbar(s) {                                                                 // steht ein Berg davor?
    const I = this.insel, u = I.u.ueb.value, o = this.kam.position, y = s.y * u + 250; for (let i = 1; i < 40; i++) { const t = i / 40 * 0.985, x = s.x + (o.x - s.x) * t, z = s.z + (o.z - s.z) * t, h = y + (o.y - I.gruppe.position.y - y) * t; if (h > 4200 * u) return true; if (h < I.hoehe(x, z) * u && Math.hypot(x, z) < I.randBei(x, z)) return false; } return true;
  }
  schreibe(jetzt) {
    const I = this.insel, u = I.u.ueb.value, v = this._v || (this._v = new THREE.Vector3()), a = this.ist.a, W = innerWidth, H = innerHeight, neuOrdnen = !(jetzt < this.tOrdnen);
    for (const s of this.schilder) {
      v.set(s.x, s.y * u + I.gruppe.position.y, s.z).applyMatrix4(this.kam.matrixWorldInverse); s.vorn = v.z < -100; v.applyMatrix4(this.kam.projectionMatrix); s.sx = (v.x * 0.5 + 0.5) * W; s.sy = (0.5 - v.y * 0.5) * H; s.w = v.z;
      if (s.nr != null) { const g = this.gross * (s.p.art === "start" ? 1 : 0.74) * (s.nr === this.gewaehlt ? 1.35 : 1); s.lx = s.sx + g * 0.7 + 3; s.ly = s.sy - g * 0.8 - s.h / 2; } else if (s.art === "gebiet") { const w = s.weg || [0, 0]; s.lx = s.sx - s.b / 2 + w[0] * s.b; s.ly = s.sy - s.h / 2 + w[1] * (s.h + 7); } else { s.lx = s.sx - s.b / 2; s.ly = s.sy - s.h / 2; }
    }
    if (this.breiteGemessen !== W) { this.breiteGemessen = W; for (const s of this.schilder) if (s.art === "gebiet") { s.b = s.e.offsetWidth; s.h = s.e.offsetHeight; } }      // gedreht: langer oder kurzer Name
    if (neuOrdnen) {
      this.tOrdnen = jetzt + 140; const belegt = [], kopf = this.q("#karteSuche").getBoundingClientRect().bottom + 3;      // unter der Kopfzeile steht kein Name
      const rang = (s) => s.nr === this.gewaehlt ? 0 : s.nr != null && s.nr === this.ueber ? 1 : s.art === "gebiet" ? 2 : s.art === "start" ? 3 : s.art === "lande" ? 4 : 5, darf = (s) => s.nr === this.gewaehlt || s.nr != null && s.nr === this.ueber || (s.art === "gebiet" ? this.zonen.get(s.id).k < 0.5 : s.art === "start" ? s.p.k > 0.6 : s.art === "lande" ? s.p.k > 0.6 && a * this.schmal < 75000 : a > 24000);
      for (const s of this.schilder) if (s.nr != null) s.verdeckt = s.vorn && !this.sichtbar(s);
      // Fähnchen selbst bleiben frei von fremden Namen
      for (const s of this.schilder) if (s.nr != null && s.vorn && s.p.k > 0.4 && (a * this.schmal < 160000 || s.nr === this.gewaehlt)) belegt.push([s.sx - 3, s.sy - this.gross * (s.p.art === "start" ? 1 : 0.74), s.sx + this.gross * 0.6, s.sy, s]);
      for (const m of this.marken.values()) if (m.frei && m.da) { const x = m.sx - m.b * m.mitte[0], y = m.sy - m.h * m.mitte[1]; belegt.push([x, y, x + m.voll, y + m.h, m]); }
      // Was auf der Insel nördlicher liegt, soll auch als Schild höher stehen (sonst steht Innsbruck über Kössen), entsprechend für links und rechts
      const vertauscht = (s) => { let n = 0; for (const [, , , , q] of belegt) if (q !== s && q.art === "gebiet") {
        const dx = s.lx + s.b / 2 - q.lx - q.b / 2, dy = s.ly - q.ly, ex = s.sx - q.sx, ey = s.sy - q.sy;
        if (Math.abs(dx) < (s.b + q.b) / 2 && dy * ey < 0) n += Math.min(90, 3 * Math.abs(ey)); if (Math.abs(dy) < s.h && dx * ex < 0) n += Math.min(90, 1.5 * Math.abs(ex)); } return n; };
      for (const s of [...this.schilder].sort((p, q) => rang(p) - rang(q) || p.w - q.w)) {
        let an = s.vorn && darf(s) && s.sx > -40 && s.sx < W + 40 && s.sy > -20 && s.sy < H + 40 && !(s.verdeckt && rang(s) > 1);
        const stoert = () => s.ly < kopf || belegt.some(([x0, y0, x1, y1, wer]) => wer !== s && s.lx < x1 + 4 && s.lx + s.b > x0 - 4 && s.ly < y1 + 1 && s.ly + s.h > y0 - 1);
        if (an && s.art === "gebiet") {      // Gebietsnamen weichen ein Stück zur Seite, nach oben oder unten aus, statt zu verschwinden (Nachbargebiete liegen dicht beieinander)
          const h = s.h + 7, w = s.weg || [0, 0], x = s.lx - w[0] * s.b, y = s.ly - w[1] * h; an = false;
          let bester = 1e9, wo = null; for (const weg of AUSWEICHEN) {      // freie Stelle mit dem kürzesten Weg; die bisherige bekommt einen Vorsprung, sonst springen die Schilder beim Drehen
            s.lx = klemme(x + weg[0] * s.b, 4, Math.max(4, W - s.b - 4)); s.ly = Math.max(kopf, y + weg[1] * h); const kosten = Math.hypot(s.lx - x, (s.ly - y) * 1.3) - (weg === s.platz ? 26 : 0) + vertauscht(s);
            if (kosten < bester && !stoert()) { bester = kosten; wo = [weg, s.lx, s.ly]; } }
          if (wo) { [s.platz, s.lx, s.ly] = wo; s.weg = [(s.lx - x) / s.b, (s.ly - y) / h]; an = true; }
          if (!an) { s.weg = null; s.lx = x; s.ly = y; }
        } else if (an && rang(s) > 0) an = !stoert();
        if (an) belegt.push([s.lx, s.ly, s.lx + s.b, s.ly + s.h, s]); if (an !== s.an) { s.an = an; s.e.classList.toggle("an", an); }
      }
    }
    for (const s of this.schilder) if (s.an) s.e.style.transform = `translate(${s.lx.toFixed(1)}px, ${s.ly.toFixed(1)}px)`;
    this.q("#karteNord").style.transform = `rotate(${this.ist.g}rad)`;
  }

  zeichne(dt, jetzt) {
    if (!this.insel?.fertig || !this.q("#karteLaden").hidden) return; this.uhr += dt; if (this.wartetWind && jetzt > (this.tWind || 0)) { this.tWind = jetzt + 500; if (this.q("#windfilter").hidden && !this.heute && this.q("#platzkarte").hidden && !this.q("#kHoehe").value) this.wartetWind = false; else if (this.w.wind?.()) this.windNeu(); } if (jetzt > (this.tGeladen || 0)) { this.tGeladen = jetzt + 3000; this.zeigeGeladen(); } this.tastatur(dt); this.setzeKamera(dt);
    this.gross = (this.w.touch ? 30 : 32) * (1.25 - 0.45 * glatt(60000, 500000, this.ist.a));
    this.aufsatz?.bild?.(dt, jetzt); if (!this.aufsatz) { const b = this.w.begleiter; if (b) b.bild(this, jetzt); else if (!this.q("#kMit").hidden) { this.q("#kMit").hidden = true; for (const id of [...this.marken.keys()]) if (/^f\d/.test(id)) this.nimmMarke(id); this.linien.leere(); } } const ruhig = Math.abs(this.soll.a / this.ist.a - 1) < 0.5; if (ruhig) this.insel.fein(this.kam, jetzt, this.w.touch ? { hoechstens: 44, nah: 17000, mittel: 58000 } : { hoechstens: 72, nah: 24000, mittel: 78000 });
    this.pfeile?.zeichne(jetzt); if (this.windOrt) { const o = this.windOrt, w = this.q("#windinfo"), a = `${this.ist.x | 0},${this.ist.z | 0},${(this.ist.a / 200) | 0},${(this.ist.g * 100) | 0},${(this.ist.n * 100) | 0}`; if (o.blick !== undefined && o.blick !== a && !w.hidden) this.zeigeWindinfo(null); else o.blick = a; } this.stufeFahnen(); this.insel.vorZeichnen(this.kam, innerWidth, innerHeight, this.uhr, this.gross);
    this.w.nachbild.zeichne(this.insel.szene, this.kam); this.schreibe(jetzt); this.schreibeMarken();
  }
}
