// strecke.mjs – fliegt der Autopilot wirklich Strecke? Plant eine Runde und fliegt sie ohne Bild durch, Stunden in wenigen Minuten.
// Aufruf: node test/strecke.mjs [gebiet] [startplatz] [stunden] [uhr] [monat 0–11] [wind km/h] [seed] [schirm] [--spur=datei.json] [--igc=datei.igc: Flugdatei wie aus dem Spiel] [--blind: Leitungen nicht beachten] [--weiter: weitere Runden, solange es trägt] [--laut] [--ohne: ohne Strecke, nur zum Vergleich]
// Bericht: geplante und geflogene Strecke, Wendepunkte, Schnitt, Bärte, Klapper, kleinster Abstand zum Gelände, Landung.
import fs from "node:fs";
import { Hoehen } from "../spiel/js/kern/gelaende-daten.js";
import { Luftdaten, tagUm } from "../spiel/js/kern/luft/umgebung.js";
import { baueAtmosphaere } from "../spiel/js/kern/atmosphaere.js";
import { SCHIRME, pilotFuer } from "../spiel/js/kern/schirm-daten.js";
import { baueSchirm, startZustand, schritt, messwerte } from "../spiel/js/kern/flugmodell.js";
import { baueAutopilot } from "../spiel/js/kern/autopilot.js";
import { planDauer, planeStrecke, verfolge } from "../spiel/js/kern/strecke.js";
import { kennzeiten, steigwert } from "../spiel/js/kern/luft/schichtung.js";
import { Flugschreiber, schreibeIGC } from "../spiel/js/kern/flugdatei.js";
import { utcVersatz } from "../spiel/js/kern/sonne.js";
import { Leitungen, schirmMass, ARTEN } from "../spiel/js/kern/leitungen.js";
import { drehZurueck } from "../spiel/js/kern/mathe.js";

