// kurven.js – Kurven der Flugwerte im Flugbuch: ein bis drei Felder untereinander (je Feld eine Größe, eine Skala), gemeinsame Zeitachse, gemeinsames
// Fadenkreuz. Farbe gehört zum Flug, nicht zur Größe. Mausrad oder zwei Finger dehnen die Achse, Doppelklick zeigt wieder alles.
const klemme = (v, a, b) => Math.min(b, Math.max(a, v)), G = "#10171f", TINTE = "rgba(255,255,255,.92)", LEISE = "rgba(255,255,255,.62)", GITTER = "rgba(255,255,255,.09)";
export const zahl = (x, n = 0, plus = false) => { const r = Math.abs(x).toFixed(n); return (x < 0 && +r !== 0 ? "−" : plus && +r !== 0 ? "+" : "") + r.replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, n ? "" : "."); };
const nn = (n) => String(n).padStart(2, "0"), hm = (s) => `${Math.floor(s / 3600)}:${nn(Math.floor(s / 60) % 60)}`, hms = (s) => `${hm(s)}:${nn(Math.floor(s) % 60)}`;

/** Alles, was sich zeichnen und ablesen lässt: Name, Einheit, Faktor, Nachkommastellen; null: Nulllinie hervorheben, deckel: größter gezeigter Wert */
export const GROESSEN = {
  hoehe: { name: "Höhe", einheit: "m", n: 0 }, agl: { name: "Höhe über Grund", einheit: "m", n: 0, ab: 0 }, vario: { name: "Steigen", einheit: "m/s", n: 1, plus: true, null: true }, grund: { name: "Fahrt über Grund", einheit: "km/h", f: 3.6, n: 0, ab: 0 }, fahrt: { name: "Fahrt in der Luft", einheit: "km/h", f: 3.6, n: 0, ab: 0 },
  gleit: { name: "Gleitzahl über Grund", einheit: "", n: 1, ab: 0, deckel: 25 }, wind: { name: "Wind", einheit: "km/h", f: 3.6, n: 0, ab: 0 }, weg: { name: "Geflogener Weg", einheit: "km", f: 0.001, n: 1, ab: 0 }, bremseL: { name: "Bremse links", einheit: "%", f: 100, n: 0, ab: 0, bis: 100 }, bremseR: { name: "Bremse rechts", einheit: "%", f: 100, n: 0, ab: 0, bis: 100 },
  gas: { name: "Beschleuniger", einheit: "%", f: 100, n: 0, ab: 0, bis: 100 }, klapp: { name: "Eingeklappt", einheit: "%", f: 100, n: 0, ab: 0 },
};
/** Achsen: Wert je Punkt eines Flugs */
export const ACHSEN = {
  start: { name: "Zeit seit dem Start", x: (f) => Float64Array.from(f.t, (t) => t - f.t[f.von]), text: hms, kurz: hm, schritte: [60, 120, 300, 600, 900, 1800, 3600, 7200, 14400] },
  uhr: { name: "Uhrzeit (Ortszeit)", x: (f) => Float64Array.from(f.t, (t) => t + f.kopf.versatz * 3600), text: hms, kurz: hm, schritte: [60, 120, 300, 600, 900, 1800, 3600, 7200, 14400] },
  weg: { name: "Geflogener Weg", x: (f) => Float64Array.from(f.k.weg, (w) => w / 1000), text: (x) => `${zahl(x, 1)} km`, kurz: (x) => `${zahl(x, x % 1 ? 1 : 0)} km`, schritte: [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100] },
};
/** erster Punkt mit X[i] ≥ x */
export function stelle(X, x) { let a = 0, b = X.length - 1; while (a < b) { const m = (a + b) >> 1; if (X[m] < x) a = m + 1; else b = m; } return a; }
const runderSchritt = (weite, teile) => { const r = weite / teile, p = 10 ** Math.floor(Math.log10(r)), q = r / p; return (q <= 1 ? 1 : q <= 2 ? 2 : q <= 2.5 ? 2.5 : q <= 5 ? 5 : 10) * p; };

