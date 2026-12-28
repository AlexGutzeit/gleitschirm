// grafik.js – Grafikstufen (Alex, 28.12.2026: „auf guten Geräten richtig geile Grafik, auf dem schwachen Laptop herunterstellen oder Automatik“).
// Auswahl im Startmenü und in der Pause: Automatisch, Niedrig, Mittel, Hoch, Sehr hoch, Extrem. Bergschatten, Himmelslicht in Tälern und der
// Schatten des Schirms kosten fast nichts und sind immer da; die Stufen regeln Auflösung, Reichweiten, Schlagschatten und Nachbearbeitung.
//
// Automatik: beginnt mit „Mittel“ (oder der zuletzt gefundenen Stufe). Unter 40 Bildern je Sekunde über 4 s → eine Stufe tiefer. Brachte das nichts
// und liegt die Rate bei 30, deckelt das Gerät (Energiesparen) → zurück und nicht weiter senken. Über 55 über 25 s → eine Stufe höher (Rechner bis
// „Sehr hoch“, Handy bis „Hoch“); fällt sie danach unter 40, zurück und diese Stufe nicht noch einmal versuchen. „Extrem“ gibt es nur von Hand.
import { stelleBilder } from "./welt/pilotfigur.js";

export const STUFEN = ["niedrig", "mittel", "hoch", "ultra", "extrem"];
export const NAMEN = { auto: "Automatisch", niedrig: "Niedrig", mittel: "Mittel", hoch: "Hoch", ultra: "Sehr hoch", extrem: "Extrem" };
const INFO = {
  auto: "passt sich der Bildrate an", niedrig: "für schwache Geräte, spart Akku", mittel: "ausgewogen", hoch: "volle Schärfe, Schatten von Bäumen und Häusern",
  ultra: "weiter Wald, feines Gelände, Überstrahlung", extrem: "für starke Grafikkarten: alles, dazu Sonnenstrahlen",
};
// kanten: Proben je Bildpunkt; „Hoch“ nimmt 2 und glättet nach (nachbild.js), im Bild von 4 kaum zu unterscheiden, am Laptop 4–7 ms weniger
// dpr: Bildpunkte je CSS-Punkt, höchstens so viel wie der Bildschirm hat (extrem: mindestens 1,5, also überabgetastet)
const WERTE = {
  rechner: {
    niedrig: { dpr: 0.75, faktor: 1.0, vorrat: 220, aniso: 2, haeuser: 1700, wald: { radius: 1100, voll: 480, nah: 100, mittel: 240 }, wolken: [20000, 2600], spiegel: 0, schatten: 0 },
    mittel: { dpr: 1.0, faktor: 1.25, vorrat: 260, aniso: 4, haeuser: 2300, wald: { radius: 1500, voll: 850, nah: 130, mittel: 360 }, wolken: [28000, 4500], spiegel: 0.4, schatten: 0 },
    hoch: { dpr: 1.25, faktor: 1.45, vorrat: 280, aniso: 4, haeuser: 2700, wald: { radius: 1800, voll: 1050, nah: 140, mittel: 420 }, wolken: [32000, 6000], spiegel: 0.5, schatten: 1536, bild: "voll", kontakt: 10, kanten: 2 },
    ultra: { dpr: 1.75, faktor: 2.0, vorrat: 480, aniso: 8, haeuser: 3600, wald: { radius: 2700, voll: 1500, nah: 190, mittel: 600 }, wolken: [42000, 9000], spiegel: 0.75, jedes: true, schatten: 2048, bild: "weit", kontakt: 12 },
    extrem: { dpr: 2, mindest: 1.5, faktor: 2.7, vorrat: 800, aniso: 16, haeuser: 4600, wald: { radius: 3800, voll: 2300, nah: 260, mittel: 850 }, wolken: [55000, 14000], spiegel: 1, jedes: true, schatten: 4096, bild: "weit", kontakt: 18, teiler: 1, strahlen: 0.35 },
  },
  handy: {
    niedrig: { dpr: 1.0, faktor: 0.95, vorrat: 200, aniso: 2, haeuser: 1500, wald: { radius: 1000, voll: 420, nah: 100, mittel: 220 }, wolken: [18000, 2200], spiegel: 0, schatten: 0 },
    mittel: { dpr: 1.5, faktor: 1.2, vorrat: 260, aniso: 4, haeuser: 2100, wald: { radius: 1400, voll: 750, nah: 140, mittel: 300 }, wolken: [24000, 3600], spiegel: 0.35, schatten: 0 },
    hoch: { dpr: 2.0, faktor: 1.35, vorrat: 280, aniso: 4, haeuser: 2500, wald: { radius: 1700, voll: 950, nah: 140, mittel: 380 }, wolken: [30000, 5000], spiegel: 0.45, schatten: 1024, bild: "voll", kontakt: 8, kanten: 2 },
    ultra: { dpr: 2.4, faktor: 1.7, vorrat: 380, aniso: 8, haeuser: 3000, wald: { radius: 2200, voll: 1250, nah: 170, mittel: 500 }, wolken: [38000, 7500], spiegel: 0.6, jedes: true, schatten: 2048, bild: "weit", kontakt: 12 },
    extrem: { dpr: 3, faktor: 2.2, vorrat: 560, aniso: 16, haeuser: 3800, wald: { radius: 3000, voll: 1800, nah: 220, mittel: 700 }, wolken: [48000, 11000], spiegel: 0.8, jedes: true, schatten: 2048, bild: "weit", kontakt: 14, strahlen: 0.35 },
  },
};
const SPERRE = 3 * 86400000;                          // so lange (ms) gilt eine Stufe als zu viel; danach ein neuer Versuch (vielleicht lief nur etwas nebenher)
const gueltig = (s) => (s === "auto" || STUFEN.includes(s) ? s : "auto");
export const grafikstand = (g) => ({ wahl: gueltig(g?.wahl), auto: STUFEN.includes(g?.auto) ? g.auto : "mittel", sperre: STUFEN.includes(g?.sperre) && Date.now() - (g.sperreAb || 0) < SPERRE ? g.sperre : null, sperreAb: g?.sperreAb || 0, anzeige: !!g?.anzeige });
export const anfangsstufe = (stand, zwang) => (STUFEN.includes(zwang) ? zwang : stand.wahl === "auto" ? stand.auto : stand.wahl);

