// flugdatei.js – Flüge aufzeichnen, als IGC-Datei schreiben und lesen, auswerten. Ohne three.js und ohne Seite (läuft auch in Node).
//
// IGC ist das Format der Vereinsgeräte: eine Zeile je Sekunde (B-Satz: Uhrzeit UTC, Ort, Druckhöhe, GPS-Höhe) und im I-Satz angemeldete Zusatzfelder.
// Benutzt werden die genormten Kürzel FXA, LAD, LOD (Nachkommastellen des Orts), GSP, TRT, TAS, HDT, WDI, WSP. Was die Norm nicht kennt (Vario,
// Höhe über Grund, Bremsen, Gas, Klapper, Autopilot), steht in Bemerkungszeilen „LGSM“; andere Programme überlesen sie.
// Die Datei ist als Simulation gekennzeichnet und trägt keine Unterschrift (G-Satz): Für Wettbewerbe taugt sie nicht, und das soll so sein.
//
// Ein Flug ist hier immer: { kopf: { pilot, schirm, ort, tag (ms UTC, 0 Uhr), sim, versatz (Stunden Ortszeit gegen UTC) }, n, t (s UTC, läuft über
// Mitternacht weiter), lat, lon, h (GPS-Höhe), hd (Druckhöhe), k: { Feldname: Werte } } – Zahlenreihen gleicher Länge.
const RAD = Math.PI / 180, klemme = (v, a, b) => Math.min(b, Math.max(a, v)), rund = (v) => Math.round(v) || 0;
const nn = (v, n) => String(Math.max(0, Math.min(10 ** n - 1, rund(v)))).padStart(n, "0"), text = (s) => String(s ?? "").replace(/[\r\n]+/g, " ").replace(/[^\x20-\x7eäöüÄÖÜßéèàçôñáíóú–·]/g, "").slice(0, 80);

/** Felder, die es nur in der Simulation gibt (LGSM-Zeilen): Name, Faktor beim Schreiben */
const EIGEN = [["vario", 100], ["agl", 1], ["bremseL", 100], ["bremseR", 100], ["gas", 100], ["klapp", 100], ["auto", 1]];
export const FELDER = ["vario", "agl", "fahrt", "grund", "spur", "kurs", "windAus", "wind", "bremseL", "bremseR", "gas", "klapp", "auto"];

/** Schreibt den laufenden Flug mit, ein Eintrag je Sekunde Flugzeit */
export class Flugschreiber {
  /** kopf: siehe oben; uhr: Ortszeit beim Start in Stunden; zuGeo(x, z) → { lat, lon } */
  constructor(kopf, uhr, zuGeo) { this.kopf = kopf; this.t0 = (uhr - kopf.versatz) * 3600; this.zuGeo = zuGeo; this.t = []; this.lat = []; this.lon = []; this.h = []; this.x = []; this.z = []; this.k = Object.fromEntries(FELDER.map((f) => [f, []])); this.naechste = 0; }
  get n() { return this.t.length; }
  /** t: Flugzeit (s), p: Ort in der Welt, w: Werte (Fahrt und Grund in m/s, Kurs in Grad, Wind als Vektor, wohin er weht); jetzt: auch außer der Reihe (Landung) */
  nimm(t, p, w, jetzt = false) {
    if (t < this.naechste && !jetzt || this.n && this.t0 + t <= this.t[this.n - 1]) return; this.naechste = Math.floor(t) + 1;
    const g = this.zuGeo(p.x, p.z), k = this.k, wv = Math.hypot(w.wind.x, w.wind.z);
    this.t.push(this.t0 + t); this.lat.push(g.lat); this.lon.push(g.lon); this.h.push(p.y); this.x.push(p.x); this.z.push(p.z);
    k.vario.push(w.vario); k.agl.push(w.agl); k.fahrt.push(w.fahrt); k.grund.push(w.grund); k.spur.push(w.spur); k.kurs.push(w.kurs); k.windAus.push(wv > 0.1 ? (Math.atan2(-w.wind.x, w.wind.z) / RAD + 360) % 360 : 0); k.wind.push(wv);
    k.bremseL.push(w.bremseL); k.bremseR.push(w.bremseR); k.gas.push(w.gas); k.klapp.push(w.klapp); k.auto.push(w.auto ? 1 : 0);
  }
  alsFlug() { return { kopf: { ...this.kopf }, n: this.n, t: Float64Array.from(this.t), lat: Float64Array.from(this.lat), lon: Float64Array.from(this.lon), h: Float32Array.from(this.h), hd: Float32Array.from(this.h), k: Object.fromEntries(FELDER.map((f) => [f, Float32Array.from(this.k[f])])) }; }
}

