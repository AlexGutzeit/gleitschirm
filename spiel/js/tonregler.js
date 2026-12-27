// tonregler.js – Lautstärke von Vario und Umgebung getrennt, je mit Stumm-Knopf; dazu der Schnüffler (Alex, 27.12.2026).
// Dieselben Regler stehen im Startmenü und im Pausemenü (im Flug bewusst kein Knopf); beide zeigen denselben Stand.
// Umgebung = alles außer Vario: Fahrtwind, Leinen, Schirm, Kuhglocken, Vögel, Blätter, Wasser, Kirchen.
const NORMAL = 70;                                   // Regler auf 70 % = abgestimmte Lautstärke; 100 % ≈ doppelt (+6 dB)
const pegel = (p) => (p / NORMAL) ** 2;              // Gehör: gleiche Schritte am Regler sollen gleich groß klingen
const BEREICHE = [["vario", "Vario"], ["umgebung", "Umgebung"]];
const zahl = (x) => (Number.isFinite(+x) && x !== null && x !== "" ? Math.min(100, Math.max(0, +x)) : NORMAL);

// gemerkter Stand; die früheren Menüwerte (voll, vario, ohneVario, aus) werden übernommen
export function tonstand(neu, alt) {
  const s = { vario: zahl(neu?.vario), umgebung: zahl(neu?.umgebung), varioAus: !!neu?.varioAus, umgebungAus: !!neu?.umgebungAus, schnueffler: neu?.schnueffler !== false };
  if (!neu && alt) {
    if (alt === "vario") s.schnueffler = false;
    if (alt === "ohneVario" || alt === "aus") s.varioAus = true;
    if (alt === "aus") s.umgebungAus = true;
  }
  return s;
}

export class Tonregler {
  // orte: Elemente, die Regler bekommen; merke(stand): speichern
  constructor(ton, stand, { orte, merke }) {
    this.ton = ton; this.s = stand; this.merke = merke;
    this.felder = orte.map((o) => this.baue(o));
    this.zeige(); this.anTon();
  }
  baue(ort) {
    const feld = {};
    for (const [k, name] of BEREICHE) {
      const zeile = document.createElement("div"); zeile.className = "tonzeile";
      const aus = document.createElement("button"); aus.type = "button";
      const text = document.createElement("span"); text.textContent = name;
      const r = document.createElement("input"); Object.assign(r, { type: "range", min: 0, max: 100, step: 5 }); r.setAttribute("aria-label", `Lautstärke ${name}`);
      const wert = document.createElement("b");
      zeile.append(aus, text, r, wert); ort.append(zeile);
      aus.addEventListener("click", () => { this.schalte(k); this.probe(); });
      r.addEventListener("input", () => { this.s[k] = +r.value; this.s[k + "Aus"] = +r.value === 0; this.neu(); });
      r.addEventListener("change", () => this.probe());
      feld[k] = { aus, r, wert, name };
    }
    const l = document.createElement("label"); l.className = "tonhaken";
    const h = document.createElement("input"); h.type = "checkbox";
    l.append(h, " Schnüffler (Vario tickt schon kurz vor dem Steigen)"); ort.append(l);
    h.addEventListener("change", () => { this.s.schnueffler = h.checked; this.neu(); });
    feld.haken = h;
    return feld;
  }
  hoerbar(k) { return !this.s[k + "Aus"] && this.s[k] > 0; }
  schalte(k, an = !this.hoerbar(k)) {
    this.s[k + "Aus"] = !an;
    if (an && this.s[k] <= 0) this.s[k] = NORMAL;
    this.neu();
  }
  neu() { this.zeige(); this.anTon(); this.merke({ ...this.s }); }
  anTon() { this.ton.setzePegel(this.hoerbar("vario") ? pegel(this.s.vario) : 0, this.hoerbar("umgebung") ? pegel(this.s.umgebung) : 0, this.s.schnueffler); }
  // kurz vorspielen, damit man nicht blind einstellt
  probe() { this.ton.probe(); }
  zeige() {
    for (const f of this.felder) {
      for (const [k] of BEREICHE) {
        const an = this.hoerbar(k), e = f[k];
        e.r.value = an ? this.s[k] : 0; e.wert.textContent = an ? `${this.s[k]} %` : "stumm";
        e.aus.textContent = an ? "🔊" : "🔇"; e.aus.title = an ? `${e.name} stumm schalten` : `${e.name} wieder einschalten`;
      }
      f.haken.checked = this.s.schnueffler; f.haken.disabled = !this.hoerbar("vario");
    }
  }
}
