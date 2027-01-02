// windpfeile.mjs – Windpfeile über der Insel (Alex, 02.01.2027): Farbe nach Stärke, Wind in allen Höhen an einem Pfeil (Maus darauf, Finger gedrückt halten),
// und wie lange ein anderer Tag oder eine andere Höhe braucht. Aufruf: node test/windpfeile.mjs <Bildordner> [Adresse]; SCHIRM=handy für Finger statt Maus
import { chromium } from "playwright"; import fs from "node:fs";
const [, , aus = "/tmp/windpfeile", adr = "http://127.0.0.1:8765/?test&gebiet=koessen&grafik=niedrig"] = process.argv, handy = process.env.SCHIRM === "handy"; fs.mkdirSync(aus, { recursive: true }); let falsch = 0;
const ok = (g, t) => { if (!g) falsch++; console.log(g ? "ok    " : "FALSCH", t); }, b = await chromium.launch({ args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] });
const c = await b.newContext(handy ? { viewport: { width: 412, height: 880 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : { viewport: { width: 1280, height: 800 } }), p = await c.newPage(), n = handy ? "handy" : "pc";
p.on("pageerror", (e) => ok(false, "Seitenfehler " + e.message)); p.on("console", (m) => { if (m.type() === "error" && !/404/.test(m.text())) console.log("Konsole:", m.text().slice(0, 300)); });
await p.goto(adr); await p.waitForFunction(() => window.__sim && !document.getElementById("losfliegen").disabled, null, { timeout: 180000 });
const setze = (L) => p.evaluate((L) => { for (const [id, v] of L) { const l = document.getElementById(id); l.value = v; l.dispatchEvent(new Event("input", { bubbles: true })); l.dispatchEvent(new Event("change", { bubbles: true })); } }, L);
await setze([["wRichtung", "315"], ["wWind", "25"], ["wZeit", "14"]]); await p.evaluate(() => document.getElementById("karteAuf").click());
await p.waitForFunction(() => window.__sim.karte.bereit && document.getElementById("karteLaden").hidden, null, { timeout: 60000 }); await p.waitForTimeout(3000);
const neu = () => p.evaluate(() => { const f = window.__sim.karte.pfeile, t0 = performance.now(); window.__sim.karte.zeigePfeile(); f.alt = ""; f.tNeu = 0; f.zeichne(1e12); return { ms: performance.now() - t0, n: f.n, mittel: f.mittel, max: f.max }; });
const weg = (q) => `${q.n} Pfeile, im Mittel ${q.mittel.toFixed(0)}, höchstens ${q.max.toFixed(0)} km/h, neu gerechnet in ${q.ms.toFixed(0)} ms`;
for (const h of ["tal", "1500", "3000"]) { await p.selectOption("#kHoehe", h); await p.waitForTimeout(800); const q = await neu(); ok(q.n > 10 && q.ms < 120, `Höhe ${h}: ${weg(q)}`); await p.waitForTimeout(300); await p.screenshot({ path: `${aus}/${n}-${h}.png` }); }
// Wind in allen Höhen an einem Pfeil
for (const h of ["tal", "2000"]) {
  await p.selectOption("#kHoehe", h); await p.waitForTimeout(900);
  const q = await p.evaluate(() => { const K = window.__sim.karte, L = K.pfeile.liste.filter((p) => p.k >= 0 && p.sx > 60 && p.sx < innerWidth - 60 && p.sy > innerHeight * 0.3 && p.sy < innerHeight * 0.75 && !K.unter(p.sx, p.sy)); const o = L[Math.floor(L.length / 2)]; return o && { x: o.sx, y: o.sy }; }); if (!q) { ok(false, "kein freier Pfeil"); continue; }
  let s; if (handy) { s = await c.newCDPSession(p); await s.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: q.x + 6, y: q.y - 4 }] }); await p.waitForTimeout(150); await s.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: q.x + 9, y: q.y - 1 }] }); await p.waitForTimeout(600); await s.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); } else await p.mouse.move(q.x + 6, q.y - 4);
  await p.waitForTimeout(300); const t = await p.evaluate(() => { const e = document.getElementById("windinfo"), k = e.children[1].getBoundingClientRect(); return { da: !e.hidden, titel: e.querySelector("b").textContent, L: [...e.querySelectorAll("tr")].map((z) => [...z.cells].map((c) => c.textContent).filter(Boolean).join(" ") + (z.classList.contains("wahl") ? " ←" : "")), drin: k.left >= 0 && k.top >= 0 && k.right <= innerWidth && k.bottom <= innerHeight, karte: !document.getElementById("platzkarte").hidden }; });
  ok(t.da && t.drin && t.L.length > 3 && !t.karte && t.L.filter((z) => z.includes("←")).length === 1, `${handy ? "Finger gehalten" : "Maus"} (${h}): ${t.titel}: ${t.L.join(" | ")}`); await p.screenshot({ path: `${aus}/${n}-info-${h}.png` });
  if (handy) { await s.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 200, y: 400 }] }); for (let i = 1; i < 8; i++) await s.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 200 + i * 12, y: 400 }] }); await s.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); } else await p.mouse.move(20, 780);
  await p.waitForTimeout(200); ok(await p.evaluate(() => document.getElementById("windinfo").hidden), "danach wieder weg");
}
// anderer Tag: vom Umstellen im Menü, bis die Pfeile stehen können (erst frisch aus dem Netz, dann noch einmal aus dem Gerätespeicher)
const dauer = async (L, was) => { const t0 = Date.now(); await setze(L); await p.waitForFunction(() => window.__sim.karte.w.wind(), null, { timeout: 90000, polling: 50 }); const t = Date.now() - t0, q = await neu(); console.log(`       ${was}: ${(t / 1000).toFixed(1)} s, ${weg(q)}`); return t; };
await dauer([["wMonat", "4"]], "anderer Monat"); await dauer([["wZeit", "10"]], "andere Uhrzeit");
await dauer([["wArt", "echt"], ["wTag", "2026-07-18"]], "echter Tag 18.07.2026, frisch"); await dauer([["wTag", "2026-08-22"]], "echter Tag 22.08.2026, frisch"); await dauer([["wTag", "2026-07-18"]], "zurück zum 18.07.2026"); await p.screenshot({ path: `${aus}/${n}-echt.png` });
await dauer([["wZeit", "16"]], "echter Tag, andere Uhrzeit"); await dauer([["wArt", "heute"]], "heute, frisch"); await dauer([["wArt", "morgen"]], "morgen, frisch");
await b.close(); console.log(falsch ? `${falsch} FALSCH` : "alles ok"); process.exit(falsch ? 1 : 0);
