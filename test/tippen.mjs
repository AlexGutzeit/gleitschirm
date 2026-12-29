// tippen.mjs – Zwischenziele am Handy setzen wie mit einem echten Daumen: ruhig, zitternd, länger gedrückt, drei schnell nacheinander, wieder wegnehmen, Ziehen dreht nur.
// Aufruf: node test/tippen.mjs <Bildordner> [Adresse]
import { chromium } from "playwright"; import fs from "node:fs";
const [aus = "bilder-test", adresse = "http://127.0.0.1:8765/?gebiet=pustertal&test&grafik=niedrig"] = process.argv.slice(2); fs.mkdirSync(aus, { recursive: true });
const browser = await chromium.launch({ args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] }), meld = new Set(); let fehler = 0;
const pruefe = (name, ok, wert = "") => { console.log(`  ${ok ? "ok    " : "FEHLER"} ${name} ${wert}`); if (!ok) fehler++; };
for (const [lage, gross] of [["hochkant", { width: 384, height: 745 }], ["quer", { width: 823, height: 339 }]]) {
  console.log(lage); const k = await browser.newContext({ viewport: gross, deviceScaleFactor: 1.5, hasTouch: true, isMobile: true }), s = await k.newPage(), c = await k.newCDPSession(s); s.on("pageerror", (e) => meld.add("FEHLER " + e.message));
  await s.goto(adresse); await s.waitForFunction(() => !document.getElementById("losfliegen").disabled, null, { timeout: 120000 }); await s.tap("#losfliegen"); await s.waitForFunction(() => window.__sim.flug && document.getElementById("laden").hidden, null, { timeout: 90000 });
  await s.evaluate(() => { window.__sim.flug.z.p.y += 900; }); await s.waitForTimeout(1500); await s.tap("#kPause"); await s.waitForFunction(() => window.__sim.karte.bereit, null, { timeout: 60000 }); await s.waitForTimeout(3500);
  const finger = (art, x, y) => c.send("Input.dispatchTouchEvent", { type: art, touchPoints: art === "touchEnd" ? [] : [{ x, y, radiusX: 14, radiusY: 14 }] });
  const tipp = async (x, y, { zittern = 0, ms = 90 } = {}) => { await finger("touchStart", x, y); for (let i = 1; i <= 4; i++) { await s.waitForTimeout(ms / 5); if (zittern) await finger("touchMove", x + zittern * Math.sin(i * 1.9), y + zittern * Math.cos(i * 2.3)); } await finger("touchEnd"); };
  const ruhe = async () => { await s.waitForTimeout(500); await s.waitForFunction(() => !window.__sim.bordkarte.rechnet, null, { timeout: 60000 }); await s.waitForTimeout(150); }, ziele = () => s.evaluate(() => { const P = window.__sim.flug.plan; return P.da ? P.offen().map((p) => p.name) : []; }), leer = async () => { await s.evaluate(() => window.__sim.bordkarte.aendere(() => [])); await ruhe(); };
  const sicht = await s.evaluate(() => { const h = document.getElementById("kartenwort").getBoundingClientRect(), t = document.getElementById("pausemenue").getBoundingClientRect(); return h.height > 10 && h.top > 0 && h.bottom <= innerHeight && (h.bottom <= t.top || h.right <= t.left); }); pruefe("Hinweis steht sichtbar auf der Karte", sicht);
  const P = lage === "quer" ? [[120, 120], [330, 110], [220, 240]] : [[120, 200], [280, 250], [200, 120]];
  for (const [name, o] of [["ruhiger Tipp", {}], ["Daumen zittert 3 Pixel", { zittern: 3 }], ["Daumen zittert 7 Pixel", { zittern: 7 }], ["fast eine Sekunde gedrückt", { zittern: 2, ms: 900 }]]) { await tipp(...P[0], o); await ruhe(); const z = await ziele(); pruefe(name, z.length === 1, z.join()); await leer(); }
  for (const p of P) { await tipp(...p); await s.waitForTimeout(250); } await ruhe(); let z = await ziele(); pruefe("drei schnell nacheinander", z.length === 3, z.join(" | ")); await s.screenshot({ path: `${aus}/tippen-${lage}.png` });
  const m = await s.evaluate(() => { const e = window.__sim.karte.marken.get("p1"); return [e.sx, e.sy - 14]; }); await tipp(...m, { zittern: 3 }); await ruhe(); z = await ziele(); pruefe("Fähnchen antippen nimmt es weg", z.length === 2, z.join(" | "));
  const g = () => s.evaluate(() => window.__sim.karte.soll.g), g0 = await g(); await finger("touchStart", 100, 180); for (let i = 1; i <= 8; i++) await finger("touchMove", 100 + i * 12, 180); await finger("touchEnd"); await ruhe(); pruefe("Ziehen dreht nur", Math.abs(await g() - g0) > 0.2 && (await ziele()).length === 2);
  await k.close();
}
console.log("Meldungen:", meld.size ? [...meld].join("\n") : "keine"); await browser.close(); process.exit(fehler ? 1 : 0);