const arg = process.argv.slice(2), wort = arg.filter((a) => !a.startsWith("--")), [geb = "pustertal", name = "Seceda", stunden = "3", uhr = "11.5", monat = "6", wind = "8", seed = "1", schirm = "codexL"] = wort, laut = arg.includes("--laut"), spurDatei = arg.find((a) => a.startsWith("--spur="))?.slice(7);
const DT = 1 / 50, RAD = Math.PI / 180, KACHELN = `${process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`}/kacheln/`, B = KACHELN + geb + "/", G = JSON.parse(fs.readFileSync(B + "gebiet.json"));
const holen = async (p) => { try { const b = fs.readFileSync(B + p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } catch { throw Object.assign(new Error(p), { gibtEsNicht: true }); } };
const H = new Hoehen(G, holen), D = new Luftdaten(H, holen), sp = G.startplaetze.find((s) => s.name.includes(name)) || G.startplaetze[0], w = H.geoZuWelt(sp.lat, sp.lon);
await H.ladeUm(w.x, w.z, 12000, 12); await H.ladeUm(w.x, w.z, 6000, 13); await H.ladeUm(w.x, w.z, 3000, 14);
const g = H.gefaelle(w.x, w.z, 40), l = Math.hypot(g.x, g.z), bergab = { x: -g.x / l, z: -g.z / l }, kurs = (Math.atan2(-g.x, g.z) / RAD + 360) % 360, hb = H.hoehe(w.x, w.z);
const wahl = { monat: +monat, wind: +wind / 3.6, windRichtung: kurs, bezugHoehe: hb, thermik: 1 }, tag = tagUm(H, w.x, w.z, wahl), K = kennzeiten(tag, hb), bis = K.bis ?? +uhr + 1;
const namen = JSON.parse(fs.readFileSync(KACHELN + "uebersicht/gipfel.json")).gipfel.map(([n, lat, lon, h, rang]) => ({ name: n, h, rang, ...H.geoZuWelt(lat, lon) }));
let heim = null; const plan = await planeStrecke({ H, tag, uhr: +uhr, dauer: Math.min(+stunden, planDauer(bis - +uhr)), start: { x: w.x, z: w.z, name: sp.name }, namen, seed: +seed }); let runde = { ab: +uhr, stunden: plan?.stunden };
console.log(`${sp.name}, ${uhr} Uhr, Thermik bis ${bis}, Steigen ${steigwert(tag.stand(+uhr + 1)).toFixed(1)} m/s, Basis ${Math.min(tag.stand(+uhr + 1).lcl, tag.stand(+uhr + 1).zi).toFixed(0)} m`);
console.log(`Plan: ${plan.art} ${plan.km.toFixed(0)} km in ${plan.stunden.toFixed(1)} h über ${plan.wenden.map((q) => q.name).join(" → ")}`);
const A = baueAtmosphaere({ hoehen: H, daten: D, uhr: +uhr, seed: +seed + 2, wahl }); await A.bereite({ x: w.x, y: hb, z: w.z });
const lp = (G.landeplaetze || []).map((q) => { const p = H.geoZuWelt(q.lat, q.lon); return { x: p.x, z: p.z, h: q.hoehe ?? null }; }), d = SCHIRME[schirm], S = baueSchirm(d, pilotFuer(d, (d.startgewicht[0] + d.startgewicht[1]) / 2), { stuecke: 10 });
const x0 = w.x + bergab.x * 40, z0 = w.z + bergab.z * 40, z = startZustand(S, { x: x0, y: H.hoehe(x0, z0) + 35, z: z0 }, kurs, 10.5), luft = A.fuehler(), weg = verfolge(plan);
const LT = new Leitungen(H, async (p) => { try { return JSON.parse(fs.readFileSync(B + p)); } catch { return null; } }), mass = schirmMass(S), seil = { min: 60, wo: "", rund: 0 }; await LT.ladeUm(x0, z0, 3000);
const auto = baueAutopilot({ S, H, A, kurs, hindernis: arg.includes("--blind") ? null : (x, zz, r) => LT.obenBei(x, zz, r), landeplaetze: lp, strecke: arg.includes("--ohne") ? null : { weg, ende: (bis - +uhr) * 3600, heim: (x, zz, t) => (heim ?? plan.heim)(x, zz, +uhr + t / 3600) } }), spur = [], W = weg;
const igcDatei = arg.find((a) => a.startsWith("--igc="))?.slice(6), schrieb = igcDatei ? new Flugschreiber({ pilot: "Autopilot", schirm: d.name, ort: sp.name, tag: Date.UTC(2026, +monat, 15), sim: true, versatz: utcVersatz(2026, +monat, 15, +uhr) }, +uhr, (x, zz) => H.weltZuGeo(x, zz)) : null, windJetzt = { x: 0, z: 0 };
const besucht = new Set(), strecken = [plan]; const gruende = {}, ring = []; let enge = []; let kurbel = 0, klapp = 0, zu = false, min = 1e9, minT = 0, tief = 0, weite = 0, gasZeit = 0, xAlt = z.p.x, zAlt = z.p.z, hMax = 0, baerte = 0, warK = false, steig = 0; const T0 = Date.now(), max = arg.includes("--ohne") ? 3600 : (Math.max(bis, +uhr) - +uhr + 2) * 3600, uhrText = (t) => { const m = Math.floor((+uhr) * 60 + t / 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`; };
for (let n = 0; n * DT < max; n++) {
  if (n % 25 === 0) { const a = A.verwalten(z.p, z.t); if (a) await a; if (n % 200 === 0) { await H.ladeUm(z.p.x, z.p.z, 3500, 13); await H.ladeUm(z.p.x, z.p.z, 1500, 14); await LT.ladeUm(z.p.x, z.p.z, 2500); } if (n % 3000 === 0) H.vergiss(z.p.x, z.p.z); }
  const ein = auto.steuere(z, luft, DT); schritt(S, z, ein, luft, DT); if (ein.beschleuniger > 0.1) gasZeit += DT;
  const agl = auto.zustand.agl, P = auto.pilot.zustand, L = auto.lotse.zustand; if (agl < 0.3) break;
  if (arg.includes("--knapp")) { ring.push(`${uhrText(z.t)}:${(z.t % 60).toFixed(0)} y ${z.p.y.toFixed(0)} agl ${agl.toFixed(0)} ${L.reise} ${P.modus} soart ${L.soart} wunsch ${((L.wunsch + 720) % 360).toFixed(0)} kurs ${((L.kurs + 720) % 360).toFixed(0)} ist ${messwerte(S, z, luft).kurs.toFixed(0)} eilig ${L.eilig} v ${P.steigen.toFixed(1)} Wind ${P.wind?.x.toFixed(1)}/${P.wind?.z.toFixed(1)}${L.ziel ? ` → Bart ${Math.hypot(L.ziel.b.cx[L.ziel.k] - z.p.x, L.ziel.b.cz[L.ziel.k] - z.p.z).toFixed(0)} m, Kern ${L.ziel.b.wk[L.ziel.k].toFixed(1)}·${A.puls(L.ziel.b, z.t, L.ziel.k).toFixed(1)}, Fuß ${(z.p.y - L.ziel.b.h).toFixed(0)} tiefer` : ""} ${L.warum}`); if (ring.length > 45000) ring.shift(); }
  if (schrieb && n % 50 === 0) { const f = messwerte(S, z, luft), t = A.teile(z.p, z.t); windJetzt.x += (t.wind.x - windJetzt.x) * 0.3; windJetzt.z += (t.wind.z - windJetzt.z) * 0.3; const v = schrieb.v = (schrieb.v ?? 0) + (f.vario - (schrieb.v ?? 0)) * 0.7; schrieb.nimm(z.t, z.p, { vario: v, agl, fahrt: f.fahrt, grund: f.grund, spur: f.spur ?? f.kurs, kurs: f.kurs, wind: windJetzt, bremseL: z.bL, bremseR: z.bR, gas: z.bar, klapp: z.geklappt, auto: true }); }
  if (n % 3 === 0) { const q = LT.naechstes(z.p); if (q.d < seil.min) { seil.min = q.d; seil.wo = `${q.F.name || ARTEN[q.F.art].name}, ${uhrText(z.t)}, ${agl.toFixed(0)} m über Grund`; } if (q.d < 25) { const b = LT.beruehrt(z.p, (v) => drehZurueck(z.qq, v), mass); if (b) { console.log(`  ${uhrText(z.t)}  ${ARTEN[b.art].womit}${b.name ? ` (${b.name})` : ""}, ${agl.toFixed(0)} m über Grund`); seil.rund++; break; } } }
  if (z.t > 60 && agl < min && !L.landen) { min = agl; minT = z.t; }
  if (arg.includes("--knapp") && min < 30 && Math.abs(z.t - minT - 6) < DT / 2) enge = ring.filter((_, i) => (ring.length - 1 - i) % 50 === 0 && ring.length - i < 2000); if (z.p.y > hMax) hMax = z.p.y;
  if (z.geklappt > 0.15) { if (!zu) klapp++; zu = true; } else if (z.geklappt < 0.05) zu = false;
  const k = P.modus === "kurbeln"; if (k) { kurbel += DT; steig += dreh_y() * DT; } if (k && !warK) baerte++; if (!k && warK && P.ende) { const g = P.ende.grund === "Kopf" ? L.warum : P.ende.grund, q = gruende[g] ??= [0, 0, 0]; q[0]++; q[1] += P.ende.dauer; q[2] += P.ende.lang; } warK = k;
  if (W.fertig && L.wendeNeu && L.wendeNeu !== "Abend" && arg.includes("--weiter") && bis - +uhr - z.t / 3600 > 1.5) {      // wie im Spiel: noch eine Runde, solange es trägt
    for (const q of W.route.wenden) if (q.name !== sp.name) besucht.add(q.name); const jetzt = +uhr + z.t / 3600, r = await planeStrecke({ H, tag, uhr: jetzt, dauer: planDauer(bis - jetzt, runde.stunden / (jetzt - runde.ab)), start: { x: w.x, z: w.z, name: sp.name }, namen, seed: +seed + besucht.size, meiden: besucht });
    if (r) { runde = { ab: jetzt, stunden: r.stunden }; strecken.push(r); heim = r.heim; W.setze(r); console.log(`  ${uhrText(z.t)}  noch eine Runde: ${r.art} ${r.km.toFixed(0)} km über ${r.wenden.map((q) => q.name).join(" → ")}, ${z.p.y.toFixed(0)} m, ${agl.toFixed(0)} über Grund`); }
  }
  if (L.wendeNeu) { console.log(`  ${uhrText(z.t)}  ${L.wendeNeu === "Heimweg" ? "zu spät für den Rest – Heimweg" : L.wendeNeu === "Abend" ? "Thermik zu Ende, landen" : `erreicht: ${L.wendeNeu}`}, ${z.p.y.toFixed(0)} m, noch ${(W.rest / 1000).toFixed(0)} km`); L.wendeNeu = null; }
  if (n % 250 === 0) { weite += Math.hypot(z.p.x - xAlt, z.p.z - zAlt); xAlt = z.p.x; zAlt = z.p.z; const q = H.weltZuGeo(z.p.x, z.p.z); spur.push([q.lat, q.lon, k ? 0 : 1, +z.p.y.toFixed(0), +agl.toFixed(0), L.reise]); }
  if (laut && n % (300 / DT) === 0) { const f = messwerte(S, z, luft); console.log(`  ${uhrText(z.t)}  ${z.p.y.toFixed(0)} m, ${agl.toFixed(0)} über Grund, ${L.reise} ${P.modus} lang ${P.lang.toFixed(1)}, fehlt ${auto.lotse.reise.fehlt.toFixed(0)}, mc ${auto.lotse.reise.mc.toFixed(1)}, wartet ${auto.lotse.reise.wartet}, Rest ${(W.rest / 1000).toFixed(1)} km, Basis ${A.stand.lcl.toFixed(0)}/${A.stand.zi.toFixed(0)}, Fahrt ${f.fahrt3 ?? (f.fahrt * 3.6).toFixed(0)}`); }
}
function dreh_y() { return auto.pilot.zustand.steigen; }
const m = messwerte(S, z, luft), geo = H.weltZuGeo(z.p.x, z.p.z), nah = lp.reduce((a, q) => Math.min(a, Math.hypot(q.x - z.p.x, q.z - z.p.z)), 1e9), hin = plan.punkte.at(-1).s / 1000, geschafft = W.fertig ? hin : Math.max(0, hin - W.rest / 1000), std = z.t / 3600;
console.log(`${W.fertig ? strecken.includes(W.route) ? `RUNDE GESCHAFFT${strecken.length > 1 ? ` (${strecken.length} Runden, zusammen ${strecken.reduce((a, r) => a + r.km, 0).toFixed(0)} km)` : ""}` : "HEIMGEKOMMEN, Runde abgekürzt" : `nicht geschafft (${W.erreicht.join(", ") || "keine Wende"})`}: ${uhrText(z.t)} ${auto.zustand.agl < 0.3 ? `gelandet, ${nah.toFixed(0)} m vom nächsten Landeplatz` : "noch in der Luft"} (${geo.lat.toFixed(4)} ${geo.lon.toFixed(4)}), ${std.toFixed(1)} h, rund ${geschafft.toFixed(0)} km der Linie = ${(geschafft / std).toFixed(1)} km/h, geflogen ${(weite / 1000).toFixed(0)} km`);
console.log(`  ${baerte} Bärte, ${(kurbel / z.t * 100).toFixed(0)} % der Zeit gekreist, Steigen dabei ${(steig / Math.max(1, kurbel)).toFixed(1)} m/s, größte Höhe ${hMax.toFixed(0)} m, Klapper ${klapp}, im Gas ${(gasZeit / z.t * 100).toFixed(0)} %, knappste Stelle ${min.toFixed(0)} m über Grund (${uhrText(minT)}), nächstes Seil ${seil.min < 60 ? `${seil.min.toFixed(0)} m (${seil.wo})` : "über 60 m weg"}, Aufsetzen ${(m.grund * 3.6).toFixed(0)} km/h, ${((Date.now() - T0) / 1000).toFixed(0)} s gerechnet`);
if (enge.length) console.log("Knappste Stelle:\n" + enge.join("\n") + "\nEnde:");
if (arg.includes("--knapp")) console.log(ring.filter((_, i) => (ring.length - 1 - i) % 50 === 0 && ((ring.length - 1 - i) % 500 === 0 || ring.length - i < 1500)).join("\n"));
if (laut) console.log("  Bärte verlassen:", Object.entries(gruende).sort((a, b) => b[1][0] - a[1][0]).map(([g, q]) => `${g} ${q[0]}× (${(q[1] / q[0]).toFixed(0)} s, zuletzt ${(q[2] / q[0]).toFixed(1)} m/s)`).join(", "));
if (schrieb) fs.writeFileSync(igcDatei, schreibeIGC(schrieb.alsFlug()));
if (spurDatei) fs.writeFileSync(spurDatei, JSON.stringify([{ name: "Plan", p: plan.punkte.map((p) => { const q = H.weltZuGeo(p.x, p.z); return [q.lat, q.lon, 0]; }), w: plan.wenden.map((q) => { const a = H.weltZuGeo(q.x, q.z); return [a.lat, a.lon, q.name]; }) }, { name: sp.name, p: spur }]));
A.ende(); process.exit(0);
