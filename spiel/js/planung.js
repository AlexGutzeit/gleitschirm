// planung.js – der Flugplan des laufenden Flugs: Vorschlag vom Rechner (kern/strecke.js) oder eigene Wendepunkte von der Karte im Pausenmenü.
// Der Autopilot fliegt ihn, die Anzeige zeigt die nächste Wende mit Entfernung und Ankunftshöhe.
import { baueTragkarte, planDauer, planeStrecke, verbinde, verfolge } from "./kern/strecke.js";
import { kennzeiten } from "./kern/luft/schichtung.js";
import { abruf } from "./welt/abruf.js";

let gipfel = null;      // [{ name, lat, lon, h, rang }], einmal geladen
export async function holeGipfel() { gipfel ??= abruf("kacheln/uebersicht/gipfel.json", "json").then((d) => d.gipfel.map(([name, lat, lon, h, rang]) => ({ name, lat, lon, h, rang })), () => []); return gipfel; }

const kom = (x, n) => Math.abs(x).toFixed(n).replace(".", ",");
/** „30,8 km · Ankunft +250 m“; die Ankunftshöhe nur, wenn sie im Gleitflug annähernd reicht – sonst muss man unterwegs ohnehin steigen */
export const zielText = (n) => `${kom(n.dist / 1000, 1)} km` + (n.ankunft > -400 ? ` · Ankunft ${n.ankunft < 0 ? "−" : "+"}${Math.round(Math.abs(n.ankunft) / 10) * 10} m` : "");

