// figuren.mjs – Mitflieger im Flug und nach der Landung aus der Nähe. Aufruf: node test/figuren.mjs <Bildordner> [Adresse]
import { chromium } from "playwright"; import fs from "node:fs";
const [aus = "bilder-test", adresse = "http://127.0.0.1:8765/?gebiet=koessen&test&fps"] = process.argv.slice(2); fs.mkdirSync(aus, { recursive: true });
const browser = await chromium.launch({ args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] }), meld = new Set(), s = await browser.newPage({ viewport: { width: 1280, height: 720 } });
s.on("console", (m) => { if (["error", "warning"].includes(m.type())) meld.add(m.text().slice(0, 300)); }); s.on("pageerror", (e) => meld.add("FEHLER " + e.message));
await s.goto(adresse); await s.waitForFunction(() => !document.getElementById("zuschauen").disabled, null, { timeout: 120000 }); await s.click("#zuschauen"); await s.waitForFunction(() => window.__sim.flug && document.getElementById("laden").hidden, null, { timeout: 60000 }); await s.waitForTimeout(12000);
await s.evaluate(() => {
  const S = window.__sim, k = S.kamera, orig = k.aktualisiere.bind(k); S.nah = null;
  k.aktualisiere = function (...a) { orig(...a); const n = S.nah; if (!n) return; const m = S.flug.schwarm.alle.find((x) => x.nr === n.nr); if (!m) return; const V = this.kam.position.constructor, r = m.gelandet ? 0 : S.flug.schwarm.rest, p = new V(m.p.x + m.v.x * r, (m.gelandet ? m.boden ?? m.p.y : m.p.y + m.v.y * r) + n.hoch, m.p.z + m.v.z * r);
    const kurs = Math.atan2(m.v.x, -m.v.z) + n.dreh; this.kam.fov = 45; this.kam.up.set(0, 1, 0); this.kam.position.set(p.x + Math.sin(kurs) * n.weit, p.y + n.auf, p.z - Math.cos(kurs) * n.weit); this.kam.lookAt(p); this.kam.updateProjectionMatrix(); };
});
const nah = async (name, o) => { await s.evaluate((o) => { const S = window.__sim, a = S.flug.schwarm.alle.find((x) => !!x.gelandet === !!o.gelandet); S.nah = { ...o, nr: a?.nr }; }, o); await s.waitForTimeout(500); await s.screenshot({ path: `${aus}/${name}.png` }); };
console.log("Mitflieger", await s.evaluate(() => window.__sim.flug.schwarm.alle.length));
await nah("m1", { hoch: 0, auf: 0.6, weit: 4, dreh: 2.6 }); await nah("m2", { hoch: 0, auf: 0.4, weit: 4, dreh: 0.6 }); await nah("m3", { hoch: 3, auf: 1, weit: 16, dreh: 2.2 });
await nah("vorn", { hoch: 0.1, auf: 0.2, weit: 2.4, dreh: 0 }); await nah("seite", { hoch: 0.1, auf: 0.1, weit: 2.4, dreh: 1.57 }); await nah("hinten", { hoch: 0.1, auf: 0.4, weit: 2.4, dreh: 3.14 });
// einen neben uns absetzen
await s.evaluate(() => { const S = window.__sim, f = S.flug, a = f.schwarm.alle[0], l = f.landeplaetze[0]; a.p.x = l.x + 12; a.p.z = l.z + 9; a.boden = S.H.hoehe(a.p.x, a.p.z); a.p.y = a.boden + 1; a.gelandet = 8; f.schwarm.aktualisiere = f.schwarm.aktualisiere; f.z.p.x = l.x + 60; f.z.p.z = l.z; f.z.p.y = a.boden + 250; });
await s.waitForTimeout(6000); await nah("m4", { gelandet: true, hoch: 1, auf: 0.4, weit: 3.4, dreh: 0.5 }); await nah("m5", { gelandet: true, hoch: 1, auf: 0.5, weit: 3.4, dreh: 2.7 }); await nah("m6", { gelandet: true, hoch: 1, auf: 1.5, weit: 9, dreh: 2.0 });
await nah("steht-hinten", { gelandet: true, hoch: 1, auf: 0.3, weit: 1.8, dreh: 3.14 }); await nah("steht-seite", { gelandet: true, hoch: 1.05, auf: 0.1, weit: 1.6, dreh: 1.4 }); await nah("steht-vorn", { gelandet: true, hoch: 1.05, auf: 0.1, weit: 1.6, dreh: 0.4 });
console.log("Meldungen:", meld.size ? [...meld].join("\n") : "keine"); await browser.close();
