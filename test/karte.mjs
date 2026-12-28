// karte.mjs [ordner] – 3D-Karte im Menü: drehen, neigen (Grenzen), schieben, zoomen, Fähnchen antippen, Startplatz übernehmen (gleiches und anderes
// Gebiet), mit Maus und Fingern. Aufruf wie browser.mjs, Dienst auf 127.0.0.1:8765.
import { chromium } from "playwright"; import { mkdirSync } from "node:fs";
const aus = process.argv[2] || "/tmp/gs-karte"; mkdirSync(aus, { recursive: true });
const b = await chromium.launch({ args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] }); let falsch = 0; const ok = (g, n, z = "") => { if (!g) falsch++; console.log(g ? "  ok    " : "  FALSCH", n, z); };
for (const touch of [false, true]) {
  console.log(touch ? "Handy" : "Maus"); const k = await b.newContext({ viewport: touch ? { width: 915, height: 412 } : { width: 1280, height: 720 }, deviceScaleFactor: touch ? 2 : 1, hasTouch: touch, isMobile: touch }), s = await k.newPage(), m = [];
  s.on("console", (e) => { if (["error", "warning"].includes(e.type()) && !e.text().includes("404")) m.push(e.text().slice(0, 300)); }); s.on("pageerror", (e) => m.push("Seitenfehler " + e.message));
  const bereit = () => s.waitForFunction(() => window.__sim && !document.getElementById("losfliegen").disabled, null, { timeout: 120000 });
  const auf = async () => { await s.locator("#karteAuf").click(); await s.waitForFunction(() => document.getElementById("karteLaden").hidden && !document.getElementById("karte").hidden, null, { timeout: 40000 }); await s.waitForTimeout(1500); };
  const soll = () => s.evaluate(() => ({ ...window.__sim.karte.soll })), W = touch ? 915 : 1280, H = touch ? 412 : 720;
  await s.goto("http://127.0.0.1:8765/?test&gebiet=koessen"); await bereit(); await auf(); await s.screenshot({ path: `${aus}/${touch ? "h" : "m"}-1.png` });
  const c = touch ? await k.newCDPSession(s) : null, tast = (type, p) => c.send("Input.dispatchTouchEvent", { type, touchPoints: p.map(([x, y], id) => ({ x, y, id })) });
  const zieh = async (a, z, taste = "left") => { if (touch) { await tast("touchStart", [a]); for (let i = 1; i <= 10; i++) await tast("touchMove", [[a[0] + (z[0] - a[0]) * i / 10, a[1] + (z[1] - a[1]) * i / 10]]); await tast("touchEnd", []); } else { await s.mouse.move(...a); await s.mouse.down({ button: taste }); await s.mouse.move(...z, { steps: 10 }); await s.mouse.up({ button: taste }); } };
  let v = await soll(); await zieh([W * 0.7, H * 0.6], [W * 0.4, H * 0.6]); let n = await soll(); ok(n.g - v.g > 0.5, "ziehen dreht", (n.g - v.g).toFixed(2)); ok(Math.abs(n.a - v.a) < 1 && Math.abs(n.x - v.x) < 1, "ohne zu schieben");
  for (let i = 0; i < 4; i++) await zieh([W * 0.5, H * 0.15], [W * 0.5, H * 0.95]); await s.waitForTimeout(500); n = await soll(); ok(n.n > 1.5 && n.n <= 1.5708, "neigen bis senkrecht, nicht weiter", n.n.toFixed(3));
  for (let i = 0; i < 6; i++) await zieh([W * 0.5, H * 0.95], [W * 0.5, H * 0.15]); await s.waitForTimeout(500); n = await soll(); ok(n.n > -0.3 && n.n < 0.1, "flach bis leicht von unten, nicht weiter", n.n.toFixed(3)); await s.waitForTimeout(700); await s.screenshot({ path: `${aus}/${touch ? "h" : "m"}-2-flach.png` });
  await s.click("#kAlles"); await s.waitForTimeout(1200); v = await soll();
  if (touch) { await tast("touchStart", [[400, 200], [500, 200]]); for (let i = 1; i <= 10; i++) await tast("touchMove", [[400 - i * 12, 200 + i * 3], [500 + i * 12, 200 + i * 3]]); await tast("touchEnd", []); }
  else { await zieh([700, 400], [500, 300], "right"); n = await soll(); ok(Math.hypot(n.x - v.x, n.z - v.z) > 20000 && n.g === v.g, "rechte Taste schiebt", Math.round(Math.hypot(n.x - v.x, n.z - v.z) / 1000) + " km"); v = n; await s.mouse.move(640, 360); for (let i = 0; i < 5; i++) await s.mouse.wheel(0, -200); }
  n = await soll(); ok(n.a < v.a * 0.6, touch ? "zwei Finger spreizen zoomt" : "Mausrad zoomt", `${Math.round(v.a / 1000)} → ${Math.round(n.a / 1000)} km`);
  if (touch) { v = n; await tast("touchStart", [[400, 200], [500, 200]]); for (let i = 1; i <= 10; i++) await tast("touchMove", [[400 + i * 8, 200], [500 + i * 8, 200]]); await tast("touchEnd", []); n = await soll(); ok(Math.hypot(n.x - v.x, n.z - v.z) > 3000 && Math.abs(n.g - v.g) < 0.01, "zwei Finger schieben", Math.round(Math.hypot(n.x - v.x, n.z - v.z) / 1000) + " km"); }
  // Fähnchen antippen: im eigenen Gebiet, dann in einem anderen
  const tippe = async (gebiet, nr) => { await s.click("#kAlles"); await s.waitForTimeout(300); await s.evaluate(([g, i]) => { const k = window.__sim.karte, p = k.insel.plaetze.find((q) => q.art === "start" && q.gebiet === g && q.nr === i); k.fliegeZu(p.x, p.z, 16000, 0.7); }, [gebiet, nr]); await s.waitForTimeout(2600);
    const o = await s.evaluate(([g, i]) => { const k = window.__sim.karte, f = k.schilder.find((q) => q.p && q.p.art === "start" && q.p.gebiet === g && q.p.nr === i); return [f.sx + k.gross * 0.3, f.sy - k.gross * 0.78, f.p.name]; }, [gebiet, nr]);
    if (touch) await s.touchscreen.tap(o[0], o[1]); else await s.mouse.click(o[0], o[1]); await s.waitForTimeout(1200); return o[2]; };
  let name = await tippe("koessen", 1); ok((await s.textContent("#platzName")) === name && await s.isVisible("#kStarten"), "Fähnchen antippen zeigt den Platz", name); await s.screenshot({ path: `${aus}/${touch ? "h" : "m"}-3-platz.png` });
  await s.click("#kStarten"); ok(await s.isHidden("#karte") && await s.inputValue("#wStart") === "1", "Hier starten: übernommen, zurück im Menü");
  await auf(); name = await tippe("grappa", 9); ok((await s.textContent("#platzName")) === name, "Platz in anderem Gebiet", name); await Promise.all([s.waitForNavigation({ timeout: 60000 }), s.click("#kStarten")]); await bereit();
  ok(await s.inputValue("#wGebiet") === "grappa" && await s.inputValue("#wStart") === "9", "Gebiet neu geladen, Startplatz sitzt", await s.evaluate(() => document.getElementById("wStart").selectedOptions[0].textContent));
  await auf(); await s.keyboard.press("Escape"); ok(await s.isHidden("#karte") && await s.isVisible("#menue"), "Esc schließt");
  await auf(); await s.click("#kZu"); await s.click("#losfliegen"); await s.waitForFunction(() => window.__sim.flug && document.getElementById("laden").hidden, null, { timeout: 90000 }); await s.waitForTimeout(1500); ok(await s.evaluate(() => !window.__sim.karte.insel), "Flug beginnt, Karte gibt Speicher frei");
  await s.screenshot({ path: `${aus}/${touch ? "h" : "m"}-4-flug.png` }); ok(!m.length, "keine Meldungen", [...new Set(m)].join(" | ")); await k.close();
}
console.log(falsch ? `${falsch} FALSCH` : "alles ok"); await b.close(); process.exit(falsch ? 1 : 0);
