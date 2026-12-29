// klapper_bild.mjs – Wie sieht der Schirm aus, wenn er klappt, abreißt oder sich verhängt? Rechnet die Lage im Browser vor, hält sie an und fotografiert sie.
// Aufruf wie browser.mjs (mit Speichergrenze): node test/klapper_bild.mjs [ausgabeordner] [url] [fall,…]     SCHIRM=codexL
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
const aus = process.argv[2] || "/tmp/gs-klapper", url = process.argv[3] || "http://127.0.0.1:8765/?fps&test&grafik=hoch", nur = process.argv[4]?.split(","); mkdirSync(aus, { recursive: true });
const b = await chromium.launch({ args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] }), s = await b.newPage({ viewport: { width: 1280, height: 720 } }), meldungen = [];
s.on("console", (m) => { if ((m.type() === "error" || m.type() === "warning") && !/404/.test(m.text())) meldungen.push(`${m.type()}: ${m.text().slice(0, 400)}`); }); s.on("pageerror", (e) => meldungen.push(`Seitenfehler: ${e.message} ${e.stack?.split("\n")[1] ?? ""}`));
await s.goto(url); await s.waitForFunction(() => !document.getElementById("losfliegen").disabled, null, { timeout: 120000 });
await s.evaluate((id) => { const d = document, w = d.getElementById("wPiloten"), c = d.getElementById("wSchirm"); w.value = "0"; d.getElementById("wSicht").value = "hinten"; if (id && c) c.value = id; for (const e of [w, d.getElementById("wSicht"), c]) e?.dispatchEvent(new Event("change", { bubbles: true })); }, process.env.SCHIRM || "");
await s.evaluate(() => document.getElementById("losfliegen").click()); await s.waitForFunction(() => window.__sim.flug && document.getElementById("laden").hidden, null, { timeout: 90000 });
await s.evaluate(async () => {
  const q = window.__sim, k = q.kamera, orig = k.aktualisiere.bind(k), M = await import(new URL("js/kern/flugmodell.js", location.href).href); q.flug.z.p.y += 500; k.nah = null; const f = q.flug, ruhig = () => ({ x: 0, y: 0, z: 0 });
  k.aktualisiere = function (dt, z, S, s3, blick, boden) { if (!this.nah) return orig(dt, z, S, s3, blick, boden); const n = this.nah, m = M.messwerte(S, z, ruhig), a = m.kurs * Math.PI / 180, r = n.off; this.kam.fov = n.fov || 45; this.kam.position.set(z.p.x + r[0] * Math.cos(a) - r[2] * Math.sin(a), z.p.y + r[1], z.p.z + r[0] * Math.sin(a) + r[2] * Math.cos(a)); this.kam.up.set(0, 1, 0); this.kam.lookAt(z.p.x, z.p.y + (n.hoch ?? 4), z.p.z); this.kam.updateProjectionMatrix(); };
  // Lage vorrechnen: ab dem ruhigen Flug, vor: Eingriff am Anfang, ein(t): Steuerung, t: Dauer; danach steht die Flugphysik still
  const R = structuredClone({ ...f.z, wuerfel: null }); window.__stelle = (fall) => { const z = f.z; Object.assign(z, structuredClone(R)); z.wuerfel = () => 1; for (let t = 0; t < 5; t += 0.01) M.schritt(q.S, z, {}, ruhig, 0.01); const F = window.__faelle[fall]; F.vor?.(z, q.S); for (let t = 0; t < F.t; t += 0.01) M.schritt(q.S, z, F.ein?.(t) ?? {}, ruhig, 0.01); f.akku = -1e9; const m = M.messwerte(q.S, z, ruhig); return `geklappt ${(100 * z.geklappt).toFixed(0)} % Abriss ${(100 * z.abrissAnteil).toFixed(0)} % Drehung ${m.drehrate.toFixed(0)}°/s Vario ${m.vario.toFixed(1)} ${(z.kraftG || 0).toFixed(1)} g`; };
  const klapp = (z, S, von, bis) => { for (let i = 0; i < S.N; i++) if (S.stuecke[i].u >= von && S.stuecke[i].u <= bis) z.f[i] = 0.03; };
  window.__faelle = {
    offen: { t: 0.1 }, klapper30: { vor: (z, S) => klapp(z, S, -1, -0.62), t: 0.25 }, klapper50: { vor: (z, S) => klapp(z, S, -1, 0), t: 0.35 }, klapper75: { vor: (z, S) => klapp(z, S, -1, 0.5), t: 0.5 }, front: { vor: (z, S) => klapp(z, S, -1, 1), t: 0.3 },
    krawatte20: { vor: (z) => { z.krawatte = { seite: -1, breite: 0.2, fest: 1, zeit: 2 }; }, t: 4 }, krawatte45: { vor: (z) => { z.krawatte = { seite: -1, breite: 0.45, fest: 1, zeit: 2 }; }, t: 5 },
    fullstall: { ein: () => ({ bremseL: 1, bremseR: 1 }), t: 4 }, trudeln: { ein: () => ({ bremseL: 1, bremseR: 0.1, gewicht: -0.5 }), t: 3 }, ohren: { ein: () => ({ ohren: 1 }), t: 3 },
  };
});
const ANSICHT = { vorn: { off: [4, 1, -15], hoch: 4.5, fov: 50 }, hinten: { off: [-3, 3, 16], hoch: 4.5, fov: 50 }, unten: { off: [2, -3, 5], hoch: 6.5, fov: 75 } };
for (const fall of nur || await s.evaluate(() => Object.keys(window.__faelle))) {
  console.log(fall.padEnd(11), await s.evaluate((x) => window.__stelle(x), fall));
  for (const [name, n] of Object.entries(ANSICHT)) { await s.evaluate((v) => { window.__sim.kamera.nah = v; window.__sim.kamera.erst = true; }, n); await s.waitForTimeout(260); await s.screenshot({ path: `${aus}/${fall}-${name}.jpg`, quality: 88, type: "jpeg", clip: { x: 240, y: 0, width: 800, height: 600 } }); }
}
console.log(meldungen.length ? [...new Set(meldungen)].join("\n") : "keine Meldungen"); await b.close();
