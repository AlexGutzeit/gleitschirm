// wasser.mjs – Seen und Flüsse mit Spiegelbild: Großache in Kössen, Walchsee (flach und von oben); Bildrate mit/ohne Spiegel.
// Aufruf wie browser.mjs (mit Speichergrenze): node test/orte.mjs [ausgabeordner] [url]
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";   // npm install playwright (am Laptop: Verweis test/node_modules)

const aus = process.argv[2] || "/tmp/gs-wasser";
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
  return `fps ${s.fps.toFixed(0)} · über Grund ${(z.p.y - hb).toFixed(0)} m · Bäume ${s.wald.zaehler.baeume} · △ Wald ${(s.wald.zaehler.dreiecke / 1000).toFixed(0)}k, Gelände ${(s.gelaende.zaehler.dreiecke / 1000).toFixed(0)}k · Häuser ${s.haeuser.zaehler.haeuser} · Spiegel ${s.spiegel.zaehler.hoehe ?? "aus"} (${s.spiegel.zaehler.durchgaenge})`; });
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

const fpsMit = async (anteil) => { await seite.evaluate((a) => { window.__sim.spiegel.anteil = a; }, anteil); await seite.waitForTimeout(3000);
  return seite.evaluate(() => window.__sim.fps.toFixed(1)); };
await bild("0-start", 4000);
// Großache in Kössen: 120 m südlich, 20 m hoch, Blick nach Norden auf den Fluss
await setze(47.66884 - 0.0011, 12.39998, 20, 0); await sicht("ego", -0.25); await bild("1-ache-ego", 3000);
await sicht("hinten"); await bild("2-ache-hinten");
// Walchsee: vom Ostufer 80 m über dem See, Blick nach Westen über den See
await setze(47.6506, 12.345, 80, 270); await sicht("ego", -0.12); await bild("3-walchsee-flach", 4000);
log("Spiegel aus:", await fpsMit(0), "· an:", await fpsMit(0.5));
await sicht("hinten"); await bild("4-walchsee-hinten");
// Walchsee tief über dem Wasser, Blick nach Süden auf die Berge am Südufer
await setze(47.6522, 12.320, 25, 160); await sicht("ego", -0.1); await bild("4b-walchsee-sued", 4000);
// von oben (600 m), Blick schräg hinunter
await setze(47.6435, 12.3420, 600, 300); await sicht("ego", -0.6); await bild("5-walchsee-oben", 4000);
// Kössen aus 300 m mit der Ache
await setze(47.6620, 12.4070, 300, 330); await sicht("ego", -0.35); await bild("6-koessen-ache-oben", 4000);
log("Meldungen:", meldungen.length ? "\n  " + [...new Set(meldungen)].slice(0, 30).join("\n  ") : "keine");
await browser.close();
