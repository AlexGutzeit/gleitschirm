// vorhersage.mjs – wie gut trifft die Vorhersage von „morgen“? Vortageslauf des Wettermodells ICON-D2 (Previous-Runs-Archiv von Open-Meteo) gegen die spätere Auswertung der Messwerte (INCA, GeoSphere Austria)
// am ersten Start- und Landeplatz je Gebiet, Tagstunden 8–17 UTC. Aufruf: node test/vorhersage.mjs [von] [bis]   (Vorgabe Sommer 2026; Abrufe bleiben im Zwischenspeicher, siehe wetterquelle.mjs)
// Das Spiel selbst nimmt am Boden die Vorhersage nwp-v2 der GeoSphere; von ihr gibt es kein Archiv. ICON-D2 rechnet ähnlich fein (2 km) und steht hier stellvertretend (ANNAHME: gleiche Güte).
import { readFileSync } from "node:fs"; import { holen } from "./wetterquelle.mjs";
const D = `${process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`}/kacheln`, [von = "2026-06-01", bis = "2026-08-31"] = process.argv.slice(2), lies = async (u) => JSON.parse(new TextDecoder().decode(await holen(u)));
const P = ["koessen", "allgaeu", "tegernsee", "salzburg", "pustertal", "vorarlberg", "tauern", "meran", "kaernten"].flatMap((g) => { const G = JSON.parse(readFileSync(`${D}/${g}/gebiet.json`)); return [[g, "Start", G.startplaetze[0]], [g, "Landeplatz", G.landeplaetze[0]]]; });
const I = await lies(`https://dataset.api.hub.geosphere.at/v1/timeseries/historical/inca-v1-1h-1km?parameters=T2M,TD2M,UU,VV,GL,RR&start=${von}T00:00&end=${bis}T23:00&output_format=geojson&${P.map(([, , p]) => `lat_lon=${p.lat.toFixed(4)},${p.lon.toFixed(4)}`).join("&")}`), O = [];
const W = ["temperature_2m", "dew_point_2m", "wind_speed_10m", "wind_direction_10m", "shortwave_radiation", "precipitation"].map((n) => `${n}_previous_day1`);
for (let a = 0; a < P.length; a += 3) { const Q = P.slice(a, a + 3); O.push(...[await lies(`https://previous-runs-api.open-meteo.com/v1/forecast?latitude=${Q.map((p) => p[2].lat.toFixed(4))}&longitude=${Q.map((p) => p[2].lon.toFixed(4))}&models=icon_d2&wind_speed_unit=ms&timezone=GMT&start_date=${von}&end_date=${bis}&hourly=${W}`)].flat()); }
const F = { "Temperatur °C": {}, "Taupunkt °C": {}, "Wind km/h": {} }, basis = [], tage = new Map(), dazu = (k, o, v) => (F[k][o] ??= []).push(v), mittel = (L) => L.reduce((a, b) => a + b, 0) / L.length, rang = (L, p) => [...L].sort((a, b) => a - b)[Math.floor(p * (L.length - 1))];
P.forEach(([g, ort, p], n) => {
  const f = I.features.reduce((a, b) => { const w = (q) => (q.geometry.coordinates[1] - p.lat) ** 2 + (q.geometry.coordinates[0] - p.lon) ** 2; return w(b) < w(a) ? b : a; }), X = f.properties.parameters, h = O[n].hourly, [T, TD, V, , S, R] = W.map((w) => h[w]);
  I.timestamps.forEach((t, i) => {
    const st = +t.slice(11, 13), a = X.T2M.data[i], b = T[i]; if (h.time[i].slice(0, 13) !== t.slice(0, 13)) throw new Error("Zeiten passen nicht zusammen"); if (st < 8 || st > 17 || a == null || b == null) return;
    dazu("Temperatur °C", ort, b - a); dazu("Taupunkt °C", ort, TD[i] - X.TD2M.data[i]); dazu("Wind km/h", ort, 3.6 * (V[i] - Math.hypot(X.UU.data[i], X.VV.data[i])));
    if (st >= 10 && st <= 15 && !(X.RR.data[i] > 0)) basis.push(125 * (b - TD[i] - a + X.TD2M.data[i]));
    const k = `${g}${ort}${t.slice(0, 10)}`, q = tage.get(k) ?? [0, 0, 0, 0, 0]; tage.set(k, q); q[0] += X.GL.data[i] || 0; q[1] += S[i]; q[2] += X.RR.data[i] || 0; q[3] += R[i]; q[4]++;
  });
});
const zeile = (n, L, k = 1) => { const B = L.map(Math.abs); console.log(`${n.padEnd(28)} im Mittel ${mittel(L).toFixed(k).padStart(6)}   mittlerer Betrag ${mittel(B).toFixed(k).padStart(5)}   80 % unter ${rang(B, 0.8).toFixed(k)}`); };
for (const [k, o] of Object.entries(F)) for (const [ort, L] of Object.entries(o)) zeile(`${k}, ${ort}`, L); zeile("Basis m (trocken, 10–15 UTC)", basis, 0);
const G = [...tage.values()].filter((v) => v[4] === 10), s = G.filter((v) => v[0] > 800).map((v) => Math.abs(v[1] - v[0]) / v[0] * 100), z = (a, b) => G.filter((v) => v[2] >= 1 === a && v[3] >= 1 === b).length;
console.log(`Sonne je Tag: Median ${rang(s, 0.5).toFixed(0)} % daneben, 80 % unter ${rang(s, 0.8).toFixed(0)} %\nRegen ab 1 mm: getroffen ${z(true, true)}, verpasst ${z(true, false)}, falscher Alarm ${z(false, true)}, trocken richtig ${z(false, false)} → ${((z(true, true) + z(false, false)) / G.length * 100).toFixed(0)} % der ${G.length} Tage richtig`);