const zeitText = (s) => { const q = ((rund(s) % 86400) + 86400) % 86400; return nn(Math.floor(q / 3600), 2) + nn(Math.floor(q / 60) % 60, 2) + nn(q % 60, 2); };
function winkelText(w, stellen, plus, minus) {                                  // Grad + Minuten mit drei Nachkommastellen, dazu zwei weitere für LAD/LOD
  const e = Math.round(Math.abs(w) * 6000000), g = Math.floor(e / 6000000), m = e - g * 6000000;
  return { haupt: nn(g, stellen) + nn(Math.floor(m / 100), 5) + (w < 0 ? minus : plus), rest: nn(m % 100, 2) };
}
const hoeheText = (h) => { const r = klemme(rund(h), -999, 99999); return r < 0 ? "-" + nn(-r, 4) : nn(r, 5); };

/** Flug → IGC-Text */
export function schreibeIGC(f) {
  const z = [], K = f.kopf, d = new Date(K.tag), k = f.k; let b = 36;
  z.push("AXGSGleitschirm-Simulation", `HFDTEDATE:${nn(d.getUTCDate(), 2)}${nn(d.getUTCMonth() + 1, 2)}${nn(d.getUTCFullYear() % 100, 2)},01`, "HFFXA010", `HFPLTPILOTINCHARGE:${text(K.pilot)}`, "HFCM2CREW2:NIL", `HFGTYGLIDERTYPE:${text(K.schirm)}`, "HFGIDGLIDERID:SIMULATION",
    "HFDTMGPSDATUM:WGS84", "HFRFWFIRMWAREVERSION:1", "HFRHWHARDWAREVERSION:keine (Simulation)", "HFFTYFRTYPE:Gleitschirm-Simulation, KEIN ECHTER FLUG", "HFGPSRECEIVER:keiner (Simulation)", "HFPRSPRESSALTSENSOR:keiner (Simulation)", `HFSITSITE:${text(K.ort)}`, `HFTZNTIMEZONE:${K.versatz}`);
  const da = (n) => k[n] && k[n].length === f.n, felder = [["FXA", 3, () => "001"], ["LAD", 2, null], ["LOD", 2, null]];
  for (const [kz, n, fak] of [["GSP", "grund", 3.6], ["TRT", "spur", 1], ["TAS", "fahrt", 3.6], ["HDT", "kurs", 1], ["WDI", "windAus", 1], ["WSP", "wind", 3.6]]) if (da(n)) felder.push([kz, 3, (i) => nn(kz === "GSP" || kz === "TAS" || kz === "WSP" ? k[n][i] * fak : rund(k[n][i]) % 360, 3)]);
  z.push("I" + nn(felder.length, 2) + felder.map(([kz, l]) => { const s = nn(b, 2) + nn(b + l - 1, 2) + kz; b += l; return s; }).join(""));
  const eigen = EIGEN.filter(([n]) => da(n)); if (eigen.length) z.push(`LGSMFELDER:${eigen.map(([n, f]) => `${n}*${f}`).join(",")}`);
  let alt = -1;
  for (let i = 0; i < f.n; i++) {
    const s = rund(f.t[i]); if (s === alt) continue; alt = s;
    const la = winkelText(f.lat[i], 2, "N", "S"), lo = winkelText(f.lon[i], 3, "E", "W");
    z.push(`B${zeitText(s)}${la.haupt}${lo.haupt}A${hoeheText(f.hd[i])}${hoeheText(f.h[i])}` + felder.map(([kz, , g]) => (kz === "LAD" ? la.rest : kz === "LOD" ? lo.rest : g(i))).join(""));
    if (eigen.length) z.push(`LGSM${eigen.map(([n, fak]) => rund(k[n][i] * fak)).join(",")}`);
  }
  return z.join("\r\n") + "\r\n";
}

