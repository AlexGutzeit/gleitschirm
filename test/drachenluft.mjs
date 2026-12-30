// drachenluft.mjs – trägt die Luft den Drachen richtig? Nur die Rechnung, ohne Bild: Wind, Auf- und Abwind, Schweben im Wind, Kreisen im Bart (künstlich und aus der echten Atmosphäre).
// Aufruf: node test/drachenluft.mjs [gebiet] [nr] [uhr]      ALT=/pfad/flug.js: bei stiller Luft muss er Zahl für Zahl fliegen wie diese ältere Fassung
import fs from "node:fs";
import * as THREE from "../spiel/vendor/three.module.js";
import { erzeugeFlug, SEGEL } from "../spiel/js/drache/flug.js";
const DT = 1 / 60, [g = "pustertal", nr = "0", uhr = "13.5"] = process.argv.slice(2), GERADE = { nicken: 0, kurve: 0, rolle: 0, schub: 0.8 }; let schlecht = 0;
const pruefe = (was, ok, zahl) => { console.log(`${ok ? "ok    " : "FEHLER"} ${was.padEnd(66)} ${zahl}`); if (!ok) schlecht++; };
const neu = (mach = erzeugeFlug, p = [0, 1500, 0], boden = () => 0) => mach({ hohen: { hill: boden }, stadt: { kollidiert: () => null }, startPos: new THREE.Vector3(...p), startYaw: 0 });
/** sek Sekunden fliegen; luft(p, t) → {x, y, z}; Flügel liegen quer zur Flugrichtung */
function fliege(F, sek, ein, luft, je = () => {}, t0 = 0) {
  let f = null, y = F.yaw0 ?? 0; const p = F.gruppePos;
  for (let i = 0, n = Math.round(sek / DT); i < n; i++) { const t = t0 + i * DT, a = Math.cos(y) * SEGEL.FLUEGEL, b = -Math.sin(y) * SEGEL.FLUEGEL; let L = null;
    if (luft) { const m = luft(p, t); L = { ...m, links: luft({ x: p.x + a, y: p.y, z: p.z + b }, t).y, rechts: luft({ x: p.x - a, y: p.y, z: p.z - b }, t).y }; }
    F.setzeSimZeit(t); f = F.aktualisiere(DT, typeof ein === "function" ? ein(f, t) : ein, L); y = F.yaw0 = f.yaw; je(f, t); }
  return f;
}
const r1 = (v) => v.toFixed(1);

