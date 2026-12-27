// manoever.mjs – Fullstall ausleiten und einseitigen Klapper (durch Fallböe) mit/ohne Gegensteuern fliegen.
import { SCHIRME, PILOT } from "../spiel/js/kern/schirm-daten.js";
import { baueSchirm, startZustand, schritt, messwerte } from "../spiel/js/kern/flugmodell.js";
import { lageWinkel } from "../spiel/js/kern/mathe.js";
const DT = 1 / 150, S = baueSchirm(SCHIRME.codexL, PILOT);
function flug(titel, steuer, luft, sek, alle = 0.5) {
  console.log("\n" + titel);
  const z = startZustand(S, { x: 0, y: 1500, z: 0 }, 0, 10.8);
  for (let t = 0; t < 20; t += DT) schritt(S, z, {}, () => ({ x: 0, y: 0, z: 0 }), DT);
  const t0 = z.t; let naechste = 0, kurs0 = lageWinkel(z.qq).kurs, minNick = 99, maxNick = -99, maxKl = 0, h0 = z.p.y;
  while (z.t - t0 < sek) {
    const t = z.t - t0;
    schritt(S, z, steuer(t, z), (p, tt) => luft(p, tt - t0), DT);
    const L = lageWinkel(z.qq); minNick = Math.min(minNick, L.nick); maxNick = Math.max(maxNick, L.nick); maxKl = Math.max(maxKl, z.geklappt);
    if (t >= naechste) { naechste += alle; const m = messwerte(S, z, () => ({ x: 0, y: 0, z: 0 }));
      let dk = L.kurs - kurs0; dk = ((dk + 540) % 360) - 180;
      const fl = [...z.f].map(f => f > 0.9 ? "█" : f > 0.5 ? "▓" : f > 0.2 ? "▒" : "·").join("");
      console.log(`t ${t.toFixed(1).padStart(4)}  Fahrt ${(m.fahrt * 3.6).toFixed(0).padStart(3)}  Vario ${m.vario.toFixed(1).padStart(5)}  Nick ${L.nick.toFixed(0).padStart(4)}  Roll ${L.roll.toFixed(0).padStart(4)}  Kurs ${dk.toFixed(0).padStart(5)}  Kappe ${fl}`); }
  }
  console.log(`→ Nick ${minNick.toFixed(0)}…${maxNick.toFixed(0)}°, größter Klapper ${(maxKl * 100).toFixed(0)} %, Höhenverlust ${(h0 - z.p.y).toFixed(0)} m`);
}
const ruhig = () => ({ x: 0, y: 0, z: 0 });
flug("Fullstall: 0–2 s Bremse langsam ganz durch, 6 s halten, dann in 0,5 s freigeben", (t) => { const b = t < 2 ? t / 2 : t < 8 ? 1 : Math.max(0, 1 - (t - 8) * 2); return { bremseL: b, bremseR: b }; }, ruhig, 16);
// Fallböe auf der linken Seite: Abwind 4 m/s, 25 m breit, 0,6 s lang, beschleunigt geflogen (halbes Gas)
const boee = (p, t) => ({ x: 0, y: (t > 1 && t < 1.6 && p.x < -1.5) ? -4.5 : 0, z: 0 });
flug("Klapper links (Fallböe), halbes Gas, NICHT gegengesteuert", (t) => ({ beschleuniger: t < 1.6 ? 0.5 : 0 }), boee, 12);
flug("Klapper links (Fallböe), halbes Gas, GEGENGESTEUERT (rechts bremsen, Gewicht rechts, links pumpen)", (t) => {
  if (t < 1.6) return { beschleuniger: 0.5 };
  if (t < 5) return { bremseR: 0.35, gewicht: 0.8, bremseL: 0.25 + 0.25 * Math.sin((t - 1.6) * 9) };
  return {};
}, boee, 12);
