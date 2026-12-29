// empfindlich.js – wie weit Maus oder Daumen für die volle Bremse müssen (Alex, 29.12.2026: Zwei Zentimeter Maus rissen den Schirm ab).
// Derselbe Regler steht im Startmenü und in der Karte im Flug, beide zeigen denselben Stand. Am Rechner gilt er für die Maus, am Handy für die Daumen.
const klemme = (x) => (Number.isFinite(+x) && +x > 0 ? Math.min(300, Math.max(30, +x)) : 100);
export class Empfindlichkeit {
  /** orte: Elemente, die den Regler bekommen; stand: { maus, daumen } in Prozent; merke(stand): speichern */
  constructor(steuerung, stand, { orte, touch, merke }) {
    this.s = { maus: klemme(stand?.maus), daumen: klemme(stand?.daumen) }; this.steuerung = steuerung; this.merke = merke; this.art = touch ? "daumen" : "maus"; this.felder = orte.map((o) => this.baue(o, touch)); this.zeige();
  }
  baue(ort, touch) {
    const zeile = document.createElement("div"), name = document.createElement("span"), r = document.createElement("input"), wert = document.createElement("b"), hilfe = document.createElement("small"); zeile.className = "tonzeile"; hilfe.className = "empfHilfe";
    name.textContent = touch ? "Daumen" : "Maus"; Object.assign(r, { type: "range", min: 30, max: 300, step: 10 }); r.setAttribute("aria-label", `Empfindlichkeit der Bremsen, ${name.textContent}`);
    hilfe.textContent = touch ? "Empfindlichkeit der Bremsen: Mehr = kürzerer Weg bis zur vollen Bremse." : "Empfindlichkeit der Bremsen: Weniger = du musst die Maus weiter ziehen, der Schirm reißt nicht so leicht ab.";
    zeile.append(name, r, wert); ort.append(zeile, hilfe); r.addEventListener("input", () => { this.s[this.art] = klemme(r.value); this.zeige(); this.merke({ ...this.s }); }); return { r, wert };
  }
  zeige() { for (const f of this.felder) { f.r.value = this.s[this.art]; f.wert.textContent = `${this.s[this.art]} %`; } this.steuerung.empf = { maus: this.s.maus / 100, daumen: this.s.daumen / 100 }; }
}
