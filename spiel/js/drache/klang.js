// klang.js (Drache) – Flügelschläge, Feuer- oder Wasserstrahl und der Ruf beim Losfliegen; hängt am Umgebungsregler von ton.js. Herkunft der Aufnahmen: QUELLEN (alle CC0 oder selbst erzeugt)
import { nahtlos } from "../ton.js";
const NAMEN = ["fluegel-1", "fluegel-2", "fluegel-3", "fluegel-4", "gleiten-1", "gleiten-2"];
export class Drachenklang {
  constructor(ton, art = "feuer") { this.ton = ton; this.strahlName = art + "strahl"; this.rufName = "ruf-" + art; this.B = null; this.phase = 0; this.feuer = null; this.nr = 0; this.ruf = true; }
  async lade() {
    const T = this.ton; if (!T.ctx || this.B || this.laedt) return; this.laedt = true; const B = {};
    await Promise.all([...NAMEN, this.strahlName, this.rufName].map(async (n) => { try { const a = await fetch(new URL(`../../modelle/drache/klang/${n}.mp3`, import.meta.url)); if (a.ok) B[n] = await T.ctx.decodeAudioData(await a.arrayBuffer()); } catch (e) { console.warn("Drachenklang", n, e); } })); if (B[this.strahlName]) B[this.strahlName] = nahtlos(T.ctx, B[this.strahlName]);      /* der Strahl läuft als Schleife */ this.B = B;
  }
  /** s: modell.schlag(); speit: Feuer an; f: Flugzustand */
  schritt(s, speit, f) {
    const T = this.ton, B = this.B; if (!B) { if (T.fertig) this.lade(); return; } if (!T.ctx || !T.laeuft || T.still) return this.ruhe(); const t = T.ctx.currentTime;
    if (this.ruf) { this.ruf = false; T.spiele(B[this.rufName], t + 0.4, 0.55, null, 1, T.windBus); }
    // der Abschlag beginnt oben (Phase 0,24) und ist zu hören, wenn die Flügel Luft fassen
    if (this.phase < 0.34 && s.phase >= 0.34 && s.jeS > 0.2 && !f.sturz) { const g = s.kraft < 0.35, n = this.nr++; T.spiele(B[g ? `gleiten-${1 + n % 2}` : `fluegel-${1 + n % 4}`], t, 0.55 * Math.min(1, 0.25 + s.kraft), null, 0.94 + 0.12 * Math.random(), T.windBus); } this.phase = s.phase;
    const L = B[this.strahlName]; if (speit && !this.feuer && L) { const q = T.ctx.createBufferSource(), g = T.ctx.createGain(); q.buffer = L; q.loop = true; g.gain.value = 0; q.connect(g).connect(T.windBus); q.start(t, Math.random() * L.duration * 0.8); g.gain.setTargetAtTime(0.75, t, 0.05); this.feuer = { q, g }; } else if (!speit) this.ruhe();
  }
  ruhe() { const F = this.feuer; if (!F) return; this.feuer = null; const t = this.ton.ctx.currentTime; F.g.gain.cancelScheduledValues(t); F.g.gain.setTargetAtTime(0, t, 0.09); F.q.stop(t + 0.6); }
}
