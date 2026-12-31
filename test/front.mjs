// front.mjs – Wann klappt die ganze Vorderkante? Abwind trifft die volle Spannweite (Rand der Thermik, Luftwirbel), je nach Schirm und Gas.
// Aufruf: node test/front.mjs [schirm,…]
import { SCHIRME, pilotFuer } from "../spiel/js/kern/schirm-daten.js";
import { baueSchirm, startZustand, schritt } from "../spiel/js/kern/flugmodell.js";
import { klapperArt } from "../spiel/js/kern/stoerung.js";
import { lageWinkel } from "../spiel/js/kern/mathe.js";
const DT = 1 / 100, arten = (process.argv[2] || "epsilon,codexL,enzo3").split(",");
// Aufwind auf → Abwind ab (m/s) innerhalb der Strecke weg (m), schraeg: eine Seite so viele Meter früher
function flug(S, gas, auf, ab, weg, schraeg = 0) {
  const kante = -260, luft = (p) => { const s = (kante - p.z + schraeg * p.x / 6) / weg, k = Math.max(0, Math.min(1, s)); return { x: 0, y: auf + (-ab - auf) * k * k * (3 - 2 * k), z: 0 }; };
  const z = startZustand(S, { x: 0, y: 1500, z: 0 }, 0, 10.8); z.wuerfel = () => 1; let max = 0, mitte = 0, l = 0, r = 0, vor = 0, zurueck = 0, offen = null, h = 0, amin = 99;
  for (let t = 0; t < 45; t += DT) { schritt(S, z, { beschleuniger: gas }, luft, DT); if (z.p.z > kante + 15) { h = z.p.y; continue; }
    let gl = 0, gr = 0, m = 0, nm = 0; for (let i = 0; i < S.N; i++) { const c = 1 - z.f[i]; if (S.stuecke[i].u < 0) gl += c; else gr += c; if (Math.abs(S.stuecke[i].u) < 0.35) { m += c; nm++; } amin = Math.min(amin, z.alpha[i] * 57.3); }
    if (z.geklappt > max) { max = z.geklappt; mitte = m / nm; l = gl / S.N * 2; r = gr / S.N * 2; } const L = lageWinkel(z.qq); vor = Math.min(vor, L.nick); zurueck = Math.max(zurueck, L.nick);
    if (max > 0.1 && z.geklappt < 0.03) { offen = t; if (z.p.z < kante - 140) break; } if (z.p.z < kante - 200) break; }
  return { max, mitte, l, r, vor, zurueck, amin };
}
if (import.meta.url === `file://${process.argv[1]}`) for (const id of arten) { const S = baueSchirm(SCHIRME[id], pilotFuer(SCHIRME[id])); console.log(`\n${SCHIRME[id].name}`);
  for (const gas of [0, 0.5, 1]) for (const [auf, ab, weg] of [[3, 1, 20], [4, 2, 12], [5, 3, 12], [5, 3, 6], [6, 4, 6]]) { const q = flug(S, gas, auf, ab, weg); console.log(`  Gas ${(gas * 100).toFixed(0).padStart(3)} %, +${auf} → −${ab} m/s auf ${String(weg).padStart(2)} m: zu ${(q.max * 100).toFixed(0).padStart(3)} % (Mitte ${(q.mitte * 100).toFixed(0)}, links ${(q.l * 100).toFixed(0)}, rechts ${(q.r * 100).toFixed(0)}), Anstellwinkel bis ${q.amin.toFixed(1)}°, vor ${(-q.vor).toFixed(0)}° zurück ${q.zurueck.toFixed(0)}°`); } }

// Geprüft wird der erste Klapper; ohne Pilot folgen aus dem Vorschießen oft weitere. Meldung: Kante über die ganze Breite → „front“; Fallböe unter einer Seite → diese Seite; angelegte Ohren → nichts; nach dem Öffnen wieder leer
if (import.meta.url === `file://${process.argv[1]}`) {
  let schlecht = 0; const soll = (name, ist, erwartet) => { const ok = ist === erwartet; if (!ok) schlecht++; console.log(`  ${ok ? "ok  " : "FEHLER"} ${name}: ${ist || "keine"}`); }; console.log("\nMeldung");
  for (const id of arten) { const S = baueSchirm(SCHIRME[id], pilotFuer(SCHIRME[id]));
    for (const [name, luft, ein, erwartet] of [["Abwindkante quer", (p) => ({ x: 0, y: p.z > -260 ? 5 : -3, z: 0 }), { beschleuniger: 0.5 }, "front"], ["Fallböe links", (p, t) => ({ x: 0, y: p.x < -1 && p.z < -260 && p.z > -285 ? -7 : 0, z: 0 }), {}, "links"], ["Fallböe rechts", (p, t) => ({ x: 0, y: p.x > 1 && p.z < -260 && p.z > -285 ? -7 : 0, z: 0 }), {}, "rechts"], ["Ohren angelegt", () => ({ x: 0, y: 0, z: 0 }), { ohren: 1 }, ""]]) {
      const z = startZustand(S, { x: 0, y: 1500, z: 0 }, 0, 10.8), F = {}, folge = []; z.wuerfel = () => 1; let war = false, ruhe = 0;      // bis der Schirm nach dem ersten Klapper 8 s lang ruhig fliegt; Hochleister klappen ohne Pilot mehrfach nach
      for (let t = 0; t < (war ? 240 : 50) && ruhe < 8; t += DT) { schritt(S, z, war ? {} : ein, luft, DT); ruhe = war && z.geklappt < 0.05 ? ruhe + DT : 0; const a = klapperArt(S, z, F); if (a) war = true; if (a && folge.at(-1) !== a) folge.push(a); }
      soll(`${id} ${name}${folge.length > 1 ? ` (danach noch: ${folge.slice(1).join(", ")})` : ""}`, folge[0] || "", erwartet); soll(`${id} ${name}, danach`, klapperArt(S, z, F), ""); } }
  console.log(schlecht ? `${schlecht} Abweichungen` : "alles in Ordnung"); process.exitCode = schlecht ? 1 : 0;
}
