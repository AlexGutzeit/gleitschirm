// klassen.mjs – Schirme im Flugmodell nach dem Muster der EN 926-2 vermessen: Leistung, Kurven, Bremsweg, Klapper, Frontklapper,
// Fullstall, Steilspirale. Zeigt, ob das Verhalten zur eingetragenen Klasse passt (Nachbildung, keine Zulassungsprüfung!).
// Aufruf: node test/klassen.mjs [kennung …] [--eichen] [--kurz]
//   --eichen: Einstellwinkel, Leinenwiderstand und Beschleuniger so suchen, dass Trimmfahrt, Gleitzahl und Höchstfahrt stimmen
//   --eichen=spirale: nur die Nickdämpfung an der Kippschwelle der Steilspirale suchen (gehört bei --eichen dazu)
//   --schreiben: diese Werte in kern/schirm-eichung.js eintragen
import { SCHIRME, PILOT, pilotFuer } from "../spiel/js/kern/schirm-daten.js";
import { EICHUNG } from "../spiel/js/kern/schirm-eichung.js";
import fs from "node:fs";
import { baueSchirm, startZustand, schritt, messwerte } from "../spiel/js/kern/flugmodell.js";
import { lageWinkel } from "../spiel/js/kern/mathe.js";
const RUHE = { x: 0, y: 0, z: 0 }, ruhig = () => RUHE, DT = 1 / 100;
const args = process.argv.slice(2), nurSpirale = args.includes("--eichen=spirale"), eichen = args.includes("--eichen") || nurSpirale, kurz = args.includes("--kurz");
const wahl = args.filter((a) => !a.startsWith("--"));