// 1) Stille Luft: alles wie bisher
if (process.env.ALT) {
  const alt = (await import(process.env.ALT)).erzeugeFlug; let s = 5, groesst = 0; const zufall = () => (s = (s * 48271) % 2147483647) / 2147483647, ein = [];
  for (let i = 0; i < 400; i++) ein.push({ nicken: Math.max(-1, Math.min(1, (zufall() - 0.45) * 2.6)), kurve: zufall() < 0.4 ? 0 : (zufall() - 0.5) * 2, rolle: zufall() < 0.08 ? (zufall() < 0.5 ? -1 : 1) : 0, looping: zufall() < 0.05, schub: zufall() < 0.2 ? 1 : zufall() });
  for (const L of [null, () => ({ x: 0, y: 0, z: 0 })]) { const A = neu(alt), B = neu(); for (let i = 0; i < 400; i++) { fliege(A, 0.7, ein[i], null, () => {}, i * 0.7); fliege(B, 0.7, ein[i], L, () => {}, i * 0.7); groesst = Math.max(groesst, A.gruppePos.distanceTo(B.gruppePos)); } }
  pruefe("stille Luft: 280 s mit Rollen, Saltos, Boost wie die alte Fassung", groesst < 1e-6, `größte Abweichung ${groesst} m`);
}
// 2) Wind: Tempo gegen die Luft bleibt, über Grund kommt der Wind dazu
for (const [name, w, soll] of [["Rückenwind 30 km/h", 8.33, 33.33], ["Gegenwind 30 km/h", -8.33, 16.67]]) { const F = neu(); fliege(F, 12, GERADE, () => ({ x: 0, y: 0, z: w })); const z0 = F.gruppePos.z, f = fliege(F, 10, GERADE, () => ({ x: 0, y: 0, z: w })), v = (F.gruppePos.z - z0) / 10;
  pruefe(`${name}: über Grund`, Math.abs(v - soll) < 1.6 && Math.abs(Math.hypot(f.vx, f.vz) - v) < 0.3 && f.tempo > 22, `${r1(v * 3.6)} km/h, gegen die Luft ${r1(f.tempo * 3.6)} km/h`); }
{ const F = neu(); fliege(F, 12, GERADE, () => ({ x: 6, y: 0, z: 0 })); pruefe("Seitenwind 6 m/s versetzt ihn", Math.abs(F.gruppePos.x - 72) < 10, `${r1(F.gruppePos.x)} m in 12 s`); }
for (const [name, w, max] of [["schwebt bei 8 m/s Wind auf der Stelle", 8, 6], ["15 m/s Wind drücken ihn im Schweben weg", 15, 1e9]]) { const F = neu(); fliege(F, 3, { ...GERADE, schub: 0 }, () => ({ x: w, y: 0, z: 0 })); const x0 = F.gruppePos.x; fliege(F, 4, { ...GERADE, schub: 0 }, () => ({ x: w, y: 0, z: 0 })); const d = Math.abs(F.gruppePos.x - x0); pruefe(name, d < max && (max < 1e9 || d > 12), `${r1(d)} m in 4 s`); }
// 3) Auf- und Abwind, Nase waagrecht. Das Steigen ist stetig: kein Sprung, wenn er zu segeln beginnt
let vor = null; const reihe = [];
for (const w of [-6, -3, -1, 0, 0.5, 1, 1.5, 2, 3, 5]) { const F = neu(); fliege(F, 6, { ...GERADE, nicken: 0 }, () => ({ x: 0, y: w, z: 0 })); const y0 = F.gruppePos.y, f = fliege(F, 10, GERADE, () => ({ x: 0, y: w, z: 0 })), s = (F.gruppePos.y - y0) / 10; reihe.push([w, s, f.segelt]); if (vor && s < vor[1] - 0.05) pruefe(`Steigen wächst mit dem Aufwind (${w})`, false, s); vor = [w, s]; }
console.log("       Luft → Steigen:", reihe.map(([w, s, a]) => `${w} → ${r1(s)}${a ? " segelt" : ""}`).join(" · "));
const bei = (w) => reihe.find((q) => q[0] === w); pruefe("Abwind 3 m/s drückt ihn mit 3 m/s", Math.abs(bei(-3)[1] + 3) < 0.2, r1(bei(-3)[1])); pruefe("Aufwind 3 m/s hebt ihn mit stillen Flügeln", bei(3)[1] > 1.2 && bei(3)[2], r1(bei(3)[1])); pruefe("bei wenig Aufwind schlägt er weiter mit den Flügeln", !bei(0.5)[2] && !bei(0)[2], "");
for (const [name, ein, w] of [["Sinkflug mit Reisetempo", { ...GERADE, nicken: -1 }, -6], ["Sturzflug mit Boost", { ...GERADE, nicken: -1, schub: 1 }, -6], ["langsam im Abwind", { ...GERADE, schub: 0.3 }, -8]]) { const F = neu(erzeugeFlug, [0, 450, 0], (x, z) => z * 0.2); F.setzeAusdauer(1); let tief = 1e9; fliege(F, 60, ein, () => ({ x: 0, y: w, z: 3 }), (f) => { tief = Math.min(tief, f.pos.y - f.pos.z * 0.2); }); pruefe(`${name}, ${-w} m/s Abwind über steigendem Hang: nie im Boden`, tief > 1.59, `tiefster Stand ${r1(tief)} m`); }
// 4) Ein Bart, 4 m/s im Kern, 70 m Radius, mit 3 m/s Wind ziehend: kreisen wie ein Adler
for (const [name, k, schub] of [["volle Kurve (Taste A)", 1, 0.8], ["halbe Kurve", 0.5, 0.8], ["halbe Kurve, langsamer", 0.5, 0.45]]) {
  const kern = (t) => ({ x: 25 + 3 * t, z: 20 }), luft = (p, t) => { const c = kern(t), d2 = ((p.x - c.x) ** 2 + (p.z - c.z) ** 2) / 4900; return { x: 3, y: 4 * Math.exp(-d2) - 0.25, z: 0 }; }; const F = neu(); let still = 0, n = 0, dreh = 0, tempo = 0, alt = null; const y0 = F.gruppePos.y;
  const f = fliege(F, 90, { ...GERADE, kurve: k, schub }, luft, (q, t) => { if (t > 10) { n++; still += q.segelt; tempo += q.tempo; let d = q.yaw - (alt ?? q.yaw); if (d < -3) d += 2 * Math.PI; dreh += d; } alt = q.yaw; }), hoch = F.gruppePos.y - y0, kreis = 80 / (dreh / 2 / Math.PI), v = tempo / n;
  pruefe(`Bart, ${name}: steigt und zieht mit`, hoch > 70 && Math.abs(F.gruppePos.x - kern(90).x) < 90 && still / n > 0.8, `+${hoch.toFixed(0)} m in 90 s, Kreis ${r1(kreis)} s, Radius ${(v * kreis / 6.283).toFixed(0)} m, ${r1(v * 3.6)} km/h, Flügel still ${(100 * still / n).toFixed(0)} %, Ausdauer ${f.boost.toFixed(2)}`); }