export class Flugplan {
  /** H: Höhen, A: Atmosphäre, uhr0: Ortszeit beim Start, start: { x, z, name }, orte: weitere mögliche Wendepunkte [{ name, x, z, h }] */
  constructor({ H, A, uhr0, start, orte = [] }) { Object.assign(this, { H, A, uhr0, start, orte }); this.weg = null; this.punkte = []; this.arbeitet = false; this.eigen = false; this.auftrag = 0; this.besucht = new Set(); }
  get da() { return !!this.weg && !this.weg.fertig; }
  uhr(t) { return this.uhr0 + t / 3600; }
  /** Ende der Thermik als Flugzeit (s) */
  ende(y) { const k = kennzeiten(this.A.tag, y); return ((k.bis ?? this.uhr0 + 1) - this.uhr0) * 3600; }
  async namen() { this.liste ??= [...(await holeGipfel()).map((g) => ({ ...g, ...this.H.geoZuWelt(g.lat, g.lon) })), ...this.orte]; return this.liste; }
  /** Name und genaue Stelle für einen angetippten Punkt: Gipfel in der Nähe, sonst „Punkt n“. fang: so weit (m) darf der Punkt zum Gipfel springen */
  async benenne(x, z, fang = 1500) {
    let best = null, d0 = 1; for (const g of await this.namen()) { const d = Math.hypot(g.x - x, g.z - z), w = d / Math.min(fang, 500 + 250 * Math.min(4, Math.sqrt(g.rang ?? 4))); if (w < d0) { d0 = w; best = g; } }
    return best ? { x: best.x, z: best.z, name: best.name, h: best.h } : { x, z, name: null, h: this.H.hoehe(x, z) };
  }
  nimm(route) { if (this.weg) this.weg.setze(route); else this.weg = verfolge(route); this.punkte = route.wenden.map((w) => ({ ...w })); this.stand = this.stand === undefined ? 0 : this.stand + 1; }
  /** Runde vorschlagen. art: „gross“ (bis die Thermik endet) oder „klein“ (rund anderthalb Stunden). false: heute geht nichts */
  async vorschlag(z, art, y = z.p.y) {
    const nr = ++this.auftrag; this.arbeitet = true;
    try {
      const uhr = this.uhr(z.t), dauer = Math.min(planDauer((this.ende(y) - z.t) / 3600, this.zuegig), art === "klein" ? 1.5 : 9), nahStart = Math.hypot(this.start.x - z.p.x, this.start.z - z.p.z) < 6000, von = nahStart ? this.start : { x: z.p.x, z: z.p.z, name: "Ausgangspunkt" }; if (dauer < 0.4) return false;
      const r = await planeStrecke({ H: this.H, tag: this.A.tag, start: von, namen: await this.namen(), uhr, dauer, seed: 1 + Math.floor(Math.random() * 1e6), meiden: this.besucht }); if (nr !== this.auftrag) return false; if (!r) return false;
      this.TK = r.TK; this.TK.am = uhr; this.heim = r.heim; this.eigen = false; this.runde = { ab: uhr, stunden: r.stunden }; this.nimm(r); return true;
    } finally { if (nr === this.auftrag) this.arbeitet = false; }
  }
  /** Runde geschafft, und es trägt noch mindestens anderthalb Stunden: eine weitere anhängen, über andere Gipfel. false: genug für heute */
  async weiter(z) { if (this.eigen || (this.ende(z.p.y) - z.t) / 3600 < 1.5) return false; if (this.runde) this.zuegig = this.runde.stunden / Math.max(0.1, this.uhr(z.t) - this.runde.ab); for (const p of this.punkte) if (p.name && p.name !== this.start.name) this.besucht.add(p.name); return this.vorschlag(z, "gross"); }
  /** Eigene Wendepunkte [{ x, z, name, h }] ab hier. false: ein Punkt ist so nicht zu erreichen */
  async setze(z, punkte) {
    const nr = ++this.auftrag; if (!punkte.length) { this.loesche(); return true; } this.arbeitet = true;
    try {
      const uhr = this.uhr(z.t), alle = [z.p, ...punkte], mx = (Math.min(...alle.map((p) => p.x)) + Math.max(...alle.map((p) => p.x))) / 2, mz = (Math.min(...alle.map((p) => p.z)) + Math.max(...alle.map((p) => p.z))) / 2, weit = Math.max(...alle.map((p) => Math.max(Math.abs(p.x - mx), Math.abs(p.z - mz)))) + 9000; if (weit > 95000) return false;
      const passt = this.TK && Math.abs(this.TK.am - uhr) < 0.7 && alle.every((p) => { const k = this.TK.feld(p.x, p.z), n = this.TK.n; return k >= 0 && k % n > 4 && k % n < n - 5 && k / n > 4 && k / n < n - 5; });
      const TK = passt ? this.TK : await baueTragkarte({ H: this.H, tag: this.A.tag, x: mx, z: mz, weite: weit }); TK.am = uhr; if (nr !== this.auftrag) return false;
      const r = await verbinde({ H: this.H, TK, von: { x: z.p.x, z: z.p.z }, punkte, uhr }); if (nr !== this.auftrag || !r) return false;
      this.TK = TK; this.heim = null; this.eigen = true; this.nimm(r); return true;
    } finally { if (nr === this.auftrag) this.arbeitet = false; }
  }
  loesche() { this.auftrag++; this.arbeitet = false; this.weg = null; this.punkte = []; this.stand = (this.stand ?? 0) + 1; }
  /** Wendepunkte, die noch vor uns liegen */
  offen() { return this.da ? this.punkte.slice(this.weg.naechste) : []; }
  /** Was der Autopilot braucht (oder null) */
  strecke(y) { return this.da ? { weg: this.weg, ende: this.ende(y), heim: this.heim ? (x, z, t) => this.heim(x, z, this.uhr(t)) : null } : null; }
  /** Nächste Wende von hier aus: { name, x, z, dist (m), kurs (°), ankunft (m über dem Wendepunkt), rest (m) } oder null */
  naechste(p, wind, trimm, gleiten) {
    if (!this.da) return null; const w = this.weg.wende, q = this.punkte[this.weg.naechste] || w, dx = w.x - p.x, dz = w.z - p.z, d = Math.hypot(dx, dz) || 1, lw = (wind.x * dx + wind.z * dz) / d, h = q.h ?? (this.H.hoehe(w.x, w.z) > -400 ? this.H.hoehe(w.x, w.z) : w.hoch);
    return { name: w.wende || q.name, x: w.x, z: w.z, dist: d, kurs: (Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360, ankunft: p.y - d / (0.85 * gleiten * Math.max(2, trimm + lw) / trimm) - h, rest: this.weg.rest };
  }
}