const start = (S, ein = {}, sek = 15) => { const z = startZustand(S, { x: 0, y: 1200, z: 0 }, 0, 10.8); z.wuerfel = () => 1; for (let t = 0; t < sek; t += DT) schritt(S, z, ein, ruhig, DT); return z; };
function mittel(S, ein, sek = 30, mess = 10) {
  const z = start(S, ein, sek); let f = 0, w = 0, n = 0;
  for (let t = 0; t < mess; t += DT) { schritt(S, z, ein, ruhig, DT); const m = messwerte(S, z, ruhig); f += m.fahrt; w -= m.vario; n++; }
  return { v: f / n * 3.6, si: w / n, gz: f / w, z };
}
export function leistung(S) {
  const trimm = mittel(S, {}), voll = mittel(S, { beschleuniger: 1 }), halb = mittel(S, { beschleuniger: 0.5 });
  let min = { si: 99 }; for (const b of [0.1, 0.2, 0.3, 0.4]) { const r = mittel(S, { bremseL: b, bremseR: b }, 24, 6); if (r.si < min.si) min = { ...r, b }; }
  return { trimm, voll, halb, min };
}
// Bremsweg bis zum Abriss: beide Bremsen langsam (6 % je s) tiefer
function abrissweg(S) { const z = start(S); for (let b = 0; b < 1; b += 0.06 * DT) { schritt(S, z, { bremseL: b, bremseR: b }, ruhig, DT); if (z.abrissAnteil > 0.5) return b; } return 1; }
// Zeit für Vollkreise mit fester Steuerung
function kreise(S, ein, max = 70) {
  const z = start(S, {}, 10); let w = 0, t = 0, letzte = 0; const um = []; let m;
  while (t < max && um.length < 3) { schritt(S, z, ein, ruhig, DT); t += DT; m = messwerte(S, z, ruhig); w += Math.abs(m.drehrate) * DT; if (w >= 360 * (um.length + 1)) { um.push(t - letzte); letzte = t; } }
  if (!um.length) um.push(360 / (w / t));
  return `${um.map((x) => x.toFixed(0)).join("/")} s (${(-m.vario).toFixed(1)})`;
}
// Einklappen wie beim Testflug: A-Leinen einer Seite kurz herunterziehen, dann Hände weg. anteil = eingeklappter Teil der Spannweite
function klapper(S, anteil, gas = 0, seite = -1) {
  const z = start(S, { beschleuniger: gas }), k0 = lageWinkel(z.qq).kurs, h0 = z.p.y, t0 = z.t;
  let kurs = 0, alt = k0, nick = 0, roll = 0, offen = null, twist = 0, max = 0, gegen = 0, kursOffen = 0;
  while (z.t - t0 < 9) {
    const t = z.t - t0;
    if (t < 0.35) for (let i = 0; i < S.N; i++) { const u = S.stuecke[i].u * seite, grenze = 1 - 2 * anteil; if (u > grenze) z.f[i] = Math.min(z.f[i], 1 - 0.95 * Math.min(1, t / 0.2) * Math.min(1, (u - grenze) / 0.12)); }
    schritt(S, z, { beschleuniger: t < 0.35 ? gas : 0 }, ruhig, DT);
    const L = lageWinkel(z.qq); kurs += ((L.kurs - alt + 540) % 360) - 180; alt = L.kurs;
    nick = Math.min(nick, L.nick); roll = Math.max(roll, Math.abs(L.roll)); twist = Math.max(twist, Math.abs(z.pilot.gier) * 57.3); max = Math.max(max, z.geklappt);
    let g = 0; for (let i = 0; i < S.N; i++) if (S.stuecke[i].u * seite < 0.8 - 2 * anteil) g = Math.max(g, 1 - z.f[i]); gegen = Math.max(gegen, g);
    if (t > 0.4 && offen === null && z.geklappt < 0.03) { offen = t; kursOffen = Math.abs(kurs); }
    if (t > 0.4 && offen !== null && z.geklappt > 0.1) offen = null;
  }
  return `weg ${Math.abs(offen === null ? kurs : kursOffen).toFixed(0)}°/${Math.abs(kurs).toFixed(0)}° vor ${(-nick).toFixed(0)}° roll ${roll.toFixed(0)}° offen ${offen === null ? "nein" : offen.toFixed(1) + " s"} −${(h0 - z.p.y).toFixed(0)} m${gegen > 0.5 ? " GEGENKLAPPER" : ""}${twist > 90 ? ` twist ${twist.toFixed(0)}°` : ""}`;
}
function frontklapper(S, gas = 0) {
  const z = start(S, { beschleuniger: gas }), h0 = z.p.y, t0 = z.t; let vor = 0, rueck = 0, offen = null, kurs = lageWinkel(z.qq).kurs;
  while (z.t - t0 < 8) {
    const t = z.t - t0;
    if (t < 0.35) for (let i = 0; i < S.N; i++) if (Math.abs(S.stuecke[i].u) < 0.75) z.f[i] = Math.min(z.f[i], 1 - 0.9 * Math.min(1, t / 0.2));
    schritt(S, z, { beschleuniger: t < 0.35 ? gas : 0 }, ruhig, DT);
    const L = lageWinkel(z.qq); vor = Math.min(vor, L.nick); if (t < 2.5) rueck = Math.max(rueck, L.nick);
    if (t > 0.4 && offen === null && z.geklappt < 0.03) offen = t;
  }
  const dk = Math.abs(((lageWinkel(z.qq).kurs - kurs + 540) % 360) - 180);
  return `zurück ${rueck.toFixed(0)}° vor ${(-vor).toFixed(0)}° offen ${offen === null ? "nein" : offen.toFixed(1) + " s"} weg ${dk.toFixed(0)}° −${(h0 - z.p.y).toFixed(0)} m`;
}
// Fullstall. pruef: wie im Prüfflug – ganz durchbremsen, halten, langsam vorfüllen (knapp halbe Bremse), dann in 1 s lösen und laufen lassen ·
// grob: aus voller Bremse in 0,5 s loslassen · gekonnt: wie pruef, das Vorschießen aber mit der Bremse abfangen
function fullstall(S, art = "pruef") {
  let nv = 0; const grob = art === "grob";
  const z = start(S), t0 = z.t; let vor = 0, hoch = 0, vmax = 0, kl = 0;
  while (z.t - t0 < 21) { const t = z.t - t0, b0 = t < 2 ? t / 2 : t < 8 ? 1 : grob ? Math.max(0, 1 - (t - 8) * 2) : t < 11.5 ? Math.max(0.45, 1 - 0.275 * (t - 8)) : Math.max(0, 0.45 - (t - 11.5) * 0.45), n0 = lageWinkel(z.qq).nick, b = art === "gekonnt" && t > 8 && b0 < 0.4 && (n0 - nv) / DT < 5 ? Math.max(b0, Math.min(0.6, (-n0 - 12) / 25)) : b0; nv = n0; schritt(S, z, { bremseL: b, bremseR: b }, ruhig, DT); const L = lageWinkel(z.qq); if (t > 8) { vor = Math.min(vor, L.nick); vmax = Math.max(vmax, messwerte(S, z, ruhig).fahrt); kl = Math.max(kl, z.geklappt); } else hoch = Math.max(hoch, L.nick); }
  return `vor ${(-vor).toFixed(0)}° Fahrt bis ${(vmax * 3.6).toFixed(0)}${kl > 0.05 ? ` Klapper ${(kl * 100).toFixed(0)} %` : ""}`;
}
// Steilspirale: mit Gewicht und Innenbremse hinein, bis 14 m/s Sinken bzw. höchstens 2,5 Umdrehungen; dann alles loslassen
function spirale(S) {
  const z = start(S), bmax = Math.min(0.8, 0.9 * abrissweg(S)); let w = 0, t = 0, si = 0, b = 0.4, gmax = 0;
  while (t < 45 && si < 14) { b = Math.min(bmax, b + 0.03 * DT * (w > 180 ? 1 : 0)); schritt(S, z, { bremseR: b, gewicht: 1 }, ruhig, DT); t += DT; const m = messwerte(S, z, ruhig); w += Math.abs(m.drehrate) * DT; si += (-m.vario - si) * DT / 0.5; }
  if (si < 14) return `erreicht nur ${si.toFixed(1)} m/s nach ${(w / 360).toFixed(1)} Umdrehungen`;
  const rein = w / 360; let nach = 0, tn = 0, smax = si; gmax = z.kraftG;
  while (tn < 30) { schritt(S, z, {}, ruhig, DT); tn += DT; const m = messwerte(S, z, ruhig); nach += Math.abs(m.drehrate) * DT; smax = Math.max(smax, -m.vario); gmax = Math.max(gmax, z.kraftG); if (Math.abs(m.drehrate) < 15 && Math.abs(lageWinkel(z.qq).roll) < 25) break; }
  return `14 m/s nach ${rein.toFixed(1)} Umdr. (Bremse ${b.toFixed(2)}), dreht ${nach.toFixed(0)}° nach${tn >= 30 ? " – BLEIBT DRIN" : ""}, bis ${smax.toFixed(0)} m/s ${gmax.toFixed(1)} g`;
}
// Trudeln: aus langsamer Fahrt eine Bremse zügig ganz durch
function trudeln(S) {
  const z = start(S, { bremseL: 0.3, bremseR: 0.3 }), k0 = lageWinkel(z.qq).kurs; let w = 0, alt = k0, erst = null, t = 0;
  while (t < 2) { schritt(S, z, { bremseL: 0.3, bremseR: Math.min(1, 0.3 + t * 1.4) }, ruhig, DT); t += DT; const k = lageWinkel(z.qq).kurs; w += ((k - alt + 540) % 360) - 180; alt = k; let a = 0; for (let i = S.N / 2; i < S.N; i++) a += z.abriss[i] * 2 / S.N; if (erst === null && a > 0.4) erst = z.bR; }
  return `${Math.abs(w).toFixed(0)}° in 2 s${erst === null ? ", kein Abriss" : `, reißt ab bei ${(erst * 100).toFixed(0)} %`}`;
}

