// echteswetter.mjs – „echtes Wetter eines Tages“ im Browser: Tag wählen, Bericht lesen, losfliegen, Bilder. Aufruf: node test/echteswetter.mjs <ordner> <adresse> "2026-07-18 14 0 | 2024-09-14 12 0" [Stufe]
// Einträge: Datum (oder heute/morgen), Uhrzeit, Nummer des Startplatzes (Listenplatz im Gebiet)
import { chromium } from "playwright"; import { mkdirSync } from "node:fs";
const [ordner, adresse, faelle, stufe = "hoch"] = process.argv.slice(2); mkdirSync(ordner, { recursive: true });
const b = await chromium.launch({ args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] }), k = await b.newContext({ viewport: { width: 1280, height: 720 }, locale: "de-DE", timezoneId: "Europe/Berlin" }), s = await k.newPage(); let fehler = 0, abrufe = 0, bytes = 0;
s.on("pageerror", (e) => { fehler++; console.log("FEHLER", e.message); }); s.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !/404|GL Driver|GPU stall|Mismatch between texture format/.test(m.text())) console.log(m.type(), m.text().slice(0, 300)); });
s.on("response", async (r) => { if (/geosphere|noaa|open-meteo/.test(r.url())) { abrufe++; bytes += (await r.body().catch(() => [])).length; if (!r.ok()) console.log(r.status(), r.url().slice(0, 160)); } });
await s.goto(adresse); await s.waitForFunction(() => window.__sim && !document.querySelector("#losfliegen").disabled, null, { timeout: 90000 });
await s.evaluate((q) => window.__sim.grafik.waehle?.(q), stufe).catch(() => {});
for (const f of faelle.split("|").map((x) => x.trim().split(/\s+/))) {
  const [tag, uhr, start = "0"] = f, t0 = Date.now();
  await s.evaluate(([t, u, n]) => { const w = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); }; w("wStart", n); if (t === "heute" || t === "morgen") w("wArt", t); else { w("wArt", "echt"); w("wTag", t); } w("wZeit", u); }, [tag, uhr, start]);
  await s.waitForFunction(() => /gemessen:|Vorhersage|keine Messwerte|Ohne Netz/.test(document.querySelector("#briefing").textContent) && !/wird gerechnet|werden geholt|wird geholt/.test(document.querySelector("#briefing").textContent), null, { timeout: 90000 }); console.log(`\n${tag} ${uhr} Uhr, ${((Date.now() - t0) / 1000).toFixed(1)} s, ${abrufe} Abrufe, ${(bytes / 1e6).toFixed(1)} MB\n  ${await s.evaluate(() => document.querySelector("#briefing").textContent)}`);
  await s.screenshot({ path: `${ordner}/${tag}-menue.png` }); const t1 = Date.now(); await s.click("#losfliegen"); await s.waitForFunction(() => window.__sim.flug && document.querySelector("#laden").hidden, null, { timeout: 90000 }); console.log(`  Klick bis Abflug ${((Date.now() - t1) / 1000).toFixed(1)} s`);
  await s.waitForTimeout(9000); await s.screenshot({ path: `${ordner}/${tag}-flug.png` });
  console.log(" ", await s.evaluate(() => { const m = window.__sim, f = m.flug, w = m.wetterbild, st = f.atmo.stand, t = f.atmo.teile(f.z.p, f.z.t); return JSON.stringify({ licht: +w.licht.toFixed(2), regen: +w.regen.toFixed(2), schnee: +w.schnee.toFixed(2), basis: Math.round(st.lcl), zi: Math.round(st.zi), wind: +(Math.hypot(t.wind.x, t.wind.z) * 3.6).toFixed(1), baerte: f.atmo.baerte.length, schauer: f.atmo.schauer?.alle.length, grenze: m.himmel.licht.schneeGrenze.value.toArray().map(Math.round), fps: Math.round(m.fps) }); }));
  await s.evaluate(() => { window.__sim.pause(true); document.querySelector("#pMenue").click(); }); await s.waitForTimeout(1500);
}
console.log(fehler ? `${fehler} Fehler` : "keine Fehler"); await b.close(); process.exit(fehler ? 1 : 0);
