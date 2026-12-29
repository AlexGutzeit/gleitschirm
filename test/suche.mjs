// suche.mjs [ordner] [adresse] – Suchfeld auf der 3D-Karte (kartensuche.js): tippen, Treffer, Kameraschwenk, Nadel, Karteikarte, Tasten; Laptop,
// Handy quer und hoch, dazu die Karte im Flug. Aufruf wie karte.mjs, Dienst auf 127.0.0.1:8765.
import { chromium } from "playwright"; import { mkdirSync } from "node:fs";
const aus = process.argv[2] || "/tmp/gs-suche", ADR = process.argv[3] || "http://127.0.0.1:8765/?test"; mkdirSync(aus, { recursive: true });
const b = await chromium.launch({ args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] }); let falsch = 0; const ok = (g, n, z = "") => { if (!g) falsch++; console.log(g ? "  ok    " : "  FALSCH", n, z); };
const NUR = process.env.MEHR?.split(",");
for (const [name, W, H, touch] of [["laptop", 1920, 1080, false], ["quer", 915, 412, true], ["hoch", 412, 915, true]]) {
  if (NUR && !NUR.includes(name)) continue;
  console.log(name); const k = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: touch ? 2 : 1, hasTouch: touch, isMobile: touch }), s = await k.newPage(), m = [];
  s.on("console", (e) => { if (["error", "warning"].includes(e.type()) && !e.text().includes("404")) m.push(e.text().slice(0, 300)); }); s.on("pageerror", (e) => m.push("Seitenfehler " + e.message));
  const bild = (n) => s.screenshot({ path: `${aus}/${name}-${n}.png` }), soll = () => s.evaluate(() => { const q = window.__sim.karte.soll; return { ...q }; }), treffer = () => s.$$eval("#kTreffer li b", (l) => l.map((q) => q.textContent));
  const tippe = async (t) => { await s.locator("#kSuche").click(); await s.fill("#kSuche", ""); await s.keyboard.type(t, { delay: 40 }); await s.waitForFunction(() => !/Lade/.test(document.getElementById("kTreffer").textContent), null, { timeout: 30000 }); await s.waitForTimeout(150); };
  const bei = (lat, lon) => s.evaluate(([a, o]) => { const K = window.__sim.karte, p = K.insel.geoZuOrt(a, o); return Math.hypot(K.soll.x - p.x, K.soll.z - p.z); }, [lat, lon]);
  await s.goto(ADR + (ADR.includes("?") ? "&" : "?") + "gebiet=koessen"); await s.waitForFunction(() => window.__sim && !document.getElementById("losfliegen").disabled, null, { timeout: 120000 });
  await s.locator("#karteAuf").click(); await s.waitForFunction(() => document.getElementById("karteLaden").hidden && !document.getElementById("karte").hidden, null, { timeout: 40000 }); await s.waitForTimeout(1500); await bild("1-leer");
  await tippe("innsb"); let t = await treffer(); ok(t[0] === "Innsbruck", "innsb", t.join(" | ")); await bild("2-treffer");
  await s.keyboard.press("Enter"); await s.waitForTimeout(3500); ok(await bei(47.2654, 11.3928) < 3000, "Enter schwenkt nach Innsbruck", JSON.stringify(await soll())); ok(await s.isVisible("#platzName") && (await s.textContent("#platzName")) === "Innsbruck", "Karteikarte"); await bild("3-innsbruck");
  await tippe("triglav"); t = await treffer(); ok(/^Triglav \(/.test(t[0]), "Triglav heißt Triglav", t[0]);
  await tippe("zugspize"); t = await treffer(); ok(t[0].startsWith("Zugspitze"), "Tippfehler", t[0]);
  if (touch) await s.locator("#kTreffer li").first().tap(); else await s.locator("#kTreffer li").first().click(); await s.waitForTimeout(3500); ok(await bei(47.4211, 10.9853) < 2000, "Antippen schwenkt zur Zugspitze"); await bild("4-zugspitze");
  await tippe("neunerk"); await s.keyboard.press("Enter"); await s.waitForTimeout(3500); ok((await s.textContent("#platzName")).startsWith("Neunerköpfle") && await s.isVisible("#kStarten"), "Startplatz: Karteikarte mit Hier starten"); await bild("5-startplatz");
  await tippe("xyzqq"); t = await treffer(); ok(t[0] === "Nichts gefunden", "nichts gefunden"); await s.keyboard.press("Escape"); ok(await s.inputValue("#kSuche") === "" && await s.isVisible("#karte"), "Esc leert nur das Feld"); await s.keyboard.press("Escape"); ok(await s.isVisible("#karte"), "zweites Esc verlässt nur das Feld");
  await tippe("sella"); await s.keyboard.press("ArrowDown"); ok(await s.$$eval("#kTreffer li", (l) => l.findIndex((q) => q.classList.contains("an"))) === 1, "Pfeil nach unten"); await s.keyboard.press("ArrowUp"); await s.keyboard.press("Enter"); await s.waitForTimeout(3500); await bild("6-sella");
  await tippe("drei zinnen"); await s.keyboard.press("Enter"); await s.waitForTimeout(3000); const knopf = s.locator("#karteKarte button:visible, #platzKarte button:visible"); console.log("        Knöpfe:", (await s.$$eval("#karte button", (l) => l.filter((q) => q.offsetParent).map((q) => q.textContent.trim()))).join(" | "));
  await s.locator("#kZu").click(); await s.locator("#losfliegen").click(); await s.waitForFunction(() => window.__sim.flug && document.getElementById("laden").hidden, null, { timeout: 90000 }); await s.waitForTimeout(1500);
  await s.evaluate(() => document.getElementById("pauseKarte")?.click()); await s.keyboard.press("k"); await s.waitForTimeout(500); if (await s.isHidden("#karte")) { await s.keyboard.press("Escape"); await s.waitForTimeout(500); await s.evaluate(() => [...document.querySelectorAll("button")].find((q) => q.offsetParent && /karte/i.test(q.textContent))?.click()); }
  await s.waitForTimeout(3000); ok(await s.isVisible("#karte"), "Karte im Flug offen"); await bild("7-flug");
  if (await s.isVisible("#kSuche")) { const vor = await s.evaluate(() => JSON.stringify([window.__sim.kamera?.art, window.__sim.pausiert])); await tippe("wilder kaiser"); await bild("8-flug-treffer"); await s.keyboard.press("Enter"); await s.waitForTimeout(3500); await bild("9-flug-kaiser"); ok(vor === await s.evaluate(() => JSON.stringify([window.__sim.kamera?.art, window.__sim.pausiert])), "Tippen schaltet im Spiel nichts um"); } else ok(false, "Suchfeld im Flug sichtbar");
  ok(!m.length, "keine Meldungen", [...new Set(m)].join(" | ")); await k.close();
}
console.log(falsch ? `${falsch} FALSCH` : "alles ok"); await b.close(); process.exit(falsch ? 1 : 0);
