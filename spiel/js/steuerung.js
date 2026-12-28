// steuerung.js – Maus, Tastatur und zwei Daumen.
// Maus (nach Klick eingefangen): nach hinten ziehen = beide Bremsen, nach links/rechts = linke/rechte Leine dazu; Rad = Beschleuniger.
//   Rechte Maustaste halten = umschauen (beim Zuschauen jede Taste, ohne eingefangene Maus). A/D oder ←/→ = Gewicht verlagern. Leertaste/H = Hände hoch (Bremsen lösen).
// Handy: linke und rechte Bildschirmhälfte je ein Daumen. Nach unten ziehen = Bremse dieser Seite, Loslassen = Hände hoch.
//   Knöpfe neben dem Gas (Tasten O und X): Ohren und B-Stall ziehen, noch einmal = loslassen. Solange sind die Hände an den Gurten: Zug an einer
//   Bremse verlagert nur das Gewicht, beide Bremsen kräftig ziehen lässt die Gurte los.
//   Gasregler unten in der Mitte: antippen/schieben, bleibt stehen (wie ein eingehakter Beschleuniger). Auch: beide Daumen
//   nach oben schieben = Beschleuniger, solange gehalten. Daumen seitlich = Gewicht verlagern. Wischen im oberen Streifen = umschauen.
export class Steuerung {
  constructor(flaeche) {
    this.flaeche = flaeche;
    this.ein = { bremseL: 0, bremseR: 0, gewicht: 0, beschleuniger: 0 };
    this.blick = { gier: 0, nick: 0 };
    this.stick = { x: 0, y: 0 };       // Maus: x −1…1 (links/rechts), y 0…1 (hinten = Bremse)
    this.barStufe = 0;                 // Mausrad: 0…1 in Achteln
    this.tasten = new Set();
    this.daumen = new Map();           // Touch-ID → {seite, x0, y0, x, y, blick}
    this.umschauen = false;
    this.zuschauen = false;            // Autopilot fliegt: Maus und Finger drehen nur den Blick
    this.blickRuhe = 0;                // s, seit denen niemand den Blick bewegt hat
    this.rad = 0;                      // Mausrad/Touchpad: aufgelaufener Weg bis zur nächsten Stufe
    this.beiTaste = null;
    this.griff = null;                 // Hände an den Gurten: "ohren", "bstall" oder null
    this.istTouch = matchMedia("(pointer: coarse)").matches;

    flaeche.addEventListener("click", () => { if (!this.istTouch && !this.zuschauen && document.pointerLockElement !== flaeche) flaeche.requestPointerLock?.()?.catch?.(() => {}); });   // kurz nach Esc lehnt der Browser ab
    document.addEventListener("mousemove", (e) => {
      if (document.pointerLockElement !== flaeche && !(this.zuschauen && this.umschauen)) return;
      if (this.umschauen) {
        this.blickRuhe = 0;
        this.blick.gier -= e.movementX * 0.004; this.blick.nick -= e.movementY * 0.004;
        this.blick.nick = Math.max(-1.3, Math.min(1.45, this.blick.nick));
        return;
      }
      const k = 1 / Math.max(300, innerHeight * 0.6);
      this.stick.x = Math.max(-1, Math.min(1, this.stick.x + e.movementX * k));
      this.stick.y = Math.max(0, Math.min(1, this.stick.y + e.movementY * k));
    });
    flaeche.addEventListener("mousedown", (e) => { if (e.button === 2 || this.zuschauen) this.umschauen = true; });
    document.addEventListener("mouseup", (e) => { if (e.button === 2 || this.zuschauen) this.umschauen = false; });
    flaeche.addEventListener("contextmenu", (e) => e.preventDefault());
    flaeche.addEventListener("wheel", (e) => {
      e.preventDefault();
      // ein Rasten des Mausrads = eine Stufe; Touchpads schicken viele kleine Schritte, die erst zusammen eine ergeben
      const weg = e.deltaY * (e.deltaMode ? 40 : 1);
      this.rad = this.rad * weg < 0 ? weg : this.rad + weg;
      if (Math.abs(this.rad) < 50) return;
      this.barStufe = Math.max(0, Math.min(1, this.barStufe - Math.sign(this.rad) * 0.125)); this.rad = 0;
    }, { passive: false });
    addEventListener("keydown", (e) => {
      if (e.repeat) return;
      this.tasten.add(e.code);
      if (e.code === "Space" || e.code === "KeyH") { this.stick.x = 0; this.stick.y = 0; this.griff = null; }
      if (e.code === "KeyW") this.barStufe = Math.min(1, this.barStufe + 0.25);
      if (e.code === "KeyS") this.barStufe = Math.max(0, this.barStufe - 0.25);
      if (e.code === "KeyB") { this.blick.gier = 0; this.blick.nick = 0; }
      this.beiTaste?.(e.code);
    });
    addEventListener("keyup", (e) => this.tasten.delete(e.code));
    const weg = () => { this.tasten.clear(); this.umschauen = false; this.daumen.clear(); };
    addEventListener("blur", weg); document.addEventListener("visibilitychange", () => { if (document.hidden) weg(); });

    // Touch
    const opt = { passive: false };
    flaeche.addEventListener("touchstart", (e) => {
      e.preventDefault();
      const da = new Set([...e.touches].map((t) => t.identifier));
      for (const id of this.daumen.keys()) if (!da.has(id)) this.daumen.delete(id);   // verpasstes touchend: sonst bliebe die Bremse gezogen
      for (const t of e.changedTouches) {
        // Gasregler (unten Mitte, großzügige Trefferfläche)
        const r = document.getElementById("gasRahmen")?.getBoundingClientRect();
        if (r && r.width > 0 && t.clientX > r.left - 30 && t.clientX < r.right + 30 && t.clientY > r.top - 45) {
          this.daumen.set(t.identifier, { gas: true, rahmen: r });
          this.setzeGas(t.clientX, r);
          continue;
        }
        const blick = this.zuschauen || t.clientY < innerHeight * 0.22;
        this.daumen.set(t.identifier, { seite: t.clientX < innerWidth / 2 ? -1 : 1, x0: t.clientX, y0: t.clientY, x: t.clientX, y: t.clientY, blick, gier0: this.blick.gier, nick0: this.blick.nick });
      }
    }, opt);
    flaeche.addEventListener("touchmove", (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        const d = this.daumen.get(t.identifier);
        if (d?.gas) this.setzeGas(t.clientX, d.rahmen);
        else if (d) { d.x = t.clientX; d.y = t.clientY; }
      }
    }, opt);
    const ende = (e) => { for (const t of e.changedTouches) this.daumen.delete(t.identifier); };
    flaeche.addEventListener("touchend", ende); flaeche.addEventListener("touchcancel", ende);
  }

  setzeGas(x, r) {
    const v = Math.max(0, Math.min(1, (x - r.left) / r.width));
    this.barStufe = v < 0.06 ? 0 : v;
  }

  /** Ohren oder B-Stall ziehen, noch einmal: loslassen */
  greife(was) { this.griff = this.griff === was ? null : was; this.stick.x = this.stick.y = 0; if (this.griff === "bstall") this.barStufe = 0; }

  freigeben() { this.griff = null; this.stick.x = this.stick.y = 0; this.barStufe = 0; this.daumen.clear(); this.umschauen = false; }
  loslassen() { this.griff = null; this.stick.x = 0; this.stick.y = 0; this.barStufe = 0; this.rad = 0; this.daumen.clear(); this.blick.gier = this.blick.nick = 0; }

  // je Bild: Eingaben zu Steuerwerten
  lies(dt) {
    this.blickRuhe += dt;
    let bL = 0, bR = 0, gew = 0, bar = this.barStufe;
    if (document.pointerLockElement === this.flaeche) {
      bL = this.stick.y + Math.max(0, -this.stick.x);
      bR = this.stick.y + Math.max(0, this.stick.x);
    }
    // Tastatur: Pfeile/AD = Gewicht
    if (this.tasten.has("KeyA") || this.tasten.has("ArrowLeft")) gew -= 1;
    if (this.tasten.has("KeyD") || this.tasten.has("ArrowRight")) gew += 1;
    if (this.tasten.has("ArrowDown")) { bL = Math.max(bL, 0.5); bR = Math.max(bR, 0.5); }
    if (this.tasten.has("KeyQ")) bL = Math.max(bL, 0.6);
    if (this.tasten.has("KeyE")) bR = Math.max(bR, 0.6);
    // Daumen
    if (this.daumen.size) {
      const H = Math.max(320, innerHeight);
      let vor = 0, nVor = 0, seit = 0, nSeit = 0;
      for (const d of this.daumen.values()) {
        if (d.gas) continue;
        if (d.blick) {
          this.blickRuhe = 0;
          this.blick.gier = d.gier0 - (d.x - d.x0) * 0.008;
          this.blick.nick = Math.max(-1.3, Math.min(1.45, d.nick0 - (d.y - d.y0) * 0.008));
          continue;
        }
        const dy = (d.y - d.y0) / (0.38 * H), dx = (d.x - d.x0) / (0.25 * H);
        const b = Math.max(0, Math.min(1, dy));
        if (d.seite < 0) bL = Math.max(bL, b); else bR = Math.max(bR, b);
        if (dy < -0.12) { vor += Math.min(1, (-dy - 0.12) / 0.6); nVor++; }
        if (Math.abs(dx) > 0.15) { seit += Math.sign(dx) * Math.min(1, (Math.abs(dx) - 0.15) / 0.6); }
        nSeit++;
      }
      if (nVor === 2) bar = Math.max(bar, vor / 2);
      if (nSeit) gew += seit / nSeit;
    }
    if (this.griff) {
      if (Math.min(bL, bR) > 0.35) this.griff = null; else { gew += bR - bL; bL = bR = 0; }
    }
    this.ein.ohren = this.griff === "ohren" ? 1 : 0; this.ein.bStall = this.griff === "bstall" ? 1 : 0;
    this.ein.bremseL = Math.min(1, bL); this.ein.bremseR = Math.min(1, bR);
    this.ein.gewicht = Math.max(-1, Math.min(1, gew));
    this.ein.beschleuniger = bar;
    return this.ein;
  }
}
