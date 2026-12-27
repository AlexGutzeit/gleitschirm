// orte.mjs – Häuser, Latschen und Fels aus der Nähe: Kössen (Kirche, Dorf), Unterberghorn (Fels, Latschen); Bildrate, Zähler.
// Aufruf wie browser.mjs (mit Speichergrenze): node test/orte.mjs [ausgabeordner] [url]
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";   // npm install playwright (am Laptop: Verweis test/node_modules)

const aus = process.argv[2] || "/tmp/gs-orte";
const url = process.argv[3] || "http://127.0.0.1:8765/?fps&test";
mkdirSync(aus, { recursive: true });
const browser = await chromium.launch({ args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] });
const seite = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: Number(process.env.DSF || 1) });
const meldungen = [];
seite.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") meldungen.push(`${m.type()}: ${m.text()}`); });
seite.on("pageerror", (e) => meldungen.push(`Seitenfehler: ${e.message}`));
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)} s]`, ...a);
await seite.goto(url);
await seite.waitForFunction(() => !document.getElementById("losfliegen").disabled, null, { timeout: 120000 });
await seite.evaluate(() => { document.getElementById("wSicht").value = "hinten"; });
await seite.click("#losfliegen");
await seite.waitForFunction(() => window.__sim.flug && document.getElementById("laden").hidden, null, { timeout: 60000 });
await seite.evaluate(() => { const s = window.__sim; s.steuerung.lies = function () { return this.ein; }; document.getElementById("pausemenue").hidden = true; });
const stand = () => seite.evaluate(() => { const s = window.__sim, z = s.flug.z, hb = s.H.hoehe(z.p.x, z.p.z);
  return `fps ${s.fps.toFixed(0)} · über Grund ${(z.p.y - hb).toFixed(0)} m · Bäume ${s.wald.zaehler.baeume} · △ Wald ${(s.wald.zaehler.dreiecke / 1000).toFixed(0)}k, Gelände ${(s.gelaende.zaehler.dreiecke / 1000).toFixed(0)}k · Häuser ${s.haeuser.zaehler.haeuser} (△ ${(s.haeuser.zaehler.dreiecke / 1000).toFixed(0)}k)`; });
const bild = async (name, warte = 1200) => { await seite.waitForTimeout(warte); await seite.screenshot({ path: `${aus}/${name}.png` }); log(name, await stand()); };
const sicht = (modus, nick = 0, gier = 0) => seite.evaluate(([m, n, g]) => { const k = window.__sim.kamera; if (k.modus !== m) k.wechsle(); Object.assign(window.__sim.steuerung.blick, { nick: n, gier: g }); }, [modus, nick, gier]);
// Pilot an einen Ort setzen (lat/lon, Höhe über Grund, Kurs), Geschwindigkeit bleibt
const setze = (lat, lon, agl, kurs) => seite.evaluate(async ([lat, lon, agl, kurs]) => {
  const s = window.__sim, w = s.H.geoZuWelt(lat, lon), z = s.flug.z;
  await s.H.ladeUm(w.x, w.z, 300, s.H.zMax);
  const hb = s.H.hoehe(w.x, w.z);
  z.p.x = w.x; z.p.z = w.z; z.p.y = hb + agl;
  const a = -kurs * Math.PI / 360;                  // halber Drehwinkel um die Hochachse: Kurs 0 = Nord (−z), wie startZustand
  z.qq.x = 0; z.qq.y = Math.sin(a); z.qq.z = 0; z.qq.w = Math.cos(a);
  z.om.x = z.om.y = z.om.z = 0;
}, [lat, lon, agl, kurs]);

await bild("1-start-hinten", 5000);
// Kössen: Kirche St. Peter und Paul (47.66959, 12.40509) von Süden
await setze(47.6662, 12.4050, 70, 0); await bild("2-koessen-hinten", 7000);
await sicht("ego", -0.3); await bild("3-koessen-ego");
await sicht("hinten");
await setze(47.6684, 12.4022, 28, 60); await bild("4-dorf-tief-hinten", 6000);
await sicht("ego", -0.15, 0.5); await bild("5-dorf-tief-ego");
// Kosten der Häuser: Bildrate mit und ohne (je 4 s)
await sicht("hinten");
for (const an of [false, true]) {
  await seite.evaluate((an) => { window.__sim.haeuser.gruppe.visible = an; }, an);
  await seite.waitForTimeout(4000);
  log(`Häuser ${an ? "an " : "aus"}: fps`, await seite.evaluate(() => window.__sim.fps.toFixed(1)));
}
await seite.evaluate(() => { window.__sim.flug.z.p.y += 380; }); await bild("6-dorf-hoch", 5000);
// Nahaufnahme: nächster großer Baum einer Art, Kamera 30 m südlich davon auf halber Baumhöhe, Blick nach Norden
const vorBaum = (art) => seite.evaluate((art) => {
  const s = window.__sim, z = s.flug.z; let best = null;
  for (const k of s.wald.kacheln.values()) for (const b of k.bloecke || []) for (const m of b.meshes) {
    if (m.userData.art !== art) continue;
    const a = m.geometry.attributes.aPos;
    for (let i = 0; i < a.count; i++) {
      if (a.getW(i) < (art === "latsche" ? 1.5 : 14)) continue;
      const X = a.getX(i) + m.position.x, Z = a.getZ(i) + m.position.z, d = Math.hypot(X - z.p.x, Z - z.p.z);
      if (!best || d < best.d) best = { d, X, Y: a.getY(i), Z, h: a.getW(i) };
    }
  }
  if (!best) return "keiner";
  z.p.x = best.X; z.p.z = best.Z + 30; z.p.y = best.Y + Math.max(best.h * 0.6, 3);
  z.qq.x = 0; z.qq.y = 0; z.qq.z = 0; z.qq.w = 1; z.om.x = z.om.y = z.om.z = 0;
  return `Baum ${best.h.toFixed(1)} m hoch, ${best.d.toFixed(0)} m entfernt gesucht`;
}, art);
await sicht("ego", 0);
log("Laub:", await vorBaum("laub")); await bild("7a-laub-nah", 500);
log("Nadel:", await vorBaum("nadel")); await bild("7b-nadel-nah", 500);
await sicht("hinten");
// Unterberghorn: Fels und Latschen am Gipfel (47.62059, 12.43646): von Südwesten zum Gipfelhang, dann senkrecht über dem Gipfel
await setze(47.6206, 12.4365, 110, 60); await bild("9-gipfel-oben-hinten", 6000);
await sicht("ego", -1.0); await bild("10-gipfel-oben-ego");
await sicht("hinten");
await setze(47.6204, 12.4364, 30, 175); await bild("11-grat-tief-hinten", 4000);
await sicht("ego", -0.25); await bild("12-grat-tief-ego");
await sicht("ego", 0);
log("Latsche:", await vorBaum("latsche")); await seite.evaluate(() => { const z = window.__sim.flug.z; z.p.z -= 18; z.p.y += 2; }); await bild("13-latsche-nah", 500);
log("Arten im Umkreis:", await seite.evaluate(() => { const z = {}; for (const k of window.__sim.wald.kacheln.values()) for (const b of k.bloecke || []) for (const m of b.meshes) z[m.userData.art] = (z[m.userData.art] || 0) + m.userData.anz; return JSON.stringify(z); }));
// Büscheltextur selbst (links Blätter, rechts Fichtenzweig) auf grauem Grund, zum Ansehen
{ const png = await seite.evaluate(() => { const im = window.__sim.wald.gemeinsam.blatt.value.image, c = document.createElement("canvas");
    c.width = im.width; c.height = im.height; const g = c.getContext("2d"), d = g.createImageData(im.width, im.height);
    for (let i = 0; i < im.data.length; i += 4) { const a = im.data[i + 3] / 255; for (let k = 0; k < 3; k++) d.data[i + k] = im.data[i + k] * a + 200 * (1 - a); d.data[i + 3] = 255; }
    g.putImageData(d, 0, 0); return c.toDataURL("image/png").split(",")[1]; });
  (await import("node:fs")).writeFileSync(`${aus}/textur.png`, Buffer.from(png, "base64")); }
log("Meldungen:", meldungen.length ? "\n  " + [...new Set(meldungen)].slice(0, 30).join("\n  ") : "keine");
await browser.close();
