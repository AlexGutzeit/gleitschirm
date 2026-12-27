// wald.mjs – Gelände und Bäume aus der Nähe prüfen: Start, Landeanflug, dicht über Wald, höher; Bildrate und Baumzahl.
// Aufruf wie browser.mjs (mit Speichergrenze): node test/wald.mjs [ausgabeordner] [url]
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";   // npm install playwright (am Laptop: Verweis test/node_modules)

const aus = process.argv[2] || "/tmp/gs-wald";
const url = process.argv[3] || "http://127.0.0.1:8765/?fps&test";
mkdirSync(aus, { recursive: true });
const browser = await chromium.launch({ args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] });
const seite = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: Number(process.env.DSF || 1) });
const meldungen = [];
seite.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") meldungen.push(`${m.type()}: ${m.text()}`); });
seite.on("pageerror", (e) => meldungen.push(`Seitenfehler: ${e.message}`));
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)} s]`, ...a);
await seite.goto(url);
await seite.waitForFunction(() => !document.getElementById("losfliegen").disabled, null, { timeout: 120000 });
await seite.evaluate(() => { document.getElementById("wSicht").value = "hinten"; });
await seite.click("#losfliegen");
await seite.waitForFunction(() => window.__sim.flug && document.getElementById("laden").hidden, null, { timeout: 60000 });
await seite.evaluate(() => { const s = window.__sim; s.steuerung.lies = function () { return this.ein; }; document.getElementById("pausemenue").hidden = true; });
const stand = () => seite.evaluate(() => { const s = window.__sim, z = s.flug.z, hb = s.H.hoehe(z.p.x, z.p.z);
  return `fps ${s.fps.toFixed(0)} · über Grund ${(z.p.y - hb).toFixed(0)} m · Bäume ${s.wald.zaehler.baeume} · △ Wald ${(s.wald.zaehler.dreiecke / 1000).toFixed(0)}k, Gelände ${(s.gelaende.zaehler.dreiecke / 1000).toFixed(0)}k`; });
const bild = async (name, warte = 1200) => { await seite.waitForTimeout(warte); await seite.screenshot({ path: `${aus}/${name}.png` }); log(name, await stand()); };
const sicht = (modus, nick = 0, gier = 0) => seite.evaluate(([m, n, g]) => { const k = window.__sim.kamera; if (k.modus !== m) k.wechsle(); Object.assign(window.__sim.steuerung.blick, { nick: n, gier: g }); }, [modus, nick, gier]);
// Pilot an einen Ort setzen (lat/lon, Höhe über Grund, Kurs), Geschwindigkeit bleibt
const setze = (lat, lon, agl, kurs) => seite.evaluate(async ([lat, lon, agl, kurs]) => {
  const s = window.__sim, w = s.H.geoZuWelt(lat, lon), z = s.flug.z;
  await s.H.ladeUm(w.x, w.z, 300, s.H.zMax);
  const hb = s.H.hoehe(w.x, w.z);
  z.p.x = w.x; z.p.z = w.z; z.p.y = hb + agl;
  const a = -kurs * Math.PI / 360;                  // halber Drehwinkel um die Hochachse: Kurs 0 = Nord (−z), wie startZustand
  z.qq.x = 0; z.qq.y = Math.sin(a); z.qq.z = 0; z.qq.w = Math.cos(a);
  z.om.x = z.om.y = z.om.z = 0;
}, [lat, lon, agl, kurs]);

await bild("1-start-hinten", 5000);
// Kosten des Walds: Bildrate mit und ohne (je 4 s)
for (const an of [false, true, false, true]) {
  await seite.evaluate((an) => { window.__sim.wald.gruppe.visible = an; }, an);
  await seite.waitForTimeout(4000);
  log(`Wald ${an ? "an " : "aus"}: fps`, await seite.evaluate(() => window.__sim.fps.toFixed(1)));
}
await sicht("ego", -0.35); await bild("2-start-ego");
await sicht("hinten");
await setze(47.6505, 12.4215, 70, 0); await bild("3-landeanflug-hinten", 6000);
await sicht("ego", -0.3); await bild("4-landeanflug-ego");
await sicht("hinten");
await setze(47.6385, 12.4290, 60, 20); await bild("5-wald-hinten", 5000);
await sicht("ego", -0.25); await bild("6-wald-ego");
await sicht("ego", -0.25, 1.2); await bild("7-wald-ego-seite");
await sicht("hinten");
await seite.evaluate(() => { window.__sim.flug.z.p.y += 350; }); await bild("8-hoeher", 5000);
log("Meldungen:", meldungen.length ? "\n  " + [...new Set(meldungen)].slice(0, 30).join("\n  ") : "keine");
await browser.close();
