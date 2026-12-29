// zusammenstoss_bild.mjs – Zusammenstoß mit einem Mitflieger im Browser: Verhängen, Knopf bzw. Taste F, Rettungsschirm, Landung. Mit Bildern.
// Aufruf wie browser.mjs (mit Speichergrenze): node test/zusammenstoss_bild.mjs [ausgabeordner] [url]     HANDY=1: Bedienung mit dem Finger
import { mkdirSync } from "node:fs";
import { chromium, devices } from "playwright";
const aus = process.argv[2] || "/tmp/gs-zusammenstoss", url = process.argv[3] || "http://127.0.0.1:8765/?fps&test&grafik=mittel", handy = !!process.env.KURZ;
mkdirSync(aus, { recursive: true });
const b = await chromium.launch({ args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] }), s = await (handy ? (await b.newContext({ ...devices["Galaxy S9+ landscape"], viewport: { width: 860, height: 390 }, deviceScaleFactor: 2 })).newPage() : b.newPage({ viewport: { width: 1280, height: 720 } })), meldungen = [];
s.on("console", (m) => { if ((m.type() === "error" || m.type() === "warning") && !/404/.test(m.text())) meldungen.push(`${m.type()}: ${m.text().slice(0, 400)}`); }); s.on("pageerror", (e) => meldungen.push(`Seitenfehler: ${e.message} ${e.stack?.split("\n")[1] ?? ""}`));
await s.goto(url); await s.waitForFunction(() => !document.getElementById("losfliegen").disabled, null, { timeout: 120000 });
await s.evaluate(() => { const d = document, w = d.getElementById("wPiloten"); w.value = [...w.options].map((o) => o.value).filter((v) => +v > 2)[0]; d.getElementById("wSicht").value = "hinten"; for (const e of [w, d.getElementById("wSicht")]) e.dispatchEvent(new Event("change", { bubbles: true })); });
await s.evaluate(() => document.getElementById("losfliegen").click()); await s.waitForFunction(() => window.__sim.flug && document.getElementById("laden").hidden, null, { timeout: 90000 });
await s.evaluate(() => {
  const q = window.__sim, k = q.kamera, orig = k.aktualisiere.bind(k); q.flug.z.p.y += 700; k.nah = null;
  k.aktualisiere = function (dt, z, S, s3, blick, boden) { if (!this.nah) return orig(dt, z, S, s3, blick, boden); const n = this.nah; this.kam.fov = n.fov || 45; this.kam.position.set(z.p.x + n.off[0], z.p.y + n.off[1], z.p.z + n.off[2]); this.kam.up.set(0, 1, 0); this.kam.lookAt(z.p.x, z.p.y + (n.hoch ?? 4), z.p.z); this.kam.updateProjectionMatrix(); };
});
await s.waitForTimeout(1500);
// den ersten Mitflieger 60 m voraus auf Gegenkurs setzen; er weicht hier nicht aus
await s.evaluate(() => {
  const f = window.__sim.flug, z = f.z, a = f.schwarm.alle[0], w = a.z, v = (q, x, y, zz) => { const u = { x, y, z: zz }, t = { x: 2 * (q.y * u.z - q.z * u.y), y: 2 * (q.z * u.x - q.x * u.z), z: 2 * (q.x * u.y - q.y * u.x) }; return { x: u.x + q.w * t.x + q.y * t.z - q.z * t.y, y: u.y + q.w * t.y + q.z * t.x - q.x * t.z, z: u.z + q.w * t.z + q.x * t.y - q.y * t.x }; };
  const vor = v(z.qq, 0, 0, -1), l = Math.hypot(vor.x, vor.z), kurs = Math.atan2(vor.x, -vor.z) + Math.PI; w.p.x = z.p.x + vor.x / l * 60 + vor.z / l * 1; w.p.z = z.p.z + vor.z / l * 60 - vor.x / l * 1; w.p.y = z.p.y - 1; w.qq = { w: Math.cos(-kurs / 2), x: 0, y: Math.sin(-kurs / 2), z: 0 }; w.vb = { x: 0, y: -1, z: -10.5 }; w.om = { x: 0, y: 0, z: 0 };
  const orig = a.auto.steuere; a.auto.steuere = (...x) => { orig.apply(a.auto, x); return {}; }; window.__a = a; a.zoegern = 3;
});
const stand = () => s.evaluate(() => { const q = window.__sim, z = q.flug.z, a = window.__a, el = (i) => { const e = document.getElementById(i); return e.hidden ? "" : ` [${e.textContent}]`; }; return `t ${z.t.toFixed(1)} Abstand ${Math.hypot(z.p.x - a.p.x, z.p.y - a.p.y, z.p.z - a.p.z).toFixed(1)} geklappt ${(100 * z.geklappt).toFixed(0)}/${(100 * a.z.geklappt).toFixed(0)} verhängt ${!!z.verhaengt} Retter ${z.rettung ? z.rettung.offen.toFixed(2) : "–"}/${a.z.rettung ? a.z.rettung.offen.toFixed(2) : "–"} Vario ${(q.flug.m?.vario ?? 0).toFixed(1)}${el("meldung")}${el("kRetter")}${el("notiz")} ${q.fps?.toFixed?.(0) ?? ""} fps`; });
let nr = 0; const bild = async (name, nah = null, modus = null) => { await s.evaluate(([n, m]) => { const k = window.__sim.kamera; k.nah = n; k.erst = true; if (m) k.modus = m; }, [nah, modus]); await s.waitForTimeout(150); await s.screenshot({ path: `${aus}/${String(nr++).padStart(2, "0")}-${name}.png` }); };
const SEITE = { off: [17, 5, 12], hoch: 3, fov: 50 }, NAH = { off: [6, 1.5, 6], hoch: 1.5, fov: 55 }, UNTEN = { off: [5, -6, 7], hoch: 6, fov: 70 };
await bild("anflug", null, "hinten"); await s.waitForFunction(() => { const f = window.__sim.flug; return f.z.verhaengt || f.schwarm.stoesse.paare.size && [...f.schwarm.stoesse.paare.values()].some((p) => p.still < 1); }, null, { timeout: 15000, polling: 30 }).catch(() => console.log("KEINE Berührung"));
console.log("Berührung ", await stand()); await bild("stoss", SEITE); await s.waitForTimeout(700); console.log("danach    ", await stand()); await bild("verhaengt-hinten", null, "hinten"); await bild("verhaengt-seite", SEITE);
if (handy) await s.tap("#kRetter").catch((e) => console.log("Knopf nicht da", e.message.slice(0, 80))); else await s.keyboard.press("KeyF");
await s.waitForTimeout(900); console.log("geworfen  ", await stand()); await bild("wurf", SEITE); await s.waitForTimeout(1200); console.log("öffnet    ", await stand()); await bild("oeffnet", SEITE); await s.waitForTimeout(3000); console.log("offen     ", await stand()); await bild("offen-seite", { off: [20, 6, 16], hoch: 4, fov: 50 });
await s.waitForTimeout(4000); console.log("eingeholt ", await stand()); await bild("eingeholt-seite", { off: [20, 6, 16], hoch: 4, fov: 50 }); await bild("eingeholt-nah", NAH); await bild("eingeholt-unten", UNTEN); await bild("eingeholt-hinten", null, "hinten"); await bild("eingeholt-ego", null, "ego");
await s.evaluate(() => { const q = window.__sim, k = q.steuerung.blick; k.nick = 1.1; q.steuerung.blickRuhe = 0; }); await bild("ego-hoch"); await s.evaluate(() => { window.__sim.steuerung.blick.nick = 0; });
// kurz über den Boden setzen, um die Landung zu sehen
await s.evaluate(() => { const q = window.__sim, z = q.flug.z, h = q.H.hoehe(z.p.x, z.p.z), d = z.p.y - h - 45; for (const x of [z, window.__a.z]) { x.p.y -= d; if (x.rettung) x.rettung.p.y -= d; } }); console.log("tief      ", await stand());
await bild("vor-landung", null, "hinten"); await s.waitForFunction(() => window.__sim.flug.gelandet, null, { timeout: 40000 }).catch(() => console.log("NICHT gelandet")); await bild("gelandet", { off: [16, 7, 12], hoch: 3, fov: 50 }); await s.waitForTimeout(1200); console.log("Tafel     ", await s.evaluate(() => document.getElementById("pausemenue").innerText.slice(0, 160).replace(/\s+/g, " "))); await bild("tafel");
console.log(meldungen.length ? [...new Set(meldungen)].join("\n") : "keine Meldungen"); await b.close();
