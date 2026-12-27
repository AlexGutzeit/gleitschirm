// browser.mjs – Spiel im Testbrowser mit echter Grafik starten, Bilder aufnehmen, Fehler und Bildrate melden.
// Aufruf (mit Speichergrenze, siehe CLAUDE.md):
//   systemd-run --user --unit=gs-browser --working-directory=$PWD --setenv=PATH="$PATH" -p MemoryMax=1500M -p OOMPolicy=continue \
//     -p StandardOutput=append:/pfad/log node test/browser.mjs [ausgabeordner] [url]
// Erwartet den Webserver (node werkzeug/dienst.mjs) auf 127.0.0.1:8765.
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";   // npm install playwright (am Laptop: Verweis test/node_modules)

const aus = process.argv[2] || "/tmp/gs-bilder";
const url = process.argv[3] || "http://127.0.0.1:8765/?fps&test";
mkdirSync(aus, { recursive: true });
const browser = await chromium.launch({ args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu", "--autoplay-policy=no-user-gesture-required"] });
const seite = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const meldungen = [];
seite.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") meldungen.push(`${m.type()}: ${m.text()}`); });
seite.on("pageerror", (e) => meldungen.push(`Seitenfehler: ${e.message}`));
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)} s]`, ...a);

await seite.goto(url);
await seite.waitForFunction(() => !document.getElementById("losfliegen").disabled, null, { timeout: 120000 });
log("Gelände der Wurzelstufe geladen");
await seite.screenshot({ path: `${aus}/0-menue.png` });
const renderer = await seite.evaluate(() => { const gl = document.createElement("canvas").getContext("webgl2"); const e = gl.getExtension("WEBGL_debug_renderer_info"); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : "?"; });
log("Grafik:", renderer);
// Flug starten (ohne Mausfang; der Test steuert über die Eingabewerte)
await seite.evaluate(() => { document.getElementById("wSicht").value = "hinten"; });
await seite.click("#losfliegen");
await seite.waitForFunction(() => window.__sim.flug && document.getElementById("laden").hidden, null, { timeout: 60000 });
log("Flug läuft");
// Pause durch fehlenden Mausfang verhindern
await seite.evaluate(() => { const s = window.__sim; s.steuerung.lies = function () { return this.ein; }; document.getElementById("pausemenue").hidden = true; });
const zustand = () => seite.evaluate(() => { const f = window.__sim.flug, z = f.z; return { t: z.t.toFixed(1), h: z.p.y.toFixed(0), vario: f.vario.toFixed(2), fps: window.__sim.fps.toFixed(0),
  kacheln: window.__sim.gelaende.zaehler.kacheln, dreiecke: window.__sim.gelaende.zaehler.dreiecke, gelandet: f.gelandet, klapper: z.geklappt.toFixed(2) }; });
await seite.waitForTimeout(4000);
log(JSON.stringify(await zustand()));
await seite.screenshot({ path: `${aus}/1-hinten.png` });
// Rechtskurve
await seite.evaluate(() => { const e = window.__sim.steuerung.ein; e.bremseR = 0.45; e.gewicht = 0.6; });
await seite.waitForTimeout(3500);
await seite.screenshot({ path: `${aus}/2-kurve.png` });
log(JSON.stringify(await zustand()));
await seite.evaluate(() => { const e = window.__sim.steuerung.ein; e.bremseR = 0; e.gewicht = 0; });
// Ego-Sicht nach vorn und hoch zur Kappe
await seite.evaluate(() => window.__sim.kamera.wechsle());
await seite.waitForTimeout(2000);
await seite.screenshot({ path: `${aus}/3-ego.png` });
await seite.evaluate(() => { window.__sim.steuerung.blick.nick = 1.25; });
await seite.waitForTimeout(800);
await seite.screenshot({ path: `${aus}/4-ego-kappe.png` });
await seite.evaluate(() => { window.__sim.steuerung.blick.nick = -0.5; window.__sim.steuerung.blick.gier = 1.2; });
await seite.waitForTimeout(800);
await seite.screenshot({ path: `${aus}/5-ego-seite.png` });
// Bildrate über 6 s
await seite.evaluate(() => { window.__sim.steuerung.blick.nick = 0; window.__sim.steuerung.blick.gier = 0; window.__sim.kamera.wechsle(); });
await seite.waitForTimeout(6000);
log(JSON.stringify(await zustand()));
await seite.screenshot({ path: `${aus}/6-spaeter.png` });
// höher steigen (nur Test): Blick auf die Wolken und in die Ferne
await seite.evaluate(() => { const z = window.__sim.flug.z; z.p.y += 800; });
await seite.waitForTimeout(4000);
await seite.screenshot({ path: `${aus}/7-hoch.png` });
log(JSON.stringify(await zustand()));
log("Meldungen:", meldungen.length ? "\n  " + [...new Set(meldungen)].slice(0, 30).join("\n  ") : "keine");
await browser.close();
