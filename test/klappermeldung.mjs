// klappermeldung.mjs – Nennt das Spiel die Art des Klappers? Drückt die Kappe im laufenden Flug vorn, links und rechts ein und liest die Meldung.
// Aufruf wie browser.mjs (mit Speichergrenze): node test/klappermeldung.mjs [ausgabeordner] [url]
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
const aus = process.argv[2] || "/tmp/gs-klapper", url = process.argv[3] || "http://127.0.0.1:8765/?fps&test&grafik=mittel"; mkdirSync(aus, { recursive: true });
const b = await chromium.launch({ args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] }), s = await b.newPage({ viewport: { width: 1280, height: 720 } }), fehler = [];
s.on("console", (m) => { if (m.type() === "error" && !/404/.test(m.text())) fehler.push(m.text().slice(0, 300)); }); s.on("pageerror", (e) => fehler.push(`Seitenfehler: ${e.message}`));
await s.goto(url); await s.waitForFunction(() => !document.getElementById("losfliegen").disabled, null, { timeout: 120000 });
await s.evaluate(() => { document.getElementById("wPiloten").value = "0"; document.getElementById("losfliegen").click(); }); await s.waitForFunction(() => window.__sim.flug && document.getElementById("laden").hidden, null, { timeout: 90000 });
await s.evaluate(() => { window.__sim.flug.z.p.y += 600; }); await s.waitForTimeout(2500); let schlecht = 0;
for (const [name, von, bis, soll] of [["ruhig", 9, 9, ""], ["vorn", -0.8, 0.8, "Frontklapper!"], ["links", -1, -0.1, "Klapper links!"], ["rechts", 0.1, 1, "Klapper rechts!"]]) {
  await s.evaluate(([a, c]) => { const { S } = window.__sim, { z } = window.__sim.flug; for (let i = 0; i < S.N; i++) if (S.stuecke[i].u >= a && S.stuecke[i].u <= c) z.f[i] = 0.05; }, [von, bis]);
  await s.waitForTimeout(500); const ist = await s.evaluate(() => { const m = document.getElementById("meldung"); return m.hidden ? "" : m.textContent; }); if (ist !== soll) schlecht++;
  console.log(`${ist === soll ? "ok    " : "FEHLER"} ${name}: „${ist}“`); await s.screenshot({ path: `${aus}/meldung-${name}.jpg`, quality: 85, type: "jpeg" });
  await s.waitForFunction(() => window.__sim.flug.z.geklappt < 0.02, null, { timeout: 30000 }).catch(() => {}); await s.waitForTimeout(6000);
}
console.log(fehler.length ? [...new Set(fehler)].join("\n") : "keine Fehler"); await b.close(); process.exitCode = schlecht || fehler.length ? 1 : 0;
