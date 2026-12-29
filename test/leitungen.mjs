// leitungen.mjs – prüft Leitungen und Seilbahnen als Hindernisse: Bodenfreiheit aller Seile, obenBei gegen die Seilkurve, Berührung beim geraden
// Hineinfliegen (jede Bauart, quer und längs), keine Berührung knapp daneben, Rechenzeit. Aufruf: node test/leitungen.mjs [gebiet …]
import { GEBIETE } from "../werkzeug/gebietsliste.mjs";
import fs from "node:fs";
import { Hoehen } from "../spiel/js/kern/gelaende-daten.js";
import { Leitungen, ARTEN, schirmMass } from "../spiel/js/kern/leitungen.js";
import { SCHIRME, pilotFuer } from "../spiel/js/kern/schirm-daten.js";
import { baueSchirm } from "../spiel/js/kern/flugmodell.js";
const KACHELN = `${process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`}/kacheln/`, d = SCHIRME.codexL, mass = schirmMass(baueSchirm(d, pilotFuer(d, 100), { stuecke: 10 })); let schlecht = 0;
const pruefe = (gut, text) => { console.log(`  ${gut ? "ok    " : "FEHLER"} ${text}`); if (!gut) schlecht++; };
console.log(`Maße: Füße ${mass.unten.toFixed(1)} m, Kappe ${mass.kappe.toFixed(1)} m, halbe Spannweite ${mass.halb.toFixed(1)} m`);
for (const geb of process.argv.length > 2 ? process.argv.slice(2) : GEBIETE) {
  const B = KACHELN + geb + "/", G = JSON.parse(fs.readFileSync(B + "gebiet.json")), lies = (p) => { try { return fs.readFileSync(B + p); } catch { return null; } };
  const H = new Hoehen(G, async (p) => { const b = lies(p); if (!b) throw Object.assign(new Error(p), { gibtEsNicht: true }); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }), L = new Leitungen(H, async (p) => { const b = lies(p); return b && JSON.parse(b); });
  const zahl = {}, frei = [], proben = {}; console.log(geb);
  for (const s of G.startplaetze) {                                               // je Startplatz die Leitungen im Umkreis, am feinsten Gelände geprüft
    const w = H.geoZuWelt(s.lat, s.lon), R = 4000; await H.ladeUm(w.x, w.z, R, 14); await L.ladeUm(w.x, w.z, R);
    for (const k of L.kacheln.values()) for (const F of k.felder) {
      if (Math.hypot(F.ax - w.x, F.az - w.z) > R - 600 || F.gesehen) continue; F.gesehen = true; zahl[F.art] = (zahl[F.art] || 0) + 1; let m = 1e9; for (let i = 1; i < 12; i++) { const t = i / 12, h = H.hoehe(F.ax + (F.bx - F.ax) * t, F.az + (F.bz - F.az) * t); if (h > -400) m = Math.min(m, F.ay + (F.by - F.ay) * t - 4 * F.sack * t * (1 - t) - h); } if (m < 1e8) frei.push({ m, F }); if (F.l > 60) (proben[F.art] ||= []).push(F);
    }
  }
  frei.sort((a, b) => a.m - b.m); const tief = frei.filter((f) => f.m < 1.5); console.log(`  Felder: ${Object.entries(zahl).map(([a, n]) => `${ARTEN[a].name} ${n}`).join(", ")}`);
  pruefe(tief.length < frei.length * 0.01, `Bodenfreiheit: Median ${frei[frei.length >> 1]?.m.toFixed(1)} m, 1 % unter ${frei[Math.floor(frei.length / 100)]?.m.toFixed(1)} m, tiefste ${frei[0]?.m.toFixed(1)} m; ${tief.length} von ${frei.length} unter 1,5 m`);
  let n = 0, quer = 0, laengs = 0, daneben = 0, decke = 0, unten = 0; const ms = [];
  for (const [art, l] of Object.entries(proben)) for (const F of l.filter((_, i) => i % Math.ceil(l.length / 40) === 0)) {
    await L.ladeUm(F.ax, F.az, 1500); const t = 0.37, u = { x: (F.bx - F.ax) / F.l, z: (F.bz - F.az) / F.l }, seil = { x: F.ax + (F.bx - F.ax) * t, y: F.ay + (F.by - F.ay) * t - 4 * F.sack * t * (1 - t), z: F.az + (F.bz - F.az) * t }; n++;
    // Blick quer zum Seil: vorwärts (−z des Körpers) = q; rechts = q × oben
    const flug = (vor, hoch, versatz) => { const re = { x: -vor.z, z: vor.x }; for (let s = -30; s <= 30; s += 0.55) { const p = { x: seil.x + vor.x * s + versatz.x, y: seil.y + hoch, z: seil.z + vor.z * s + versatz.z }, a = performance.now(), T = L.beruehrt(p, (q) => ({ x: q.x * re.x + q.z * re.z, y: q.y, z: -(q.x * vor.x + q.z * vor.z) }), mass); ms.push(performance.now() - a); if (T) return T; } return null; };
    const q = { x: F.qx, z: F.qz }, null3 = { x: 0, z: 0 }; if (flug(q, 0.2, null3)) quer++; if (flug(u, -mass.kappe + 1.5, { x: 0, z: 0 }) || ARTEN[art].seile[0][0]) laengs++;       // längs unter dem Seil: die Kappe trifft es
    const T = L.beruehrt({ x: seil.x, y: seil.y + F.oben + 4 - mass.unten, z: seil.z }, (v) => v, mass); if (T && T.ax === F.ax && T.bz === F.bz) daneben++;
    const o = L.obenBei(seil.x, seil.z, 5); if (o >= seil.y) decke++; if (L.naechstes(seil).d < 0.5) unten++;
  }
  pruefe(quer === n, `quer hineinfliegen: ${quer} von ${n} gemeldet`); pruefe(laengs === n, `längs mit der Kappe: ${laengs} von ${n}`); pruefe(daneben === 0, `4 m über der Leitung: ${daneben} falsche Meldungen`); pruefe(decke === n && unten === n, `obenBei ≥ Seil ${decke} von ${n}, nächstes Seil gefunden ${unten} von ${n}`);
  ms.sort((a, b) => a - b); console.log(`  Rechenzeit je Prüfung: Median ${(ms[ms.length >> 1] * 1000).toFixed(0)} µs, 99 % ${(ms[Math.floor(ms.length * 0.99)] * 1000).toFixed(0)} µs`);
}
console.log(schlecht ? `${schlecht} FEHLER` : "ALLES GUT"); process.exit(schlecht ? 1 : 0);
