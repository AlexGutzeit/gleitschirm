// umfeld.mjs – Bäume und Häuser als Hindernisse (kern/umfeld.js): Fachnetz gegen sture Suche, Zusammenstoß mit bekannten Bäumen und Dächern, Rechenzeit; dazu für jeden
// Start- und Landeplatz, ob dort etwas im Weg steht: Start geradeaus mit Gleitzahl 8 (Flügel 6 m breit nach jeder Seite), Landeplatz mit freier Anflugrichtung (Gleitzahl 7).
// Aufruf: node test/umfeld.mjs [gebiet …]
import { GEBIETE } from "../werkzeug/gebietsliste.mjs";
import fs from "node:fs"; import { umfeldUm, umfeldEnde } from "./umfeld-node.mjs"; import { Umfeld, inBaum } from "../spiel/js/kern/umfeld.js"; import { schirmPunkte } from "../spiel/js/kern/bauwerke.js"; import { Leitungen } from "../spiel/js/kern/leitungen.js";
import { Hoehen } from "../spiel/js/kern/gelaende-daten.js"; import { SCHIRME, pilotFuer } from "../spiel/js/kern/schirm-daten.js"; import { baueSchirm } from "../spiel/js/kern/flugmodell.js";
const RAD = Math.PI / 180, d = SCHIRME.epsilon, S = baueSchirm(d, pilotFuer(d, 95), { stuecke: 10 }), punkte = schirmPunkte(S), gerade = (q) => q, SEKTOR = { N: 0, NO: 45, O: 90, SO: 135, S: 180, SW: 225, W: 270, NW: 315 }; let fehler = 0, eng = 0;
const pruefe = (name, ok, wert = "") => { console.log(`${ok ? "ok    " : "FEHLER"} ${name}  ${wert}`); if (!ok) fehler++; };
for (const geb of process.argv.length > 2 ? process.argv.slice(2) : GEBIETE) {
  const B = `${process.env.GLEITSCHIRM_DATEN || process.env.HOME + "/.local/share/gleitschirm-daten"}/kacheln/${geb}/`, G = JSON.parse(fs.readFileSync(B + "gebiet.json")), holen = async (p) => { try { const b = fs.readFileSync(B + p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } catch { throw Object.assign(new Error(p), { gibtEsNicht: true }); } }, H = new Hoehen(G, holen);
  const L = new Leitungen(H, async (p) => { try { return JSON.parse(fs.readFileSync(B + p)); } catch { return null; } });
  { // Kern prüfen am ersten Landeplatz
    const l = G.landeplaetze[0], w = H.geoZuWelt(l.lat, l.lon); await H.ladeUm(w.x, w.z, 1500, 14); await L.ladeUm(w.x, w.z, 1500); const U = await umfeldUm(H, geb, L, w.x, w.z, 900), alle = []; for (const k of U.wald.values()) for (let q = 0; q < k.d.length; q += 5) alle.push([...k.d.subarray(q, q + 5)]); const haus = new Set([...U.netz.values()].flat());
    let falsch = 0; for (let i = 0; i < 1500; i++) { const x = w.x + (Math.random() - 0.5) * 1600, z = w.z + (Math.random() - 0.5) * 1600, r = [6, 12, 30][i % 3]; let o = -1e9; for (const t of alle) if (Math.hypot(t[0] - x, t[2] - z) < r + Math.abs(t[4])) o = Math.max(o, t[1] + t[3]); for (const h of haus) { const [x0, z0, x1, z1] = h.kasten; if (Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)) < r) o = Math.max(o, h.first); } if (o !== U.obenBei(x, z, r)) falsch++; }
    pruefe(`${geb}: Höchstes im Umkreis wie bei sturer Suche`, !falsch, `${alle.length} Bäume, ${haus.size} Häuser, falsch ${falsch}`);
    // Pilot mitten in die Krone, dicht darüber, daneben; und von oben auf ein Dach
    let rein = 0, drueber = 0, n = 0; const fr = new Umfeld(H); for (const t of alle.filter((_, i) => i % 97 === 0)) { n++; const key = 1; fr.wald.clear(); const e = H.weltZuKachel(t[0], t[2], 15), kx = Math.floor(e.fx), ky = Math.floor(e.fy), ecke = H.kachelEcke(15, kx, ky); fr.setzeBaeume(kx * 100000 + ky, ecke, H.kachelGroesse(15), t[4] > 0 ? [t[0] - ecke.x, t[1], t[2] - ecke.z, t[3], t[4]] : [], t[4] < 0 ? [t[0] - ecke.x, t[1], t[2] - ecke.z, t[3], -t[4]] : [], 5);
      const p = punkte[1], q = { x: t[0] - p.x, y: t[1] + t[3] * 0.6 - p.y, z: t[2] - p.z }; if (fr.beruehrt(q, gerade, punkte)?.womit === "im Baum gelandet") rein++; q.y = t[1] + t[3] - punkte[0].y + 0.3; if (!fr.beruehrt(q, gerade, punkte)) drueber++; }
    pruefe(`${geb}: Pilot in der Krone zählt, 30 cm über der Spitze nicht`, rein === n && drueber === n, `${rein}/${drueber} von ${n}`);
    let auf = 0, hoch = 0, m = 0; for (const h of haus) { if (h.P || h.e - h.u > 40) continue; m++; const V = new Umfeld(H); V.setzeHaeuser(1, [{ ...h }]); const q = { x: h.cx - punkte[0].x, y: h.first - 0.6 - punkte[0].y, z: h.cz - punkte[0].z }, b = V.beruehrt(q, gerade, punkte); if (b?.art === "haus") auf++; q.y += 1.2; if (!V.beruehrt(q, gerade, punkte)) hoch++; }
    pruefe(`${geb}: Dach trägt an der Firstlinie, darüber ist Luft`, auf === m && hoch === m, `${auf}/${hoch} von ${m} Häusern`);
    const voll = { x: w.x, y: H.hoehe(w.x, w.z) + 12, z: w.z }; let t0 = performance.now(); for (let i = 0; i < 4000; i++) { voll.x = w.x + (i % 80) * 12 - 480; voll.z = w.z + ((i / 80) | 0) * 18 - 450; voll.y = H.hoehe(voll.x, voll.z) + 12; U.beruehrt(voll, gerade, punkte); } console.log(`       ${((performance.now() - t0) / 4).toFixed(1)} µs je Prüfung dicht über Grund`);
  }
  for (const sp of G.startplaetze) {
    const w = H.geoZuWelt(sp.lat, sp.lon); await H.ladeUm(w.x, w.z, 1500, 14); await H.ladeUm(w.x, w.z, 600, H.feinsteStufe(w.x, w.z)); await L.ladeUm(w.x, w.z, 1500); const U = await umfeldUm(H, geb, L, w.x, w.z, 750);
    const g = H.gefaelle(w.x, w.z, 40), rein = Math.atan2(-g.x, g.z) / RAD, s = SEKTOR[sp.richtung]; let ri = rein; if (s != null) ri = s + Math.max(-35, Math.min(35, ((rein - s + 540) % 360) - 180)); const ux = Math.sin(ri * RAD), uz = -Math.cos(ri * RAD), y0 = H.hoehe(w.x + ux * 40, w.z + uz * 40) + 35;
    let luft = 1e9, wo = 0; for (let t = 40; t < 640; t += 4) { const l = y0 - (t - 40) / 8 - 2 - U.obenBei(w.x + ux * t, w.z + uz * t, 6); if (l < luft) { luft = l; wo = t; } } if (luft < 8) { eng++; console.log(`ENG    ${geb} Start ${sp.name}: ${luft.toFixed(0)} m über den Wipfeln, ${wo} m vor dem Platz`); }
  }
  for (const l of G.landeplaetze) {
    const w = H.geoZuWelt(l.lat, l.lon); await H.ladeUm(w.x, w.z, 1500, 14); await H.ladeUm(w.x, w.z, 600, H.feinsteStufe(w.x, w.z)); await L.ladeUm(w.x, w.z, 1500); const U = await umfeldUm(H, geb, L, w.x, w.z, 500), h = H.hoehe(w.x, w.z);
    let frei = 0; for (let k = 0; k < 16; k++) { const fx = Math.sin(k * 22.5 * RAD), fz = -Math.cos(k * 22.5 * RAD); let ok = true; for (let s = -30; s < 300 && ok; s += 5) ok = U.obenBei(w.x - fx * s, w.z - fz * s, 6) < h + 1 + Math.max(0, s) / 7; if (ok) frei++; } let r = 5; while (r < 200 && U.obenBei(w.x, w.z, r) < h + 1.5) r += 5;
    if (frei < 4 || r < 30) { eng++; console.log(`ENG    ${geb} Landeplatz ${l.name}: ${frei} von 16 Richtungen frei, nächstes Hindernis ${r} m`); }
  }
}
console.log(fehler ? `${fehler} Fehler` : "Kern in Ordnung", `· ${eng} enge Plätze`); umfeldEnde(); process.exit(fehler ? 1 : 0);
