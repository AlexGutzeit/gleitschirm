// bauwerke_bild.mjs – Schlösser und Marienbrücke im Browser: Bilder von nah bis fern, Bildrate, dazu ein Flug gegen das Schloss.
// Aufruf (mit Speichergrenze): node test/bauwerke_bild.mjs <Ordner> [Stufe] [Uhrzeit] [nur Bilder mit diesem Namensteil]
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
const [aus = "/tmp/gs-bauwerke", stufe = "hoch", uhr = "13", nur = ""] = process.argv.slice(2); mkdirSync(aus, { recursive: true });
// Name, Bauwerk, Kamera (Ost, Süd, über Fuß) und Blickpunkt relativ zum Bauwerk in m, Bildwinkel
const ANSICHTEN = [
  ["nah-suedwest", 0, [-95, 130, 45], [0, 0, 22], 60], ["nah-ost", 0, [150, -20, 25], [20, 0, 20], 60], ["bruecke-blick", 0, [40, 285, 28], [0, 0, 15], 35], ["norden", 0, [-60, -170, 70], [0, 0, 18], 60], ["von-oben", 0, [40, 90, 160], [0, 0, 5], 60],
  ["wand", 0, [-20, 70, 25], [-30, 0, 22], 60], ["mittel", 0, [-500, -650, 180], [0, 0, 10], 50], ["fern", 0, [-2600, -2600, 700], [0, 0, 0], 50], ["hohenschwangau", 1, [55, 60, 30], [0, 0, 8], 60], ["hohenschwangau-ost", 1, [90, -30, 25], [0, 0, 6], 50],
  ["marienbruecke", 2, [30, -75, 6], [0, 0, -4], 55], ["marienbruecke-seite", 2, [-28, 60, 12], [0, 0, -4], 60], ["talblick", 1, [-700, 900, 330], [500, -100, 40], 55],
].filter((a) => a[0].includes(nur));
const browser = await chromium.launch({ args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] }), seite = await browser.newPage({ viewport: { width: 1280, height: 720 } }), meldungen = [];
seite.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") meldungen.push(`${m.type()}: ${m.text()}`); }); seite.on("pageerror", (e) => meldungen.push(`Seitenfehler: ${e.message}`));
const t0 = Date.now(), log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)} s]`, ...a);
await seite.goto(`http://127.0.0.1:8765/?fps&test&gebiet=allgaeu&grafik=${stufe}`);
await seite.waitForFunction(() => !document.getElementById("losfliegen").disabled, null, { timeout: 120000 });
await seite.evaluate((uhr) => { document.getElementById("wSicht").value = "hinten"; document.getElementById("wPiloten").value = "0"; document.getElementById("wZeit").value = uhr; const s = document.getElementById("wStart"); s.value = [...s.options].find((o) => o.text.includes("Tegelberg")).value; }, uhr); await seite.click("#losfliegen");
await seite.waitForFunction(() => window.__sim.flug && document.getElementById("laden").hidden, null, { timeout: 90000 });
await seite.evaluate(() => { const s = window.__sim; s.steuerung.lies = function () { return this.ein; }; s.kamAlt = s.kamera.aktualisiere; s.schirm3d.gruppe.visible = false; document.getElementById("anzeige").hidden = true; });
log("im Flug,", await seite.evaluate(() => `${window.__sim.bauwerke.netze.length} Bauwerke im Bild, ${window.__sim.werke.alle.length} als Hindernis`));
let letztes = "";
for (const [name, nr, von, auf, winkel] of ANSICHTEN) {
  await seite.evaluate(([nr, von, auf, winkel]) => {
    const s = window.__sim, w = s.werke.alle[nr], z = s.flug.z, K = s.kamera.kam; clearInterval(s.halt); s.halt = setInterval(() => { z.p.x = w.x + von[0]; z.p.z = w.z + von[1]; z.p.y = w.h0 + von[2] + 400; }, 100);
    s.kamera.aktualisiere = () => { const x = w.x + von[0], zz = w.z + von[1]; K.position.set(x, Math.max(w.h0 + von[2], s.H.hoehe(x, zz) + 2), zz); K.fov = winkel; K.up.set(0, 1, 0); K.lookAt(w.x + auf[0], w.h0 + auf[2], w.z + auf[1]); K.updateProjectionMatrix(); K.updateMatrixWorld(); };
  }, [nr, von, auf, winkel]);
  await seite.waitForTimeout(letztes === "" ? 14000 : 6000); letztes = name; await seite.screenshot({ path: `${aus}/${name}.png` }); log(name, await seite.evaluate(() => `${window.__sim.fps.toFixed(0)} Bilder/s`));
}
if (!nur) {
  const T = await seite.evaluate(async () => {                 // geradewegs von Norden auf den Palas zu
    const s = window.__sim, z = s.flug.z, w = s.werke.alle[0]; clearInterval(s.halt); s.kamera.aktualisiere = s.kamAlt; s.schirm3d.gruppe.visible = true; document.getElementById("anzeige").hidden = false;
    z.p.x = w.x - 30; z.p.z = w.z - 190; z.p.y = w.h0 + 45; const v = Math.hypot(z.vb.x, z.vb.y, z.vb.z) || 10; Object.assign(z.qq, { w: 0, x: 0, y: 1, z: 0 }); Object.assign(z.vb, { x: 0, y: -1.2, z: -v }); Object.assign(z.om, { x: 0, y: 0, z: 0 }); return `${(v * 3.6).toFixed(0)} km/h, 190 m davor`;
  }); log("Flug gegen das Schloss:", T);
  await seite.waitForTimeout(9000); await seite.screenshot({ path: `${aus}/treffer.png` }); await seite.waitForFunction(() => window.__sim.flug?.gelandet, null, { timeout: 60000 }).catch(() => log("nicht gelandet")); await seite.waitForTimeout(1500);
  log("Tafel:", await seite.evaluate(() => window.__sim.flug?.tafel?.[0])); await seite.screenshot({ path: `${aus}/tafel.png` });
}
log(meldungen.length ? `Meldungen: ${[...new Set(meldungen)].slice(0, 8).join("\n")}` : "keine Meldungen"); await browser.close();
