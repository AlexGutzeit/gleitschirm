// handy.mjs – Handy quer (Touch) nachbilden: Flug per Tippen starten, zwei Daumen als Bremsen, beide nach oben = Gas.
// Aufruf wie browser.mjs (mit Speichergrenze): node test/handy.mjs [ausgabeordner] [url]. Ohne url: Webserver auf 127.0.0.1:8765.
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";   // npm install playwright (am Laptop: Verweis test/node_modules)

const aus = process.argv[2] || "/tmp/gs-bilder";
mkdirSync(aus, { recursive: true });
const browser = await chromium.launch({ args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] });
const ctx = await browser.newContext({ viewport: { width: 915, height: 412 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
  userAgent: "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36" });
const seite = await ctx.newPage();
const meldungen = [];
seite.on("console", (m) => { if (m.type() === "error") meldungen.push(m.text()); });
seite.on("pageerror", (e) => meldungen.push(`Seitenfehler: ${e.message}`));
const cdp = await ctx.newCDPSession(seite);
const t0 = Date.now(), log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)} s]`, ...a);
const touch = (type, punkte) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: punkte.map(([x, y, id]) => ({ x, y, id })) });

await seite.goto(process.argv[3] || "http://127.0.0.1:8765/?fps&test");
await seite.waitForFunction(() => !document.getElementById("losfliegen").disabled, null, { timeout: 120000 });
log("grob:", await seite.evaluate(() => matchMedia("(pointer: coarse)").matches ? "Touch erkannt" : "KEIN Touch"));
await seite.screenshot({ path: `${aus}/h0-menue.png` });
await seite.tap("#losfliegen");
await seite.waitForFunction(() => window.__sim.flug && document.getElementById("laden").hidden, null, { timeout: 60000 });
log("Flug läuft");
const z = () => seite.evaluate(() => { const f = window.__sim.flug, z = f.z; return { bL: z.bL.toFixed(2), bR: z.bR.toFixed(2), ws: z.ws.toFixed(2), bar: z.bar.toFixed(2), fps: window.__sim.fps.toFixed(0), h: z.p.y.toFixed(0) }; });
await seite.waitForTimeout(2000);
// linker Daumen 80 px nach unten → linke Bremse ≈ 0,5
await touch("touchStart", [[200, 250, 1]]);
for (let i = 1; i <= 8; i++) { await touch("touchMove", [[200, 250 + i * 10, 1]]); await seite.waitForTimeout(30); }
await seite.waitForTimeout(1200);
log("linker Daumen 80 px runter:", JSON.stringify(await z()));
await seite.screenshot({ path: `${aus}/h1-links.png` });
// zweiter Daumen rechts dazu, 40 px runter
await touch("touchStart", [[200, 330, 1], [700, 250, 2]]);
for (let i = 1; i <= 4; i++) { await touch("touchMove", [[200, 330, 1], [700, 250 + i * 10, 2]]); await seite.waitForTimeout(30); }
await seite.waitForTimeout(1200);
log("beide Daumen (links 80, rechts 40):", JSON.stringify(await z()));
// loslassen → Hände hoch
await touch("touchEnd", []);
await seite.waitForTimeout(1200);
log("losgelassen:", JSON.stringify(await z()));
// beide nach oben → Gas
await touch("touchStart", [[200, 300, 1], [700, 300, 2]]);
for (let i = 1; i <= 10; i++) { await touch("touchMove", [[200, 300 - i * 12, 1], [700, 300 - i * 12, 2]]); await seite.waitForTimeout(30); }
await seite.waitForTimeout(1500);
log("beide 120 px hoch:", JSON.stringify(await z()));
await seite.screenshot({ path: `${aus}/h2-gas.png` });
await touch("touchEnd", []);
// Gasregler unten Mitte: auf 60 % schieben, loslassen → bleibt stehen; ganz links antippen → aus
const r = await seite.evaluate(() => { const b = document.getElementById("gasRahmen").getBoundingClientRect(); return { l: b.left, w: b.width, y: b.top + b.height / 2 }; });
await touch("touchStart", [[r.l + 0.2 * r.w, r.y, 4]]);
for (let i = 1; i <= 8; i++) { await touch("touchMove", [[r.l + (0.2 + i * 0.05) * r.w, r.y, 4]]); await seite.waitForTimeout(20); }
await touch("touchEnd", []);
await seite.waitForTimeout(1500);
log(`Gasregler (Breite ${r.w.toFixed(0)} px) auf 60 % und losgelassen:`, JSON.stringify(await z()));
await seite.screenshot({ path: `${aus}/h2b-gasregler.png` });
await touch("touchStart", [[r.l + 2, r.y, 5]]); await touch("touchEnd", []);
await seite.waitForTimeout(1200);
log("Gasregler links angetippt:", JSON.stringify(await z()));
// Umschauen im oberen Streifen
await touch("touchStart", [[450, 40, 3]]);
for (let i = 1; i <= 10; i++) { await touch("touchMove", [[450 - i * 15, 40, 3]]); await seite.waitForTimeout(20); }
await seite.waitForTimeout(500);
log("Blick:", JSON.stringify(await seite.evaluate(() => window.__sim.steuerung.blick)));
await touch("touchEnd", []);
await seite.screenshot({ path: `${aus}/h3-blick.png` });
await seite.waitForTimeout(4000);
log("Bildrate:", JSON.stringify(await z()));
log("Fehler:", meldungen.length ? meldungen.join(" | ") : "keine");
await browser.close();