export class Kurven {
  /** wirt: Element; beiZeiger(x): Fadenkreuz wurde bewegt */
  constructor(wirt, beiZeiger) {
    this.wirt = wirt; this.beiZeiger = beiZeiger; this.fluege = []; this.groessen = ["hoehe"]; this.achse = "start"; this.zeiger = 0; this.felder = []; this.bereich = null; this.ganz = [0, 60]; this.finger = new Map();
    this.netz = document.createElement("canvas"); this.oben = document.createElement("canvas"); wirt.append(this.netz, this.oben); new ResizeObserver(() => { this.neu = true; }).observe(wirt); this.binde();
  }
  /** fluege: [{ f, farbe, X (Achsenwert je Punkt), aktiv }] */
  setze({ fluege = this.fluege, groessen = this.groessen, achse = this.achse } = {}) {
    if (achse !== this.achse) this.bereich = null; Object.assign(this, { fluege, groessen, achse }); let a = Infinity, b = -Infinity; for (const { f, X } of fluege) { a = Math.min(a, X[f.von]); b = Math.max(b, X[f.bis]); } this.ganz = b > a ? [a, b] : [0, 60]; if (this.bereich) this.dehne(1); this.neu = true;
  }
  get sicht() { return this.bereich || this.ganz; }
  px(x) { const [a, b] = this.sicht; return this.L + (x - a) / (b - a) * (this.B - this.L - this.R); }
  wert(px) { const [a, b] = this.sicht; return a + (px - this.L) / (this.B - this.L - this.R) * (b - a); }
  /** Achse dehnen: k < 1 = näher, um den Wert u herum */
  dehne(k, u = this.zeiger) {
    const [a, b] = this.sicht, [A, E] = this.ganz, klein = this.achse === "weg" ? 0.5 : 60, w = klemme((b - a) * k, Math.min(klein, E - A), E - A); if (w >= (E - A) * 0.999) { this.bereich = null; this.neu = true; return; }
    const v = klemme(u - (u - a) * w / (b - a), A, E - w); this.bereich = [v, v + w]; this.neu = true;
  }
  folge(x) { if (!this.bereich) return; const [a, b] = this.bereich, w = b - a; if (x >= a && x <= b - w * 0.1) return; const [A, E] = this.ganz, v = klemme(x - w * 0.15, A, Math.max(A, E - w)); if (Math.abs(v - a) > w * 1e-6) { this.bereich = [v, v + w]; this.neu = true; } }

