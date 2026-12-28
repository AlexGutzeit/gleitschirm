// abstieg.mjs – Abstiegshilfen aller Schirme im Physikkern: Ohren (Sinken, Gas, Öffnen, Turbulenz, mit Spirale) und B-Stall (Sinken, Vorschießen, Anfahren).
// Aufruf: node test/abstieg.mjs [kennung …]
// Zielwerte aus Handbüchern und Berichten: Ohren 2–3,5 m/s, mit Gas rund 0,5 m/s mehr; B-Stall 6–10 m/s (Quellen in QUELLEN.md).
import { SCHIRME, pilotFuer } from "../spiel/js/kern/schirm-daten.js";
import { baueSchirm, startZustand, schritt, messwerte } from "../spiel/js/kern/flugmodell.js";
import { lageWinkel } from "../spiel/js/kern/mathe.js";
const DT = 1 / 100, R = { x: 0, y: 0, z: 0 }, ruhig = () => R, wahl = process.argv.slice(2); let schlecht = 0;
const boeig = (p, t) => ({ x: 0.8 * Math.sin(t * 1.7 + p.x * 0.11), y: 1.3 * Math.sin(t * 1.1 + p.x * 0.13) + 0.9 * Math.sin(t * 2.9 + p.z * 0.09), z: 0.8 * Math.sin(t * 1.3 + 2) });   // ± 2 m/s, kräftig bewegte Luft
function flieg(S, z, ein, sek, mess = sek, luft = ruhig) { const r = { f: 0, si: 0, vor: 0, zur: 0, klapp: 0, vmax: 0, sack: 0 }; let n = 0;
  for (let t = 0; t < sek; t += DT) { schritt(S, z, ein, luft, DT); const m = messwerte(S, z, luft), k = lageWinkel(z.qq).nick; r.vor = Math.max(r.vor, -k); r.zur = Math.max(r.zur, k); r.klapp = Math.max(r.klapp, z.geklappt - z.ohrFlaeche); r.vmax = Math.max(r.vmax, m.fahrt); if (z.abrissAnteil > 0.3) r.sack += DT; if (t > sek - mess) { r.f += m.fahrt; r.si -= m.vario; n++; } }
  r.f *= 3.6 / n; r.si /= n; return r; }
for (const [k, d] of Object.entries(SCHIRME)) {
  if (wahl.length && !wahl.includes(k)) continue; const S = baueSchirm(d, pilotFuer(d)), z = startZustand(S, { x: 0, y: 2000, z: 0 }, 0, 10.8), F = [];
  flieg(S, z, {}, 15); const o = flieg(S, z, { ohren: 1 }, 18, 6), og = flieg(S, z, { ohren: 1, beschleuniger: 1 }, 18, 6); flieg(S, z, { ohren: 1 }, 8);
  let auf = 0; while (z.geklappt > 0.03 && auf < 20) { schritt(S, z, {}, ruhig, DT); auf += DT; } const tb = flieg(S, z, { ohren: 1 }, 60, 60, boeig), tg = flieg(S, z, { ohren: 1, beschleuniger: 0.6 }, 60, 60, boeig); flieg(S, z, {}, 15);
  const sp = flieg(S, z, { ohren: 1, gewicht: 1 }, 25, 5); flieg(S, z, {}, 15);
  if (!(o.si > 2 && o.si < 3.6 && o.sack === 0)) F.push("Ohren"); if (!(og.si > o.si && og.f > o.f && og.sack === 0)) F.push("Gas"); if (auf > 6) F.push("öffnen nicht");
  let t = `${k.padEnd(11)} ${d.klasse} | Ohren ${o.f.toFixed(0)} km/h ${o.si.toFixed(1)} m/s, Gas ${og.f.toFixed(0)} km/h ${og.si.toFixed(1)}, auf ${auf.toFixed(1)} s, bewegte Luft: Sackflug ${tb.sack.toFixed(0)} s, mit Gas ${tg.sack.toFixed(0)} s von 60, Gewichtskurve ${sp.si.toFixed(1)} m/s`;
  if (d.leinen > 2) { const b = flieg(S, z, { bStall: 1 }, 8, 3), a = flieg(S, z, {}, 12, 3); t += ` | B-Stall ${b.si.toFixed(1)} m/s, vor ${a.vor.toFixed(0)}°, ohne Strömung ${a.sack.toFixed(1)} s, Klapper ${(a.klapp * 100).toFixed(0)} %`; if (!(b.si > 6 && b.si < 10.5 && a.vor < 50 && a.sack < 6 && a.klapp < 0.2)) F.push("B-Stall"); }
  else { flieg(S, z, { bStall: 1 }, 3); if (z.bStall) F.push("Zweileiner im B-Stall"); }
  console.log(t + (F.length ? `  ← PRÜFEN: ${F.join(", ")}` : "")); schlecht += F.length;
}
console.log(schlecht ? `${schlecht} Auffälligkeiten` : "alles im erwarteten Bereich"); process.exitCode = schlecht ? 1 : 0;