// Einstellwinkel → Trimmfahrt, Leinenwiderstand → Gleitzahl, Beschleunigerwinkel → Höchstfahrt (alles bei Startgewicht des Piloten)
// Geht der Schirm mit vollem Gewicht und so viel Innenbremse binnen drei Umdrehungen auf die Nase (Sinken über 8 m/s)? Aus 1500 m Höhe
export function kippt(S, bremse) {
  const z = startZustand(S, { x: 0, y: 1500, z: 0 }, 0, 10.8); z.wuerfel = () => 1; for (let t = 0; t < 8; t += DT) schritt(S, z, {}, ruhig, DT);
  for (let t = 0, w = 0; t < 50 && w < 1080; t += DT) { schritt(S, z, { bremseR: Math.min(bremse, t * 0.5), gewicht: 1 }, ruhig, DT); const m = messwerte(S, z, ruhig); w += Math.abs(m.drehrate) * DT; if (-m.vario > 8) return true; }
  return false;
}
const KIPPT = { "EN A": 0.57, "EN B": 0.54, "EN C": 0.52, "EN D": 0.48, CCC: 0.46 };       // Anteil des Bremswegs, bei dem es kippen soll [A]
export function eicheSpirale(d, pilot) { let lo = 0.5 * d.nickGrund, hi = 1.15 * d.nickGrund; for (let i = 0; i < 7; i++) { d.nickDaempfung = Math.round((lo + hi) / 2); if (kippt(baueSchirm(d, pilot), KIPPT[d.klasse])) hi = d.nickDaempfung; else lo = d.nickDaempfung; } }
export function eiche(d, pilot) {
  const suche = (lo, hi, n, setze, zuTief) => { for (let i = 0; i < n; i++) { const m = (lo + hi) / 2; setze(m); if (zuTief()) lo = m; else hi = m; } const m = (lo + hi) / 2; setze(m); return m; };
  if (![d.einstellwinkel, d.leinenCdA, d.beschleunigerWinkel, mittel(baueSchirm(d, pilot), {}, 6, 2).v].every(Number.isFinite)) throw new Error("Eichung: Startwerte oder Flug ohne gültige Zahl");
  for (let runde = 0; runde < 2; runde++) {
    suche(-4, 7, 12, (m) => { d.einstellwinkel = +m.toFixed(3); }, () => mittel(baueSchirm(d, pilot), {}, 18, 6).v > d.ziel.trimm);
    suche(0.02, 0.9, 10, (m) => { d.leinenCdA = +m.toFixed(3); }, () => mittel(baueSchirm(d, pilot), {}, 18, 6).gz > d.ziel.gleiten);
  }
  suche(-4, 7, 13, (m) => { d.einstellwinkel = +m.toFixed(3); }, () => mittel(baueSchirm(d, pilot), {}, 18, 6).v > d.ziel.trimm);
  suche(0.5, 10, 11, (m) => { d.beschleunigerWinkel = +m.toFixed(2); }, () => { const r = mittel(baueSchirm(d, pilot), { beschleuniger: 1 }, 26, 9); return r.v < d.ziel.vollgas && r.z.geklappt < 0.02; });
}