export class Grafik {
  // teile: { renderer, gelaende, wald, haeuser, wolken, spiegel, schlag, nachbild, groesse() }; merke(stand); orte: Elemente für die Auswahl
  constructor(teile, stand, { touch, zwang = null, fest = false, orte = [], merke = () => {} }) {
    this.t = teile; this.s = stand; this.touch = touch; this.merke = merke; this.fest = fest || !!zwang; this.zwang = STUFEN.includes(zwang) ? zwang : null;
    this.werte = WERTE[touch ? "handy" : "rechner"]; this.hoechste = touch ? "hoch" : "ultra";
    this.langsam = this.schnell = 0; this.pruefung = null; this.deckel = false;
    this.felder = orte.map((o) => this.baue(o));
    this.stelle(anfangsstufe(stand, zwang), true); this.zeige();
  }
  // Stufe anwenden; nur vor dem Zeichnen eines Bilds aufrufen (nach dem Zeichnen leert eine neue Größe die Fläche → schwarzes Bild)
  stelle(stufe, sofort = false) {
    const w = this.werte[stufe], t = this.t; this.stufe = stufe;
    t.renderer.setPixelRatio(Math.max(w.mindest || 0, Math.min(devicePixelRatio || 1, w.dpr)));
    t.gelaende.faktor = w.faktor; t.gelaende.vorrat = w.vorrat; t.gelaende.setzeAniso(w.aniso);
    t.wald.setzeWeiten(w.wald, sofort); t.haeuser.radius = w.haeuser; [t.wolken.fern, t.wolken.max] = w.wolken;
    t.spiegel.anteil = t.ohneSpiegel ? 0 : w.spiegel; t.spiegel.jedesZweite = !w.jedes;
    stelleBilder(w.dpr > 1.2 && w.schatten ? 2048 : 1024);
    const an = w.schatten > 0; t.schlag.setze(w.schatten, Math.min(2600, w.wald.radius * 1.1)); t.gelaende.setzeSchlag(an); t.wald.setzeSchlag(an); t.haeuser.setzeSchlag(an); t.bauwerke.setzeSchlag(an);
    t.nachbild.setze(w.bild || "leicht", { strahlen: w.strahlen || 0, kontakt: w.kontakt || 0, teiler: w.teiler || 2, kanten: w.kanten ?? 4 });
    t.groesse();
  }
  waehle(wahl) {
    this.s.wahl = gueltig(wahl); if (wahl === "auto") { this.s.sperre = null; this.s.auto = "mittel"; this.deckel = false; }
    this.fest = false; this.zwang = null; this.neu = anfangsstufe(this.s); this.langsam = this.schnell = 0; this.pruefung = null;
    this.zeige(); this.merke({ ...this.s });
  }
  // je Bild VOR dem Zeichnen. laeuft: Flug läuft und nicht Pause
  schritt(dt, fps, laeuft) {
    if (this.neu) { const n = this.neu; this.neu = null; if (n !== this.stufe) { this.stelle(n); this.zeige(); } }
    if (this.fest || this.s.wahl !== "auto") return;
    if (!laeuft || !(fps > 0)) { this.langsam = this.schnell = 0; this.ruhe = 3; return; }
    if ((this.ruhe = (this.ruhe || 0) - dt) > 0) return;                       // nach Pause, Start und Umschalten erst einschwingen lassen
    const i = STUFEN.indexOf(this.stufe), P = this.pruefung;
    if (P) {
      if ((P.zeit -= dt) > 0) return;
      this.pruefung = null;
      if (fps < P.vorher * 1.08 && P.vorher > 26 && P.vorher < 33) { this.deckel = true; this.s.sperre = null; this.wechsle(P.von, "Gerät deckelt die Bildrate"); return; }
    }
    this.langsam = fps < (this.deckel ? 25 : 40) ? this.langsam + dt : Math.max(0, this.langsam - dt * 0.5);
    this.schnell = fps > 55 ? this.schnell + dt : 0;
    if (this.langsam > 4 && i > 0) {
      this.s.sperre = this.stufe; this.s.sperreAb = Date.now();                // zu viel für dieses Gerät: nicht gleich wieder versuchen
      this.pruefung = { von: this.stufe, vorher: fps, zeit: 5 }; this.wechsle(STUFEN[i - 1], `${fps.toFixed(0)} Bilder/s`);
    } else if (this.schnell > 25 && this.stufe !== this.hoechste && STUFEN[i + 1] !== this.s.sperre) this.wechsle(STUFEN[i + 1], `${fps.toFixed(0)} Bilder/s`);
  }
  wechsle(stufe, grund) {
    this.langsam = this.schnell = 0; this.ruhe = 3; this.s.auto = stufe;
    this.stelle(stufe); this.zeige(); this.merke({ ...this.s }); console.info(`Grafik: ${NAMEN[stufe]} (${grund})`);
  }
  // „58 Bilder/s · Hoch (auto)“
  text(fps) { return `${fps.toFixed(0)} Bilder/s · ${NAMEN[this.stufe]}${this.s.wahl === "auto" && !this.zwang ? " (auto)" : ""}`; }

  baue(ort) {
    const zeile = document.createElement("div"); zeile.className = "grafikzeile";
    const wahl = document.createElement("select"); wahl.setAttribute("aria-label", "Grafik");
    for (const s of ["auto", ...STUFEN]) { const o = document.createElement("option"); o.value = s; o.textContent = NAMEN[s]; wahl.append(o); }
    const info = document.createElement("span"); info.className = "grau";
    const l = document.createElement("label"); l.className = "tonhaken"; const h = document.createElement("input"); h.type = "checkbox"; l.append(h, " Bildrate anzeigen");
    const name = document.createElement("b"); name.textContent = "Grafik";
    zeile.append(name, wahl, info); ort.append(zeile, l);
    wahl.addEventListener("change", () => this.waehle(wahl.value));
    h.addEventListener("change", () => { this.s.anzeige = h.checked; this.zeige(); this.merke({ ...this.s }); });
    return { wahl, info, h };
  }
  zeige() {
    for (const f of this.felder) { f.wahl.value = this.zwang || this.s.wahl; f.h.checked = this.s.anzeige; f.info.textContent = this.s.wahl === "auto" && !this.zwang ? `${INFO.auto} – gerade „${NAMEN[this.stufe]}“` : INFO[this.stufe]; }
  }
}
