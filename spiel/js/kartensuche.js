// kartensuche.js – Suchfeld auf der 3D-Karte (karte3d.js): Orte, Berge, Gebirge, Seen, Täler, Pässe, Hütten, Burgen, Start- und Landeplätze, Fluggebiete.
// Auswählen schwenkt die Kamera hin und setzt eine Nadel. Namen: kacheln/uebersicht/suche.gz (werkzeug/suche.mjs, © OpenStreetMap-Mitwirkende), erst
// geladen, wenn jemand in das Feld tippt; Plätze und Gebiete aus der Übersicht.
import { abruf } from "./welt/abruf.js";
import { entpacke } from "./welt/insel.js";

const klemme = (v, a, b) => Math.min(b, Math.max(a, v)), HIMMEL = ["nördlich", "nordöstlich", "östlich", "südöstlich", "südlich", "südwestlich", "westlich", "nordwestlich"], HOECHSTENS = 9;
/** Schreibweise egal: Kössen = koessen = Kossen, St. = Sankt, Bindestrich = Leerzeichen */
export const einfach = (s) => s.toLowerCase().replace(/ß/g, "ss").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ae/g, "a").replace(/oe/g, "o").replace(/ue/g, "u").replace(/\bsankt\b|\bst\b\.?/g, "st").replace(/[^a-z0-9]+/g, " ").trim();

/** Kurzform eines Gebirgsnamens: Sellagruppe → Sella, Dachsteingebirge → Dachstein */
const kurz = (s) => s.replace(/ ?(gruppe|gebirge|massiv|stock)$/, "");

/** Wie gut passt die Anfrage (schon vereinfacht) auf einen vereinfachten Namen? 0 = gar nicht */
export function guete(name, frage, worte) {
  if (name === frage) return 125; if (name.startsWith(frage)) return name[frage.length] === " " ? 88 : 76;
  const i = name.indexOf(frage); if (i > 0 && name[i - 1] === " ") return 62;
  if (worte.length > 1) { let g = 58; for (const w of worte) { const k = name.indexOf(w); if (k < 0) return 0; if (k > 0 && name[k - 1] !== " ") g -= 14; } return g; }
  return i > 0 && frage.length > 2 ? 36 : 0;
}
/** Tippfehler: höchstens `erlaubt` Buchstaben anders, fehlend, zu viel oder vertauscht – verglichen mit dem Anfang des Namens */
export function fastGleich(name, frage, erlaubt) {
  const n = Math.min(name.length, frage.length + erlaubt); if (n < frage.length - erlaubt) return false; let vorvor = null, vor = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= frage.length; i++) {
    const z = [i]; let klein = i; for (let j = 1; j <= n; j++) { let v = Math.min(vor[j] + 1, z[j - 1] + 1, vor[j - 1] + (frage[i - 1] === name[j - 1] ? 0 : 1)); if (vorvor && i > 1 && j > 1 && frage[i - 1] === name[j - 2] && frage[i - 2] === name[j - 1]) v = Math.min(v, vorvor[j - 2] + 1); z.push(v); klein = Math.min(klein, v); }
    if (klein > erlaubt) return false; vorvor = vor; vor = z;
  }
  return Math.min(...vor.slice(Math.max(0, frage.length - erlaubt))) <= erlaubt;
}
/** liste: [{ s: Name, s2: [Zweitnamen] (vereinfacht), w: Gewicht, ab: Abzug für Treffer im Zweitnamen }]; beste zuerst. e.ueber = Nummer des Zweitnamens, der gepasst hat */
export function suche(liste, text, hoechstens = HOECHSTENS) {
  const frage = einfach(text), worte = frage.split(" "); if (!frage) return []; let aus = [];
  for (const e of liste) { let g = guete(e.s, frage, worte); e.ueber = -1; if (g < 125 && e.s2) e.s2.forEach((q, i) => { const h = guete(q, frage, worte) - (e.ab || 4); if (h > g) { g = h; e.ueber = i; } }); if (g > 0) aus.push([g + e.w * 0.42, e]); }
  if (!aus.length && frage.length >= 4) { const n = frage.length >= 8 ? 2 : 1; const nah = (s) => (s[0] === frage[0] || s[0] === frage[1] || s[1] === frage[0]) && fastGleich(s, frage, n); for (const e of liste) if (nah(e.s) || e.s2 && !e.ab && (e.ueber = e.s2.findIndex(nah)) >= 0) aus.push([e.w - Math.abs(e.s.length - frage.length) * 2, e]); }
  return aus.sort((a, b) => b[0] - a[0]).slice(0, hoechstens).map((q) => q[1]);
}