// Eichwerte in kern/schirm-eichung.js eintragen (vorhandene anderer Schirme bleiben)
const neu = {};
function schreibe(werte) {
  const pfad = new URL("../spiel/js/kern/schirm-eichung.js", import.meta.url), alt = fs.readFileSync(pfad, "utf8"), kopf = alt.slice(0, alt.indexOf("export const"));
  const alle = { ...EICHUNG, ...werte }, zeilen = Object.keys(SCHIRME).filter((k) => alle[k]).map((k) => `  ${k}: ${JSON.stringify(alle[k]).replace(/"(\w+)":/g, " $1: ").replace("}", " }").replace(/,/g, ",")},`);
  fs.writeFileSync(pfad, `${kopf}export const EICHUNG = {\n${zeilen.join("\n")}\n};\n`);
}
export { klapper, frontklapper, fullstall, spirale, trudeln, kreise, abrissweg };
if (import.meta.url === `file://${process.argv[1]}`) for (const [k, roh] of Object.entries(SCHIRME)) {
  if (wahl.length && !wahl.includes(k)) continue;
  const d = structuredClone(roh), pilot = pilotFuer ? pilotFuer(d) : PILOT;
  if (eichen) { if (!nurSpirale) eiche(d, pilot); eicheSpirale(d, pilot); neu[k] = { nickDaempfung: d.nickDaempfung, einstellwinkel: d.einstellwinkel, leinenCdA: d.leinenCdA, beschleunigerWinkel: d.beschleunigerWinkel }; if (args.includes("--schreiben")) schreibe(neu); }
  const S = baueSchirm(d, pilot), L = leistung(S), f = (r) => `${r.v.toFixed(1)} km/h ${r.si.toFixed(2)} m/s GZ ${r.gz.toFixed(1)}`;
  console.log(`\n=== ${k}: ${d.name} (${d.klasse}, ${String(d.leinen).replace(".", ",")}-Leiner), ${S.masse} kg${eichen ? `  → nickDaempfung ${d.nickDaempfung} (${(d.nickDaempfung / d.nickGrund).toFixed(2)}), einstellwinkel ${d.einstellwinkel}, leinenCdA ${d.leinenCdA}, beschleunigerWinkel ${d.beschleunigerWinkel}` : ""}`);
  console.log(`  Trimm ${f(L.trimm)} | halb ${f(L.halb)} | Vollgas ${f(L.voll)}${L.voll.z.geklappt > 0.02 ? " KLAPPT" : ""} | min. Sinken ${L.min.si.toFixed(2)} bei ${L.min.v.toFixed(0)} km/h (Bremse ${L.min.b})   Ziel ${d.ziel.trimm}/${d.ziel.vollgas} km/h, ${d.ziel.minSinken} m/s, GZ ${d.ziel.gleiten}`);
  if (kurz) continue;
  console.log(`  Abriss bei ${(abrissweg(S) * 100).toFixed(0)} % Bremse | Kreise: Gewicht ${kreise(S, { gewicht: 1 })}, 30 %+G ${kreise(S, { bremseR: 0.3, gewicht: 1 })}, 45 %+G ${kreise(S, { bremseR: 0.45, gewicht: 1 })}, 60 %+G ${kreise(S, { bremseR: 0.6, gewicht: 1 })}`);
  console.log(`  Klapper 50 %: ${klapper(S, 0.5)}\n  Klapper 75 %: ${klapper(S, 0.72)}\n  75 % Vollgas: ${klapper(S, 0.72, 1)}`);
  console.log(`  Front: ${frontklapper(S)} | Vollgas: ${frontklapper(S, 1)}\n  Fullstall: ${fullstall(S)} | grob gelöst: ${fullstall(S, "grob")} | abgefangen: ${fullstall(S, "gekonnt")}\n  Spirale: ${spirale(S)}\n  Trudeln: ${trudeln(S)}`);
}
