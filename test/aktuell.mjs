// aktuell.mjs [ordner] – neue Fassung auf dem Server (js/aktuell.js): im Hauptmenü lädt sie sich selbst, Eingaben schieben auf, im Flug nie, der Flug liegt danach im Flugbuch,
// bei schlechtem Netz kein Laden im Kreis. fassung.json wird hier untergeschoben. Dienst auf 127.0.0.1:8765.
import { chromium } from "playwright"; import { mkdirSync } from "node:fs";
const aus = process.argv[2] || "/tmp/gs-aktuell"; mkdirSync(aus, { recursive: true });
const b = await chromium.launch({ args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] }); let falsch = 0; const ok = (g, n, z = "") => { if (!g) falsch++; console.log(g ? "  ok    " : "  FALSCH", n, z); };
for (const touch of [false, true]) {
  console.log(touch ? "Handy hochkant" : "Laptop"); const k = await b.newContext({ viewport: touch ? { width: 412, height: 915 } : { width: 1280, height: 720 }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 }), s = await k.newPage(), m = [];
  let fassung = ["A"], geladen = 0; await k.route("**/fassung.json", (r) => r.fulfill({ json: { fassung: fassung.length > 1 ? fassung.shift() : fassung[0] } }));
  s.on("console", (e) => { if (["error", "warning"].includes(e.type()) && !e.text().includes("404")) m.push(e.text().slice(0, 300)); }); s.on("pageerror", (e) => m.push("Seitenfehler " + e.message)); s.on("load", () => geladen++);
  const bereit = () => s.waitForFunction(() => window.__sim && !document.getElementById("losfliegen").disabled, null, { timeout: 120000 }), zu = () => s.evaluate(() => document.getElementById("aktuell").hidden), text = () => s.evaluate(() => document.querySelector("#aktuell b").textContent);
  const wert = (id) => s.evaluate((i) => document.getElementById(i).value, id), frage = () => s.evaluate(() => window.__sim.aktuell.frage()), warte = (t) => s.waitForTimeout(t);
  await s.goto("http://127.0.0.1:8765/?test&gebiet=koessen"); await bereit(); await warte(700); ok(await zu(), "gleiche Fassung: keine Einblendung"); await frage(); await warte(800); ok(await zu() && geladen === 1, "auch nach erneutem Fragen nicht");
  // im Menü: Einstellung bleibt, Seite lädt sich selbst
  await s.evaluate(() => { const w = document.getElementById("wWind"); w.value = 17; w.dispatchEvent(new Event("input", { bubbles: true })); }); fassung = ["B"]; await frage(); await warte(700); ok(!(await zu()), "neue Fassung: Einblendung", await text()); await s.screenshot({ path: `${aus}/${touch ? "h" : "l"}-menue.png` });
  await s.waitForEvent("load", { timeout: 15000 }); await bereit(); ok(geladen === 2, "hat sich selbst neu geladen"); ok(await wert("wWind") === "17", "Einstellung erhalten", await wert("wWind")); await warte(1500); ok(await zu(), "danach Ruhe");
  // wer etwas einstellt, wird nicht unterbrochen
  fassung = ["C"]; await frage(); await warte(3000); await s.evaluate(() => document.getElementById("wThermik").dispatchEvent(new Event("input", { bubbles: true }))); await warte(7000); ok(geladen === 2 && !(await zu()), "Eingabe schiebt auf", await text());
  await s.locator("#aktuell [data-spaeter]").click(); await warte(800); ok(await zu(), "Später blendet aus");
  // kommt die neue Fassung mitten im Flug: nur Hinweis
  await s.reload(); await bereit(); await warte(700); ok(await zu() && geladen === 3, "von Hand neu geladen: Ruhe");
  await s.locator("#losfliegen").click(); await s.waitForFunction(() => window.__sim.flug, null, { timeout: 60000 }); await s.evaluate(() => window.__sim.setzeAuto(true)); await warte(9000); fassung = ["D"]; await frage(); await warte(900); ok(await zu(), "im Flug keine Einblendung"); ok((await s.evaluate(() => document.getElementById("notiz").textContent)).includes("Neue Fassung"), "Hinweis im Flug");
  await s.screenshot({ path: `${aus}/${touch ? "h" : "l"}-flug.png` }); const t0 = Date.now(); await s.waitForFunction(() => window.__sim.flug.schrieb.n > 65, null, { timeout: 180000 }); ok(geladen === 3 && await zu(), "nach einer Minute Flug nicht geladen", Math.round((Date.now() - t0) / 1000) + " s");
  const vor = await s.evaluate(async () => (await window.__sim.speicher.liste()).length); await s.evaluate(() => { window.__sim.pause(true); document.getElementById("pMenue").click(); }); await warte(800); ok(!(await zu()), "im Hauptmenü wieder da", await text());
  await s.waitForEvent("load", { timeout: 30000 }); await bereit(); ok(geladen === 4, "nach dem Flug neu geladen"); const nach = await s.evaluate(async () => (await window.__sim.speicher.liste()).length); ok(nach === vor + 1 || nach === vor && vor > 0, "Flug liegt im Flugbuch", `${vor} → ${nach}`);
  // 3D-Karte offen: zeigen, aber nicht von selbst; schlechtes Netz: Seite kommt alt, dann neu → kein Kreis
  await s.evaluate(() => sessionStorage.setItem("gleitschirm.geladenFuer", "E")); fassung = ["E"]; await frage(); await warte(9000); ok(geladen === 4 && !(await zu()), "schon einmal dafür geladen: nur noch auf Knopfdruck", await text());
  await s.locator("#karteAuf").click(); await s.waitForFunction(() => document.getElementById("karteLaden").hidden && !document.getElementById("karte").hidden, null, { timeout: 40000 }); await warte(2500); ok(!(await zu()), "auch über der 3D-Karte zu sehen"); await s.screenshot({ path: `${aus}/${touch ? "h" : "l"}-karte.png` });
  await s.locator("#aktuell [data-jetzt]").click(); await s.waitForEvent("load", { timeout: 15000 }); await bereit(); ok(geladen === 5, "Jetzt laden"); ok(!m.length, "keine Meldungen", m.join(" | ")); await k.close();
}
// ohne fassung.json (eigener Rechner, fremder Webserver, Fassung von GitHub): einmal gefragt, dann Ruhe, das Spiel läuft
for (const art of [404, 204]) {
  console.log("ohne fassung.json", art); const k = await b.newContext({ viewport: { width: 1280, height: 720 } }), s = await k.newPage(), m = []; let n = 0; await k.route("**/fassung.json", (r) => { n++; return r.fulfill({ status: art, body: "" }); }); s.on("pageerror", (e) => m.push(e.message));
  await s.goto("http://127.0.0.1:8765/?test&gebiet=koessen"); await s.waitForFunction(() => window.__sim && !document.getElementById("losfliegen").disabled, null, { timeout: 120000 }); for (let i = 0; i < 3; i++) await s.evaluate(() => window.__sim.aktuell.frage());
  ok(n === 1, "nur einmal gefragt", n); ok(await s.evaluate(() => document.getElementById("aktuell").hidden), "keine Einblendung"); ok(!m.length, "keine Fehler", m.join(" | ")); await k.close();
}
console.log(falsch ? `${falsch} FALSCH` : "alles ok"); await b.close(); process.exit(falsch ? 1 : 0);
