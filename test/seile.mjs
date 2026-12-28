// seile.mjs – Hilfe für die Flugtests in Node: Leitungen eines Gebiets laden, dem Autopiloten melden und mitschreiben, wie nah er ihnen kommt.
// Mit BLIND=1 in der Umgebung sieht der Autopilot sie nicht (zum Vergleich). Benutzt von landen.mjs und aussen.mjs.
import fs from "node:fs";
import { Leitungen, schirmMass, ARTEN } from "../spiel/js/kern/leitungen.js";
import { dreh, drehZurueck } from "../spiel/js/kern/mathe.js";
import { Werke, schirmPunkte } from "../spiel/js/kern/bauwerke.js";
export async function seilWache(H, ordner, S, x, z, r = 3000) {
  const L = new Leitungen(H, async (p) => { try { return JSON.parse(fs.readFileSync(ordner + p)); } catch { return null; } }), mass = schirmMass(S), W = new Werke(H), punkte = schirmPunkte(S); await L.ladeUm(x, z, r);
  try { W.dazu(JSON.parse(fs.readFileSync(ordner + "bauwerke.json"))); } catch { /* Gebiet ohne Bauwerke */ }
  const w = { min: 60, treffer: null, nr: 0, hindernis: process.env.BLIND ? null : (a, b, c) => Math.max(L.obenBei(a, b, c), W.obenBei(a, b, c)) };
  /** nach jedem Rechenschritt aufrufen */
  w.nimm = (zu) => { if (++w.nr % 3) return; const q = L.naechstes(zu.p); if (q.d < w.min) w.min = q.d; if (!w.treffer && q.d < 25) w.treffer = L.beruehrt(zu.p, (v) => drehZurueck(zu.qq, v), mass); if (!w.treffer) w.treffer = W.beruehrt(zu.p, (v) => dreh(zu.qq, v), punkte); };
  w.text = () => (w.treffer ? `BERÜHRT ${ARTEN[w.treffer.art]?.name || ""} ${w.treffer.name}` : w.min < 60 ? `Seil ${w.min.toFixed(0)} m` : ""); return w;
}
