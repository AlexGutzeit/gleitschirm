// grafik.mjs – Automatik der Grafikstufen (spiel/js/grafik.js) ohne Browser: Ein gespieltes Gerät liefert je Stufe eine Bildrate, die Automatik
// muss die richtige Stufe finden und dort bleiben. Aufruf: node test/grafik.mjs
globalThis.devicePixelRatio = 1; globalThis.Image = class {}; console.info = () => {};
const { Grafik, grafikstand, STUFEN } = await import("../spiel/js/grafik.js");
const nichts = () => {}, teile = () => ({ renderer: { setPixelRatio: nichts }, gelaende: { setzeAniso: nichts, setzeSchlag: nichts }, wald: { setzeWeiten: nichts, setzeSchlag: nichts }, haeuser: { setzeSchlag: nichts }, bauwerke: { setzeSchlag: nichts },
  wolken: {}, spiegel: {}, schlag: { setze: nichts }, nachbild: { setze: nichts }, groesse: nichts });
let fehler = 0; const pruefe = (n, ok, text = "") => { console.log(ok ? "OK  " : "FEHL", n, text); if (!ok) fehler++; };
// raten: Bilder/s je Stufe; Rückgabe: Stufe am Ende, Zahl der Wechsel, letzter Wechsel (s)
function lauf(raten, { touch = false, stand = {}, dauer = 400, pause = null } = {}) {
  const g = new Grafik(teile(), grafikstand(stand), { touch }); let wechsel = 0, letzter = 0, alt = g.stufe, fps = 60;
  for (let t = 0; t < dauer; ) { const soll = pause && t > pause[0] && t < pause[1] ? 5 : raten[STUFEN.indexOf(g.stufe)], dt = 1 / soll; fps += (soll - fps) * Math.min(1, dt); t += dt;
    g.schritt(dt, fps, !(pause && t > pause[0] && t < pause[1])); if (g.stufe !== alt) { wechsel++; letzter = t; alt = g.stufe; } }
  return { stufe: g.stufe, wechsel, letzter, s: g.s };
}
let r = lauf([75, 50, 22, 16, 10]); pruefe("Laptop: bleibt auf Mittel", r.stufe === "mittel" && r.wechsel === 0, JSON.stringify(r));
r = lauf([60, 28, 15, 10, 6]); pruefe("schwaches Gerät: auf Niedrig", r.stufe === "niedrig" && r.wechsel === 1 && r.letzter < 15 && r.s.sperre === "mittel", JSON.stringify(r));
r = lauf([60, 60, 60, 60, 60]); pruefe("starker Rechner: bis Sehr hoch, nie Extrem", r.stufe === "ultra" && r.wechsel === 2, JSON.stringify(r));
r = lauf([120, 120, 120, 120, 120], { touch: true }); pruefe("starkes Handy: bis Hoch", r.stufe === "hoch" && r.wechsel === 1, JSON.stringify(r));
r = lauf([60, 60, 33, 20, 10]); pruefe("Hoch zu viel: zurück auf Mittel, kein zweiter Versuch", r.stufe === "mittel" && r.wechsel === 2 && r.s.sperre === "hoch", JSON.stringify(r));
r = lauf([30, 30, 30, 30, 30]); pruefe("Gerät mit 30-Bilder-Deckel: bleibt auf Mittel", r.stufe === "mittel" && r.wechsel === 2, JSON.stringify(r));
r = lauf([75, 50, 22, 16, 10], { pause: [50, 120] }); pruefe("Pause mit wenig Bildern senkt nichts", r.stufe === "mittel" && r.wechsel === 0, JSON.stringify(r));
r = lauf([5, 5, 5, 5, 5], { stand: { wahl: "extrem" }, dauer: 60 }); pruefe("von Hand gewählt bleibt gewählt", r.stufe === "extrem" && r.wechsel === 0, JSON.stringify(r));
pruefe("unsinniger Speicherinhalt", grafikstand({ wahl: "x", auto: 7 }).wahl === "auto" && grafikstand(null).auto === "mittel");
process.exit(fehler ? 1 : 0);