/** IGC-Text → Flug. Nimmt auch, was echte Geräte schreiben: alte und neue Datumszeile, fehlende GPS-Höhe, Aussetzer, Mitternacht. Wirft bei Unlesbarem */
export function liesIGC(inhalt) {
  const kopf = { pilot: "", schirm: "", ort: "", tag: null, sim: false, versatz: null }, T = [], LA = [], LO = [], HG = [], HD = [], ext = [], X = {}, eigen = [], E = {}; let plus = 0, alt = null, letzte = false;
  const wert = (z) => z.slice(z.indexOf(":") + 1).trim();
  for (const roh of String(inhalt).split(/\r?\n/)) {
    const z = roh.trimEnd(), a = z[0];
    if (a === "B" && z.length >= 35) {
      letzte = false; const s = +z.slice(1, 3) * 3600 + +z.slice(3, 5) * 60 + +z.slice(5, 7); let la = +z.slice(7, 9) + +z.slice(9, 14) / 60000, lo = +z.slice(15, 18) + +z.slice(18, 23) / 60000;
      if (!(s >= 0) || !(la <= 90) || !(lo <= 180) || la === 0 && lo === 0) continue;
      const e = {}; for (const [n, von, bis] of ext) { const q = z.slice(von - 1, bis); if (/^-?\d+$/.test(q)) e[n] = +q; }
      if (e.LAD != null) la += e.LAD / 60000 / 10 ** ext.find((q) => q[0] === "LAD")[3]; if (e.LOD != null) lo += e.LOD / 60000 / 10 ** ext.find((q) => q[0] === "LOD")[3];
      if (alt !== null && s < alt - 43200) plus += 86400; const t = s + plus; if (T.length && t <= T.at(-1)) continue; alt = s;
      T.push(t); LA.push(z[14] === "S" ? -la : la); LO.push(z[23] === "W" ? -lo : lo); HD.push(+z.slice(25, 30) || 0); HG.push(z[24] === "V" ? NaN : +z.slice(30, 35) || 0); letzte = true;
      for (const [n] of ext) (X[n] ??= new Array(T.length - 1).fill(NaN)).push(e[n] ?? NaN);
      for (const [n] of eigen) E[n].push(NaN);
    } else if (a === "I") { const n = +z.slice(1, 3) || 0; for (let i = 0; i < n; i++) { const q = z.slice(3 + i * 7, 10 + i * 7), von = +q.slice(0, 2), bis = +q.slice(2, 4); if (q.length === 7 && von >= 36 && bis >= von) ext.push([q.slice(4), von, bis, bis - von + 1]); } }
    else if (a === "H") {
      const c = z.slice(2, 5), d = z.match(/^H.DTE(?:DATE:?)?\s*(\d\d)(\d\d)(\d\d)/); if (d) kopf.tag = Date.UTC(+d[3] + (+d[3] > 79 ? 1900 : 2000), d[2] - 1, +d[1]);
      else if (c === "PLT") kopf.pilot = wert(z); else if (c === "GTY") kopf.schirm = wert(z); else if (c === "SIT") { const o = wert(z); kopf.ort = /^(unbekannt|unknown|nil|none|n\/?a|not ?set|[-?. ]*)$/i.test(o) ? "" : o; } else if (c === "TZN") { const v = parseFloat(wert(z).replace(",", ".")); if (Math.abs(v) <= 14) kopf.versatz = v; }
      else if (c === "FTY" && /Gleitschirm-Simulation/.test(z)) kopf.sim = true;
    } else if (z.startsWith("LGSMFELDER:")) { for (const q of wert(z).split(",")) { const [n, f] = q.split("*"); if (FELDER.includes(n) && +f) { eigen.push([n, +f]); E[n] = new Array(T.length).fill(NaN); } } }
    else if (z.startsWith("LGSM") && letzte && eigen.length) { const v = z.slice(4).split(","); eigen.forEach(([n, f], i) => { E[n][T.length - 1] = +v[i] / f; }); }
  }
  const n = T.length; if (n < 2) throw new Error("Keine Flugpunkte gefunden – ist das eine IGC-Datei?");
  // Höhe: GPS, wo es sie gibt; Geräte ohne GPS-Höhe schreiben Nullen
  const gps = HG.filter((v) => v > 0).length > 0.5 * n, h = Float32Array.from(HG, (v, i) => (gps ? (v > 0 || v < 0 ? v : NaN) : HD[i])); for (let i = 0, l = h.find((v) => !Number.isNaN(v)) ?? 0; i < n; i++) { if (Number.isNaN(h[i])) h[i] = l; else l = h[i]; }
  const k = {}, setze = (ziel, q, f = 1) => { if (q && q.some((v) => !Number.isNaN(v))) k[ziel] = Float32Array.from(q, (v) => v * f); };
  setze("grund", X.GSP, 1 / 3.6); setze("spur", X.TRT); setze("fahrt", X.TAS, 1 / 3.6); setze("kurs", X.HDT); setze("windAus", X.WDI); setze("wind", X.WSP, 1 / 3.6); for (const [q] of eigen) setze(q, E[q]);
  kopf.tag ??= 0; if (kopf.versatz === null) kopf.versatz = Math.round(LO[0] / 15) + (kopf.tag && sommerzeit(kopf.tag) && LO[0] > -12 && LO[0] < 40 && LA[0] > 34 ? 1 : 0);
  return { kopf, n, t: Float64Array.from(T), lat: Float64Array.from(LA), lon: Float64Array.from(LO), h, hd: Float32Array.from(HD), k };
}
/** Europäische Sommerzeit an diesem Tag? (letzter Sonntag im März bis letzter Sonntag im Oktober) */
function sommerzeit(ms) { const d = new Date(ms), j = d.getUTCFullYear(), so = (m) => { const e = new Date(Date.UTC(j, m + 1, 0)); return e.getTime() - e.getUTCDay() * 864e5; }; return ms >= so(2) && ms < so(9); }

