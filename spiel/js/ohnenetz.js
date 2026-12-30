// ohnenetz.js – Fliegen ohne Netz über schon geladenem Gelände (Alex, 30.12.2026). Drei Teile:
//   1. Gelände: Was nicht im Vorrat liegt (welt/vorrat.js), gibt es ohne Netz nicht. H.fehlt sagt das allen auf einmal: Das Bild nimmt die gröbere Kachel darunter, Bäume und Häuser fehlen dort,
//      und wo auch die gröbste Stufe aufhört, läuft das Land in den Dunst aus wie am echten Kartenrand.
//   2. Menü: Ein Band sagt Bescheid, Startplätze ohne geladenes Gelände sind nicht wählbar.
//   3. Das Spiel selbst: sw.js hebt eine vollständige Fassung auf, damit die Seite ohne Netz startet (nur mit https oder am eigenen Rechner möglich, sonst geht nur 1 und 2 in einer offenen Seite).
import { adresse, netz } from "./welt/abruf.js";
import { vorrat } from "./welt/vorrat.js";
import { Hoehen } from "./kern/gelaende-daten.js";

const FEIN = 15;
/** Wo liegt das Gelände in der feinsten Stufe, die es dort gibt, schon auf dem Gerät? */
export class Geladen {
  constructor(H, basis) { this.H = H; this.basis = basis; this.nr = -1; }
  kachel(z, x, y) { return vorrat.hat(adresse(`${this.basis}h/${z}/${x}/${y}.u16`)) && vorrat.hat(adresse(`${this.basis}bild/${z}/${x}/${y}.jpg`)); }
  /** feinste Kachel an einem Ort, ohne Rücksicht darauf, ob sie gerade zu haben ist */
  feinste(lat, lon) {
    const p = this.H.geoZuWelt(lat, lon); for (let z = this.H.zMax; z >= this.H.zMin; z--) { const k = this.H.weltZuKachel(p.x, p.z, z), x = Math.floor(k.fx), y = Math.floor(k.fy); if (this.H.vorhanden(z, x, y)) return [z, x, y]; }
    return null;
  }
  bei(lat, lon) { const k = this.feinste(lat, lon); return !!k && this.kachel(...k); }
  /** je Gebiet die Fläche (km²), die in ihrer feinsten Stufe da ist */
  flaechen() {
    const je = new Map(), H = this.H; vorrat.bilder((z, x, y, g) => { if (z < 13) return; for (let q = 0; q < 4; q++) if (H.vorhanden(z + 1, 2 * x + (q & 1), 2 * y + (q >> 1))) return; je.set(g, (je.get(g) || 0) + (H.kachelGroesse(z) / 1000) ** 2); }); return je;
  }
  /** Maske für die 3D-Karte: ein Punkt je Kachel der Stufe 15, Zeile 0 = Norden. d: { z, x, y, nx, ny } der Übersicht. null = seit dem letzten Mal unverändert */
  maske(d, aus) {
    const s = 2 ** (FEIN - d.z), b = d.nx * s, h = d.ny * s, x0 = d.x * s, y0 = d.y * s;
    if (!this.fein) {      // feinste Stufe je Punkt
      this.fein = new Uint8Array(b * h); for (const r of this.H.stufen) { if (r.z < 13 || r.z > FEIN) continue; const k = 2 ** (FEIN - r.z); for (let y = Math.max(0, r.y[0] * k - y0); y < Math.min(h, (r.y[1] + 1) * k - y0); y++) for (let x = Math.max(0, r.x[0] * k - x0); x < Math.min(b, (r.x[1] + 1) * k - x0); x++) { const i = y * b + x; if (this.fein[i] < r.z) this.fein[i] = r.z; } }
    }
    aus ??= new Uint8Array(b * h); if (this.nr === vorrat.nr) return null; this.nr = vorrat.nr; aus.fill(0); let n = 0;
    vorrat.bilder((z, x, y) => { if (z < 13 || z > FEIN) return; const k = 2 ** (FEIN - z); for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) { const X = x * k + i - x0, Y = y * k + j - y0; if (X < 0 || Y < 0 || X >= b || Y >= h) continue; const q = Y * b + X; if (this.fein[q] === z && !aus[q]) { aus[q] = 255; n++; } } });
    this.anzahl = n; return aus;
  }
}

