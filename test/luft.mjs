// luft.mjs – Prüfung der Atmosphäre: Massenerhalt, Tagesgang, Bärte, und Testflüge mit dem Regel-Piloten im echten Flugmodell.
// Aufruf: node test/luft.mjs [feld | fluege] [Name des Falls]      (Kacheln unter ~/.local/share/gleitschirm-daten/kacheln oder $GLEITSCHIRM_DATEN)
import { readFileSync, promises as fsp } from "node:fs";
import { Hoehen } from "../spiel/js/kern/gelaende-daten.js";
import { Luftdaten } from "../spiel/js/kern/luft/umgebung.js";
import { baueAtmosphaere } from "../spiel/js/kern/atmosphaere.js";
import { baueAutopilot } from "../spiel/js/kern/autopilot.js";
import { SCHIRME, PILOT } from "../spiel/js/kern/schirm-daten.js";
import { baueSchirm, startZustand, schritt } from "../spiel/js/kern/flugmodell.js";

const DATEN = `${process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`}/kacheln`, DT = 1 / 150, RAD = Math.PI / 180;
const gebiete = {}; function gebiet(name) {
  return gebiete[name] ??= (() => { const holen = async (p) => { const b = await fsp.readFile(`${DATEN}/${name}/${p}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }, G = JSON.parse(readFileSync(`${DATEN}/${name}/gebiet.json`)), H = new Hoehen(G, holen); return { G, H, D: new Luftdaten(H, holen) }; })();
}
const wind = (w) => `${(Math.hypot(w.x, w.z) * 3.6).toFixed(0)} km/h aus ${((Math.atan2(-w.x, w.z) / RAD + 360) % 360).toFixed(0)}°`;
//          Name            Gebiet          Startplatz    Monat Uhr  Wind km/h aus (null = von vorn)  Minuten  Thermik
const FAELLE = [
  ["ukh-mittag", "koessen", "Unterberghorn 1", 6, 13, 6, null, 40, 1], ["ukh-april", "koessen", "Unterberghorn 1", 3, 14, 8, null, 40, 1.3], ["ukh-abend", "koessen", "Unterberghorn 1", 6, 19.5, 5, null, 25, 1], ["ukh-morgen", "koessen", "Unterberghorn 1", 6, 8.5, 4, null, 20, 1],
  ["ukh-suedwind", "koessen", "Unterberghorn 1", 4, 13, 32, 180, 20, 1], ["neuner", "allgaeu", "Neunerköpfle", 5, 13.5, 6, null, 40, 1], ["emberger", "pustertal", "Emberger", 6, 13.5, 6, null, 40, 1], ["rodella", "pustertal", "Rodella", 7, 13, 6, null, 40, 1], ["oktober", "koessen", "Unterberghorn 1", 9, 13.5, 6, null, 30, 1],
  ["semonzo", "grappa", "Tappeti", 6, 13, 5, null, 40, 1], ["semonzo-maerz", "grappa", "Tappeti", 2, 13.5, 5, null, 40, 1], ["semonzo-okt", "grappa", "Tappeti", 9, 13.5, 5, null, 30, 1], ["avena", "grappa", "Avena", 5, 13, 6, null, 40, 1], ["meduno", "grappa", "Meduno – Monte", 6, 12.5, 6, null, 40, 1], ["gemona", "grappa", "Cuarnan", 4, 13, 6, null, 40, 1],
];
async function fliege([name, geb, start, monat, uhr, kmh, aus, minuten, thermik], laut) {
  const { G, H, D } = gebiet(geb), sp = G.startplaetze.find((s) => s.name.includes(start)) || G.startplaetze[0], p = H.geoZuWelt(sp.lat, sp.lon); await H.ladeUm(p.x, p.z, 9000, 14); await H.ladeUm(p.x, p.z, 1500, 15);
  const g = H.gefaelle(p.x, p.z, 40), kurs = (Math.atan2(-g.x, g.z) / RAD + 360) % 360, hb = H.hoehe(p.x, p.z), A = baueAtmosphaere({ hoehen: H, daten: D, uhr, seed: +(process.env.SEED || 3), wahl: { monat, wind: kmh / 3.6, windRichtung: aus ?? kurs, bezugHoehe: hb, thermik } }); await A.bereite(p);
  const t0 = A.teile({ x: p.x, y: hb + 25, z: p.z }, 0), S = baueSchirm(SCHIRME.codexL, PILOT), z = startZustand(S, { x: p.x - g.x / Math.hypot(g.x, g.z) * 40, y: H.hoehe(p.x - g.x / Math.hypot(g.x, g.z) * 40, p.z - g.z / Math.hypot(g.x, g.z) * 40) + 35, z: p.z - g.z / Math.hypot(g.x, g.z) * 40 }, kurs, 10.8), auto = baueAutopilot({ S, H, A, kurs, landeplaetze: (G.landeplaetze || []).map((l) => { const w = H.geoZuWelt(l.lat, l.lon); return { x: w.x, z: w.z, h: l.hoehe ?? H.hoehe(w.x, w.z) }; }) }), P = auto.pilot, lotse = auto.lotse;
  console.log(`\n${name}: ${sp.name} (${hb | 0} m) Monat ${monat + 1}, ${uhr} Uhr, Höhenwind ${kmh} km/h aus ${(aus ?? kurs).toFixed(0)}° → am Start ${wind(t0.wind)}, Aufwind ${t0.w.toFixed(1)} m/s, Lee ${t0.lee.toFixed(2)}; Schicht ${A.stand.zi | 0} m, Basis ${A.stand.lcl | 0} m, ${A.baerte.length} Bärte`);
  let zu = false, retter = 0, verhaengt = false, nVer = 0, verT = 0, klapp = 0, klappT = 0, hMax = 0, n = 0, weg = 0, sinkS = 0, sinkN = 0, x0 = z.p.x, z0 = z.p.z, wMin = 9, wMax = -9, gelandet = 0; const steig = [], hist = [], T0 = Date.now();
  for (let t = 0; t < minuten * 60; t += DT) {
    if (n % 75 === 0) { const w = A.verwalten(z.p, z.t); if (w) await w; if (n % 9000 === 0) { await H.ladeUm(z.p.x, z.p.z, 4000, 14); } }
    const ein = auto.steuere(z, A.luft, DT), L = lotse.zustand; if (ein.retter) { retter = t; break; }
    if (n % 150 === 0) { hist.push(z.p.y); const hg = H.hoehe(z.p.x, z.p.z);
        if (hist.length > 60 && P.zustand.modus === "kurbeln") steig.push((z.p.y - hist[hist.length - 61]) / 60);
        if (laut && n % (150 * 60) === 0) { const q = A.teile(z.p, z.t); console.log(`  ${String(Math.round(t / 60)).padStart(3)}′ ${z.p.y | 0} m (+${z.p.y - hg | 0}) ${L.landen ? "landen" : P.zustand.modus} Vario ${P.zustand.lang.toFixed(1)} · Luft ${q.w.toFixed(1)} (Feld ${q.umgebung.toFixed(1)}, Hang ${q.hang.toFixed(1)}, Bart ${q.thermik.toFixed(1)}), σ ${q.sigma.toFixed(2)}, Wind ${wind(q.wind)}, Lee ${q.lee.toFixed(2)}`); } }
    schritt(S, z, ein, A.luft, DT); n++; if (z.krawatte && !verhaengt) nVer++; verhaengt = !!z.krawatte; if (verhaengt) verT += DT;
    const k = z.geklappt > 0.12; if (k && !zu) klapp++; zu = k; if (k) klappT += DT; hMax = Math.max(hMax, z.p.y); if (P.zustand.modus === "gleiten") { sinkS += P.zustand.steigen; sinkN++; } wMin = Math.min(wMin, P.zustand.steigen); wMax = Math.max(wMax, P.zustand.steigen);
    if (z.p.y < H.hoehe(z.p.x, z.p.z) + 3) { gelandet = t; break; }
  }
  steig.sort((a, b) => a - b); const q = (f) => (steig.length ? steig[Math.floor(f * (steig.length - 1))].toFixed(1) : "–");
  console.log(`  → ${retter ? `RETTER nach ${(retter / 60).toFixed(0)} min` : gelandet ? `gelandet nach ${(gelandet / 60).toFixed(0)} min` : `noch in der Luft nach ${minuten} min in ${z.p.y | 0} m`}, höchste ${hMax | 0} m (Start ${hMax - hb > 0 ? "+" : ""}${hMax - hb | 0}); Minutensteigen beim Kreisen Median ${q(.5)}, beste 10 % ${q(.9)}, größtes ${q(1)}; Gleiten im Mittel ${(sinkS / Math.max(1, sinkN)).toFixed(2)} m/s; Vario ${wMin.toFixed(1)} … ${wMax.toFixed(1)}; Klapper ${klapp} (${klappT.toFixed(1)} s), verhängt ${nVer} (${verT.toFixed(1)} s); ${((Date.now() - T0) / n * 1000).toFixed(0)} µs je Schritt`);
}
async function feldpruefung() {
  for (const [geb, lat, lon] of [["koessen", 47.645, 12.425], ["pustertal", 46.765, 13.15]]) for (const uhr of [7, 10, 14, 18, 21]) {
    const { H, D } = gebiet(geb), p = H.geoZuWelt(lat, lon), A = baueAtmosphaere({ hoehen: H, daten: D, uhr, wahl: { monat: 6, wind: 3, windRichtung: 270 } }); const t = Date.now(); await A.bereite(p); const f = A.feld, i = f.info, nan = [f.U, f.V, f.W, f.HX, f.HD].some((a) => a.some((x) => !(x === x)));
    console.log(`${geb} ${String(uhr).padStart(2)} Uhr: ${i.ms} ms (gesamt ${Date.now() - t}), Massenfehler Mittel ${i.divMittel.toFixed(4)} größter ${i.divMax.toFixed(3)} %/s ${i.divMax < 0.1 ? "ok" : "ZU GROSS"}, ungültige Zahlen: ${nan ? "JA – FEHLER" : "keine"}, ${f.baerte.length} Bärte, w* ${f.wStern.toFixed(1)}, Talwind ${A.stand.talwind.toFixed(2)}`);
  }
}
const [was = "alles", fall] = process.argv.slice(2);
if (was !== "fluege") await feldpruefung();
if (was !== "feld") for (const f of FAELLE) if (!fall || fall.split(",").includes(f[0])) await fliege(f, !!fall);