export const abstand = (la0, lo0, la1, lo1) => { const x = (lo1 - lo0) * Math.cos((la0 + la1) / 2 * RAD), y = la1 - la0; return 111194.9 * Math.hypot(x, y); };      // m, für Strecken bis einige 100 km genau genug

/**
 * Rechnet aus, was die Datei nicht enthält, und zählt zusammen. Ergänzt f.k um vario, grund, spur, gleit, weg (m seit Start), hoehe; setzt f.von und f.bis
 * (Abheben und Landen: echte Geräte laufen schon am Startplatz und noch auf der Landewiese; gezählt wird nur dazwischen) und f.wert:
 * { dauer, weg, hMax, hMin, gewinn, bestes (m/s über 20 s), schlechtestes, schnitt (km/h), kurbelZeit, kurbelSteigen, wertung }
 */
export function werteAus(f) {
  const { n, t, lat, lon, h, k } = f, weg = new Float32Array(n), kreis = f.kreist = new Uint8Array(n); f.von = 0; f.bis = n - 1; let s = 0; for (let i = 1; i < n; i++) { s += abstand(lat[i - 1], lon[i - 1], lat[i], lon[i]); weg[i] = s; } k.weg = weg;
  // Fenster: Index des ersten Punkts höchstens d Sekunden zurück bzw. voraus
  const fenster = (d) => { const a = new Int32Array(n), b = new Int32Array(n); let i0 = 0, i1 = 0; for (let i = 0; i < n; i++) { while (t[i] - t[i0] > d) i0++; while (i1 < n - 1 && t[i1 + 1] - t[i] <= d) i1++; a[i] = i0; b[i] = i1; } return [a, b]; };
  const [a3, b3] = fenster(3), [a10, b10] = fenster(10), ueber = (q, a, b, i) => (b[i] > a[i] ? (q[b[i]] - q[a[i]]) / (t[b[i]] - t[a[i]]) : 0);
  if (!k.vario) k.vario = Float32Array.from({ length: n }, (_, i) => ueber(h, a3, b3, i)); if (!k.grund) k.grund = Float32Array.from({ length: n }, (_, i) => ueber(weg, a3, b3, i));
  if (!f.kopf.sim) {                                                              // geflogen wird, solange 20 s lang mehr als 4,5 m/s über Grund zusammenkommen
    const [a20, b20] = fenster(20), luft = (i, j) => abstand(lat[i], lon[i], lat[j], lon[j]) / Math.max(5, t[j] - t[i]); let a = 0, b = n - 1; while (a < n - 1 && luft(a, b20[a]) < 4.5) a++; while (b > 0 && luft(a20[b], b) < 4.5) b--; if (t[b] - t[a] > 30) { f.von = a; f.bis = b; }
    const w0 = weg[f.von]; for (let i = 0; i < n; i++) weg[i] -= w0;
  }
  const { von, bis } = f, roh = new Float32Array(n); let dreh = 0; for (let i = 0; i < n; i++) { const a = a3[i], b = b3[i]; roh[i] = Math.atan2((lon[b] - lon[a]) * Math.cos(lat[i] * RAD), lat[b] - lat[a]) / RAD; }
  if (!k.spur) k.spur = Float32Array.from(roh, (v) => (v + 360) % 360);
  const auf = new Float32Array(n); for (let i = 1; i < n; i++) { dreh += ((roh[i] - roh[i - 1] + 540) % 360 + 360) % 360 - 180; auf[i] = dreh; } const [a15, b15] = fenster(15); for (let i = 0; i < n; i++) kreis[i] = Math.abs(auf[b15[i]] - auf[a15[i]]) > 300 ? 1 : 0;
  k.gleit = Float32Array.from({ length: n }, (_, i) => { const ab = h[a10[i]] - h[b10[i]], w = weg[b10[i]] - weg[a10[i]]; return kreis[i] || ab < 2 ? NaN : Math.min(40, w / ab); }); k.hoehe = h;
  let gew = 0, tief = h[von], hoch = h[von], hMax = -1e9, hMin = 1e9, best = 0, schlecht = 0, kz = 0, ks = 0;
  for (let i = von; i <= bis; i++) { hMax = Math.max(hMax, h[i]); hMin = Math.min(hMin, h[i]); const v = ueber(h, a10, b10, i); best = Math.max(best, v); schlecht = Math.min(schlecht, v); if (i > von && kreis[i]) { kz += t[i] - t[i - 1]; ks += h[i] - h[i - 1]; } if (h[i] > hoch) hoch = h[i]; else if (h[i] < hoch - 8) { gew += Math.max(0, hoch - tief); tief = hoch = h[i]; } if (h[i] < tief) { tief = hoch = h[i]; } } gew += Math.max(0, hoch - tief);      // Höhengewinn: Zacken unter 8 m zählen nicht
  const dauer = t[bis] - t[von], luft = weg[bis]; f.wert = { dauer, weg: luft, hMax, hMin, gewinn: gew, bestes: best, schlechtestes: schlecht, schnitt: dauer > 0 ? luft / dauer * 3.6 : 0, kurbelZeit: kz, kurbelSteigen: kz > 20 ? ks / kz : NaN, wertung: wertung(f) };
  return f;
}

