// bauwerke.mjs – prüft Schlösser und Brücken als Hindernisse: Höhe gegen die Bauteile, Berührung beim geraden Hineinfliegen aus 16 Richtungen, keine
// Meldung darüber und daneben, Lage zum Gelände, Rechenzeit. Aufruf: node test/bauwerke.mjs [gebiet …]
import fs from "node:fs";
import { Hoehen } from "../spiel/js/kern/gelaende-daten.js";
import { Werke, schirmPunkte } from "../spiel/js/kern/bauwerke.js";
import { SCHIRME, pilotFuer } from "../spiel/js/kern/schirm-daten.js";
import { baueSchirm } from "../spiel/js/kern/flugmodell.js";
const KACHELN = `${process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`}/kacheln/`, d = SCHIRME.codexL, S = baueSchirm(d, pilotFuer(d, 100)), PU = schirmPunkte(S), unten = Math.min(...PU.map((p) => p.y)), kappe = Math.max(...PU.map((p) => p.y)); let schlecht = 0;
const pruefe = (gut, text) => { console.log(`  ${gut ? "ok    " : "FEHLER"} ${text}`); if (!gut) schlecht++; };
console.log(`${PU.length} Prüfpunkte, Füße ${unten.toFixed(1)} m, Kappe ${kappe.toFixed(1)} m`);
for (const geb of process.argv.length > 2 ? process.argv.slice(2) : ["allgaeu"]) {
  const B = KACHELN + geb + "/", G = JSON.parse(fs.readFileSync(B + "gebiet.json")), H = new Hoehen(G, async (p) => { let b; try { b = fs.readFileSync(B + p); } catch { throw Object.assign(new Error(p), { gibtEsNicht: true }); } return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); });
  const W = new Werke(H); W.dazu(JSON.parse(fs.readFileSync(B + "bauwerke.json"))); console.log(geb);
  for (const w of W.alle) {
    await H.ladeUm(w.x, w.z, 400, 15); const bruecke = w.teile.length === 13 && w.oben < 2, haupt = w.teile.reduce((a, t) => (t.f > a.f ? t : a)), n = haupt.P.length, mx = haupt.P.reduce((s, p) => s + p[0], 0) / n, mz = haupt.P.reduce((s, p) => s + p[1], 0) / n;
    console.log(` ${w.name}: ${w.teile.length} Körper, Radius ${w.r.toFixed(0)} m, oben ${(w.h0 + w.oben).toFixed(0)} m ü. M., Gelände in der Mitte ${H.hoehe(w.x, w.z).toFixed(0)} m`);
    pruefe(Math.abs(W.obenBei(w.x + mx, w.z + mz, 5) - w.h0 - w.oben) < 0.01, `obenBei über dem höchsten Teil ${W.obenBei(w.x + mx, w.z + mz, 5).toFixed(1)} m`); pruefe(W.obenBei(w.x + w.r + 60, w.z, 25) < -1e8, "obenBei 60 m daneben: nichts");
    let rein = 0, drueber = 0, vorbei = 0, zeit = 0, zahl = 0;
    for (let i = 0; i < 16; i++) {
      const k = i / 16 * 2 * Math.PI, c = Math.cos(k), s = Math.sin(k), D = (v) => ({ x: v.x * c - v.z * s, y: v.y, z: v.x * s + v.z * c }), vor = { x: s, z: -c };      // Blick −z, um k gedreht
      const flug = (hoch, quer) => { for (let a = -w.r - 40; a <= w.r + 40; a += 0.6) { const p = { x: w.x + mx + vor.x * a + c * quer, y: hoch, z: w.z + mz + vor.z * a + s * quer }, t = performance.now(), T = W.beruehrt(p, D, PU); zeit += performance.now() - t; zahl++; if (T) return true; } return false; };
      if (flug(w.h0 + w.oben - (bruecke ? 1 : 2.5) - unten, 0)) rein++; if (flug(w.h0 + w.oben + 0.3 - unten, 0)) drueber++; if (flug(w.h0 + w.oben - 5, w.r * 2 + 15)) vorbei++;
    }
    pruefe(rein === 16, `Füße dicht unter der Spitze: ${rein} von 16 gemeldet`); pruefe(!drueber, `0,3 m darüber: ${drueber} falsche Meldungen`); pruefe(!vorbei, `daneben: ${vorbei} falsche Meldungen`); console.log(`         ${(zeit / zahl * 1000).toFixed(1)} µs je Prüfung`);
    if (bruecke) { let u = 0; const L = w.teile[0].P, dx = L[1][0] - L[0][0], dz = L[1][1] - L[0][1], l = Math.hypot(dx, dz), v = { x: -dz / l, z: dx / l }; for (let a = -40; a <= 40; a += 0.6) if (W.beruehrt({ x: w.x + v.x * a, y: w.h0 - 1.6 - kappe, z: w.z + v.z * a }, (q) => ({ x: q.x * dx / l - q.z * v.x, y: q.y, z: q.x * dz / l - q.z * v.z }), PU)) u++; console.log(`         ganz unter der Brücke hindurch (Kappe 1,6 m unter dem Deck): ${u ? "berührt den Bogen" : "geht durch"}`); }
  }
}
process.exitCode = schlecht ? 1 : 0; console.log(schlecht ? `${schlecht} Fehler` : "alles in Ordnung");
