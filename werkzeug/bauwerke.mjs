// bauwerke.mjs – besondere Bauwerke eines Gebiets (Schlösser, Brücken) aus den Bauteilen in OpenStreetMap (Simple 3D Buildings:
// building:part mit height, min_height, roof:shape …) → kacheln/<gebiet>/bauwerke.json. Gezeichnet von spiel/js/welt/bauwerke.js.
// Aufruf: node werkzeug/bauwerke.mjs <gebiet> [--neu]      (nach hoehen.mjs; danach haeuser.mjs, das diese Umrisse als „bauwerk“ kennzeichnet)
// In der Gebietsdatei: "bauwerke": [{ name, kasten: [Süd, West, Nord, Ost], bezug: Höhe des Nullpunkts der OSM-Höhen, tore: [{ teil, breite, hoehe }] }, { name, bruecke: Weg-Nummer, breite }]
// Daten: © OpenStreetMap-Mitwirkende, ODbL 1.0; das Ergebnis ist eine abgeleitete Datenbank und steht ebenfalls unter ODbL.
import "./rohdaten.mjs";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
const gebiet = process.argv[2], DATEN = process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`, K = `${DATEN}/kacheln/${gebiet}`;
const G = JSON.parse(readFileSync(new URL(`./gebiete/${gebiet}.json`, import.meta.url))), W = G.bauwerke || [];
if (!W.length) { console.log(gebiet, "keine besonderen Bauwerke"); process.exit(0); }
const ablage = `${DATEN}/quellen/osm/${gebiet}-bauwerke.json`;
if (!existsSync(ablage) || process.argv.includes("--neu")) {
  const teile = W.map((w) => (w.bruecke ? `way(${w.bruecke});` : ["building", "building:part"].map((k) => `way["${k}"](${w.kasten.join(",")});`).join("")));
  const a = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: new URLSearchParams({ data: `[out:json][timeout:90];(${teile.join("")});out body geom;` }), headers: { "User-Agent": "gleitschirm-sim-datenkette" } });
  if (!a.ok) throw new Error("Overpass " + a.status); writeFileSync(ablage, await a.text()); console.log("aus OpenStreetMap geladen");
}
const osm = JSON.parse(readFileSync(ablage)), wege = osm.elements.filter((e) => e.type === "way" && e.geometry);
// Geländehöhe aus den fertigen z15-Kacheln (dasselbe Gelände wie im Spiel)
const gelesen = new Map();
function hoehe(lat, lon) {
  const n = 2 ** 15, x = (lon + 180) / 360 * n, r = lat * Math.PI / 180, y = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n, kx = Math.floor(x), ky = Math.floor(y), key = `${kx}/${ky}`;
  if (!gelesen.has(key)) { const b = readFileSync(`${K}/h/15/${key}.u16`); gelesen.set(key, new Uint16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))); }
  const d = gelesen.get(key), u = (x - kx) * 64, v = (y - ky) * 64, i = Math.min(63, Math.floor(u)), j = Math.min(63, Math.floor(v)), a = u - i, q = v - j;
  return ((d[j * 65 + i] * (1 - a) + d[j * 65 + i + 1] * a) * (1 - q) + (d[(j + 1) * 65 + i] * (1 - a) + d[(j + 1) * 65 + i + 1] * a) * q) / 10 - 500;
}
const zahl = (v) => { const x = parseFloat(String(v ?? "").replace(",", ".")); return Number.isFinite(x) ? x : null; }, rund = (x, n = 2) => +x.toFixed(n);
const flaeche = (P) => { let a = 0; P.forEach((p, i) => { const q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; }); return a / 2; };
const innen = (P, x, z) => { let r = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > z) !== (P[j][1] > z) && x < (P[j][0] - P[i][0]) * (z - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) r = !r; return r; };
// Farben: OSM nennt grobe Farbnamen; auf Naturstein, Ziegel und Schiefer umgesetzt [A, nach Augenschein bekannter Ansichten]
const WAND = { white: "ddd8cb", "#f2ebc0": "d8c99a", "#f44e25": "a4735f", yellow: "d2ba86", tan: "b79f78", brown: "7a5a3e" }, DACH = { black: "464d57", "#2B303B": "454c57", "#001a1a": "4a555a", green: "4c5a5e", darkgrey: "55585c", white: "cfc9ba", red: "8a4334" };
const aus = [];
for (const w of W) {
  if (w.bruecke) {
    const e = wege.find((q) => q.id === w.bruecke); if (!e) throw new Error("Brücke fehlt: " + w.name);
    let a = e.geometry[0], b = e.geometry.at(-1); const l0 = Math.hypot((a.lat - b.lat) * 111320, (a.lon - b.lon) * 111320 * Math.cos(a.lat * Math.PI / 180)), h0 = w.hoehe ?? rund(Math.max(hoehe(a.lat, a.lon), hoehe(b.lat, b.lon)) + 0.3, 1);
    // Das Spielgelände (13 m Punktabstand) rundet Schluchtkanten ab: Deck an beiden Enden verlängern, bis es im Hang aufliegt (höchstens 16 m)
    const weiter = (p, q) => { const f = 1 / l0; for (let s = 0; s <= 16; s++) { const r = { lat: p.lat + (p.lat - q.lat) * f * s, lon: p.lon + (p.lon - q.lon) * f * s }; if (hoehe(r.lat, r.lon) > h0 - 0.4 || s === 16) return { ...r, s }; } }, a2 = weiter(a, b), b2 = weiter(b, a);
    const lat = (a.lat + b.lat) / 2, lon = (a.lon + b.lon) / 2, kx = 111320 * Math.cos(lat * Math.PI / 180), ort = (p) => [rund((p.lon - lon) * kx), rund(-(p.lat - lat) * 111320)];
    aus.push({ name: w.name, lat, lon, h0, bruecke: [a, b].map(ort), deck: [a2, b2].map(ort), breite: w.breite }); console.log(w.name, `Deck ${h0} m, ${l0.toFixed(1)} m frei, verlängert um ${a2.s} und ${b2.s} m, Gelände in der Mitte ${hoehe(lat, lon).toFixed(0)} m`); continue;
  }
  const [s, we, n, o] = w.kasten, lat = (s + n) / 2, lon = (we + o) / 2, kx = 111320 * Math.cos(lat * Math.PI / 180), liste = [];
  for (const e of wege) {
    const t = e.tags || {}; if (!t.building && !t["building:part"]) continue;
    const c = e.geometry.reduce((q, p) => [q[0] + p.lat / e.geometry.length, q[1] + p.lon / e.geometry.length], [0, 0]); if (c[0] < s || c[0] > n || c[1] < we || c[1] > o) continue;
    const P = e.geometry.map((p) => [(p.lon - lon) * kx, -(p.lat - lat) * 111320]); if (Math.hypot(P[0][0] - P.at(-1)[0], P[0][1] - P.at(-1)[1]) < 0.05) P.pop(); if (P.length < 3) continue;
    if (flaeche(P) < 0) P.reverse(); liste.push({ e, t, P, A: flaeche(P), teil: !!t["building:part"], geo: e.geometry });
  }
  // Ein Umriss, den Bauteile zum größten Teil füllen, ist nur die Hülle und wird nicht gezeichnet
  const teile = liste.filter((q) => q.teil), gezeichnet = liste.filter((q) => {
    if (q.teil) return true; let da = 0, voll = 0; const X = q.P.map((p) => p[0]), Zz = q.P.map((p) => p[1]);
    for (let x = Math.min(...X); x < Math.max(...X); x += 0.7) for (let z = Math.min(...Zz); z < Math.max(...Zz); z += 0.7) if (innen(q.P, x, z)) { da++; if (teile.some((k) => innen(k.P, x, z))) voll++; }
    q.voll = voll / Math.max(1, da); return q.voll < 0.6;
  });
  const boeden = gezeichnet.flatMap((q) => q.geo.map((p) => hoehe(p.lat, p.lon))).sort((a, b) => a - b), h0 = w.bezug ?? rund(boeden[boeden.length >> 1], 1), tief = boeden[0] - h0;
  const T = [];
  for (const q of gezeichnet) {
    const t = q.t, f = zahl(t.height) ?? (zahl(t["building:levels"]) ? zahl(t["building:levels"]) * 3.5 + 1 : null); if (f === null || q.A < 0.8) { console.log("  ohne Höhe ausgelassen:", q.e.id, t.name || "", q.A.toFixed(0) + " m²"); continue; }
    const u = zahl(t.min_height) ?? 0; let dach = t["roof:shape"] || "flat"; const rund_ = q.P.length >= 8 && 4 * Math.PI * q.A / q.P.reduce((s2, p, i) => s2 + Math.hypot(p[0] - q.P[(i + 1) % q.P.length][0], p[1] - q.P[(i + 1) % q.P.length][1]), 0) ** 2 > 0.93;
    if (dach === "cone" || (dach === "pyramidal" && rund_)) dach = "kegel";
    const dh = dach === "flat" ? 0 : zahl(t["roof:height"]) ?? (dach === "kegel" ? f - u : dach === "side_hipped" ? 3 : 2);      // ein Kegel ohne eigene Angabe ist das ganze Bauteil
    const unten = u > 0 ? u : rund(Math.min(...q.geo.map((p) => hoehe(p.lat, p.lon))) - h0 - 14, 1);        // Fundament bis tief in den Fels: grobe Geländestufen liegen am Grat bis zu 14 m tiefer
    const stil = t.building === "courtyard" ? "hof" : rund_ ? "turm" : "haus";
    T.push({ id: q.e.id, u: unten, o: rund(Math.max(u, f - dh)), f: rund(f), dach, ri: zahl(t["roof:direction"]), quer: t["roof:orientation"] === "across" ? 1 : 0, stil, wand: WAND[t["building:colour"]] || (w.name.includes("Hohenschwangau") ? WAND.yellow : WAND.white), dachf: stil === "hof" ? "aca28e" : DACH[t["roof:colour"]] || DACH.black, p: q.P.flatMap((p) => [rund(p[0]), rund(p[1])]) });
    if (stil === "hof") {      // Hoffläche: nirgends unter dem Gelände, sonst sticht es durch
      const X = q.P.map((p) => p[0]), Zz = q.P.map((p) => p[1]); let m = f; for (let x = Math.min(...X); x < Math.max(...X); x++) for (let z = Math.min(...Zz); z < Math.max(...Zz); z++) if (innen(q.P, x, z)) m = Math.max(m, hoehe(lat - z / 111320, lon + x / kx) - h0 + 0.2);
      if (m < f + 2) T.at(-1).o = T.at(-1).f = rund(m); console.log(`  Hof ${f} → ${T.at(-1).f} m`);
    }
    const tor = w.tore?.find((k) => k.teil === q.e.id);      // Torbogen auf der langen Wand, die am weitesten vom Hof weg liegt; Schwelle auf Geländehöhe
    if (tor) {
      const E = q.P.map((p, i) => { const e = q.P[(i + 1) % q.P.length], l = Math.hypot(e[0] - p[0], e[1] - p[1]) || 1; return { a: p, b: e, n: [(e[1] - p[1]) / l, -(e[0] - p[0]) / l] }; }), G2 = [];
      for (const e of E) { const v = G2.at(-1); if (v && v.n[0] * e.n[0] + v.n[1] * e.n[1] > 0.99) v.b = e.b; else G2.push(e); }      // in einer Flucht liegende Kanten zusammenfassen
      let m = null; for (const { a, b, n } of G2) { const x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2, d = x * n[0] + z * n[1]; if (Math.hypot(b[0] - a[0], b[1] - a[1]) > tor.breite + 1 && (!m || d > m.d)) m = { d, x, z, n }; } T.at(-1).tor = [rund(m.x), rund(m.z), rund(m.n[0], 4), rund(m.n[1], 4), rund(hoehe(lat - (m.z + m.n[1] * 2) / 111320, lon + (m.x + m.n[0] * 2) / kx) - h0, 1), tor.breite, tor.hoehe]; }
  }
  aus.push({ name: w.name, lat, lon, h0, teile: T });
  console.log(`${w.name}: ${liste.length} Umrisse, ${T.length} Bauteile, Bezug ${h0} m, tiefster Punkt ${tief.toFixed(0)} m, höchster ${Math.max(...T.map((q) => q.f))} m; Hüllen weggelassen: ${liste.filter((q) => !gezeichnet.includes(q)).map((q) => q.t.name || q.e.id).join(", ")}`);
}
writeFileSync(`${K}/bauwerke.json`, JSON.stringify({ q: "© OpenStreetMap contributors, ODbL", w: aus })); console.log(`${K}/bauwerke.json`, (JSON.stringify(aus).length / 1000).toFixed(1), "kB");
