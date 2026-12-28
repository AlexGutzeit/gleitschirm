// zuschauen.mjs – Autopilot und Mitflieger im Browser: Zuschauen starten, Blick drehen, übernehmen, wieder abgeben, landen lassen.
// Aufruf: node test/zuschauen.mjs <Bildordner> [Adresse]
import { chromium } from "playwright"; import fs from "node:fs";
const [aus = "bilder-test", adresse = "http://127.0.0.1:8765/?gebiet=koessen&test&fps"] = process.argv.slice(2); fs.mkdirSync(aus, { recursive: true });
const browser = await chromium.launch({ args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] }), meld = new Set(); let fehler = 0;
const pruefe = (name, ok, wert = "") => { console.log(`  ${ok ? "ok    " : "FEHLER"} ${name} ${wert}`); if (!ok) fehler++; };
for (const handy of [false, true]) {
  console.log(handy ? "Handy" : "Laptop");
  const s = await browser.newPage(handy ? { viewport: { width: 915, height: 412 }, deviceScaleFactor: 1.5, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 720 } });
  s.on("console", (m) => { if (["error", "warning"].includes(m.type())) meld.add(m.text().slice(0, 300)); }); s.on("pageerror", (e) => meld.add("FEHLER " + e.message));
  await s.goto(adresse); await s.waitForFunction(() => !document.getElementById("zuschauen").disabled, null, { timeout: 120000 }); await s.waitForTimeout(3000); await s.screenshot({ path: `${aus}/menue${handy ? "-handy" : ""}.png` });
  const stand = () => s.evaluate(() => { const f = window.__sim.flug; return { auto: !!f?.auto, t: f?.z.t, p: f && { ...f.z.p }, gier: window.__sim.steuerung.blick.gier, modus: f?.auto?.pilot.zustand.modus, bL: f?.z.bL, piloten: f?.schwarm?.alle.length, gelandet: f?.gelandet, fps: window.__sim.fps }; });
  await (handy ? s.tap("#zuschauen") : s.click("#zuschauen")); await s.waitForFunction(() => window.__sim.flug && document.getElementById("laden").hidden, null, { timeout: 60000 });
  await s.waitForTimeout(45000); let a = await stand(); await s.screenshot({ path: `${aus}/zuschauen${handy ? "-handy" : ""}.png` });
  pruefe("Autopilot fliegt", a.auto && a.t > 35 && !a.gelandet, `${a.t.toFixed(0)} s, ${a.modus}, ${a.piloten} andere, ${a.fps.toFixed(0)} fps`);
  if (!handy) { await s.mouse.move(700, 400); await s.mouse.down(); await s.mouse.move(500, 400, { steps: 8 }); await s.mouse.up(); const b = await stand(); pruefe("Ziehen dreht den Blick", b.gier - a.gier > 0.5, (b.gier - a.gier).toFixed(2)); pruefe("fliegt dabei weiter", b.auto); }
  await (handy ? s.tap("#kSelbst") : s.click("#kSelbst")); await s.waitForTimeout(1500); a = await stand(); pruefe("selbst übernommen", !a.auto && a.bL < 0.02, `Bremse ${a.bL.toFixed(2)}`); pruefe("Knopf weg", await s.evaluate(() => document.getElementById("kSelbst").hidden));
  await (handy ? s.tap("#kPause") : s.click("#kPause")); await s.waitForTimeout(600); await s.screenshot({ path: `${aus}/pause${handy ? "-handy" : ""}.png` });
  await (handy ? s.tap("#pAuto") : s.click("#pAuto")); await s.waitForTimeout(1500); const c = await stand(); pruefe("auf der Karte abgegeben", c.auto && c.t > a.t); await (handy ? s.tap("#pWeiter") : s.click("#pWeiter"));
  if (!handy) { await s.keyboard.press("KeyT"); pruefe("Taste T: aus", !(await stand()).auto); await s.keyboard.press("KeyT"); pruefe("Taste T: an", (await stand()).auto);
    // Landung: kurz über einen Landeplatz versetzen
    await s.evaluate(() => { const S = window.__sim, l = S.flug.landeplaetze[0], z = S.flug.z; S.flug.plan.loesche(); S.flug.auto.lotse.setzeStrecke(null); z.p.x = l.x + 250; z.p.z = l.z; z.p.y = S.H.hoehe(l.x, l.z) + 60; S.flug.atmo.baerte.length = 0; });
    const da = await s.waitForFunction(() => window.__sim.flug.gelandet, null, { timeout: 150000 }).then(() => true, () => false); await s.waitForTimeout(1500); pruefe("Autopilot landet", da, (await s.evaluate(() => document.getElementById("pauseTitel").textContent + ": " + document.getElementById("pauseText").innerText.replace(/\n+/g, " ")))); await s.screenshot({ path: `${aus}/gelandet.png` }); }
  await s.close();
}
console.log("Meldungen:", meld.size ? [...meld].join("\n") : "keine"); await browser.close(); process.exit(fehler ? 1 : 0);
