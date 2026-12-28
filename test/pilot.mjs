// pilot.mjs – Nahaufnahmen von Pilot, Tragegurten und Leinen (und Ego-Sicht) zum Prüfen des 3D-Modells.
// Aufruf wie browser.mjs (mit Speichergrenze): node test/pilot.mjs [ausgabeordner] [url]
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";   // npm install playwright (am Laptop: Verweis test/node_modules)

const aus = process.argv[2] || "/tmp/gs-pilot";
const url = process.argv[3] || "http://127.0.0.1:8765/?fps&test";
mkdirSync(aus, { recursive: true });
const browser = await chromium.launch({ args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] });
const seite = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: Number(process.env.DSF || 1) });
const meldungen = [];
seite.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") meldungen.push(`${m.type()}: ${m.text()}`); });
seite.on("pageerror", (e) => meldungen.push(`Seitenfehler: ${e.message}`));
await seite.goto(url);
await seite.waitForFunction(() => !document.getElementById("losfliegen").disabled, null, { timeout: 120000 });
await seite.evaluate((s) => { document.getElementById("wSicht").value = "hinten"; if (s) { const w = document.getElementById("wSchirm"); w.value = s; w.dispatchEvent(new Event("change")); } }, process.env.SCHIRM || "");      // SCHIRM=buzz7: anderer Schirm
await seite.click("#losfliegen");
await seite.waitForFunction(() => window.__sim.flug && document.getElementById("laden").hidden, null, { timeout: 60000 });
await seite.evaluate(() => {
  const s = window.__sim;
  s.steuerung.lies = function () { return this.ein; };
  document.getElementById("pausemenue").hidden = true;
  s.flug.z.p.y += 300;   // nur Test: genug Luft unter den Füßen für alle Aufnahmen
  // Kamera wahlweise fest in Körperachsen (relativ zur Karabinermitte)
  const k = s.kamera, orig = k.aktualisiere.bind(k);
  k.nah = null;
  k.aktualisiere = function (dt, z, S, s3, blick, boden) {
    window.__s3 = s3;
    if (!this.nah) return orig(dt, z, S, s3, blick, boden);
    const V = this.kam.position.constructor, q = this.kam.quaternion.clone().set(z.qq.x, z.qq.y, z.qq.z, z.qq.w);
    const p = new V(z.p.x, z.p.y, z.p.z);
    this.kam.fov = this.nah.fov || 45;
    this.kam.position.copy(new V(...this.nah.off).add(s3.K0).applyQuaternion(q).add(p));
    this.kam.up.set(0, 1, 0).applyQuaternion(q);
    this.kam.lookAt(new V(...this.nah.ziel).add(s3.K0).applyQuaternion(q).add(p));
    this.kam.updateProjectionMatrix();
  };
});
const setze = (o) => seite.evaluate((o) => {
  const s = window.__sim;
  if ("nah" in o) s.kamera.nah = o.nah;
  if (o.ein) Object.assign(s.steuerung.ein, o.ein);
  if (o.blick) Object.assign(s.steuerung.blick, o.blick);
  if (o.wechsle) s.kamera.wechsle();
}, o);
const bild = async (name, warte = 900) => { await seite.waitForTimeout(warte); await seite.screenshot({ path: `${aus}/${name}.png` }); };

await bild("a-hinten", 3000);
await setze({ nah: { off: [0.3, 0.6, 3.2], ziel: [0, -0.05, -0.2] } }); await bild("b-nah-hinten");
await setze({ nah: { off: [3.0, 0.3, 0.2], ziel: [0, -0.05, -0.25] } }); await bild("c-nah-seite");
await setze({ nah: { off: [-0.6, 0.4, -3.2], ziel: [0, 0, 0] } }); await bild("d-nah-vorn");
await setze({ nah: { off: [1.8, 2.0, 2.4], ziel: [0, -0.1, -0.2] } }); await bild("e-schraeg-oben");
await setze({ nah: { off: [0.3, 0.6, 3.2], ziel: [0, -0.05, -0.2] }, ein: { bremseL: 0.5, gewicht: -1 } }); await bild("f-bremse-gewicht", 1200);
await setze({ nah: { off: [0, 3.5, 6], ziel: [0, 3.5, -2], fov: 62 }, ein: { bremseL: 0, gewicht: 0 } }); await bild("g-leinen-hinten", 1500);
await setze({ nah: null, wechsle: true }); await bild("h-ego", 1500);
await setze({ blick: { nick: -0.9 } }); await bild("i-ego-unten");
await setze({ blick: { nick: 0.35, gier: 1.0 } }); await bild("j-ego-links");
await setze({ blick: { nick: 1.25, gier: 0 } }); await bild("k-ego-kappe");
await setze({ blick: { nick: 0, gier: 0 }, ein: { bremseL: 0.6, bremseR: 0.6 } }); await bild("l-ego-bremse", 1200);
// Hände in den Griffschlaufen: oben, halb gebremst, tief
for (const [n, b] of [["oben", 0], ["halb", 0.4], ["tief", 0.95]]) for (const [w, off] of [["vorn", [0.15, 0.1, -0.85]], ["hinten", [0.25, 0.15, 0.85]], ["aussen", [0.85, 0.1, 0.05]]]) {
  await setze({ ein: { bremseL: b, bremseR: b } }); await seite.waitForTimeout(w === "vorn" ? 1500 : 100);
  const h = await seite.evaluate(() => { const s = window.__s3, p = s.griffe[1], k = s.K0; return [p.x - k.x, p.y - k.y - 0.06, p.z - k.z]; });
  await setze({ nah: { off: h.map((x, i) => x + off[i]), ziel: h, fov: 32 } }); await bild(`hand-${n}-${w}`, 250);
}
const fps = await seite.evaluate(() => window.__sim.fps.toFixed(0));
console.log("fps", fps, "· Meldungen:", meldungen.length ? "\n  " + [...new Set(meldungen)].slice(0, 30).join("\n  ") : "keine");
await browser.close();