/** Strecke über höchstens drei Wendepunkte und das größte Dreieck (Lücke zwischen Anfang und Ende höchstens 20 % des Umfangs, sie wird abgezogen) */
export function wertung(f, stuetzen = 170) {
  const { lat, lon, von = 0, bis = f.n - 1 } = f, n = bis - von + 1, m = Math.min(n, stuetzen), I = Array.from({ length: m }, (_, i) => von + Math.round(i * (n - 1) / (m - 1))), c = Math.cos(lat[von] * RAD) * 111.1949, X = I.map((i) => lon[i] * c), Y = I.map((i) => lat[i] * 111.1949), d = (a, b) => Math.hypot(X[a] - X[b], Y[a] - Y[b]);
  let B = new Float64Array(m); const V = []; for (let q = 0; q < 4; q++) { const N = new Float64Array(m), v = new Int32Array(m); for (let j = 0; j < m; j++) for (let i = 0; i <= j; i++) { const w = B[i] + d(i, j); if (w > N[j]) { N[j] = w; v[j] = i; } } B = N; V.push(v); }
  let e = 0; for (let j = 0; j < m; j++) if (B[j] > B[e]) e = j; const punkte = [e]; for (let q = 3; q >= 0; q--) punkte.unshift(V[q][punkte[0]]);
  const frei = { km: B[e], punkte: punkte.map((i) => I[i]) };
  // kleinste Lücke zwischen einem Punkt bis a und einem ab c
  const L = new Float32Array(m * m).fill(1e9); for (let a = 0; a < m; a++) for (let q = m - 1; q >= a; q--) L[a * m + q] = Math.min(d(a, q), a ? L[(a - 1) * m + q] : 1e9, q < m - 1 ? L[a * m + q + 1] : 1e9);
  let drei = { km: 0 }, fai = { km: 0 };
  for (let a = 0; a < m - 2; a++) for (let q = a + 2; q < m; q++) { const l = L[a * m + q], ac = d(a, q); for (let b = a + 1; b < q; b++) { const ab = d(a, b), bc = d(b, q), u = ab + bc + ac; if (l > 0.2 * u) continue; const w = u - l; if (w > drei.km) drei = { km: w, punkte: [I[a], I[b], I[q]] }; if (w > fai.km && Math.min(ab, bc, ac) >= 0.28 * u) fai = { km: w, punkte: [I[a], I[b], I[q]] }; } }
  return { frei, dreieck: drei, fai };
}