  binde() {
    const o = this.oben, ort = (e) => e.clientX - o.getBoundingClientRect().left, setze = (e) => { if (this.fluege.length) this.beiZeiger(klemme(this.wert(ort(e)), ...this.ganz)); }; let paar = null;
    o.addEventListener("pointerdown", (e) => { o.setPointerCapture(e.pointerId); this.finger.set(e.pointerId, ort(e)); if (this.finger.size === 1) setze(e); paar = null; });
    o.addEventListener("pointermove", (e) => {
      if (!this.finger.has(e.pointerId)) { if (e.pointerType === "mouse" && !this.laeuft) setze(e); return; } this.finger.set(e.pointerId, ort(e)); if (this.finger.size === 1) { setze(e); return; }
      const [p, q] = [...this.finger.values()], d = Math.max(12, Math.abs(p - q)), m = (p + q) / 2; if (paar) { const u = this.wert(paar.m); this.dehne(paar.d / d, u); if (this.bereich) { const [a, b] = this.bereich, [A, E] = this.ganz, s = klemme(a - (m - paar.m) * (b - a) / (this.B - this.L - this.R), A, E - (b - a)); this.bereich = [s, s + b - a]; } } paar = { d, m };
    });
    const los = (e) => { this.finger.delete(e.pointerId); paar = null; }; o.addEventListener("pointerup", los); o.addEventListener("pointercancel", los);
    o.addEventListener("wheel", (e) => { e.preventDefault(); if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && this.bereich) { const [a, b] = this.bereich, [A, E] = this.ganz, s = klemme(a + e.deltaX / this.B * (b - a), A, E - (b - a)); this.bereich = [s, s + b - a]; this.neu = true; } else this.dehne(Math.exp(klemme(e.deltaY, -200, 200) * 0.0022), this.wert(ort(e))); }, { passive: false });
    o.addEventListener("dblclick", () => { this.bereich = null; this.neu = true; });
  }

  /** je Bild: Netz und Linien nur, wenn sich etwas geändert hat; das Fadenkreuz immer */
  zeichne() {
    const b = this.wirt.clientWidth, h = this.wirt.clientHeight; if (b < 60 || h < 40) return; const q = Math.min(2, devicePixelRatio || 1);
    if (this.neu || b !== this.B || h !== this.H) { this.neu = false; this.B = b; this.H = h; for (const c of [this.netz, this.oben]) { c.width = Math.round(b * q); c.height = Math.round(h * q); } this.L = 46; this.R = 12; const c = this.netz.getContext("2d"); c.setTransform(q, 0, 0, q, 0, 0); this.linien(c); this.alt = null; }
    const stand = `${this.zeiger}/${this.fluege.length}`; if (stand === this.alt) return; this.alt = stand; const c = this.oben.getContext("2d"); c.setTransform(q, 0, 0, q, 0, 0); c.clearRect(0, 0, b, h); this.kreuz(c);
  }
  linien(c) {
    const { B, H, L, R } = this, n = this.groessen.length, unten = 18, lh = (H - unten) / n, [x0, x1] = this.sicht, A = ACHSEN[this.achse]; c.clearRect(0, 0, B, H); c.font = "11px system-ui, sans-serif"; this.felder = [];
    const s = A.schritte.find((v) => (B - L - R) / ((x1 - x0) / v) > 62) ?? A.schritte.at(-1), marken = []; for (let x = Math.ceil(x0 / s - 1e-9) * s; x <= x1 + 1e-9; x += s) marken.push(Math.round(x * 1000) / 1000);
    this.groessen.forEach((g, nr) => {
      const D = GROESSEN[g], o = nr * lh + 20, u = (nr + 1) * lh - 5, da = this.fluege.filter(({ f }) => f.k[g]), kurven = da.map((q) => this.raffe(q, g, D)); let lo = Infinity, hi = -Infinity; for (const k of kurven) for (const y of k.Y) if (y === y) { if (y < lo) lo = y; if (y > hi) hi = y; }
      if (!(hi > -Infinity)) { lo = 0; hi = 1; } if (D.ab != null) lo = D.ab; if (D.bis != null) hi = D.bis; if (D.null) { lo = Math.min(lo, -1); hi = Math.max(hi, 1); } if (hi - lo < 1e-6) hi = lo + 1; const luft = (hi - lo) * 0.06; if (D.ab == null) lo -= luft; if (D.bis == null) hi += luft;
      const Y = (v) => u - (v - lo) / (hi - lo) * (u - o), st = runderSchritt(hi - lo, Math.max(2, (u - o) / 30)), stellen = Math.max(0, -Math.floor(Math.log10(st) + 1e-9) + (st / 10 ** Math.floor(Math.log10(st)) === 2.5 ? 1 : 0));
      c.lineWidth = 1; c.textBaseline = "middle"; c.textAlign = "right"; for (let v = Math.ceil(lo / st) * st; v <= hi + 1e-9; v += st) { const y = Math.round(Y(v)) + 0.5, null_ = D.null && Math.abs(v) < st * 0.01; c.strokeStyle = null_ ? "rgba(255,255,255,.34)" : GITTER; c.beginPath(); c.moveTo(L, y); c.lineTo(B - R, y); c.stroke(); c.fillStyle = LEISE; c.fillText(zahl(Math.abs(v) < st * 0.01 ? 0 : v, stellen), L - 6, y); }
      c.strokeStyle = GITTER; for (const x of marken) { const p = Math.round(this.px(x)) + 0.5; c.beginPath(); c.moveTo(p, o); c.lineTo(p, u); c.stroke(); }
      c.save(); c.beginPath(); c.rect(L, o - 3, B - L - R, u - o + 6); c.clip(); c.lineJoin = c.lineCap = "round"; c.lineWidth = 2;
      const reihe = [...kurven].sort((p, q) => p.aktiv - q.aktiv); for (const k of reihe) { c.strokeStyle = k.farbe; c.beginPath(); let an = false; for (let i = 0; i < k.X.length; i++) { const y = k.Y[i]; if (y !== y) { an = false; continue; } if (an) c.lineTo(k.X[i], Y(y)); else c.moveTo(k.X[i], Y(y)); an = true; } c.stroke(); }
      c.restore(); c.textAlign = "left"; c.fillStyle = TINTE; c.font = "600 12px system-ui, sans-serif"; const t = D.name + (D.einheit ? ` (${D.einheit})` : ""); c.fillText(t, L, o - 11); const w = c.measureText(t).width; c.font = "11px system-ui, sans-serif"; c.fillStyle = LEISE; const mittel = Math.max(0, ...kurven.map((k) => k.mittel)), zusatz = !da.length ? "nicht aufgezeichnet" : D.null && mittel >= 5 ? `Mittel über ${mittel < 90 ? `${Math.round(mittel)} s` : `${Math.round(mittel / 60)} min`}` : ""; if (zusatz) c.fillText(zusatz, L + w + 10, o - 11);
      this.felder.push({ g, o, u, Y });
    });
    this.marken = marken.map((x) => ({ p: this.px(x), t: A.kurz(x) })).filter(({ p }) => p > L + 14 && p < B - R - 14);
  }
  /** Werte im sichtbaren Bereich, höchstens zwei je drei Bildpunkte (Mittel je Stück; Lücken bleiben Lücken). Steigen mehrerer Flüge gröber, sonst ist es Gestrüpp */
  raffe({ f, X, farbe, aktiv }, g, D) {
    const [x0, x1] = this.sicht, q = f.k[g], fak = D.f ?? 1, a = Math.max(f.von, stelle(X, x0) - 1), b = Math.min(f.bis, stelle(X, x1) + 1), breit = D.null && this.fluege.length > 1 ? 5 : 1.5, stueck = Math.max(1, Math.floor((b - a + 1) / Math.max(40, (this.B - this.L - this.R) / breit))), XX = [], Y = [];
    for (let i = a; i <= b; i += stueck) { let s = 0, m = 0, x = 0, l = 0; for (let j = i; j < i + stueck && j <= b; j++) { x += X[j]; l++; const v = q[j]; if (v === v) { s += v; m++; } } XX.push(this.px(x / l)); Y.push(m * 2 >= l ? Math.min(D.deckel ?? Infinity, s / m * fak) : NaN); }
    return { X: XX, Y, farbe, aktiv: aktiv ? 1 : 0, mittel: stueck * (f.t[f.bis] - f.t[f.von]) / Math.max(1, f.bis - f.von) };
  }
  kreuz(c) {
    if (!this.felder.length) return; const x = this.px(this.zeiger), da = this.fluege.length && x >= this.L - 1 && x <= this.B - this.R + 1, t = ACHSEN[this.achse].text(this.zeiger); c.font = "600 11px system-ui, sans-serif"; const w = c.measureText(t).width + 10, p = klemme(x - w / 2, this.L, this.B - this.R - w);
    c.font = "11px system-ui, sans-serif"; c.fillStyle = LEISE; c.textAlign = "center"; c.textBaseline = "alphabetic"; for (const m of this.marken) { const b = c.measureText(m.t).width / 2 + 5; if (!da || m.p + b < p || m.p - b > p + w) c.fillText(m.t, m.p, this.H - 5); } if (!da) return;
    c.strokeStyle = "rgba(255,255,255,.65)"; c.lineWidth = 1; c.beginPath(); c.moveTo(Math.round(x) + 0.5, this.felder[0].o - 2); c.lineTo(Math.round(x) + 0.5, this.felder.at(-1).u); c.stroke();
    for (const { g, Y } of this.felder) { const D = GROESSEN[g]; for (const { f, X, farbe } of this.fluege) { if (!f.k[g] || this.zeiger < X[f.von] || this.zeiger > X[f.bis]) continue; const v = f.k[g][stelle(X, this.zeiger)]; if (v !== v) continue; c.beginPath(); c.arc(x, Y(Math.min(D.deckel ?? Infinity, v * (D.f ?? 1))), 6, 0, 7); c.fillStyle = G; c.fill(); c.beginPath(); c.arc(x, Y(Math.min(D.deckel ?? Infinity, v * (D.f ?? 1))), 4, 0, 7); c.fillStyle = farbe; c.fill(); } }
    c.font = "600 11px system-ui, sans-serif"; c.fillStyle = "#e8edf2"; c.beginPath(); c.roundRect(p, this.H - 17, w, 16, 4); c.fill(); c.fillStyle = "#10171f"; c.textAlign = "center"; c.textBaseline = "alphabetic"; c.fillText(t, p + w / 2, this.H - 5);
  }
}
