// flugdatei.mjs – schreibt einen Flug als IGC-Datei, liest ihn zurück und vergleicht; prüft Sonderfälle echter Geräte und die Streckenwertung.
// Aufruf: node test/flugdatei.mjs [eigene.igc …]   (eigene Dateien: nur Eckwerte, keine Orte und Namen)
import fs from "node:fs";
import { Flugschreiber, schreibeIGC, liesIGC, werteAus, abstand } from "../spiel/js/kern/flugdatei.js";
let schlecht = 0; const pruefe = (was, ok, zusatz = "") => { if (!ok) schlecht++; console.log(`${ok ? "ok    " : "FEHLER"} ${was}${zusatz ? ` – ${zusatz}` : ""}`); };
const lat0 = 46.6, lon0 = 11.7, zuGeo = (x, z) => ({ lat: lat0 - z / 111194.9, lon: lon0 + x / (111194.9 * Math.cos(lat0 * Math.PI / 180)) });
// Dreieck 10 km Schenkel mit Kreisen dazwischen, Start 23:50 Uhr UTC (über Mitternacht)
const S = new Flugschreiber({ pilot: "Prüf Ling", schirm: "Testschirm L", ort: "Übungshang", tag: Date.UTC(2026, 6, 15), sim: true, versatz: 2 }, 25 + 50 / 60, zuGeo), ecken = [[0, 0], [10000, 0], [5000, -8660], [0, 0]]; let t = 0, y = 2500, x = 0, z = 0;
for (let e = 1; e < 4; e++) {
  const [x0, z0] = ecken[e - 1], [x1, z1] = ecken[e]; for (let s = 0; s <= 1000; s++, t++) { x = x0 + (x1 - x0) * s / 1000; z = z0 + (z1 - z0) * s / 1000; y -= 1; S.nimm(t, { x, y, z }, werte(-1, Math.atan2(x1 - x0, -(z1 - z0)))); }
  for (let s = 0; s < 500; s++, t++) { const a = s / 20 * 2 * Math.PI; y += 2; S.nimm(t, { x: x1 + 30 * (Math.cos(a) - 1), y, z: z1 + 30 * Math.sin(a) }, werte(2, a)); }
}
function werte(v, kurs) { const g = (kurs * 180 / Math.PI + 720) % 360; return { vario: v, agl: 812.4, fahrt: 10.5, grund: 10, spur: g, kurs: g, wind: { x: 3, z: 0 }, bremseL: 0.25, bremseR: 0.1, gas: 0.5, klapp: 0, auto: true }; }
const f = S.alsFlug(), igc = schreibeIGC(f), g = liesIGC(igc); let ort = 0, hoch = 0, felder = 0; for (let i = 0; i < f.n; i++) { ort = Math.max(ort, abstand(f.lat[i], f.lon[i], g.lat[i], g.lon[i])); hoch = Math.max(hoch, Math.abs(f.h[i] - g.h[i])); for (const k of ["vario", "agl", "fahrt", "grund", "wind", "windAus", "bremseL", "gas", "auto"]) felder = Math.max(felder, Math.abs(f.k[k][i] - g.k[k][i])); }
pruefe("alle Punkte wieder da", g.n === f.n, `${g.n}`); pruefe("Ort auf 5 cm genau", ort < 0.05, `${(ort * 100).toFixed(1)} cm`); pruefe("Höhe auf 1 m", hoch <= 0.51); pruefe("Zusatzwerte", felder <= 0.51, `größte Abweichung ${felder.toFixed(2)}`);
pruefe("über Mitternacht läuft die Zeit weiter", g.t.every((v, i) => !i || v > g.t[i - 1]) && g.t[g.n - 1] > 86400); pruefe("Kopf", g.kopf.pilot === "Prüf Ling" && g.kopf.schirm === "Testschirm L" && g.kopf.sim && g.kopf.versatz === 2 && g.kopf.tag === f.kopf.tag);
pruefe("alle Zeilen höchstens 76 Zeichen (Norm)", igc.split("\r\n").every((l) => l.length <= 76), `längste ${Math.max(...igc.split("\r\n").map((l) => l.length))}`);
werteAus(g); const w = g.wert; pruefe("Dreieck 30 km erkannt", Math.abs(w.wertung.fai.km - 30) < 0.6, `FAI ${w.wertung.fai.km.toFixed(1)}, frei ${w.wertung.frei.km.toFixed(1)} km`); pruefe("Kreise erkannt", Math.abs(w.kurbelZeit - 1500) < 90 && Math.abs(w.kurbelSteigen - 2) < 0.15, `${w.kurbelZeit.toFixed(0)} s, ${w.kurbelSteigen.toFixed(2)} m/s`); pruefe("Höhengewinn 3000 m", Math.abs(w.gewinn - 3000) < 30, w.gewinn.toFixed(0)); pruefe("Gleitzahl 10", Math.abs(g.k.gleit[500] - 10) < 0.3, g.k.gleit[500].toFixed(1));
// alte Geräte: kurze Datumszeile, keine Zusatzfelder, GPS-Höhe null, ungültige Punkte, Südhalbkugel
const alt = liesIGC(["AXXX001", "HFDTE150703", "HOPLTPILOT:A", "B1200004612000N01142000EA0200000000", "B1200014612010N01142010EV0200100000", "B1200024612020N01142020EA0200200000", "Bkaputt", "B1200020000000N00000000EA0200200000", "B1200034612030N01142030EA0200300000"].join("\n"));
pruefe("alte Datei: Druckhöhe, wo GPS fehlt", alt.n === 4 && alt.h[3] === 2003 && alt.kopf.tag === Date.UTC(2003, 6, 15)); pruefe("Zeitzone geraten (Sommer)", alt.kopf.versatz === 2); werteAus(alt); pruefe("Vario aus der Höhe", Math.abs(alt.k.vario[2] - 1) < 0.01);
let wirft = false; try { liesIGC("Hallo\nWelt"); } catch { wirft = true; } pruefe("Unlesbares wird abgelehnt", wirft);
for (const p of process.argv.slice(2)) { const q = werteAus(liesIGC(fs.readFileSync(p, "latin1"))), e = q.wert, T0 = performance.now(); console.log(`${p.split("/").pop().length} Zeichen Name: ${q.n} Punkte, ${(e.dauer / 3600).toFixed(2)} h, ${e.hMin.toFixed(0)}–${e.hMax.toFixed(0)} m, Höhengewinn ${e.gewinn.toFixed(0)} m, bestes ${e.bestes.toFixed(1)}, frei ${e.wertung.frei.km.toFixed(1)} km, FAI ${e.wertung.fai.km.toFixed(1)} km, gekreist ${(e.kurbelZeit / e.dauer * 100).toFixed(0)} % mit ${e.kurbelSteigen.toFixed(1)} m/s`); }
console.log(schlecht ? `${schlecht} FEHLER` : "ALLES GUT"); process.exit(schlecht ? 1 : 0);
