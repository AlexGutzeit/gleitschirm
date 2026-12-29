// leitung.mjs – Wie viel lädt das Spiel, und welche Internetleitung reicht? Aufruf:
//   node test/leitung.mjs <adresse> <stufe> <gebiet> <start> <lat> <lon> <kurs> <tempo m/s> <sekunden> [mbit] [laufzeit ms]
// Zieht den Piloten gleichmäßig 700 m über Grund dahin (tempo 100 = Zeitraffer für „MB je km“; 14 = 50 km/h echt) und zählt die Bytes über das Netz
// je Art, dazu den Stau: Kacheln, auf die gewartet wird, und wie grob der Boden unter und vor dem Piloten gerade ist.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright"), [,, adresse, stufe, geb, start, lat, lon, kurs, tempo, dauer, mbit = "0", rtt = "40"] = process.argv;
const b = await chromium.launch({ args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] }), s = await b.newPage({ viewport: { width: 1280, height: 720 } });
s.on("pageerror", (e) => console.log("FEHLER", e.message));
const c = await s.context().newCDPSession(s), art = new Map(), zahl = {}; let summe = 0; await c.send("Network.enable");
const sorte = (u) => (/kacheln\/[^/]+\/([a-z]+)\//.exec(u)?.[1] ?? (/kacheln/.test(u) ? "karte" : "programm"));
c.on("Network.requestWillBeSent", (e) => art.set(e.requestId, sorte(e.request.url))); c.on("Network.loadingFinished", (e) => { const a = art.get(e.requestId) ?? "?"; zahl[a] = (zahl[a] || 0) + e.encodedDataLength; summe += e.encodedDataLength; });
const mb = (v) => (v / 1e6).toFixed(1), stand = (was) => console.log(`${was}: ${mb(summe)} MB (${Object.entries(zahl).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${mb(v)}`).join(", ")})`), leer = () => { summe = 0; for (const k in zahl) delete zahl[k]; };
if (+mbit) await c.send("Network.emulateNetworkConditions", { offline: false, latency: +rtt, downloadThroughput: mbit * 125000, uploadThroughput: mbit * 25000 });
let t0 = Date.now(); const sek = () => ((Date.now() - t0) / 1000).toFixed(1);
await s.goto(`${adresse}?gebiet=${geb}&test&fps&grafik=${stufe}`, { timeout: 180000 }); await s.waitForFunction(() => !document.getElementById("losfliegen").disabled, null, { timeout: 300000 }); stand(`Menü bereit nach ${sek()} s`);
await s.evaluate((start) => { document.getElementById("wPiloten").value = "0"; document.getElementById("wWind").value = "0"; const e = document.getElementById("wStart"); e.value = [...e.options].find((o) => o.text.includes(start))?.value ?? e.value; }, start);
leer(); t0 = Date.now(); await s.click("#losfliegen"); await s.waitForFunction(() => window.__sim.flug && document.getElementById("laden").hidden, null, { timeout: 300000 }); stand(`Flug beginnt nach ${sek()} s`);
await s.evaluate(([lat, lon, kurs]) => {
  const q = window.__sim, w = q.H.geoZuWelt(lat, lon), a = kurs * Math.PI / 180; q.steuerung.lies = function () { return this.ein; }; const f = q.flug.z; window.__zug = { x: w.x, z: w.z, v: 0, t: performance.now(), weg: 0 };
  setInterval(() => { const g = window.__zug, j = performance.now(), dt = (j - g.t) / 1000; g.t = j; g.x += Math.sin(a) * g.v * dt; g.z -= Math.cos(a) * g.v * dt; g.weg += g.v * dt; const h = (q.H.hoehe(g.x, g.z) || 800) + 700; g.h = g.h == null ? h : g.h + (h - g.h) * Math.min(1, dt * 0.5);
    f.p.x = g.x; f.p.z = g.z; f.p.y = g.h; Object.assign(f.qq, { w: Math.cos(-a / 2), x: 0, y: Math.sin(-a / 2), z: 0 }); Object.assign(f.om, { x: 0, y: 0, z: 0 }); Object.assign(f.vb, { x: 0, y: -1.1, z: -10.5 }); }, 40);
}, [+lat, +lon, +kurs]);
const lage = () => s.evaluate(() => { const g = window.__sim.gelaende, k = window.__sim.kamera.kam.position, z = window.__zug; let grob = 99; for (const q of g.sichtbar) if (g.abstand(q, k) < 720) grob = Math.min(grob, q.z); return { wunsch: g.wunsch.size, laufend: g.laufend, boden: grob === 99 ? 0 : grob, weg: z.weg, fps: window.__sim.fps }; });
leer(); t0 = Date.now(); let ruhe = 0; while (ruhe < 4 && Date.now() - t0 < 240000) { await s.waitForTimeout(500); const l = await lage(); ruhe = l.wunsch + l.laufend === 0 ? ruhe + 1 : 0; } stand(`Umgebung vollständig nach ${sek()} s`);
leer(); t0 = Date.now(); await s.evaluate((v) => { window.__zug.v = v; }, +tempo); const L = [];
while (Date.now() - t0 < dauer * 1000) { await s.waitForTimeout(500); L.push(await lage()); }
const km = L.at(-1).weg / 1000, m = (f) => L.map(f).sort((x, y) => x - y), p = (a, q) => a[Math.min(a.length - 1, Math.floor(a.length * q))]; stand(`${km.toFixed(1)} km`);
console.log(`je km ${(summe / 1e6 / km).toFixed(2)} MB; bei 40 km/h ${(summe * 8 / 1e6 / km * 40 / 3600).toFixed(2)} Mbit/s, bei 60 km/h ${(summe * 8 / 1e6 / km * 60 / 3600).toFixed(2)} Mbit/s`);
const w = m((l) => l.wunsch + l.laufend), bo = L.filter((l) => l.boden && l.boden < 15).length; console.log(`Stau Median ${p(w, 0.5)}, 90 % ${p(w, 0.9)}, größter ${w.at(-1)}; Boden nicht in feinster Stufe: ${(100 * bo / L.length).toFixed(0)} % der Zeit; ${p(m((l) => l.fps), 0.5).toFixed(0)} fps`);
await b.close();
