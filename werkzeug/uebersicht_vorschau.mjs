// uebersicht_vorschau.mjs – kleines Bild der Insel für den Kartenknopf im Menü, dazu die Lage aller Startplätze darin.
// Aufruf: node werkzeug/uebersicht_vorschau.mjs     (nach uebersicht.mjs und uebersicht_bild.py; braucht den Dienst auf 127.0.0.1:8765 und Playwright in test/)
// Schreibt kacheln/uebersicht/vorschau.jpg und vorschau.json. Neu laufen lassen, wenn Startplätze oder Gebiete dazukommen.
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
const { chromium } = createRequire(new URL("../test/", import.meta.url))("playwright");
const ZIEL = process.env.HOME + "/.local/share/gleitschirm-daten/kacheln/uebersicht/", B = 1000, H = 200;
const browser = await chromium.launch({ args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] });
const seite = await browser.newPage({ viewport: { width: B, height: H }, deviceScaleFactor: 1 });
await seite.goto("http://127.0.0.1:8765/?test&gebiet=koessen&grafik=hoch"); await seite.waitForFunction(() => window.__sim && !document.getElementById("losfliegen").disabled, null, { timeout: 120000 });
await seite.evaluate(() => { document.getElementById("wMonat").value = "6"; document.getElementById("wZeit").value = "15.5"; window.__sim.karte.oeffne(); });
await seite.waitForFunction(() => document.getElementById("karteLaden").hidden, null, { timeout: 40000 });
await seite.addStyleTag({ content: "#karte { visibility: hidden !important; }" });
const punkte = await seite.evaluate(async () => {
  const k = window.__sim.karte, I = k.insel; k.ganz = () => {}; I.plaetze.forEach((p, i) => { I.fahnenArt[i * 4] = p.art === "start" ? 0.5 : 0; }); I.waehle(-1); k.gewaehlt = -1;
  Object.assign(k.soll, { x: -142000, z: 34000, g: 0.0, n: 0.42, a: 345000 }); Object.assign(k.ist, k.soll);          // Insel rechts, links Platz für die Schrift
  await new Promise((r) => setTimeout(r, 2500)); const aus = {};
  for (const s of k.schilder) if (s.p?.art === "start") (aus[s.p.gebiet] ||= [])[s.p.nr] = [+(s.sx / innerWidth).toFixed(4), +(s.sy / innerHeight).toFixed(4)];
  return aus;
});
await seite.screenshot({ path: ZIEL + "vorschau.jpg", type: "jpeg", quality: 82 });
writeFileSync(ZIEL + "vorschau.json", JSON.stringify({ breite: B, hoehe: H, punkte })); console.log("Vorschau geschrieben", Object.entries(punkte).map(([g, p]) => `${g} ${p.length}`).join(", ")); await browser.close();
