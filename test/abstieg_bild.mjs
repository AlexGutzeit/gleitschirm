// abstieg_bild.mjs – Ohren und B-Stall im Browser: Taste bzw. Knopf, Wirkung, Meldungen und Bilder von hinten, vorn und aus der Ego-Sicht.
// Aufruf wie browser.mjs (mit Speichergrenze): node test/abstieg_bild.mjs [ausgabeordner] [url]     SCHIRM=epsilon wählt einen anderen Schirm
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";   // npm install playwright (am Laptop: Verweis test/node_modules)
const aus = process.argv[2] || "/tmp/gs-abstieg", url = process.argv[3] || "http://127.0.0.1:8765/?fps&test&grafik=mittel", schirm = process.env.SCHIRM || "epsilon";
mkdirSync(aus, { recursive: true });
const b = await chromium.launch({ args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] }), s = await b.newPage({ viewport: { width: 1280, height: 720 } }), meldungen = [];
s.on("console", (m) => { if ((m.type() === "error" || m.type() === "warning") && !/404/.test(m.text())) meldungen.push(`${m.type()}: ${m.text().slice(0, 400)}`); }); s.on("pageerror", (e) => meldungen.push(`Seitenfehler: ${e.message}`));
await s.goto(url); await s.waitForFunction(() => !document.getElementById("losfliegen").disabled, null, { timeout: 120000 });
await s.evaluate((n) => { const d = document; d.getElementById("wPiloten").value = "0"; d.getElementById("wSicht").value = "hinten"; d.getElementById("wThermik").value = d.getElementById("wThermik").options[0].value; const w = d.getElementById("wSchirm"); w.value = n; w.dispatchEvent(new Event("change")); }, schirm);
await s.click("#losfliegen"); await s.waitForFunction(() => window.__sim.flug && document.getElementById("laden").hidden, null, { timeout: 90000 });
await s.evaluate(() => {
  const q = window.__sim, k = q.kamera, orig = k.aktualisiere.bind(k); q.flug.z.p.y += 900; k.nah = null;
  k.aktualisiere = function (dt, z, S, s3, blick, boden) { if (!this.nah) return orig(dt, z, S, s3, blick, boden); const V = this.kam.position.constructor, d = this.kam.quaternion.clone().set(z.qq.x, z.qq.y, z.qq.z, z.qq.w), p = new V(z.p.x, z.p.y, z.p.z), n = this.nah;
    this.kam.fov = n.fov || 45; this.kam.position.copy(new V(...n.off).add(s3.K0).applyQuaternion(d).add(p)); this.kam.up.set(0, 1, 0).applyQuaternion(d); this.kam.lookAt(new V(...n.ziel).add(s3.K0).applyQuaternion(d).add(p)); this.kam.updateProjectionMatrix(); };
});
const stand = () => s.evaluate(() => { const q = window.__sim, z = q.flug.z, sicht = (i) => !document.getElementById(i).hidden; return `Ohren ${z.ohren.toFixed(2)} (${(z.ohrFlaeche * 100).toFixed(0)} %) B ${z.bStall.toFixed(2)} geklappt ${(z.geklappt * 100).toFixed(0)} % Vario ${q.flug.vario.toFixed(1)} m/s Bremsen ${z.bL.toFixed(2)}/${z.bR.toFixed(2)} Gewicht ${z.ws.toFixed(2)} Meldung „${sicht("meldung") ? document.getElementById("meldung").textContent : ""}“ Knöpfe ${sicht("kOhren") ? "Ohren " : ""}${sicht("kBStall") ? "B-Stall" : ""}`; });
const bild = async (name, nah, modus = null) => { await s.evaluate(([n, m]) => { const k = window.__sim.kamera; k.nah = n; if (m) k.modus = m; }, [nah, modus]); await s.waitForTimeout(400); await s.screenshot({ path: `${aus}/${name}.png` }); };
const HINTEN = { off: [3, 2.5, 13], ziel: [0, 4.6, 0], fov: 52 }, VORN = { off: [-4, 3, -14], ziel: [0, 4.6, 0], fov: 52 }, HAND = { off: [1.1, 0.35, -1.5], ziel: [0, 0.45, 0.1], fov: 50 }, HOCH = { off: [0, 0.5, 0.35], ziel: [0, 8, 0.4], fov: 95 };
await s.waitForTimeout(3000); console.log("Trimm     ", await stand()); await bild("0-trimm-hinten", HINTEN);
await s.keyboard.press("KeyO"); await s.waitForTimeout(6000); console.log("Ohren (O) ", await stand());
await bild("1-ohren-hinten", HINTEN); await bild("1-ohren-vorn", VORN); await bild("1-ohren-haende", HAND); await bild("1-ohren-hoch", HOCH); await bild("1-ohren-ego", null, "ego");
await s.keyboard.down("KeyD"); await s.waitForTimeout(1500); console.log("  + Gewicht", await stand()); await s.keyboard.up("KeyD");
await s.keyboard.press("KeyO"); await s.waitForTimeout(500); await bild("2-ohren-auf", HINTEN, "hinten"); console.log("auf (0,9 s)", await stand()); await s.waitForTimeout(3000); console.log("offen     ", await stand());
await s.keyboard.press("KeyX"); await s.waitForTimeout(5000); console.log("B-Stall (X)", await stand()); await bild("3-bstall-hinten", HINTEN); await bild("3-bstall-vorn", VORN); await bild("3-bstall-haende", HAND);
await s.keyboard.press("KeyX"); for (let i = 0; i < 6; i++) { await s.waitForTimeout(700); console.log(`  los ${(0.7 * (i + 1)).toFixed(1)} s`, await stand()); if (i === 1) await bild("4-bstall-los", null, "hinten"); }
await s.waitForTimeout(5000); console.log("danach    ", await stand()); console.log(meldungen.length ? [...new Set(meldungen)].join("\n") : "keine Meldungen"); await b.close();
