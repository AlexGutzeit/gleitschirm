// schauer_bild.mjs <ordner> [stufe] [namen|alle] – Schauerwolken im Browser: setzt eine Zelle bekannten Alters und stellt den Piloten davor, darunter, hinein
import { createRequire } from "node:module"; import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright"), [,, aus, stufe = "hoch", wahl = "alle"] = process.argv; mkdirSync(aus, { recursive: true });
// Name: [Abstand m, Richtung ° von der Zelle zum Piloten, Höhe m, Alter min, Uhrzeit, Blick (Grad rechts der Zelle), Kamera, wohin: Zelle oder Regen, Kraft des Tages (ohne: ausgewachsene Schauerzelle)]
const B = { fern: [17000, 200, 2300, 42, 15, 0, "ego"], aufbau: [9000, 160, 2100, 13, 14, 0, "ego"], nah: [5200, 220, 2000, 33, 15, 0, "hinten"], zerfall: [15000, 200, 2200, 64, 16, 0, "ego"], bogen: [4300, 262, 1700, 40, 17.7, 0, "ego"],
  rand: [2600, 180, 1900, 30, 15, 0, "ego"], unter: [300, 180, 1900, 24, 15, 0, "ego"], regen: [0, 0, 1500, 36, 15, 0, "hinten", 1], wolke: [250, 180, 3300, 26, 15, 0, "hinten"], ueber: [19000, 200, 5200, 45, 15, 0, "ego"], trocken: [8000, 200, 2200, 20, 15, 0, "ego", 0, 0.2], trocken2: [8000, 200, 2200, 42, 15, 0, "ego", 0, 0.2] };
const b = await chromium.launch({ args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] }), s = await b.newPage({ viewport: { width: 1280, height: 720 } }); let meldungen = 0;
s.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") { if (/404/.test(m.text())) return; meldungen++; console.log(m.type(), m.text().slice(0, 300)); } }); s.on("pageerror", (e) => { meldungen++; console.log("FEHLER", e.message); });
await s.goto(`http://127.0.0.1:${process.env.PORTNR || 8765}/?gebiet=${process.env.GEB || "koessen"}&test&fps&grafik=${stufe}`); await s.waitForFunction(() => !document.getElementById("losfliegen").disabled, null, { timeout: 120000 });
let zeitJetzt = null;
for (const [name, [abst, ri, h, alter, zeit, blick, sicht, regen, kraft]] of Object.entries(B).filter(([n]) => wahl === "alle" || wahl.split(",").includes(n)).sort((a, c) => a[1][4] - c[1][4])) {
  if (zeit !== zeitJetzt) { zeitJetzt = zeit;
    if (await s.evaluate(() => !!window.__sim.flug)) { await s.reload(); await s.waitForFunction(() => !document.getElementById("losfliegen").disabled, null, { timeout: 120000 }); }
    await s.evaluate((zeit) => { const w = (i, x) => { document.getElementById(i).value = x; }; w("wPiloten", "0"); w("wMonat", "6"); w("wZeit", String(zeit)); w("wWind", "10"); w("wLabil", "1"); w("wThermik", "0.6"); document.getElementById("wMonat").dispatchEvent(new Event("input")); }, zeit);
    await s.click("#losfliegen"); await s.waitForFunction(() => window.__sim.flug && document.getElementById("laden").hidden, null, { timeout: 90000 }); await s.evaluate(() => { window.__sim.steuerung.lies = () => ({ bremseL: 0, bremseR: 0, gewicht: 0, beschleuniger: 0 }); }); }
  const setz = () => s.evaluate(([abst, ri, h, alter, blick, sicht, regen, kraft]) => {
    const q = window.__sim, S = q.flug.atmo.schauer, M = window.__mitte || (window.__mitte = { x: q.flug.z.p.x + 3000, z: q.flug.z.p.z - 3000 }), jetzt = q.flug.atmo.uhrBei(q.flug.z.t) * 3600;
    const c = S.neueZelle(4242, { x: M.x, z: M.z, h: q.H.hoehe(M.x, M.z, 11) }, jetzt - alter * 60, 1.05, 0, kraft ?? null); S.setze([c]); const Z = S.zellen(jetzt)[0], X = regen ? Z.rx : Z.x, Y = regen ? Z.rz : Z.z;
    const a = ri * Math.PI / 180, f = q.flug.z, zx = X + Math.sin(a) * abst, zz = Y - Math.cos(a) * abst, kurs = Math.atan2(X - zx, -(Y - zz)) * 180 / Math.PI + blick, k = -(abst ? kurs : 200) * Math.PI / 360;
    f.p.x = zx; f.p.z = zz; f.p.y = Math.max(h, q.H.hoehe(zx, zz, 11) + 150); Object.assign(f.qq, { w: Math.cos(k), x: 0, y: Math.sin(k), z: 0 }); q.kamera.modus = sicht; Object.assign(f.vb, { x: 0, y: -1.1, z: -10.8 }); Object.assign(f.om, { x: 0, y: 0, z: 0 }); }, [abst, ri, h, alter, blick, sicht, regen, kraft]);
  const t0 = Date.now(); while (Date.now() - t0 < 9000) { await setz(); await s.waitForTimeout(400); } await setz(); await s.waitForTimeout(700);
  const w = await s.evaluate(() => { const q = window.__sim, W = q.wetterbild; return `${q.fps.toFixed(0)} fps, ${q.wolken.geo.instanceCount} Bauschen, Türme ${q.wolken.tuerme.length}, Regen ${W.regen.toFixed(2)}, Nebel ${W.nebel.toFixed(2)}, dunkel ${W.duester.toFixed(2)}, Schleier ${W.schleier.geometry.instanceCount}, Turm ${Math.round(q.wolken.tuerme[0]?.hub || 0)} m`; });
  await s.screenshot({ path: `${aus}/${name}.png` }); console.log(name.padEnd(8), w);
}
console.log(meldungen ? `${meldungen} Meldungen` : "keine Meldungen"); await b.close();
