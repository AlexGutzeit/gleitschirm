// steuerung.js (Drache) – dieselbe Belegung und dieselben Werte wie in der Drachenwacht, ohne deren Menüs, Katapult und Greifen.
// Tastatur: W/S oder ↑/↓ Nase, A/D oder ←/→ Kurve, Q/E Rolle, R Salto, Leertaste Feuer, Umschalt/Strg (auch C) Schubhebel vor/zurück.
// Maus (eingefangen): Knüppel, federt zurück; linke Taste Feuer, rechte Salto, Rad Schubhebel. Handy: Knüppel links, Hebel und Knöpfe rechts. Gamepad: linker
// Stick, A Feuer, LB/RB Rolle, Y Salto, RT/LT Schub.
import { SCHUB_SCHWEBEN, SCHUB_BOOST, SCHUB_REISE } from "./flug.js";
const klemme = (v, a = -1, b = 1) => Math.max(a, Math.min(b, v));

export class Drachensteuerung {
  constructor(flaeche, $) {
    this.flaeche = flaeche; this.$ = $; this.aktiv = false; this.schub = SCHUB_REISE; this.maus = { kurve: 0, nicken: 0, feuer: false }; this.finger = { kurve: 0, nicken: 0, feuer: false, rolle: 0, salto: false };
    this.tasten = new Set(); this.rolle = { r: 0, bis: 0 }; this.salto = 0; this.zeit = performance.now(); this.vorher = {}; this.fest = null;      // fest: feste Eingabe für Prüfskripte
    const an = (ziel, art, tu, opt) => ziel.addEventListener(art, (e) => { if (this.aktiv) tu(e); }, opt);
    an(window, "keydown", (e) => {
      if (e.target?.closest?.("input, textarea, select")) return; if (e.ctrlKey && /^Key|^Arrow|^Space/.test(e.code)) e.preventDefault(); if (e.code === "Space" || e.code.startsWith("Arrow")) e.preventDefault(); this.tasten.add(e.code); if (e.repeat) return;
      if (e.code === "KeyQ") this.willRolle(-1); if (e.code === "KeyE") this.willRolle(1); if (e.code === "KeyR") this.willSalto();
    });
    window.addEventListener("keyup", (e) => this.tasten.delete(e.code)); window.addEventListener("blur", () => this.los());
    // Strg+W schließt den Tab und lässt sich nicht abfangen: solange Strg gedrückt ist, fragt der Browser wenigstens nach
    an(window, "beforeunload", (e) => { if (this.tasten.has("ControlLeft") || this.tasten.has("ControlRight")) { e.preventDefault(); e.returnValue = ""; } });
    an(flaeche, "wheel", (e) => this.setzeSchub(this.schub - Math.sign(e.deltaY) * 0.05), { passive: true });
    an(document, "mousemove", (e) => { if (document.pointerLockElement !== flaeche) return; this.maus.kurve = klemme(this.maus.kurve - e.movementX / 260); this.maus.nicken = klemme(this.maus.nicken - e.movementY / 260); });
    an(flaeche, "mousedown", (e) => { if (document.pointerLockElement !== flaeche) return; if (e.button === 0) this.maus.feuer = true; if (e.button === 2) this.willSalto(); });
    window.addEventListener("mouseup", (e) => { if (e.button === 0) this.maus.feuer = false; });
    // Handy
    const basis = $("dKnueppel"), griff = $("dGriff"); let zeiger = null;
    const bewege = (e) => { if (e.pointerId !== zeiger) return; const r = basis.getBoundingClientRect(); let x = (e.clientX - r.left - r.width / 2) / (r.width / 2), y = (e.clientY - r.top - r.height / 2) / (r.height / 2); const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
      this.finger.kurve = -x; this.finger.nicken = -y; griff.style.transform = `translate(calc(-50% + ${x * 34}px), calc(-50% + ${y * 34}px))`; };
    const ende = (e) => { if (e.pointerId !== zeiger) return; zeiger = null; this.finger.kurve = this.finger.nicken = 0; griff.style.transform = "translate(-50%, -50%)"; };
    basis.addEventListener("pointerdown", (e) => { e.preventDefault(); zeiger = e.pointerId; try { basis.setPointerCapture(e.pointerId); } catch { /* Prüfskript ohne echten Finger */ } bewege(e); }); basis.addEventListener("pointermove", bewege); basis.addEventListener("pointerup", ende); basis.addEventListener("pointercancel", ende);
    const knopf = (id, tu) => { const k = $(id), los = () => { k.classList.remove("an"); tu(false); }; k.addEventListener("pointerdown", (e) => { e.preventDefault(); k.classList.add("an"); tu(true); }); for (const a of ["pointerup", "pointercancel", "pointerleave"]) k.addEventListener(a, los); };
    knopf("dFeuer", (a) => { this.finger.feuer = a; }); knopf("dRolleL", (a) => { this.finger.rolle = a ? -1 : 0; if (a) this.willRolle(-1); }); knopf("dRolleR", (a) => { this.finger.rolle = a ? 1 : 0; if (a) this.willRolle(1); }); knopf("dSalto", (a) => { this.finger.salto = a; if (a) this.willSalto(); });
    const hebel = $("dSchub"); let hz = null; const zieh = (e) => { const r = hebel.getBoundingClientRect(); this.setzeSchub(1 - (e.clientY - r.top - 18) / (r.height - 36)); }, hebelLos = (e) => { if (e.pointerId === hz) hz = null; };
    hebel.addEventListener("pointerdown", (e) => { e.preventDefault(); hz = e.pointerId; try { hebel.setPointerCapture(e.pointerId); } catch { /* wie oben */ } zieh(e); }); hebel.addEventListener("pointermove", (e) => { if (e.pointerId === hz) zieh(e); }); hebel.addEventListener("pointerup", hebelLos); hebel.addEventListener("pointercancel", hebelLos);
  }
  schalte(an) { this.aktiv = an; this.los(); if (an) { this.setzeSchub(SCHUB_REISE); this.zeit = performance.now(); } }
  los() { this.tasten.clear(); this.maus.kurve = this.maus.nicken = 0; this.maus.feuer = false; this.rolle.r = 0; this.salto = 0; }
  willRolle(r) { this.rolle = { r, bis: performance.now() + 500 }; }      // kurzer Druck geht zwischen zwei Rechenschritten nicht verloren
  willSalto() { this.salto = performance.now() + 500; }
  setzeSchub(v) { this.schub = klemme(v, 0, 1); const s = this.schub; this.$("dSchubGriff").style.bottom = `calc(${(s * 100).toFixed(1)}% - ${(s * 36).toFixed(1)}px)`; this.$("dSchub").dataset.bereich = s < SCHUB_SCHWEBEN ? "schweben" : s >= SCHUB_BOOST ? "boost" : "normal"; }
  /** der Flug hat Rolle oder Salto übernommen (oder abgelehnt), bzw. den Hebel zurückgestellt */
  erledigt(f) { if (f.rolleGeloest || f.rolleVerweigert) this.rolle.r = 0; if (f.loopGeloest || f.loopVerweigert) this.salto = 0; if (f.schubZurueck !== undefined) this.setzeSchub(f.schubZurueck); }
  gamepad() {
    const p = { nicken: 0, kurve: 0, feuer: false, schub: 0 }; let liste = null; try { liste = navigator.getGamepads?.(); } catch { /* gesperrt */ } if (!liste) return p;
    for (const g of liste) {
      if (!g?.connected || !(g.buttons?.length >= 8)) continue; const tot = (v = 0) => (Math.abs(v) < 0.15 ? 0 : (v - Math.sign(v) * 0.15) / 0.85), b = (i) => !!g.buttons[i]?.pressed, neu = (i) => { const k = `${g.index}:${i}`, j = b(i), v = this.vorher[k]; this.vorher[k] = j; return j && !v; };
      p.kurve -= tot(g.axes[0]); p.nicken -= tot(g.axes[1]); p.feuer ||= b(0); p.schub += (g.buttons[7].value || 0) - (g.buttons[6].value || 0); if (neu(4)) this.willRolle(-1); if (neu(5)) this.willRolle(1); if (neu(3)) this.willSalto();
    }
    return p;
  }
  /** Eingabe für flug.js; flugzeug: Knüppel ziehen = steigen */
  lies(flugzeug = false) {
    if (this.fest) return this.fest; const j = performance.now(), dt = Math.min(0.1, (j - this.zeit) / 1000), T = this.tasten, F = this.finger, M = this.maus, P = this.gamepad(), da = (...k) => (k.some((c) => T.has(c)) ? 1 : 0); this.zeit = j;
    if (document.pointerLockElement === this.flaeche) { const f = Math.exp(-dt * 2.8); M.kurve *= f; M.nicken *= f; } else { M.kurve = M.nicken = 0; M.feuer = false; }
    const hebel = da("ShiftLeft", "ShiftRight") - da("ControlLeft", "ControlRight", "KeyC") + klemme(P.schub); if (hebel) this.setzeSchub(this.schub + dt * 0.7 * hebel);
    const nase = klemme(da("KeyW", "ArrowUp") - da("KeyS", "ArrowDown") + F.nicken + M.nicken + P.nicken), wunsch = this.rolle.r && j < this.rolle.bis ? this.rolle.r : 0;
    return { nicken: flugzeug ? -nase : nase, kurve: klemme(da("KeyA", "ArrowLeft") - da("KeyD", "ArrowRight") + F.kurve + M.kurve + P.kurve), rolle: da("KeyE") - da("KeyQ") || F.rolle || wunsch, looping: !!da("KeyR") || F.salto || j < this.salto, spucken: !!da("Space") || F.feuer || M.feuer || P.feuer, schub: this.schub };
  }
}
