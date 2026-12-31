// schauer.mjs – Prüfung der Überentwicklung: Massenbilanz, Ablauf an einem festen Ort beim Durchgang der Front, Häufigkeit über den Tag.
// Aufruf: node test/schauer.mjs [bilanz | ablauf | tag | chance | gelaende] [gebiet]
import { readFileSync, promises as fsp } from "node:fs";
import { Hoehen } from "../spiel/js/kern/gelaende-daten.js";
import { baueSchauer, frontTempo, verlauf } from "../spiel/js/kern/luft/schauer.js";
const DATEN = `${process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`}/kacheln`, [was = "alles", geb = "koessen"] = process.argv.slice(2); let schlecht = 0;
const pruef = (ok, text) => { console.log(`${ok ? "ok  " : "FEHLER"} ${text}`); if (!ok) schlecht++; };
const flach = { hoehe: () => 600, ladeUm: async () => {} }, aus = () => ({ x: 0, y: 0, z: 0, sigma: 0, thermik: 1, regen: 0, kalt: 0, wolke: 0 }), uhr = (t) => `${Math.floor(t / 3600)}:${String(Math.floor(t / 60) % 60).padStart(2, "0")}`;
if (was === "alles" || was === "bilanz") {
  const S = baueSchauer({ hoehen: flach, wahl: { labil: 1.5, monat: 6, wind: 3, windRichtung: 270 } }), c = S.neueZelle(4711, { x: 0, z: 0, h: 600 }, 0, 1, 0); S.setze([c]);
  console.log(`Fronttempo ${frontTempo().toFixed(1)} m/s; Front nach 5/15/30/60 min: ${[300, 900, 1800, 3600].map((q) => (S.frontBei(c, 0, q).r / 1000).toFixed(1)).join(" / ")} km`);
  for (const a of [700, 1500, 2400, 3300, 4500]) { let mx = 0, sum = 0, n = 0, wO = -99, wU = 99, wind = 0; const o = [aus(), aus(), aus(), aus(), aus(), aus()], d = 20;
    for (let y = 640; y < 3500; y += 180) for (let x = -11000; x < 11000; x += 430) for (const z of [-4100, -900, 300, 2300]) {
      const p = { x, y, z }, q = (i, k, e) => S.wirkung({ x: x + (i === 0 ? e : 0), y: y + (i === 1 ? e : 0), z: z + (i === 2 ? e : 0) }, a, 600, 2300, o[k]); q(0, 0, d); q(0, 1, -d); q(1, 2, d); q(1, 3, -d); q(2, 4, d); q(2, 5, -d);
      const div = (o[0].x - o[1].x + o[2].y - o[3].y + o[4].z - o[5].z) / (2 * d); if (Math.abs(p.y - 2300) < 40) continue; mx = Math.max(mx, Math.abs(div)); sum += Math.abs(div); n++; wO = Math.max(wO, o[0].y); wU = Math.min(wU, o[0].y); wind = Math.max(wind, Math.hypot(o[0].x, o[0].z)); }
    pruef(sum / n < 1e-3, `Alter ${(a / 60).toFixed(0)} min: Quellstärke im Mittel ${(sum / n * 100).toFixed(3)} %/s, größte ${(mx * 100).toFixed(2)} %/s; Steigen bis ${wO.toFixed(1)}, Sinken bis ${wU.toFixed(1)}, Wind bis ${(wind * 3.6).toFixed(0)} km/h`); }
}
if (was === "alles" || was === "ablauf") {
  const S = baueSchauer({ hoehen: flach, wahl: { labil: 1.5, monat: 6, wind: 0, windRichtung: 270 } }), c = S.neueZelle(4711, { x: 0, z: 0, h: 600 }, 0, 1, 0); S.setze([c]); const o = aus(), K = { x: c.rx, z: c.rz }, l = Math.hypot(K.x, K.z);
  for (const [name, x, hag] of [["Landeplatz 5 km vor dem Regen, 20 m über Grund", 5000, 20], ["ebenda in der Luft, 700 m", 5000, 700], ["unter dem Aufwind, 1200 m", -l, 1200], ["im Regen, 800 m", 0, 800]]) { console.log(`\n${name}`); for (let m = 0; m <= 90; m += m >= 20 && m < 44 ? 2 : 6) { const ex = K.x / l, ez = K.z / l, X = K.x + ex * x, Z = K.z + ez * x; S.wirkung({ x: X, y: 600 + hag, z: Z }, m * 60, 600, 2300, o); console.log(`  ${String(m).padStart(3)} min: Wind ${(Math.hypot(o.x, o.z) * 3.6).toFixed(0).padStart(3)} km/h ${o.x * ex + o.z * ez > 0 ? "vom Regen weg" : "zum Regen hin"}  vertikal ${o.y.toFixed(1).padStart(5)} m/s  Böigkeit ${o.sigma.toFixed(1)}  Thermik ×${o.thermik.toFixed(2)}  Regen ${o.regen.toFixed(1)}  Kaltluft ${o.kalt.toFixed(1)}`); } }
}
if (was === "alles" || was === "tag") {
  const holen = async (p) => { const b = await fsp.readFile(`${DATEN}/${geb}/${p}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }, G = JSON.parse(readFileSync(`${DATEN}/${geb}/gebiet.json`)), H = new Hoehen(G, holen), sp = G.startplaetze[0], p = H.geoZuWelt(sp.lat, sp.lon);
  for (const labil of [1, 2]) { const T0 = Date.now(), S = baueSchauer({ hoehen: H, wahl: { labil, monat: 6, wind: 3, windRichtung: 270 }, seed: 3 }); await S.plane(p.x, p.z); const L = S.alle;
    console.log(`\n${geb}, Neigung ${labil}: ${L.length} Zellen im Umkreis (${L.filter((c) => c.gen).length} Ableger), geplant in ${Date.now() - T0} ms`); console.log("  aktiv im Umkreis 20 km (Regen): " + [12, 13, 14, 15, 16, 17, 18, 19, 20].map((h) => { const A = S.zellen(h * 3600).filter((Z) => Math.hypot(Z.x - p.x, Z.z - p.z) < 20000 && Z.dichte > 0.1); merkeLeer(S); return `${h} Uhr ${A.length} (${A.filter((Z) => Z.regen > 0.2).length})`; }).join(", "));
    for (const c of [...L].sort((a, b) => b.h - a.h).slice(0, 4)) console.log(`  ${uhr(c.t0)} Stärke ${c.s.toFixed(2)} Gen. ${c.gen} auf ${c.h | 0} m, Talgrund ${c.tief | 0} m, Front nach 30 min in 8 Richtungen: ${[0, 1, 2, 3, 4, 5, 6, 7].map((k) => (S.frontBei(c, k * Math.PI / 4, 1800).r / 1000).toFixed(1)).join(" ")} km`);
    const S2 = baueSchauer({ hoehen: H, wahl: { labil, monat: 6, wind: 3, windRichtung: 270 }, seed: 3 }); await S2.plane(p.x + 5000, p.z - 3000); const beide = L.filter((c) => S2.alle.some((e) => e.id === c.id && Math.abs(e.x - c.x) < 1 && Math.abs(e.t0 - c.t0) < 1)).length; pruef(beide > 0.6 * L.length, `von einem anderen Ort aus geplant: ${beide} von ${L.length} Zellen gleich (Rest liegt außerhalb des anderen Umkreises)`); }
  pruef(baueSchauer({ hoehen: H, wahl: { labil: 0, monat: 6 } }) === null && baueSchauer({ hoehen: H, wahl: { labil: 2, monat: 0 } }) === null, "stabile Lage und Winter: keine Überentwicklung");
}
// Wovon hängt es ab, ob eine Wolke überentwickelt? Mittel über viele gewürfelte Tage: kräftige Tage mehr, schwache kaum
if (was === "alles" || was === "chance") {
  const holen = async (p) => { const b = await fsp.readFile(`${DATEN}/${geb}/${p}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }, G = JSON.parse(readFileSync(`${DATEN}/${geb}/gebiet.json`)), H = new Hoehen(G, holen), p = H.geoZuWelt(G.startplaetze[0].lat, G.startplaetze[0].lon), TAGE = 12, E = {};
  console.log(`\n${geb}: Schauer im Umkreis von 20 km, Mittel über ${TAGE} gewürfelte Tage`);
  for (const monat of [3, 4, 6, 8]) for (const labil of [0.5, 1, 2]) { let zeile = `  ${["", "", "", "April", "Mai", "", "Juli", "", "September"][monat].padEnd(9)} Neigung ${String(labil).padEnd(3)}`;
    for (const thermik of [0.6, 1, 1.3]) { let n = 0, ab = 0, nass = 0, t = 0, s = 0, tage = 0; for (let seed = 1; seed <= TAGE; seed++) { const S = baueSchauer({ hoehen: H, wahl: { labil, monat, thermik, wind: 3, windRichtung: 270 }, seed: seed * 101 }); await S.plane(p.x, p.z); const L = S.alle.filter((c) => Math.hypot(c.x - p.x, c.z - p.z) < 20000); if (L.length) tage++; for (const c of L) if (c.gen) ab++; else { if (c.nass > 0.3) nass++; n++; t += c.t0; s += c.s; } }
      E[`${monat}/${labil}/${thermik}`] = { n: n / TAGE, nass: nass / n, t: t / n, s: s / n }; zeile += ` | ${{ 0.6: "schwach", 1: "mittel", 1.3: "kräftig" }[thermik]} ${(n / TAGE).toFixed(1)}${n ? ` (${Math.round(nass / n * 100)} % mit Regen)` : ""} + ${(ab / TAGE).toFixed(1)} Folgezellen, an ${tage} Tagen${n ? `, ab ${uhr(t / n)}, Stärke ${(s / n).toFixed(2)}` : ""}`; } console.log(zeile); }
  // „früher“ gilt nicht überall: An kräftigen Tagen ist die Luft trockener, die Basis höher, der erste Turm kommt dann nicht unbedingt eher
  const [w, m, k] = [0.6, 1, 1.3].map((q) => { const e = E[`6/1/${q}`]; return { ...e, r: e.n * (e.nass || 0) }; }); pruef(w.r < 0.5 * m.r && k.r > m.r && k.s >= m.s - 0.02, `Juli, Neigung 1: Schauer mit Regen je Tag schwach ${w.r.toFixed(1)}, mittel ${m.r.toFixed(1)}, kräftig ${k.r.toFixed(1)}, kräftige Tage mindestens so stark`);
  pruef(E["6/0.5/1"].n < E["6/1/1"].n && E["6/1/1"].n < E["6/2/1"].n && E["3/1/1"].n < E["6/1/1"].n, "mehr Labilität gibt mehr Zellen, der April weniger als der Juli");
}
// Ganze Atmosphäre im echten Gelände: die Luft an festen Orten, während eine Zelle vorbeizieht
if (was === "alles" || was === "gelaende") {
  const { Luftdaten } = await import("../spiel/js/kern/luft/umgebung.js"), { baueAtmosphaere } = await import("../spiel/js/kern/atmosphaere.js");
  const holen = async (p) => { const b = await fsp.readFile(`${DATEN}/${geb}/${p}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }, G = JSON.parse(readFileSync(`${DATEN}/${geb}/gebiet.json`)), H = new Hoehen(G, holen), D = new Luftdaten(H, holen), sp = G.startplaetze[0], p0 = H.geoZuWelt(sp.lat, sp.lon);
  const wahl = { labil: 2, monat: 6, wind: 2.5, windRichtung: 270, bezugHoehe: 1500, thermik: 1 }, V = baueSchauer({ hoehen: H, wahl, seed: 3 }); await V.plane(p0.x, p0.z);
  const c = V.alle.filter((c) => !c.gen && c.nass > 0.9 && c.kalt > 0.9 && c.h > 1400 && Math.hypot(c.x - p0.x, c.z - p0.z) < 26000).sort((a, b) => a.t0 - b.t0)[0]; console.log(`\n${geb}: Zelle ab ${uhr(c.t0)} über ${c.h | 0} m, Stärke ${c.s.toFixed(2)}, ${(Math.hypot(c.x - p0.x, c.z - p0.z) / 1000).toFixed(0)} km von ${sp.name}`);
  const T0 = c.t0 - 600, w = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => k * Math.PI / 4).sort((a, b) => V.frontBei(c, b, 900).r - V.frontBei(c, a, 900).r)[0], zx = c.x + c.rx + V.zug.x * 1380, zz = c.z + c.rz + V.zug.z * 1380, ort = { x: zx + Math.cos(w) * 4500, z: zz + Math.sin(w) * 4500 };
  const A = baueAtmosphaere({ hoehen: H, daten: D, uhr: T0 / 3600, seed: 3, wahl }); await A.bereite({ ...ort, y: 1500 }); await H.ladeUm(ort.x, ort.z, 3000, 13); const hb = H.hoehe(ort.x, ort.z); let wmax = 0, wo = "", n = 0, T1 = Date.now(), W0 = null;
  for (let t = 0; t <= 75 * 60; t += 10) { const L = A.verwalten({ ...ort, y: hb + 500 }, t); if (L) await L; const a = A.teile({ ...ort, y: hb + 500 }, t), b = A.teile({ ...ort, y: hb + 15 }, t); n++; if (a.schauer > wmax) { wmax = a.schauer; wo = `${(t / 60).toFixed(1)} min`; }
    if (t % 300 === 0) console.log(`  ${uhr(T0 + t)}  500 m: Steigen ${a.w.toFixed(1).padStart(5)} (Schauer ${a.schauer.toFixed(1)}), Böigkeit ${a.sigma.toFixed(1)}, Regen ${a.regen.toFixed(1)} | Boden: Wind ${(Math.hypot(b.wind.x, b.wind.z) * 3.6).toFixed(0).padStart(3)} km/h aus ${((Math.atan2(-b.wind.x, b.wind.z) * 180 / Math.PI + 360) % 360).toFixed(0)}°, Böigkeit ${b.sigma.toFixed(1)}, Kaltluft ${b.kaltluft.toFixed(1)} | Quellwolken im Feld ${A.wolken(t).length}, Schauer ${A.zellen(t).length}`); W0 = b; }
  pruef(wmax > 1.5 && wmax < 12, `Hebung beim Durchgang der Front in 500 m bis ${wmax.toFixed(1)} m/s nach ${wo}; Kosten ${((Date.now() - T1) / n).toFixed(2)} ms je Abfrage samt Feldern`); A.ende();
  const luft = A.fuehler(), q = { x: ort.x, y: hb + 500, z: ort.z }; T1 = Date.now(); for (let k = 0; k < 6000; k++) luft(q, 2000 + k / 150); console.log(`  luft(): ${((Date.now() - T1) / 6000 * 1000).toFixed(0)} µs je Schritt`);
}
function merkeLeer(S) { S.zellen(-1e9); }
console.log(schlecht ? `${schlecht} FEHLER` : "alles in Ordnung"); process.exitCode = schlecht ? 1 : 0;
