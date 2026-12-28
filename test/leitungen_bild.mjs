// leitungen_bild.mjs – Leitungen, Seilbahnen und Zäune im Browser: Bilder von jeder Bauart aus der Nähe und aus Flughöhe, Bildrate mit und ohne, und ein
// Flug in ein Seil. Aufruf (mit Speichergrenze): node test/leitungen_bild.mjs <Ordner> [koessen|pustertal|…] [Stufe] [nur die ersten n Orte]
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
const [aus = "/tmp/gs-leitungen", geb = "koessen", stufe = "hoch", nur = "9"] = process.argv.slice(2); mkdirSync(aus, { recursive: true });
const ORTE = {
  koessen: [["gondel", 8, 47.6436, 12.4255], ["hochspannung", 0, 47.5087, 12.4604], ["schlepp", 5, 47.6472, 12.5805], ["sessel", 2, 47.6156, 12.5769], ["pendel", 3, 47.4749, 12.4287]],
  pustertal: [["gondel", 8, 46.5733, 11.7403], ["sessel", 2, 46.4539, 11.8999], ["pendel", 3, 46.4592, 11.5737], ["hochspannung", 0, 46.7582, 12.9418], ["holzmast", 1, 46.724, 12.2395], ["material", 4, 46.9553, 13.0391]],
  neunerkoepfle: [["mittel", 7, 47.4415, 10.6574], ["pendel", 3, 47.4237, 10.9657], ["gondel", 8, 47.5567, 10.5727]],
  grappa: [["hochspannung", 0, 45.8136, 12.0002], ["mittel", 7, 45.8747, 11.364]],
}[geb].slice(0, +nur);
const browser = await chromium.launch({ args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] }), seite = await browser.newPage({ viewport: { width: 1280, height: 720 } }), meldungen = [];
seite.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") meldungen.push(`${m.type()}: ${m.text()}`); }); seite.on("pageerror", (e) => meldungen.push(`Seitenfehler: ${e.message}`));
const t0 = Date.now(), log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)} s]`, ...a);
await seite.goto(`http://127.0.0.1:8765/?fps&test&gebiet=${geb}&grafik=${stufe}`);
await seite.waitForFunction(() => !document.getElementById("losfliegen").disabled, null, { timeout: 120000 });
await seite.evaluate(() => { document.getElementById("wSicht").value = "hinten"; document.getElementById("wPiloten").value = "0"; document.getElementById("wZeit").value = "13"; }); await seite.click("#losfliegen");
await seite.waitForFunction(() => window.__sim.flug && document.getElementById("laden").hidden, null, { timeout: 90000 });
await seite.evaluate(() => { const s = window.__sim; s.steuerung.lies = function () { return this.ein; }; s.kamAlt = s.kamera.aktualisiere; s.schirm3d.gruppe.visible = false; document.getElementById("anzeige").hidden = true; });
// Kamera frei neben den nächsten Mast der Bauart stellen; der Pilot steht 400 m darüber (hält dort die Daten geladen)
const vor = (art, lat, lon, seit, laengs, hoch, zielHoch = 0) => seite.evaluate(async ([art, lat, lon, seit, laengs, hoch, zielHoch]) => {
  const s = window.__sim, w = s.H.geoZuWelt(lat, lon), z = s.flug.z; await s.H.ladeUm(w.x, w.z, 600, s.H.feinsteStufe(w.x, w.z)); await s.leitungen.ladeUm(w.x, w.z, 4200);
  let m = null, d0 = 3000; for (const k of s.leitungen.kacheln.values()) for (const q of k.masten) { if (q.art !== art || q.ende) continue; const d = Math.hypot(q.x - w.x, q.z - w.z); if (d < d0) { d0 = d; m = q; } } if (!m) return "keiner";
  clearInterval(s.halt); s.halt = setInterval(() => { z.p.x = m.x; z.p.z = m.z; z.p.y = m.b + 400; }, 100); const K = s.kamera.kam, x = m.x - m.dz * seit + m.dx * laengs, zz = m.z + m.dx * seit + m.dz * laengs, y = Math.max(m.b + m.h + hoch, s.H.hoehe(x, zz) + 2.5);
  s.kamera.aktualisiere = () => { K.position.set(x, y, zz); K.up.set(0, 1, 0); K.lookAt(m.x, m.b + m.h * 0.6 + zielHoch, m.z); K.updateProjectionMatrix(); K.updateMatrixWorld(); }; return `Mast ${m.h.toFixed(0)} m hoch, Kamera ${(y - s.H.hoehe(x, zz)).toFixed(0)} m über Grund`;
}, [art, lat, lon, seit, laengs, hoch, zielHoch]);
const zahl = () => seite.evaluate(() => { const s = window.__sim, b = s.leitungsbild; return `fps ${s.fps.toFixed(0)} · Masten ${b.zaehler.masten} · Sessel ${b.sessel.count} · Gondeln ${b.gondel.count} · Kabinen ${b.kabine.count} · Zaunteile ${b.zaun.count}`; });
for (const [name, art, lat, lon] of ORTE) {
  log(name, await vor(art, lat, lon, 45, -30, 6)); await seite.waitForTimeout(9000); await seite.screenshot({ path: `${aus}/${geb}-${name}-nah.png` }); log("  ", await zahl());
  await vor(art, lat, lon, 9, 26, 3); await seite.waitForTimeout(3000); await seite.screenshot({ path: `${aus}/${geb}-${name}-trasse.png` });
  await vor(art, lat, lon, 260, -260, 130); await seite.waitForTimeout(3500); await seite.screenshot({ path: `${aus}/${geb}-${name}-fern.png` }); log("  ", await zahl());
}
for (const an of [false, true, false, true]) { await seite.evaluate((an) => { window.__sim.leitungsbild.gruppe.visible = an; }, an); await seite.waitForTimeout(4000); log(`Leitungen ${an ? "an " : "aus"}: fps`, await seite.evaluate(() => window.__sim.fps.toFixed(1))); }
// Zaun: der nächste in den geladenen Kacheln, Kamera 14 m daneben
log("Zaun:", await seite.evaluate(async (orte) => {
  const s = window.__sim, z = s.flug.z; const w = s.H.geoZuWelt(orte[0][2], orte[0][3]); await s.leitungen.ladeUm(w.x, w.z, 6000); let b = null, d0 = 1e9; for (const k of s.leitungen.kacheln.values()) for (const q of k.zaeune) { const m = q.P[q.P.length >> 1], d = Math.hypot(m.x - w.x, m.z - w.z); if (q.P.length > 3 && d < d0) { d0 = d; b = q; } } if (!b) return "keiner da"; const m = b.P[b.P.length >> 1]; clearInterval(s.halt); await s.H.ladeUm(m.x, m.z, 600, s.H.feinsteStufe(m.x, m.z)); const h = s.H.hoehe(m.x, m.z);
  s.halt = setInterval(() => { z.p.x = m.x; z.p.z = m.z; z.p.y = h + 400; }, 100); const K = s.kamera.kam; s.kamera.aktualisiere = () => { K.position.set(m.x + 10, h + 5, m.z + 10); K.up.set(0, 1, 0); K.lookAt(m.x, h, m.z); K.updateProjectionMatrix(); K.updateMatrixWorld(); }; return `${b.holz ? "Holz" : "Draht"}, ${b.P.length} Punkte`;
}, ORTE)); await seite.waitForTimeout(9000); await seite.screenshot({ path: `${aus}/${geb}-zaun.png` }); log("  ", await zahl());
// Flug quer in das Seil: Pilot 45 m davor auf Seilhöhe, über Grund frei
const [, art, lat, lon] = ORTE[0]; log("Flug ins Seil:", await seite.evaluate(async ([art, lat, lon]) => {
  const s = window.__sim, z = s.flug.z; clearInterval(s.halt); s.kamera.aktualisiere = s.kamAlt; s.schirm3d.gruppe.visible = true; document.getElementById("anzeige").hidden = false; const w = s.H.geoZuWelt(lat, lon); await s.H.ladeUm(w.x, w.z, 900, s.H.feinsteStufe(w.x, w.z)); await s.leitungen.ladeUm(w.x, w.z, 3000); let F = null, d0 = 1e9; for (const k of s.leitungen.kacheln.values()) for (const f of k.felder) { const d = Math.hypot(f.ax - w.x, f.az - w.z), xm = f.ax * 0.6 + f.bx * 0.4 - f.qx * 45, zm = f.az * 0.6 + f.bz * 0.4 - f.qz * 45, frei = f.ay * 0.6 + f.by * 0.4 - f.sack - s.H.hoehe(xm, zm); if (f.art === art && f.l > 60 && d < d0 && frei > 5 && frei < 60) { d0 = d; F = f; } } if (!F) return "kein Feld";
  const t = 0.4, y = F.ay + (F.by - F.ay) * t - 4 * F.sack * t * (1 - t), a = -Math.atan2(F.qx, -F.qz) / 2; z.p.x = F.ax + (F.bx - F.ax) * t - F.qx * 45; z.p.z = F.az + (F.bz - F.az) * t - F.qz * 45; z.p.y = y + 3; z.qq.x = z.qq.z = 0; z.qq.y = Math.sin(a); z.qq.w = Math.cos(a); z.om.x = z.om.y = z.om.z = 0; return F.name || "ohne Namen";
}, [art, lat, lon])); await seite.waitForTimeout(1500); await seite.screenshot({ path: `${aus}/${geb}-kurz-davor.png` }); await seite.waitForTimeout(9000); await seite.screenshot({ path: `${aus}/${geb}-hineingeflogen.png` });
log("Tafel:", await seite.evaluate(() => JSON.stringify(window.__sim.flug?.tafel || null))); log("Meldungen:", meldungen.length ? [...new Set(meldungen)].slice(0, 12).join("\n") : "keine"); await browser.close();