export class KartenSuche {
  constructor(karte) {
    this.K = karte; this.liste = null; this.treffer = []; this.nr = 0; const q = this.q = (s) => karte.feld.querySelector(s), f = this.feld = q("#kSuche"), l = q("#kTreffer");
    f.addEventListener("focus", () => { this.lade(); this.zeige(); });
    f.addEventListener("input", () => { q("#kSucheLeer").hidden = !f.value; this.nr = 0; this.zeige(); });
    for (const art of ["keyup", "keypress"]) f.addEventListener(art, (e) => e.stopPropagation());
    f.addEventListener("keydown", (e) => {                                       // die Tasten gehören dem Feld, nicht der Karte oder dem Schirm
      e.stopPropagation(); const n = this.treffer.length;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (n) { this.nr = (this.nr + (e.key === "ArrowDown" ? 1 : n - 1)) % n; this.markiere(); } }
      else if (e.key === "Enter") { e.preventDefault(); if (n) this.nimm(this.treffer[this.nr]); }
      else if (e.key === "Escape") { if (f.value) this.leere(); else f.blur(); }
    });
    f.addEventListener("blur", () => setTimeout(() => { if (document.activeElement !== f) l.hidden = true; }, 150));
    globalThis.visualViewport?.addEventListener("resize", () => this.passeAn());   // Bildschirmtastatur auf oder zu
    q("#kSucheLeer").onclick = () => { this.leere(); this.weg(); f.focus(); };
    l.addEventListener("pointerdown", (e) => e.preventDefault());                 // das Feld behält den Fokus, bis gewählt ist
    l.addEventListener("click", (e) => { const li = e.target.closest("li[data-nr]"); if (li) this.nimm(this.treffer[+li.dataset.nr]); });
  }
  leere() { this.feld.value = ""; this.q("#kSucheLeer").hidden = true; this.treffer = []; this.zeige(); }
  /** Nadel entfernen */
  weg() { this.K.nimmMarke("fund"); }

  async lade() {
    const I = this.K.insel; if (!I || this.fuer === I) return; this.fuer = I;
    const drauf = (x, z) => Math.hypot(x, z) < I.randBei(x, z) * 0.985, neu = (name, art, x, z, w, mehr) => ({ name, art, x, z, w, s: einfach(name), ...mehr });
    const L = this.liste = I.plaetze.map((p, nr) => neu(p.name, p.art === "start" ? "Startplatz" : "Landeplatz", p.x, p.z, p.art === "start" ? 78 : 55, { nr, hoehe: p.hoehe, s2: [einfach(p.gebietName)], ab: 34 }));
    for (const s of this.K.schilder) if (s.art === "gebiet") L.push(neu(s.name, "Fluggebiet", s.x, s.z, 60, { weit: s.weit, s2: [einfach(I.d.gebiete.find((g) => g.id === s.id)?.untertitel || "")], ab: 34 }));      // leichter als Städte: „Innsbruck“ meint zuerst die Stadt, nicht „Innsbruck bis Gastein“
    try {
      this.namen ??= abruf("kacheln/uebersicht/suche.gz", "arrayBuffer").then(entpacke).then((b) => JSON.parse(new TextDecoder().decode(b)));
      const d = await this.namen; if (this.fuer !== I) return; this.fehlt = false;
      for (const [name, lat, lon, a, w, mass, zweit] of d.eintraege) { const o = I.geoZuOrt(lat, lon); if (!drauf(o.x, o.z)) continue;
        const z = zweit ? zweit.split(" · ") : null, s2 = z ? z.map(einfach) : [], s = einfach(name), art = d.arten[a]; if (art === "Gebirge" && kurz(s) !== s) s2.push(kurz(s)); L.push(neu(name, art, o.x, o.z, w, { mass, zweit: z, s2: s2.length ? s2 : null }));
      }
      this.gross = L.filter((e) => e.art === "Ort" && e.w >= 66);
    } catch (e) { console.warn("Suche", e); this.namen = null; this.fuer = null; this.fehlt = true; }
    if (document.activeElement === this.feld) this.zeige();
  }

  /** „9 km nordöstlich von Kufstein“ */
  wo(e) {
    let best = null, d0 = 1e9; for (const o of this.gross || []) { const d = Math.hypot(o.x - e.x, o.z - e.z); if (d < d0 && o !== e) { d0 = d; best = o; } } if (!best) return "";
    return d0 < 2500 ? `bei ${best.name}` : `${Math.round(d0 / 1000)} km ${HIMMEL[Math.round(Math.atan2(e.x - best.x, best.z - e.z) / (Math.PI / 4) + 8) % 8]} von ${best.name}`;
  }
  /** der Name, unter dem gesucht wurde: „Triglav“ bleibt „Triglav“, auch wenn er auf Deutsch Terglau heißt */
  name(e) { return e.zweit?.[e.ueber] || e.name; }
  hoehe(e) { return Math.round(e.hoehe ?? (["Berg", "Pass", "Hütte"].includes(e.art) && e.mass || this.K.insel.hoehe(e.x, e.z))); }
  text(e) {
    const I = this.K.insel, t = [e.art]; if (e.nr != null) return `${e.art} · ${e.hoehe} m · ${I.plaetze[e.nr].gebietName}`; if (e.art === "Fluggebiet") return e.art;
    if (!["Gebirge", "Tal"].includes(e.art)) t.push(`${this.hoehe(e)} m`); t.push(this.wo(e)); return t.filter(Boolean).join(" · ");
  }
  zeige() {
    const l = this.q("#kTreffer"), t = this.feld.value.trim(); l.textContent = ""; this.treffer = []; if (!t || document.activeElement !== this.feld) { l.hidden = true; return; }
    this.treffer = suche(this.liste || [], t); l.hidden = false; const zeile = (kopf, unten, nr) => { const li = document.createElement("li"), b = document.createElement("b"), s = document.createElement("span"); b.textContent = kopf; s.textContent = unten; li.append(b, s); if (nr == null) li.className = "nichts"; else li.dataset.nr = nr; l.append(li); };
    this.treffer.forEach((e, i) => zeile(this.name(e) === e.name ? e.name : `${this.name(e)} (${e.name})`, this.text(e), i));
    if (!this.treffer.length) zeile(this.fuer && !this.gross ? "Lade die Namen …" : "Nichts gefunden", this.fehlt ? "Das Namensverzeichnis ließ sich nicht laden, es gibt nur Start- und Landeplätze." : this.gross ? "Gesucht wird nur auf der Insel." : "");
    this.nr = Math.min(this.nr, Math.max(0, this.treffer.length - 1)); this.passeAn(); this.markiere();
  }
  /** Liste endet über der Bildschirmtastatur */
  passeAn() { const l = this.q("#kTreffer"), v = globalThis.visualViewport; if (!l.hidden && v) l.style.maxHeight = `${Math.round(klemme(v.offsetTop + v.height - l.getBoundingClientRect().top - 10, 90, 420))}px`; }
  markiere() { [...this.q("#kTreffer").children].forEach((li, i) => { li.classList.toggle("an", i === this.nr && this.treffer.length > 0); if (i === this.nr) li.scrollIntoView({ block: "nearest" }); }); }

  /** Hinschwenken; im Menü dazu die Karteikarte unten */
  nimm(e) {
    const K = this.K; const name = this.name(e); this.feld.value = name; this.q("#kSucheLeer").hidden = false; this.feld.blur(); this.q("#kTreffer").hidden = true; K.geschoben = true; K.zeigePlatz(e.nr ?? -1);
    const weit = { Startplatz: 17000, Landeplatz: 13000, Fluggebiet: e.weit / this.K.schmal, Ort: 9000 + 1900 * (e.mass || 3), Berg: 15000, Gebirge: klemme((e.mass || 25) * 1700, 32000, 260000), See: klemme(9000 + (e.mass || 1) * 2300, 11000, 90000), Tal: klemme(12000 + (e.mass || 6) * 1500, 16000, 110000), Pass: 13000, "Hütte": 12000, Burg: 11000, Gegend: 13000 }[e.art] || 16000;
    K.fliegeZu(e.x, e.z, weit, weit > 60000 ? 0.62 : 0.5); if (e.nr != null && !K.aufsatz || e.art === "Fluggebiet") return;
    const m = document.createElement("div"), s = document.createElement("span"); m.className = "marke pin fund"; s.textContent = name; m.append(document.createElement("i"), s); K.setzeMarke("fund", m, e.x, e.z, K.insel.hoehe(e.x, e.z), { mitte: [0, 1], frei: true });
    if (!K.aufsatz) K.zeigeFund(name, this.text(e), e.x, e.z);
  }
}