// 5) Echte Atmosphäre: in die Bärte des Gebiets hinein
const ORT = `${process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`}/kacheln/${g}/`;
if (fs.existsSync(ORT)) {
  const { Hoehen } = await import("../spiel/js/kern/gelaende-daten.js"), { Luftdaten } = await import("../spiel/js/kern/luft/umgebung.js"), { baueAtmosphaere } = await import("../spiel/js/kern/atmosphaere.js");
  const G = JSON.parse(fs.readFileSync(ORT + "gebiet.json")), holen = async (p) => { const b = fs.readFileSync(ORT + p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); }, H = new Hoehen(G, holen), D = new Luftdaten(H, holen), sp = G.startplaetze[+nr], w = H.geoZuWelt(sp.lat, sp.lon);
  await H.ladeUm(w.x, w.z, 12000, 12); await H.ladeUm(w.x, w.z, 8000, 13); const h = H.hoehe(w.x, w.z), A = baueAtmosphaere({ hoehen: H, daten: D, uhr: +uhr, seed: 3, wahl: { monat: 6, wind: 8 / 3.6, windRichtung: sp.richtung ?? 180, bezugHoehe: h } }); await A.bereite({ x: w.x, y: h, z: w.z });
  const L = A.baerte.filter((b) => !b.umkehr && b.wMax > 2.5 && b.top > b.h + 900 && [0, 60, 120].every((t) => A.puls(b, t, 14) > 0.6)).slice(0, 12), erg = []; let ms = 0, rufe = 0;
  for (const b of L) { const i = 14, F = neu(erzeugeFlug, [b.cx[i] - 26, b.h + 350, b.cz[i]], (x, z) => H.hoehe(x, z)), luft = A.fuehler(), y0 = F.gruppePos.y; let still = 0, n = 0; const t0 = performance.now(); fliege(F, 90, (f, t) => { const p = F.gruppePos, k = Math.min(b.n - 1, Math.max(0, Math.round((p.y - b.h) / 25))), dx = b.cx[k] - p.x, dz = b.cz[k] - p.z, y = f?.yaw ?? 0, l = dx * Math.cos(y) - dz * Math.sin(y), v = dx * Math.sin(y) + dz * Math.cos(y);
      return { ...GERADE, schub: 0.6, kurve: Math.hypot(dx, dz) < 60 ? 0.5 : Math.max(0, Math.min(1, 0.5 + 0.4 * Math.sign(l) * (v < 0 ? 1 : Math.abs(l) / 60))) }; }, luft, (q) => { n++; still += q.segelt; }); ms += performance.now() - t0; rufe += n; erg.push({ hoch: F.gruppePos.y - y0, still: still / n }); }
  const m = (f) => erg.reduce((a, q) => a + f(q), 0) / Math.max(1, erg.length); console.log(`       ${g}, ${sp.name}, ${uhr} Uhr: ${erg.map((q) => `${q.hoch > 0 ? "+" : ""}${q.hoch.toFixed(0)}`).join(" ")} m in 90 s`);
  pruefe("echte Bärte tragen ihn hinauf", erg.length > 2 && m((q) => q.hoch) > 50, `${erg.length} Bärte, im Mittel ${(m((q) => q.hoch) / 90).toFixed(2)} m/s, Flügel still ${(100 * m((q) => q.still)).toFixed(0)} %, Rechenzeit ${(ms / rufe * 1000).toFixed(0)} µs je Schritt`); A.ende();
}
console.log(schlecht ? `${schlecht} FEHLER` : "ALLES GUT"); process.exit(schlecht ? 1 : 0);
