// harte_luft.mjs – Wie oft und wie schwer klappt ein Schirm im Lee bei starkem Wind und in kräftiger Thermik? Kurze Flüge ohne Eingreifen (oder mit dem Autopiloten).
// Aufruf: [RUNDE=1] node test/harte_luft.mjs [gebiet] [startplatz] [schirm,…] [flüge]      RUNDE: mit der Luft, wie sie in Runden gerechnet wird
import fs from "node:fs";
import { Hoehen } from "../spiel/js/kern/gelaende-daten.js";
import { Luftdaten } from "../spiel/js/kern/luft/umgebung.js";
import { baueAtmosphaere } from "../spiel/js/kern/atmosphaere.js";
import { SCHIRME, pilotFuer } from "../spiel/js/kern/schirm-daten.js";
import { baueSchirm, startZustand, schritt } from "../spiel/js/kern/flugmodell.js";
import { fange } from "../spiel/js/kern/stoerung.js";
import { zufall } from "../spiel/js/kern/mathe.js";
const [geb = "koessen", start = "Unterberghorn 1", arten = "epsilon,codexL,enzo3", anzahl = "40"] = process.argv.slice(2), DT = 1 / 100, RAD = Math.PI / 180;
const B = `${process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`}/kacheln/${geb}/`, G = JSON.parse(fs.readFileSync(B + "gebiet.json"));
const RUHIG = { bremseL: 0.05, bremseR: 0.05 }, reagiere = (S, z, F, agl) => fange(S, z, RUHIG, F, DT, agl) ?? RUHIG;
const holen = async (p) => { try { const b = fs.readFileSync(B + p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } catch { throw Object.assign(new Error(p), { gibtEsNicht: true }); } };
const H = new Hoehen(G, holen), D = new Luftdaten(H, holen), sp = G.startplaetze.find((s) => s.name.includes(start)) || G.startplaetze[0], w = H.geoZuWelt(sp.lat, sp.lon); await H.ladeUm(w.x, w.z, 8000, 13); await H.ladeUm(w.x, w.z, 4500, 14);
const hb = H.hoehe(w.x, w.z), prozent = (n, m) => `${(100 * n / m).toFixed(0).padStart(3)} %`, k = (x, n = 1) => x.toFixed(n).replace(".", ",");
for (const [name, wind, thermik, monat, uhr, wo] of [["Lee, 20 km/h", 20, 1, 6, 13, "lee"], ["Lee, 28 km/h", 28, 1, 6, 13, "lee"], ["Lee, 35 km/h", 35, 1.3, 4, 13, "lee"], ["Thermik mittel, Juli", 6, 1, 6, 13, "bart"], ["Thermik kräftig, April", 8, 1.3, 3, 14, "bart"]].filter((f) => !process.env.FALL || f[0].includes(process.env.FALL))) {
  const A = baueAtmosphaere({ hoehen: H, daten: D, uhr, seed: 3, wahl: { monat, wind: wind / 3.6, windRichtung: 200, bezugHoehe: hb, thermik, turbulenz: 1 }, ...(process.env.RUNDE && { gemeinsam: { uhr0: uhr, stellen: new Map(), melde: () => {} } }) }); await A.bereite({ x: w.x, y: hb, z: w.z }); const zz = zufall(11), orte = []; let lee = 0, sig = 0;
  for (let v = 0; v < 6000 && orte.length < +anzahl; v++) {
    const a = zz() * 2 * Math.PI, r = 3600 * Math.sqrt(zz()); let x = w.x + r * Math.cos(a), z = w.z + r * Math.sin(a), h = H.hoehe(x, z), y = h + 60 + 240 * zz() ** 1.5, kurs = zz() * 360;
    if (wo === "bart") { const L = A.baerte.filter((b) => !b.umkehr && b.wMax > 2 && Math.hypot(b.x - w.x, b.z - w.z) < 4000), b = L[Math.floor(zz() * L.length)]; if (!b) break; const i = Math.min(b.n - 1, 4 + Math.floor(zz() * (b.n - 6))), s = 90 * zz(), t = zz() * 2 * Math.PI; y = b.h + i * 25; x = b.cx[i] + s * Math.cos(t) - Math.sin(kurs * RAD) * 120; z = b.cz[i] + s * Math.sin(t) + Math.cos(kurs * RAD) * 120; }
    const q = A.teile({ x, y, z }, 0); if (wo === "lee" && q.lee < 0.45 || !(H.hoehe(x, z) > 0) || y - H.hoehe(x, z) < 50) continue; orte.push({ x, y, z, kurs }); lee += q.lee; sig += q.sigma;
  }
  console.log(`\n${name}: ${orte.length} Stellen, Lee im Mittel ${k(lee / orte.length, 2)}, Böigkeit ${k(sig / orte.length)} m/s`); if (!orte.length) continue;
  for (const id of arten.split(",")) for (const pilot of (process.env.NUR ? ["hands"] : ["hands", "fängt"])) {
    const S = baueSchirm(SCHIRME[id], pilotFuer(SCHIRME[id]), { stuecke: 12 }); let n20 = 0, n50 = 0, kraw = 0, ab = 0, not = 0, retter = 0, boden = 0, gross = 0; const verlust = [];
    for (const o of orte) {
      const luft = A.fuehler(), z = startZustand(S, o, o.kurs); for (let t = 0; t < 4; t += DT) { schritt(S, z, {}, luft, DT); z.p = { x: o.x, y: o.y, z: o.z }; } z.t = 0; let m = 0, schlimm = 0, notfall = false, kr = false, abr = false; const F = {};
      for (let t = 0; t < 45; t += DT) { const agl = z.p.y - H.hoehe(z.p.x, z.p.z); schritt(S, z, pilot === "hands" ? {} : reagiere(S, z, F, agl), luft, DT); if (F.retter) { retter++; break; } if (!(z.p.y > -1e9)) throw new Error(`keine Zahl: ${id} ${pilot} ${name}`); m = Math.max(m, z.geklappt); if (z.krawatte) kr = true; if (z.abrissAnteil > 0.6) abr = true; const vy = -(z.p.y - (z._y ?? z.p.y)) / DT; z._y = z.p.y; schlimm = z.geklappt > 0.35 || vy > 11 ? schlimm + DT : Math.max(0, schlimm - DT); if (schlimm > 6) notfall = true; if (agl < 8) { if (schlimm > 0.5) boden++; break; } }
      if (m > 0.2) n20++; if (m > 0.5) n50++; if (kr) kraw++; if (abr) ab++; if (notfall) not++; gross = Math.max(gross, m);
    }
    const N = orte.length; console.log(`  ${id.padEnd(9)} ${pilot.padEnd(6)} Klapper > 20 %: ${prozent(n20, N)}, > 50 %: ${prozent(n50, N)}, Abriss ${prozent(ab, N)}, verhängt ${prozent(kraw, N)}, länger als 6 s außer Kontrolle ${prozent(not, N)}${pilot === "hands" ? "" : `, Retter ${prozent(retter, N)}`}, so in den Boden ${prozent(boden, N)}; größter ${prozent(gross, 1)}`);
  }
  A.ende();
}