/** H, gelaende: Welt · geladen: Geladen · band: Element im Menü · start, gebiet: Auswahlfelder · plaetze(gebiet?): Startplätze · hinweis(text): Zeile im Flug · imFlug(): fliegt gerade jemand? */
export function installiereOhneNetz({ H, gelaende, geladen, band, start, gebiet, plaetze, hinweis, imFlug }) {
  const bekannt = new Map(); let gesagt = -1e9;
  // Was gerade gezeichnet wird, bleibt, auch wenn es (Speicher voll) nicht im Vorrat liegt
  const fehlt = (z, x, y) => { const k = Hoehen.schluessel(z, x, y); let f = bekannt.get(k); if (f === undefined) bekannt.set(k, f = !geladen.kachel(z, x, y) && !gelaende.kacheln.get(k)?.mesh); return f; };
  function menue() {
    const weg = netz.weg && !!vorrat.db; let hier = 0;
    for (const o of start.options) { const p = plaetze()[+o.value], ok = !weg || geladen.bei(p.lat, p.lon); o.disabled = !ok; o.textContent = ok ? p.name : `${p.name} · nicht geladen`; if (ok) hier++; }
    for (const o of gebiet.options) o.disabled = weg && !plaetze(o.value).some((p) => geladen.bei(p.lat, p.lon));
    const woanders = weg && [...gebiet.options].some((o) => !o.disabled);
    band.hidden = !netz.weg; if (!netz.weg) return;
    band.innerHTML = !vorrat.db ? "<b>Ohne Netz.</b> Dieser Browser hebt kein Gelände auf, deshalb geht es erst mit Netz weiter." : hier ? "<b>Ohne Netz.</b> Fliegen kannst du überall, wo das Gelände schon geladen ist." : woanders ? "<b>Ohne Netz.</b> Hier ist noch kein Gelände geladen. Wähle ein anderes Gebiet." : "<b>Ohne Netz.</b> Es ist noch kein Gelände geladen. Einmal mit Netz fliegen, dann geht es dort auch ohne.";
    if (weg && start.selectedOptions[0]?.disabled) { const o = [...start.options].find((q) => !q.disabled); if (o) { start.value = o.value; start.dispatchEvent(new Event("input", { bubbles: true })); } }
  }
  function wechsel(weg) {
    bekannt.clear(); H.fehlt = weg && vorrat.db ? fehlt : null; gelaende.randNeu(); menue();
    if (imFlug() && performance.now() - gesagt > 120000) { gesagt = performance.now(); hinweis(weg ? "Kein Netz. Über geladenem Gelände fliegst du normal weiter." : "Netz ist wieder da"); }
  }
  netz.bei(wechsel); if (netz.weg) wechsel(true);
  return {
    menue, get weg() { return netz.weg; },
    /** Darf an diesem Platz gestartet werden? */
    darf: (p) => !netz.weg || !vorrat.db || geladen.bei(p.lat, p.lon),
    /** im Flug, alle paar Sekunden: Ohne Netz ist man aus dem fein geladenen Gelände hinausgeflogen (oder wieder hinein) */
    pruefe(lat, lon, f) { if (!netz.weg || !vorrat.db) { f.grob = false; return; } const grob = !geladen.bei(lat, lon); if (grob && !f.grob) hinweis("Ab hier ist das Gelände ohne Netz nur grob zu sehen"); f.grob = grob; },
  };
}

/** Service Worker des Spiels anmelden und ihn die Fassung vervollständigen lassen (7,6 MB beim ersten Mal, danach nur, was sich geändert hat) */
export function richteStartOhneNetzEin() {
  const eingebettet = (() => { try { return self !== top; } catch { return true; } })(); if (!navigator.serviceWorker || eingebettet) return;      // in einer Vorschau nichts herunterladen
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(() => navigator.serviceWorker.ready).then((r) => setTimeout(() => { if (!netz.weg) r.active?.postMessage("fassung"); }, 9000)).catch((e) => console.info("Start ohne Netz nicht möglich:", e?.message || e));
  if (navigator.userAgentData) navigator.storage?.persist?.().catch(() => {});      // wird das Gerät voll, räumt der Browser sonst ganze Seiten weg; Chrome entscheidet still, andere würden fragen
  setTimeout(() => vorrat.umzug().catch((e) => console.info("Umzug des Geländes", e?.message || e)), 20000);
}
