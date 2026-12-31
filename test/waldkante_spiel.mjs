// waldkante_spiel.mjs <ordner> – Waldkanten im laufenden Spiel: Steht der Aufwind dort, wo die gezeichneten Bäume stehen? Was kostet das an Rechenzeit?
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
const aus = process.argv[2], url = process.argv[3] || "http://127.0.0.1:8765/?fps&test"; mkdirSync(aus, { recursive: true });
const browser = await chromium.launch({ args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] }), seite = await browser.newPage({ viewport: { width: 1000, height: 600 } }), meld = [];
seite.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") meld.push(m.text()); }); seite.on("pageerror", (e) => meld.push(`Seitenfehler: ${e.message}`));
await seite.goto(url); await seite.waitForFunction(() => !document.getElementById("losfliegen").disabled, null, { timeout: 120000 });
await seite.evaluate(() => { const w = document.getElementById("wWind"); if (w) { w.value = "25"; w.dispatchEvent(new Event("input")); } }); await seite.click("#losfliegen");
await seite.waitForFunction(() => window.__sim.flug && document.getElementById("laden").hidden, null, { timeout: 90000 });
await seite.evaluate(async () => { const s = window.__sim, w = s.H.geoZuWelt(47.6505, 12.4215), z = s.flug.z; await s.H.ladeUm(w.x, w.z, 600, s.H.zMax); z.p.x = w.x; z.p.z = w.z; z.p.y = s.H.hoehe(w.x, w.z) + 60; }); await seite.waitForTimeout(9000);
const r = await seite.evaluate(() => { const s = window.__sim, z = s.flug.z, A = s.flug.atmo, U = s.umfeld, N = 80, G = 12, x0 = z.p.x - N * G / 2, z0 = z.p.z - N * G / 2, hoch = [], auf = [], sig = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = x0 + i * G, zz = z0 + j * G, h = s.H.hoehe(x, zz); hoch.push(+U.hoeheUeber(x, zz, G).toFixed(1)); const t = A.teile({ x, y: h + 38, z: zz }, z.t); auf.push(+(t.umgebung).toFixed(2)); sig.push(+A.teile({ x, y: h + 12, z: zz }, z.t).sigma.toFixed(2)); }
  const l = A.fuehler(), p = { ...z.p, y: s.H.hoehe(z.p.x, z.p.z) + 40 }, wind = A.teile(p, z.t).wind; let a = performance.now(); for (let k = 0; k < 3000; k++) l({ x: p.x + k * 0.06, y: p.y, z: p.z }, z.t + k / 150); const kosten = (performance.now() - a) / 3000; const q = { ...p, y: p.y + 400 }; a = performance.now(); const l2 = A.fuehler(); for (let k = 0; k < 3000; k++) l2({ x: q.x + k * 0.06, y: q.y, z: q.z }, z.t + k / 150);
  return { N, hoch, auf, sig, wind, kosten: kosten * 1000, hochOben: (performance.now() - a) / 3, baeume: U.zahl.baeume, fps: s.fps }; });
writeFileSync(`${aus}/karte.json`, JSON.stringify(r)); console.log(`Wind ${(3.6 * Math.hypot(r.wind.x, r.wind.z)).toFixed(0)} km/h (x ${r.wind.x.toFixed(1)}, z ${r.wind.z.toFixed(1)}), Bäume ${r.baeume}; ${r.kosten.toFixed(1)} µs je Abfrage nahe am Boden, ${r.hochOben.toFixed(1)} µs darüber; fps ${r.fps.toFixed(0)}`);
console.log("Meldungen:", meld.filter((m) => !/404|indexedDB/.test(m)).join("\n") || "keine"); await seite.screenshot({ path: `${aus}/spiel.png` }); await browser.close();
