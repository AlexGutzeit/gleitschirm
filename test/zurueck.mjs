// zurueck.mjs – Zurück-Taste am Handy: im Flug Flugmenü auf und zu, im Hauptmenü die Rückfrage, nie ungefragt von der Seite weg. Dazu Beenden, Karte, Flugbuch, Rundentafel.
// Aufruf: node test/zurueck.mjs <Bildordner> [Adresse]
import { chromium } from "playwright"; import fs from "node:fs";
const [aus = "bilder-test", adresse = "http://127.0.0.1:8765/?gebiet=pustertal&test&grafik=niedrig"] = process.argv.slice(2); fs.mkdirSync(aus, { recursive: true });
const browser = await chromium.launch({ args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] }), meld = new Set(); let fehler = 0;
const pruefe = (name, ok, wert = "") => { console.log(`  ${ok ? "ok    " : "FEHLER"} ${name} ${wert}`); if (!ok) fehler++; };
const k = await browser.newContext({ viewport: { width: 384, height: 745 }, deviceScaleFactor: 1.5, hasTouch: true, isMobile: true }), s = await k.newPage(); s.on("pageerror", (e) => meld.add("FEHLER " + e.message)); s.on("console", (m) => { if (["error", "warning"].includes(m.type())) meld.add(m.text().slice(0, 240)); });
// davor liegt eine andere Seite, so wie die Übersicht der Apps
const vorher = "data:text/html,<title>Apps</title><p>Apps</p>"; await s.goto(vorher); await s.goto(adresse);
const bereit = () => s.waitForFunction(() => !document.getElementById("losfliegen").disabled, null, { timeout: 120000 }), warte = (ms) => s.waitForTimeout(ms), bild = (n) => s.screenshot({ path: `${aus}/zurueck-${n}.png` });
const lage = () => s.evaluate(() => { const o = (id) => !document.getElementById(id).hidden, S = window.__sim; return { menue: o("menue"), flug: !!S.flug, pause: o("pausemenue"), frage: o("beenden"), runde: o("rundentafel"), karte: S.karte.offen, buch: S.betrachter.offen, stufe: history.state?.gleitschirm ?? 0 }; });
const zurueck = async () => { await s.goBack({ timeout: 4000, waitUntil: "commit" }).catch(() => {}); await warte(700); return s.url().startsWith("data:") ? { weg: true } : lage(); };
await bereit(); console.log("Hauptmenü");
await s.locator("#wSchirm").tap(); await s.keyboard.press("Escape"); await warte(400);
let l = await zurueck(); pruefe("Zurück fragt, ob das Spiel beendet werden soll", l.frage && l.menue, JSON.stringify(l)); await bild("frage");
await s.tap("#bNein"); await warte(500); l = await lage(); pruefe("„Weiterspielen“ schließt die Frage", !l.frage && l.menue);
l = await zurueck(); pruefe("wieder Zurück: Frage", l.frage); l = await zurueck(); pruefe("Zurück bei offener Frage schließt sie nur", !l.frage && l.menue, JSON.stringify(l));
await s.tap("#karteAuf"); await s.waitForFunction(() => window.__sim.karte.bereit, null, { timeout: 60000 }); await warte(800); l = await zurueck(); pruefe("3D-Karte: Zurück schließt sie", !l.karte && l.menue && !l.frage, JSON.stringify(l));
await s.tap("#rundeAuf"); await warte(800); l = await zurueck(); pruefe("Rundentafel: Zurück schließt sie", !l.runde && l.menue && !l.frage, JSON.stringify(l));
await s.tap("#buchAuf"); await warte(1500); l = await lage(); const offen = l.buch; l = await zurueck(); pruefe("Flugbuch: Zurück schließt es", offen && !l.buch && l.menue && !l.frage, JSON.stringify(l));
console.log("Im Flug"); await s.tap("#losfliegen"); await s.waitForFunction(() => window.__sim.flug && document.getElementById("laden").hidden, null, { timeout: 90000 }); await warte(3000);
l = await zurueck(); pruefe("Zurück öffnet das Flugmenü", l.flug && l.pause, JSON.stringify(l)); await warte(4000); await bild("flugmenue");
l = await zurueck(); pruefe("noch einmal: Menü zu, Flug läuft", l.flug && !l.pause, JSON.stringify(l));
for (let i = 0; i < 3; i++) { await s.touchscreen.tap(90, 600); await warte(400); } let wegDabei = false; for (let i = 0; i < 6; i++) { l = await zurueck(); if (l.weg) { wegDabei = true; break; } await s.touchscreen.tap(190, 200); await warte(400); } pruefe("sechsmal abwechselnd Zurück und Tipp: bleibt im Spiel", !wegDabei && l.flug, JSON.stringify(l));
if (!(await lage()).pause) await zurueck(); await s.tap("#pMenue"); await warte(1200); l = await lage(); pruefe("„Flug beenden“: Hauptmenü, kein Flug mehr", l.menue && !l.flug, JSON.stringify(l)); await bild("menue");
const kam = () => s.evaluate(() => window.__sim.kamera.kam.position.toArray().map(Math.round).join()), k0 = await kam(); await warte(3000); pruefe("Bild im Hauptmenü steht", k0 === await kam(), k0);
l = await zurueck(); pruefe("Zurück im Hauptmenü nach dem Flug: Frage", l.frage && l.menue, JSON.stringify(l)); await s.tap("#bNein"); await warte(400);
console.log("Nach der Landung"); await s.tap("#losfliegen"); await s.waitForFunction(() => window.__sim.flug && document.getElementById("laden").hidden, null, { timeout: 90000 }); await warte(1500);
await s.evaluate(() => { const S = window.__sim, l = S.flug.landeplaetze[0], z = S.flug.z; z.p.x = l.x; z.p.z = l.z; z.p.y = S.H.hoehe(l.x, l.z) + 25; }); await s.waitForFunction(() => window.__sim.flug?.gelandet, null, { timeout: 90000 }); await warte(5000); await bild("gelandet"); await s.touchscreen.tap(190, 250); await warte(400);
l = await zurueck(); pruefe("Zurück nach der Landung: Hauptmenü", l.menue && !l.flug && !l.pause, JSON.stringify(l));
console.log("Gebietswechsel und Beenden"); await s.selectOption("#wGebiet", "koessen"); await s.waitForURL(/koessen/, { timeout: 30000 }).catch(() => {}); await warte(1500); await bereit(); await s.touchscreen.tap(190, 12); await warte(500); l = await zurueck(); pruefe("nach dem Wechsel des Gebiets: Frage", l.frage, JSON.stringify(l));
if (!l.frage) { await s.locator("#wSchirm").tap(); await s.keyboard.press("Escape"); await warte(400); await zurueck(); }
await s.tap("#bJa"); await warte(3000); pruefe("„Beenden“ führt dorthin, wo man herkam", s.url().startsWith("data:"), s.url().slice(0, 60));
console.log("Meldungen:", meld.size ? [...meld].join("\n") : "keine"); await browser.close(); process.exit(fehler ? 1 : 0);
