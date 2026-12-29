// hindernis.mjs – fliegt im echten Spiel gegen einen Baum und auf ein Dach und hält das Bild kurz davor und danach fest. Prüft Tafeltext und Meldungen.
// Aufruf (Speichergrenze siehe browser.mjs): node test/hindernis.mjs [ordner] [adresse] [handy]
import { mkdirSync } from "node:fs"; import { chromium } from "playwright";
const aus = process.argv[2] || "/tmp/gs-hindernis", url = process.argv[3] || "http://127.0.0.1:8765/?gebiet=allgaeu&test&fps", handy = process.argv[4] === "handy"; mkdirSync(aus, { recursive: true });
const b = await chromium.launch({ args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] }), s = await b.newPage(handy ? { viewport: { width: 915, height: 412 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 720 } });
const meldungen = []; s.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") meldungen.push(`${m.type()}: ${m.text()}`); }); s.on("pageerror", (e) => meldungen.push(`Seitenfehler: ${e.message}`));
await s.goto(url); await s.waitForFunction(() => !document.getElementById("losfliegen").disabled, null, { timeout: 120000 }); let fehler = 0;
for (const art of ["baum", "haus"]) {
  await s.evaluate(() => { const e = document.getElementById("wStart"); document.getElementById("wSicht").value = "hinten"; document.getElementById("wWind").value = "0"; e.value = [...e.options].find((o) => /Neunerköpfle|Tegelberg|Unterberg/.test(o.text))?.value ?? e.value; });
  await s.click("#losfliegen"); await s.waitForFunction(() => window.__sim.flug && document.getElementById("laden").hidden, null, { timeout: 90000 });
  await s.evaluate(() => { window.__sim.steuerung.lies = function () { return this.ein; }; document.getElementById("pausemenue").hidden = true; });
  // Talboden vor dem Berg: dort stehen Bäume und Häuser frei. Dann einen passenden Gegner suchen
  await s.evaluate(() => { const q = window.__sim, z = q.flug.z, l = q.flug.landeplaetze.reduce((a, c) => (Math.hypot(a.x - z.p.x, a.z - z.p.z) < Math.hypot(c.x - z.p.x, c.z - z.p.z) ? a : c)); window.__halt = setInterval(() => { z.p.x = l.x; z.p.z = l.z; z.p.y = q.H.hoehe(l.x, l.z) + 60; Object.assign(z.vb, { x: 0, y: -1, z: -10 }); }, 30); });
  await s.waitForTimeout(9000);
  const ziel = await s.evaluate((art) => {
    const q = window.__sim, U = q.umfeld, H = q.H, z = q.flug.z; clearInterval(window.__halt); let best = null, bw = 1e9;
    const pruef = (x, zz, oben) => { const g = H.hoehe(x, zz), h = oben - g; if (h < (art === "baum" ? 14 : 6)) return; for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8, fx = Math.sin(a), fz = -Math.cos(a); let frei = true; for (let d = 18; d <= 90 && frei; d += 6) frei = U.obenBei(x - fx * d, zz - fz * d, 8) < H.hoehe(x - fx * d, zz - fz * d) + 1 && H.hoehe(x - fx * d, zz - fz * d) < g + 6; const w = Math.hypot(x - z.p.x, zz - z.p.z); if (frei && w < bw) { bw = w; best = { x, z: zz, g, h, a }; } } };
    if (art === "baum") U.jederBaum(z.p.x, z.p.z, 500, (d, i) => { pruef(d[i], d[i + 2], d[i + 1] + d[i + 3]); return false; }); else for (const o of new Set([...U.netz.values()].flat())) pruef(o.cx, o.cz, U.obenBei(o.cx, o.cz, 1));
    // in den Baum nah und tief genug, dass ein Lufthauch nicht darüber hebt
    if (!best) return null; const f = art === "baum" ? 30 : 45, y = best.g + (art === "baum" ? best.h * 0.6 + 1 : best.h + 2.2); z.p.x = best.x - Math.sin(best.a) * f; z.p.z = best.z + Math.cos(best.a) * f; z.p.y = y; Object.assign(z.qq, { w: Math.cos(-best.a / 2), x: 0, y: Math.sin(-best.a / 2), z: 0 }); Object.assign(z.om, { x: 0, y: 0, z: 0 }); Object.assign(z.vb, { x: 0, y: -1.1, z: -10.5 }); return best;
  }, art);
  console.log(art, "Ziel", JSON.stringify(ziel)); if (!ziel) { fehler++; break; }
  await s.waitForTimeout(art === "baum" ? 1200 : 2300); await s.screenshot({ path: `${aus}/${art}-davor.png` });
  try { await s.waitForFunction(() => window.__sim.flug?.gelandet || /Baum|Dach|Haus/.test(document.body.innerText), null, { timeout: 15000 }); } catch { fehler++; }
  await s.waitForTimeout(700); await s.screenshot({ path: `${aus}/${art}-danach.png` }); await s.waitForTimeout(3500); await s.screenshot({ path: `${aus}/${art}-spaeter.png` });
  const text = await s.evaluate(() => [...document.querySelectorAll("div,section,dialog")].filter((e) => e.offsetParent && /Baum|Dach|Haus/.test(e.innerText)).map((e) => e.innerText).sort((a, c) => a.length - c.length)[0] || ""); console.log(art, "Tafel:", text.replace(/\s+/g, " ").slice(0, 200)); if (!text) fehler++;
  await s.reload(); await s.waitForFunction(() => !document.getElementById("losfliegen").disabled, null, { timeout: 120000 });
}
console.log(meldungen.length ? "Meldungen:\n" + meldungen.join("\n") : "keine Meldungen"); await b.close(); process.exitCode = fehler || meldungen.length ? 1 : 0;
