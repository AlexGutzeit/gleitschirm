// atmosphaere.js – die Luft um den Piloten: setzt Strömungsfeld, Hangwindschicht, Thermikschläuche, Bodenreibung und Turbulenz zusammen.
// Ohne three.js (läuft auch in Node).
//
// luft(p, t) liefert den Wind in Weltachsen (x = Ost, y = oben, z = Süd). Das Flugmodell ruft sie je Rechenschritt für jedes Flügelstück
// auf (≈ 7500-mal je Sekunde): Was sich über wenige Meter nicht ändert (Feld, Boden, Hang), wird je Zeitpunkt nur einmal gerechnet;
// Schläuche und Turbulenz gelten je Punkt, damit sie über die Spannweite verschieden wirken (Klapper, Zug am Innenflügel).
//
// Aufbau (Einzelheiten in kern/luft/)
//  schichtung.js  Tagesgang: Temperatur, Mischungsschicht, Kondensationsniveau, Höhenwind, Antrieb des Talwinds
//  umgebung.js    Gelände, Bodenart und Talachsen rund um den Piloten (12 × 12 km)
//  feld.js        massetreues 3D-Windfeld mit Hangwind, Talwind, Lee und den Fußpunkten der Thermik; alle zwei Minuten neu
//  bart.js        jeder Schlauch als Auftriebsfahne: Stärke, Durchmesser, Obergrenze
//  turbulenz.js   Wirbel aller Größen nach Kolmogorow
//  schauer.js     Überentwicklung: Schauerzellen mit Regen, Kaltluftausfluss, gehobener Warmluft und Folgezellen (nur bei labiler Lage)
//
// Der Schlauch ist eine Stromfunktion ψ(r, z, t) = V·e/(2π)·F(r/R). Daraus folgen Aufwind w = ∂ψ/∂r / r und Zustrom u_r = −∂ψ/∂z / r
// aus derselben Größe: Was oben aufsteigt, wird unten und seitlich angesaugt, ringsum sinkt es. (Für den senkrechten Schlauch stimmt die Bilanz
// genau; die Neigung mit dem Wind verschiebt nur die Schnitte gegeneinander, das kostet an der Flanke wenige Prozent je Sekunde.)
// e(z, t) ist der Puls: Die warme Luft löst sich in Schüben, deren Kopf mit rund der halben Kerngeschwindigkeit steigt. Unter dem Ende
// eines Schubs „ist der Bart aus“, während er weiter oben noch zieht; am Kopf quillt die Luft auseinander.
import { zufall, klemme, glatt, mix } from "./mathe.js";
import { eingabe, fernEingabe, fernOrt } from "./luft/umgebung.js";
import { rechneFeld, rechneFern } from "./luft/feld.js";
import { DZB } from "./luft/bart.js";
import { baueSchauer } from "./luft/schauer.js";
import { G, CP, RHO } from "./luft/schichtung.js";
import { turbulenzWuerfel, lesTurbulenz, WUERFEL } from "./luft/turbulenz.js";
import { kronenhoehe } from "./umfeld.js"; import { baueHindernisse, baueKanten, LEER } from "./luft/hindernis.js";

const ZELLE_FEIN = 3.5, ZELLE_GROB = 26, ZELLE_SCHARF = 1.1;      // Meter je Würfelzelle: Wirbel von 7 bis 220 m und von 55 bis 1700 m
const BLENDE = 25, ALTER = 120, WEG = 1700;     // s Überblendung, s bis zur Neuberechnung, m vom Feldmittelpunkt
const LEBEN_FEIN = 18, LEBEN_GROB = 110, LEBEN_SCHARF = 9;        // s, nach denen ein Wirbelmuster durch ein neues abgelöst ist (10–40-m-Wirbel leben Sekunden bis Zehntelminuten)
// dasselbe in Runden: Wer 20 bis 50 m hinter einem Freund fliegt, trifft nach 2 bis 5 s auf denselben Wirbel (Umdrehzeit eines 40-m-Rotors mit 2–3 m/s: 13–20 s). Geprüft mit test/treffen.mjs und test/hintereinander.mjs
const RUNDE_FEIN = 30, RUNDE_GROB = 80, RUNDE_SCHARF = 20;
const RAND = 1.65;                              // Radius des Abwindrings (in Kernradien)
let WUERFEL_DATEN = null;
// Lage der Würfel: krumm gedreht, damit kein Kurs nach einer Kantenlänge (224 m) wieder dieselben Böen trifft
const drehung = (gier, kipp) => { const c = Math.cos(gier), s = Math.sin(gier), k = Math.cos(kipp), l = Math.sin(kipp); return [c, 0, s, l * s, k, -l * c, -k * s, l, k * c]; };
const ROTOR = 0.29, BARTRAND = 0.11;            // Streuung der scharfen Wirbel: Anteil am Wind in der Scherschicht, Anteil am Steigen des Barts bei 4 m/s (schwächere: weniger, ab 5 m/s gleicher Anteil)
const D_FEIN = drehung(31.7 / 57.2958, 17 / 57.2958), D_GROB = drehung(-36.9 / 57.2958, 0), D_SCHARF = drehung(58.3 / 57.2958, -23 / 57.2958);

const streu = (a, b, c = 0) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); h ^= h >>> 16; return (h >>> 0) / 4294967296; };

/** Hintergrund-Arbeiter (Browser) oder Direktaufruf (Node, oder wenn der Arbeiter nicht startet) */
function rechenwerk() {
  let w = null, nr = 0, aus = false; const offen = new Map();
  const direkt = (E) => new Promise((ok) => setTimeout(() => ok(E.fern === true ? rechneFern(E) : rechneFeld(E)), 0));
  const starte = () => {
    if (typeof Worker === "undefined" || typeof window === "undefined") return;
    try {
      w = new Worker(new URL("./luft/arbeiter.js", import.meta.url), { type: "module" });
      w.onmessage = ({ data }) => { const a = offen.get(data.nr); offen.delete(data.nr); if (data.f) a?.ok(data.f); else { console.warn("Strömungsfeld:", data.fehler); a?.nein(new Error(data.fehler)); } };
      w.onerror = (e) => { console.warn("Luft-Arbeiter startet nicht, rechne im Vordergrund:", e.message); w = null; for (const a of offen.values()) direkt(a.E).then(a.ok, a.nein); offen.clear(); };
    } catch { w = null; }
  };
  starte();
  // nach ende() bleibt liegen, was noch unterwegs war (sonst rechnete es im Vordergrund zu Ende); wird die Luft doch noch gebraucht, startet wieder() neu
  return { rechne: (E) => (w ? new Promise((ok, nein) => { offen.set(++nr, { ok, nein, E }); w.postMessage({ nr, E }); }) : aus ? new Promise(() => {}) : direkt(E)), wieder() { if (!aus) return false; aus = false; starte(); return true; }, ende() { if (w) aus = true; w?.terminate(); w = null; offen.clear(); } };
}

/**
 * hoehen, daten: Gelände (Hoehen) und Luftkarten (Luftdaten); uhr: Ortszeit beim Start (h)
 * wahl: { jahr, monat, tag, thermik (Luftmasse 0,6…1,3), wind (m/s am Startplatz), windRichtung (°), bezugHoehe (m), schneePlus, turbulenz,
 *         labil (0 stabil, 1 einzelne Schauer, 2 gewittrig), schauerSeed }
 * gemeinsam: { uhr0, stellen, melde, jetzt } für Runden mit mehreren Rechnern. Jeder rechnet seine Umgebung selbst, und trotzdem fliegen alle in derselben Luft:
 *  Die Felder liegen in festen Kacheln von 4 km (an den Grenzen weich überblendet) und entstehen zu festen Zeiten (alle 120 s ab uhr0, der Uhrzeit bei
 *  Rundenbeginn). Ein Feld hängt nur von Kachel und Zeitstufe ab, nie davon, wer wann eingestiegen oder woher gekommen ist:
 *  - Alle zehn Minuten entsteht je Kachel ein Vorlauf (Feld ohne Wolkenschatten). Aus ihm kommen die Ablösestellen dieser zehn Minuten und die Wolken, deren Schatten
 *    die Felder bekommen – nicht aus dem vorigen Feld, das ein Späteinsteiger nicht hat.
 *  - Damit Bärte über die zehn Minuten hinaus und über Kachelgrenzen dieselben bleiben, meldet jeder neue Ablösestellen allen (stellen: Kennung → { id, x, z, h, umkehr,
 *    stufe, takt }; die Kennung folgt aus dem Ort). Jede trägt die Stufe, nach der sie gilt: erst, wenn sie bei allen angekommen ist, bevor irgendwer die nächste rechnet.
 *  flott: nur für Prüfungen, 0 = rechnen wie ein langsames Gerät; jetzt(): Sekunden seit Rundenbeginn (ohne Angabe: aus der Flugzeit)
 */
import { packe, lies as liesWolken } from "./wolkenliste.js";
export function baueAtmosphaere({ hoehen, daten, wahl, uhr, seed = 7, gitter = {}, gemeinsam = null, umfeld = null }) {
  const W = { thermik: 1, wind: 3, windRichtung: 315, bezugHoehe: 1500, turbulenz: 1, schneePlus: 0, monat: 6, labil: 0, ...wahl };
  const schauer = baueSchauer({ hoehen, wahl: W, seed: W.schauerSeed ?? seed }), tagesZeit = (t) => uhr * 3600 + t;
  const zz = zufall(seed), werk = rechenwerk(); WUERFEL_DATEN ??= turbulenzWuerfel(5);
  const T = WUERFEL_DATEN, hinder = umfeld ? baueHindernisse(umfeld) : null, kante = baueKanten(hoehen);
  let jetzt = null, alt = null, wechselAb = 0, laeuft = null, tag = null, naechsteId = 1, zeit = 0, feldNr = 0;
  const uhrBei = (t) => uhr + t / 3600, G0 = gemeinsam, rundenZeit = (t) => (G0 ? (uhr - G0.uhr0) * 3600 + t : t), stufeBei = (t) => Math.max(0, Math.floor(rundenZeit(t) / ALTER + 1e-7));      // (1e-7: beim Wechsel der Stufe rundet sonst jedes Gerät anders)

  // ------------------------------------------------------------------ Feld holen und einwechseln
  // Zwei Stufen: Ein grobes Fernfeld (48 km) sagt, wie der Wind um die Berge ringsum hierher strömt; es gilt für 6 km und eine halbe Stunde
  let fernDa = null; const fernLager = new Map(), fernfeld = async (x, z, h) => { const o = fernOrt(x, z), s = Math.floor(h * 2) / 2, key = `${o.cx},${o.cz},${s}`; const da = fernLager.get(key); if (da) { fernDa = da; return da.f; } let f = null; try { const E = await fernEingabe({ H: hoehen, x, z, uhr: s + 0.25, wahl: W }); f = E && await werk.rechne(E); } catch (e) { console.warn("Fernfeld:", e.message); } fernDa = { key, f }; fernLager.set(key, fernDa); if (fernLager.size > (G0 ? 9 : 1)) fernLager.delete(fernLager.keys().next().value); return f; };      // in Runden brauchen die Nachbarkacheln mehrere
  /** runde: { stufe, vorher, davor } in gemeinsamen Runden (Zeitstufe, Ablösestellen, Feld mit den Wolken für die Schatten oder null) */
  const durchatmen = typeof window === "undefined" ? () => {} : () => new Promise((r) => setTimeout(r));      // im Browser: zwischen den Blöcken darf das Bild dazwischen
  let gerechnet = 0;      // Felder bisher: In einem Auftrag stecken bis zu drei (samt Vorläufen), und gemessen wird die Zeit je Feld
  async function neuesFeld(x, z, t, runde = null) {
    const stufe = runde ? runde.stufe : null, h = runde ? G0.uhr0 + stufe * ALTER / 3600 : uhrBei(t), davor = runde ? runde.davor : jetzt; if (runde) t = stufe * ALTER - rundenZeit(0);
    const vorher = runde ? runde.vorher : jetzt && jetzt.baerte.map((b) => ({ x: b.x, z: b.z, h: b.h, id: b.id, umkehr: b.umkehr }));
    const schattenDa = schattenZeit(h * 3600, davor); await durchatmen();
    const E = await eingabe({ H: hoehen, daten, x, z, uhr: h, wahl: W, vorher, wolkenZeit: schattenDa, fern: await fernfeld(x, z, h), ...gitter }), ecken = E.ecken, stand = { ...E.stand };
    delete stand.thetaTab; if (runde) { E.frisch = true; E.knapp = !!runde.knapp; }
    await durchatmen(); const f = await werk.rechne(E); gerechnet++;
    f.ecken = ecken; f.stand = stand; f.mx = f.x0 + f.n * f.dx / 2; f.mz = f.z0 + f.n * f.dx / 2; f.t = t; f.stufe = stufe; f.heim = runde && { x, z }; f.y1 = f.y0 + f.ny * f.dy;
    f.wStern = Math.cbrt(Math.max(0, G / 288 * f.mittelH * Math.max(200, stand.zi - stand.zb) / (RHO * CP)));
    f.tag = E.tag; f.sprung = sprung(E.tag, stand.zi, stand.stunde);
    const neu = [], takte = runde && new Map(vorher.map((v) => [v.id, v.takt])); for (const b of f.baerte) schlauchFertig(b, f, neu, takte); if (neu.length) G0.melde?.(neu); if (runde) halteFest(f);
    if (!runde) { const block = Math.floor((h * 3600 - BLOCK0) / BLOCKZEIT), da = new Map(jetzt ? jetzt.baerte.map((b) => [b.id, b.anker]) : []); for (const b of f.baerte) if (b.wolke) { b.anker = (da.get(b.id) || []).filter((a) => a.block >= block - 2); if (b.anker.at(-1)?.block !== block) b.anker.push(ankerVon(b, f, block)); } }
    return f;
  }
  // Windunterschied (m/s) über die Obergrenze der Mischungsschicht hinweg: dort schert und ruckelt es
  const sprung = (tg, zi, h) => { const o = tg.hoehenwind(zi + 75, zi, h), u = tg.hoehenwind(zi - 75, zi, h); return Math.hypot(o.x - u.x, o.z - u.z); };
  // Zeit von Schub zu Schub: Die Luft braucht zi/w*, um die Mischungsschicht einmal zu durchlaufen (Deardorff), so lange dauert auch das Nachfüllen: morgens
  // flache Schicht, kurze schnelle Blasen (≈ 7 min), mittags 8–15 min (Georgii maß 12–15), gegen Abend lange, ruhige Schübe. Streuung und Grenzen [A]; Wind zerhackt
  const takt = (b, f, zufall) => (b.umkehr ? 40000 : klemme(Math.max(200, f.stand.zi - f.stand.zb) / Math.max(0.3, f.wStern) * mix(0.65, 1.5, zufall), 280, 1500) * (0.8 + 0.4 * b.anteil) * (0.5 + 0.5 * f.ruhig));
  function schlauchFertig(b, f, neu, takte) {
    if (G0) {
      b.id ??= Math.floor(streu(Math.round(b.x), Math.round(b.z), seed + (b.umkehr ? 7919 : 0)) * 4294967296);
      // Der Takt steht mit der Ablösestelle fest. Ist sie neu, zählt der aus diesem Feld, auch wenn ihn ein anderer schon anders gemeldet hat: Den kennen noch nicht alle
      b.takt = takte.get(b.id) ?? takt(b, f, streu(b.id, 11)); b.phase = phaseZu(b);
      // gemeldet wird nur, was in der eigenen Kachel oder knapp daneben steht; der weite Rand des Felds (bis 4 km) bläht sonst die Liste auf und wirkt hier auf niemanden
      if (!G0.stellen.has(b.id) && !(f.heim && Math.max(Math.abs(b.x - f.heim.x), Math.abs(b.z - f.heim.z)) > KACHEL / 2 + 1000)) { const s = { id: b.id, x: +b.x.toFixed(2), z: +b.z.toFixed(2), h: +b.h.toFixed(2), umkehr: !!b.umkehr, stufe: Math.max(f.stufe, giltNach()) + (f.heim && Math.max(Math.abs(b.x - f.heim.x), Math.abs(b.z - f.heim.z)) <= KACHEL / 2 ? 0 : 1), takt: b.takt }; if (G0.halte) s.bis = s.stufe + LEBEN; G0.stellen.set(b.id, s); neu.push(s); }
      return laufzeit(b);
    }
    // bekannter Schlauch (feld.js reicht seine Kennung durch) oder der nächste in 150 m: gleicher Takt, gleiche Eigenheiten
    let best = null, d0 = 150; if (jetzt) for (const a of jetzt.baerte) { if (a.id === b.id) { best = a; break; } if (b.id !== undefined || a.umkehr !== b.umkehr || f.baerte.some((c) => c.id === a.id)) continue; const d = Math.hypot(a.x - b.x, a.z - b.z); if (d < d0) { d0 = d; best = a; } }
    if (best) { b.id = best.id; b.takt = best.takt; b.phase = best.phase; }
    else { b.id = naechsteId++ + seed * 1000; b.takt = takt(b, f, zz()); b.phase = b.frisch > 0.3 ? -((uhr * 3600 + f.t) % b.takt) : zz() * (b.umkehr ? 0.4 : 1) * b.takt; }      // ein Wolkenschatten hat ihn eben ausgelöst: Der erste Schub beginnt jetzt
    laufzeit(b);
  }
  const phaseZu = (b) => streu(b.id, 12) * (b.umkehr ? 0.4 : 1) * b.takt;
  function laufzeit(b) {                                         // des Kopfs bis in jede Höhe
    b.lauf = new Float32Array(b.n); for (let k = 1; k < b.n; k++) b.lauf[k] = b.lauf[k - 1] + DZB / Math.max(0.7, 0.55 * 0.5 * (b.wk[k - 1] + b.wk[k]));
    b.wMax = 0; b.rMax = 0; for (let k = 0; k < b.n; k++) { if (b.wk[k] > b.wMax) b.wMax = b.wk[k]; if (b.R[k] > b.rMax) b.rMax = b.R[k]; }
  }
  /** vor dem Flug: erstes Feld um den Startplatz */
  async function bereite(p) {
    await schauer?.plane(p.x, p.z);
    if (G0) { await bereiteGemeinsam(p); return api; }
    jetzt = await neuesFeld(p.x, p.z, 0); if (!gitter.einmal && jetzt.baerte.some((b) => b.wolke)) jetzt = await neuesFeld(p.x, p.z, 0); tag = jetzt.tag;      // zweimal: Beim zweiten liegen die Wolkenschatten schon am Boden
    wechselAb = -BLENDE; feldNr++; return api; }
  function verwalten(p, t) {
    if (werk.wieder()) { laeuft = null; console.warn("Luft: Der Arbeiter war beendet und startet neu"); }
    zeit = t; schauer?.verwalten(p);
    if (alt && t - wechselAb > BLENDE) alt = null;
    if (G0) return verwalteGemeinsam(p, t);
    if (laeuft || !jetzt || alt) return;
    if (t - jetzt.t < ALTER && Math.hypot(p.x - jetzt.mx, p.z - jetzt.mz) < WEG) return;
    laeuft = neuesFeld(p.x, p.z, t).then((f) => { alt = jetzt; jetzt = f; tag = f.tag; wechselAb = zeit; feldNr++; }, (e) => { console.warn("Strömungsfeld:", e.message); jetzt.t = zeit; }).finally(() => { laeuft = null; });
    return laeuft;
  }

  // ------------------------------------------------------------------ gemeinsame Runde: feste Kacheln, feste Zeiten
  const KACHEL = 4000, SAUM = 300, VORAUS = 900, lager = new Map();        // m; lager: "i,j" → Felder dieser Kachel, neuestes zuerst
  const ringsum = [-1, 0, 1].flatMap((a) => [-1, 0, 1].map((b) => [a, b])), VORLAUF = 5, FRUEH = 60, FUNK = 10, vorlaeufe = new Map(), bilder = new Map(), fremd = new Map(), fremdVor = new Map();         // (fremd: Wolkenlisten von den Geräten der anderen, "i,j" → je Stufe, neueste zuerst; fremdVor: ebenso deren Vorläufe) Stufen je Vorlauf; s, die ein Feld vor seiner Zeit gerechnet wird; s, die eine Meldung höchstens unterwegs ist; "i,j,Block" → Vorlauf; "i,j" → Bärte der Nachbarkacheln je Stufe, neueste zuerst (nur für die Wolken, ohne die großen Gitter)
  /** letzte Stufe, für die eine eben gefundene Ablösestelle noch NICHT gilt: Mit der nächsten fängt jemand frühestens in FUNK Sekunden an, dann kennen sie alle. (Stellen außerhalb der eigenen Kachel eine Stufe später: Fanden zwei Kacheln dieselbe, geht die vor, in der sie liegt) */
  const giltNach = () => Math.floor(((G0.jetzt ? G0.jetzt() : rundenZeit(zeit)) + FRUEH + FUNK) / ALTER);
  /** Kacheln, die am Ort zählen: [Schlüssel, Gewicht, i, j]; an den Grenzen teilen sich zwei (an Ecken vier) die Luft. rand > 0: auch die, denen man nahe kommt */
  function kacheln(p, rand = 0) {
    const achse = (x) => { const c = Math.round(x / KACHEL), d = x - c * KACHEL, a = Math.abs(d), s = glatt(KACHEL / 2 - SAUM, KACHEL / 2 + SAUM, a), L = [[c, 1 - s]]; if (a > KACHEL / 2 - Math.max(SAUM, rand)) L.push([c + Math.sign(d), s]); return L; };
    const L = []; for (const [i, a] of achse(p.x)) for (const [j, b] of achse(p.z)) L.push([`${i},${j}`, a * b, i, j]); return L.sort((a, b) => b[1] - a[1]);
  }
  /** Alte Ablösestellen werden wieder vergessen (Alex, 01.01.2027), sonst wüchse die Liste mit jeder Stunde und jedem Kilometer: Eine Stelle gilt LEBEN Stufen (30 min). Steht ihr Bart dann noch, verlängert
   *  sie, wer seine Kachel rechnet. Die Verlängerung ordnet der Dienst an und wirkt erst nach dem bisherigen Ende, also lange nachdem alle sie kennen; so vergisst jeder dieselbe Stelle zur selben Sekunde */
  const LEBEN = 15, RECHTZEITIG = 9;
  function halteFest(f) {
    if (!G0.halte) return; const L = []; for (const b of f.baerte) { const s = G0.stellen.get(b.id); if (s && s.stufe < f.stufe && s.bis >= f.stufe && s.bis - f.stufe <= RECHTZEITIG && Math.max(Math.abs(b.x - f.heim.x), Math.abs(b.z - f.heim.z)) <= KACHEL / 2 + 150) L.push(b.id); }
    if (L.length) G0.halte(L, f.stufe + LEBEN);
  }
  let geraeumt = 0; function raeume(st) { if (st === geraeumt) return; geraeumt = st; for (const [id, s] of G0.stellen) if (s.bis < st - 2 * VORLAUF - 2) G0.stellen.delete(id); for (const M of [fremd, fremdVor]) for (const [k, F] of M) if (F[0].stufe < st - 2 * VORLAUF) M.delete(k); }      // Späteinsteiger rechnen noch den Vorlauf des Blocks davor
  /** bekannte Ablösestellen rund um das Feld aus früheren Zeitstufen, älteste zuerst (überall dieselbe Reihenfolge); mit der Sonne wandern sie 30 m je Stufe, höchstens 150 m */
  function bekannte(x, z, stufe) {
    return [...G0.stellen.values()].filter((s) => s.stufe < stufe && !(s.bis < stufe) && Math.abs(s.x - x) < 6500 && Math.abs(s.z - z) < 6500).sort((a, b) => a.stufe - b.stufe || a.id - b.id).map((s) => ({ x: s.x, z: s.z, h: s.h, id: s.id, umkehr: s.umkehr, takt: s.takt, weit: Math.min(150, 30 * (stufe - s.stufe)) }));
  }
  /** Kacheln zwei weiter im Luv: Von dort treiben Wolken in den zehn Minuten nach dem Abreißen bis über den Piloten */
  function luvwaerts(ci, cj) {
    const w = jetzt?.tag.hoehenwind(jetzt.stand.lcl + 150, jetzt.stand.zi, jetzt.stand.stunde), v = w ? Math.hypot(w.x, w.z) : 0, L = []; if (v < 2.5) return L;
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (Math.max(Math.abs(a), Math.abs(b)) === 2 && -(a * w.x + b * w.z) / v / Math.hypot(a, b) > 0.75) L.push([ci + a, cj + b]); return L;
  }
  let ruheBis = 0, feldzeit = 1; const flott = () => feldzeit < (gemeinsam?.flott ?? 5);      // s, die ein Feld auf diesem Gerät braucht (gemittelt); wer länger braucht, rechnet die Nachbarkacheln seltener
  async function vorlaufFuer(k, x, z, block) {
    const key = `${k},${block}`, da = vorlaeufe.get(key); if (da) return da;
    const stufe = block * VORLAUF, { stand, tag, baerte } = await neuesFeld(x, z, 0, { stufe, vorher: bekannte(x, z, stufe), davor: null, knapp: true }), v = { stufe, stand, tag, baerte };      // ohne die großen Gitter
    for (const q of vorlaeufe.keys()) if (+q.slice(q.lastIndexOf(",") + 1) < block - 1) vorlaeufe.delete(q); vorlaeufe.set(key, v); gibVorlauf(k, block); gibVorlauf(k, block + 1); return v;
  }
  /** ein Vorlauf oder ein älteres Bild, wie es eine Zeitstufe sieht: Bärte, deren Takt inzwischen alle kennen, mit diesem. (Sonst ist ein Gerät, das eine Nachbarkachel länger nicht gerechnet hat, bei
   *  5 s Unterschied im Takt nach 48 Schüben um Minuten verschoben, und seine Wolke steht einen Kilometer daneben.) Abgelaufene Stellen zählen nicht: Die vergisst nicht jeder zur selben Zeit */
  function sicht(v, stufe) {
    let s = v.sicht?.find((q) => q.zu === stufe); if (s) return s;
    s = { ...v, zu: stufe, sicht: null, neu: null, baerte: v.baerte.map((b) => { const q = G0.stellen.get(b.id); if (!q || q.stufe >= stufe || q.bis < stufe || q.takt === b.takt) return b; const c = { ...b, takt: q.takt }; c.phase = phaseZu(c); return c; }) }; v.sicht = [s, ...(v.sicht || [])].slice(0, 2); return s;
  }
  async function kachelfeld(k, i, j, stufe, t, knapp = false) {
    const x = i * KACHEL, z = j * KACHEL, v = sicht(await vorlaufFuer(k, x, z, Math.floor(stufe / VORLAUF)), stufe), hier = new Set(v.baerte.map((b) => b.id)), weit = 30 * (stufe - v.stufe);
    const vorher = [...v.baerte.map((b) => ({ x: b.x, z: b.z, h: b.h, id: b.id, umkehr: b.umkehr, takt: b.takt, weit })), ...bekannte(x, z, stufe).filter((s) => !hier.has(s.id))];
    const block = Math.floor(stufe / VORLAUF), Q = [[v, block]]; if (block > 0) Q.unshift([sicht(await vorlaufFuer(k, x, z, block - 1), stufe), block - 1]);      // Wolken, die im Block davor abgerissen sind
    setzeAnker(v, Q); const f = await neuesFeld(x, z, t, { stufe, vorher, davor: v, knapp }); richteAus(f, v); setzeAnker(f, Q); for (const b of f.baerte) if (b.wolke && !b.anker?.length) b.anker = [ankerVon(b, f, block)]; return f;
  }
  /** Schräglage und Laufzeit der Schläuche gelten zehn Minuten lang aus dem Vorlauf; nur der Fuß steht, wo ihn dieses Feld sieht. So schwebt eine Wolke auch dort am selben Platz, wo ein langsames Gerät
   *  bloß den Vorlauf kennt (vorher bis 640 m daneben), und die Säulen rücken alle zehn statt alle zwei Minuten */
  function richteAus(f, v) {
    const da = new Map(v.baerte.map((b) => [b.id, b])); for (const b of f.baerte) {
      const a = da.get(b.id); if (!a || a.n < 2) continue; const m = Math.min(a.n, b.n) - 1, dx = b.cx[0] - a.cx[0], dz = b.cz[0] - a.cz[0], x = b.cx[m], z = b.cz[m], l = b.lauf[m];
      for (let k = 0; k < b.n; k++) { const q = Math.min(k, m), g = Math.exp(-k * DZB / 200), oben = k > m; b.cx[k] = a.cx[q] + dx * g + (oben ? b.cx[k] - x : 0); b.cz[k] = a.cz[q] + dz * g + (oben ? b.cz[k] - z : 0); b.lauf[k] = a.lauf[q] + (oben ? b.lauf[k] - l : 0); }
    }
  }
  /** ein Feld in acht Zahlen, zum Vergleich mit den anderen Geräten der Runde */
  function kennzahlen(f) {
    const mittel = (A, von = (q) => q) => { let m = 0, n = 0; for (let i = 5; i < A.length; i += 97) if (Number.isFinite(A[i])) { m += von(A[i]); n++; } return n ? m / n : 0; };      // U, V und W sitzen auf versetzten Gittern und sind verschieden lang
    let s = 0, x = 0, z = 0; for (const b of f.baerte) { s += b.wMax; x += Math.abs(b.x); z += Math.abs(b.z); } return [f.baerte.length, s, x, z, mittel(f.U), mittel(f.V, Math.abs), mittel(f.W), f.stand.lcl].map((q) => +q.toPrecision(9));
  }
  async function rechneKachel([k, , i, j], stufe, t) {
    const f = await kachelfeld(k, i, j, stufe, t); f.ab = Math.max(f.t, zeit);        // ab wann es eingeblendet wird
    G0.feld?.(`${k}/${stufe}`, kennzahlen(f));
    const L = [f, ...(lager.get(k) || [])].filter((g, n, A) => A.findIndex((h) => h.stufe === g.stufe) === n).sort((a, b) => b.stufe - a.stufe).slice(0, 3); lager.set(k, L); gibWeiter(k, i, j, f); return f;
  }
  async function rechneBild(k, i, j, stufe, t) {
    const { stand, tag, baerte } = await kachelfeld(k, i, j, stufe, t, true); gibWeiter(k, i, j, { stufe, stand, baerte }); bilder.set(k, [{ stufe, stand, tag, baerte }, ...(bilder.get(k) || [])].sort((a, b) => b.stufe - a.stufe).slice(0, 2));
  }
  /** Wolken einer eben gerechneten Kachel den anderen der Runde schicken, falls sie nicht schon jemand geschickt hat */
  function gibWeiter(k, i, j, f) {
    if (!G0.teile || f.stufe < stufeBei(zeit) - 1 || fremd.get(k)?.some((g) => g.stufe >= f.stufe && g.stufe <= stufeBei(zeit) || g.stufe === f.stufe)) return;      // ein langsames Gerät wird manchmal erst nach dem Wechsel fertig: Auch das zeigt es, also müssen es die anderen haben
    sende(i, j, f);
  }
  /** wie weit ein Bart von der Mitte einer Kachel steht (0,5 = am Rand); gerundet wie in der Liste, damit Absender und Empfänger dasselbe herausbekommen */
  const RANDBREIT = 0.56, mitteAb = (b, i, j) => Math.max(Math.abs(Math.fround(b.x) / KACHEL - i), Math.abs(Math.fround(b.z) / KACHEL - j));
  function sende(i, j, f, vorlauf) { const L = packe(i, j, f.stufe, f.stand.lcl, f.baerte.filter((b) => b.wolke && !b.umkehr && b.anker?.length && mitteAb(b, i, j) < RANDBREIT), stufeAn, vorlauf); if (L) G0.teile(L); }
  /** auch die Vorläufe: Wer gerade einsteigt, hätte sonst eine halbe Minute lang leere Nachbarkacheln, bis er sie selbst gerechnet hat. Erst mit den Ankern aus dem Block davor */
  function gibVorlauf(k, block) {
    const v = vorlaeufe.get(`${k},${block}`); if (!G0.teile || !v || v.geschickt || block < Math.floor(stufeBei(zeit) / VORLAUF) || (block > 0 && !vorlaeufe.has(`${k},${block - 1}`)) || fremdVor.get(k)?.some((g) => g.stufe === v.stufe)) return;
    v.geschickt = true; sende(...k.split(",").map(Number), mitAnker(k, block, v, v.stufe), true);
  }
  /** Wolkenliste eines anderen Geräts (kern/wolkenliste.js) */
  function nimmWolken(d) {
    const f = G0 && liesWolken(d, phaseZu); if (!f) return; const k = `${f.i},${f.j}`, M = f.vorlauf ? fremdVor : fremd, L = M.get(k) || []; if (L.some((g) => g.stufe === f.stufe)) return; M.set(k, [f, ...L].sort((a, b) => b.stufe - a.stufe).slice(0, 2));
  }
  async function bereiteGemeinsam(p) {
    const st = stufeBei(0), L = kacheln(p, VORAUS); lager.clear(); vorlaeufe.clear(); bilder.clear(); jetzt = null;
    for (const c of L) if (c === L[0] || c[1] > 0) { const f = await rechneKachel(c, st, 0); f.ab = -1e9; if (c === L[0]) { jetzt = f; tag = f.tag; } }      // die Nachbarn, die hier noch nicht mitwirken, folgen im Flug
    feldNr++;
  }
  function verwalteGemeinsam(p, t) {
    const st = stufeBei(t), L = kacheln(p, VORAUS), f = lager.get(L[0][0])?.find((g) => g.stufe <= st); if (f && f !== jetzt) { jetzt = f; tag = f.tag; feldNr++; }
    for (const [k, F] of lager) { const G = F.filter((g) => g.stufe >= st - 1); if (G.length < F.length) { if (G.length) lager.set(k, G); else if (!F.includes(jetzt)) lager.delete(k); } }
    raeume(st); if (laeuft) return; const arbeite = (tu) => { const t0 = performance.now(), n0 = gerechnet; return laeuft = tu.then(() => { feldzeit += ((performance.now() - t0) / 1000 / Math.max(1, gerechnet - n0) - feldzeit) * 0.3; }, (e) => { console.warn("Strömungsfeld:", e.message); verwalteGemeinsam.pause = t + 10; }).finally(() => { laeuft = null; }); };
    // Das nächste Feld entsteht FRUEH s vorher: So bleibt Zeit, und alle wechseln zur selben Sekunde
    for (const s of new Set([st, stufeBei(t + FRUEH)])) for (const c of L) {
      if (lager.get(c[0])?.some((g) => g.stufe === s)) continue; if (verwalteGemeinsam.pause > t) return;
      return arbeite(rechneKachel(c, s, t).then(() => { feldNr++; }));
    }
    // ist sonst nichts zu tun: die Kacheln ringsum, für die Wolken dort. Erst die Vorläufe, dann (wenn das Gerät flott genug ist) je Stufe die genauen Bärte
    if (verwalteGemeinsam.pause > t) return; const ci = Math.round(p.x / KACHEL), cj = Math.round(p.z / KACHEL), fern = ([i, j]) => Math.hypot(i * KACHEL - p.x, j * KACHEL - p.z);
    for (const block of new Set([st, stufeBei(t + FRUEH)].map((s) => Math.floor(s / VORLAUF)))) {
      const fehlt = ringsum.map(([a, b]) => [ci + a, cj + b]).filter(([i, j]) => !vorlaeufe.has(`${i},${j},${block}`)).sort((a, b) => fern(a) - fern(b))[0];
      if (fehlt) return arbeite(vorlaufFuer(`${fehlt[0]},${fehlt[1]}`, fehlt[0] * KACHEL, fehlt[1] * KACHEL, block));
    }
    // wer später einsteigt, kennt den Vorlauf von davor noch nicht; aus ihm ziehen die Wolken, die dort abgerissen sind
    { const block = Math.floor(st / VORLAUF) - 1, fehlt = block >= 0 && ringsum.map(([a, b]) => [ci + a, cj + b]).filter(([i, j]) => !vorlaeufe.has(`${i},${j},${block}`)).sort((a, b) => fern(a) - fern(b))[0];
      if (fehlt) return arbeite(vorlaufFuer(`${fehlt[0]},${fehlt[1]}`, fehlt[0] * KACHEL, fehlt[1] * KACHEL, block)); }
    for (const k of bilder.keys()) { const [i, j] = k.split(",").map(Number); if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) > 2) bilder.delete(k); }
    const nah = [...ringsum.map(([a, b]) => [ci + a, cj + b]), ...luvwaerts(ci, cj)].sort((a, b) => fern(a) - fern(b)), neuestes = ([i, j]) => Math.max(-1, ...[lager, bilder, fremd].flatMap((M) => (M.get(`${i},${j}`) || []).map((g) => g.stufe))), b0 = Math.floor(st / VORLAUF) * VORLAUF, bild = (c, s) => arbeite(rechneBild(`${c[0]},${c[1]}`, c[0], c[1], s, t).then(() => { ruheBis = zeit + Math.max(feldzeit, gemeinsam.ruhe ?? 0); }));
    if (flott()) for (const s of new Set([stufeBei(t + FRUEH), st])) { const fehlt = nah.find(([i, j]) => ![lager, bilder, fremd].some((M) => M.get(`${i},${j}`)?.some((g) => g.stufe === s))); if (fehlt) return bild(fehlt, s); }
    // Ein langsames Gerät schafft nicht jede Kachel alle zwei Minuten: erst jede einmal in diesem Zehn-Minuten-Block, dann reihum die älteste, und dazwischen so lange Ruhe, wie ein Feld dauert. (Der Vorlauf
    // allein genügt nicht: Er kennt keine Wolkenschatten und hat fast doppelt so viele Wolken)
    else { if (t < ruheBis) return; const fehlt = nah.find((c) => neuestes(c) < b0) ?? nah.filter((c) => neuestes(c) < st).sort((a, b) => neuestes(a) - neuestes(b))[0]; if (fehlt) return bild(fehlt, st); }
  }
  /** Felder, aus denen sich die Luft am Ort p zusammensetzt: [[Feld, Gewicht], …] */
  function anteile(p, t) {
    if (!G0) { const m = alt ? glatt(0, 1, (t - wechselAb) / BLENDE) : 1; return alt ? [[jetzt, m], [alt, 1 - m]] : [[jetzt, 1]]; }
    const A = []; let summe = 0;
    for (const [k, w] of kacheln(p)) { const L = lager.get(k); if (!L || w <= 0) continue; let rest = 1; const F = L.filter((f) => f.ab <= t); if (!F.length) continue; summe += w; F.forEach((f, n) => { const r = n === F.length - 1 ? 1 : glatt(0, 1, (t - f.ab) / BLENDE), g = w * rest * r; rest *= 1 - r; if (g > 0) A.push([f, g]); }); }
    if (!summe) return [[jetzt, 1]]; if (summe < 0.9999) for (const a of A) a[1] /= summe; return A;
  }
  /** Zustand der Luftmasse am Ort, aus denselben Feldern mit denselben Gewichten wie der Wind (T aus anteile). Nicht aus dem Feld, in dem der Pilot dieses Rechners gerade ist: Sonst hätten zwei
   *  Freunde beiderseits einer Kachelgrenze verschieden starke Böen */
  function lageAus(T, L) { L.zi = L.lcl = L.wStern = L.sprung = L.ruhig = 0; for (const [f, g] of T) { L.zi += g * f.stand.zi; L.lcl += g * f.stand.lcl; L.wStern += g * f.wStern; L.sprung += g * f.sprung; L.ruhig += g * f.ruhig; } return L; }
  /** Meldungen der anderen: neue Ablösestellen, oder die gültige Fassung einer Stelle, die zwei zugleich gefunden haben */
  function nimmStellen(L) {
    if (!G0) return;      // eigene Luft (Vorschau vor dem Beitritt): kennt keine gemeinsamen Stellen
    for (const s of L) G0.stellen.set(s.id, s);      // wirkt ab der nächsten Zeitstufe, siehe giltNach
  }
  /** Der Dienst hat Ablösestellen verlängert: gelten jetzt bis zur Stufe bis */
  function nimmHalten(L, bis) { if (G0) for (const id of L) { const s = G0.stellen.get(id); if (s && s.bis < bis) s.bis = bis; } }

  // ------------------------------------------------------------------ Ablesen
  // Puls eines Schlauchs: Stärke e (≈ 1 im Schub, 0,1 in der Pause) und Ableitung nach der Zeit
  const P = { e: 0, de: 0, nr: 0, neu: 0 };        // neu: 0 im Schub, läuft in der Pause danach auf 1 (Umzug zur nächsten Ablösestelle)
  function puls(b, tau) {
    const u = (tau + b.phase) / b.takt, nr = Math.floor(u), s = (u - nr) * b.takt, an = b.anteil * b.takt, ramp = Math.min(75, 0.3 * an, 0.45 * (b.takt - an) + 12);
    const st = 0.75 + 0.5 * streu(b.id, nr, 3), ruhe = 0.10; let g, dg;
    if (s < ramp) { const x = s / ramp; g = x * x * (3 - 2 * x); dg = 6 * x * (1 - x) / ramp; } else if (s < an) { g = 1; dg = 0; } else if (s < an + ramp) { const x = (s - an) / ramp; g = 1 - x * x * (3 - 2 * x); dg = -6 * x * (1 - x) / ramp; } else { g = 0; dg = 0; }
    P.e = ruhe + (st - ruhe) * g; P.de = (st - ruhe) * dg; P.nr = nr; P.neu = glatt(an + ramp, b.takt, s);
  }
  // Schlauch in der Höhe y: alles, was über die Spannweite gleich bleibt
  function schnitt(b, y, t, ring, gew, hag) {
    const zr = y - b.h; if (zr < 0) return null; const x = zr / DZB, i = Math.floor(x); if (i >= b.n - 1) return null; const u = x - i, l = (a) => a[i] + (a[i + 1] - a[i]) * u;
    puls(b, uhr * 3600 + t - l(b.lauf));
    const R = Math.max(18, l(b.R)), V0 = l(b.V), am = Math.exp(-((zr / 60) ** 2)), s = 1 - am;       // am Fuß beginnt der Zustrom ohne Stufe
    // jeder Schub löst sich an einer etwas anderen Stelle
    const vx = (mix(streu(b.id, P.nr, 1), streu(b.id, P.nr + 1, 1), P.neu) - 0.5) * 0.9 * R, vz = (mix(streu(b.id, P.nr, 2), streu(b.id, P.nr + 1, 2), P.neu) - 0.5) * 0.9 * R;
    const steig = (k) => (k < 1 ? b.V[1] - b.V[0] : b.V[Math.min(b.n - 1, k)] - b.V[Math.min(b.n - 1, k) - 1]) / DZB, m = u - 0.5, dV = m < 0 ? mix(steig(i + 1), steig(i), -m) : mix(steig(i + 1), steig(i + 2), m);      // Zuwachs von Stufenmitte zu Stufenmitte
    const V = V0 * s, Vz = dV * s + V0 * am * 2 * zr / 3600, dLauf = (b.lauf[i + 1] - b.lauf[i]) / DZB;
    return { cx: l(b.cx) + vx, cz: l(b.cz) + vz, R, V: V * P.e * gew, Vz: (Vz * P.e - V * P.de * dLauf) * gew, Vm: Vz * b.anteil * gew, dR: (b.R[i + 1] - b.R[i]) / DZB / R, ring, b, w: l(b.wk) * P.e * gew * (b.umkehr ? 0.35 : 1), boden: 1 - Math.exp(-hag / 20), lx: 0, lz: 0,
      // Enge, kräftige Bärte drehen sich nahe am Boden (8 von 10 vermessenen, 1,4–2,7 m/s am Rand: KIT, „Thermik von A bis Z“; DHV-Magazin 251), Richtung und Stärke je Schub verschieden, nach oben läuft es aus
      dreh: b.umkehr ? 0 : klemme((2 * streu(b.id, P.nr, 5) - 1) * 0.45 * l(b.wk) * P.e, -2.5, 2.5) * (1 - glatt(250, 650, zr)) * am2(zr) * gew,
      // stößt die Blase ohne Wolke an die Sperrschicht, zerfällt sie: ruppiges oberes Ende (DHV-info 254)
      oben: b.wolke || b.umkehr ? 0 : glatt(b.top - 260, b.top - 60, y) };
  }
  const am2 = (zr) => glatt(10, 60, zr);

  // Nachzug: Reißt der Nachschub vom Boden ab, zieht die Wolke mit dem Höhenwind davon. Eine flache zerfällt dabei sofort. Eine kräftige lebt noch von ihrer Kondensationswärme und
  // saugt weiter Luft von unten an, und dieser Aufwind wandert unter ihr mit (Gu, Plant & Holloway 2024: Der Aufwind unter der Wolke zieht mit; dicke Wolken halten ihn bis nach der
  // Mitte ihres Lebens, flache verlieren ihn gleich; löst er sich von der Basis, zerfällt die Wolke). Dauer: solange die Wolkenluft braucht, um sich samt der angesaugten Schicht einmal
  // umzuwälzen. Dauer, Stärke (70 % des Schubs) und Tiefe (550 m unter der Basis) sind Annahmen [A]
  const ZUG_TIEF = 550, ZUG_STARK = 0.7, ZUG_MAX = 720, ZUG_FRIST = 10;
  const wolkenwind = (b, f) => f.tag.hoehenwind(b.wolke.basis + 150, f.stand.zi, f.stand.stunde), stufeAn = (b) => Math.min(b.n - 1, klemme(Math.round((b.wolke.basis - b.h) / DZB), 1, b.n - 1));
  // Anker: Ort, Laufzeit und Höhenwind, mit denen eine abgerissene Wolke davonzieht. Jedes neue Strömungsfeld rechnet sie etwas anders; eine Wolke, die schon fliegt, darf davon nicht
  // springen (sonst verliert der Pilot, der mitzieht, das Steigen). Darum gilt für jeden Schub der Anker des Zehn-Minuten-Blocks, in den sein Abreißen fällt. In Runden stammt er aus dem
  // Vorlauf dieses Blocks, den alle gleich rechnen; allein aus dem ersten Feld des Blocks
  const BLOCKZEIT = 600, BLOCK0 = gemeinsam ? gemeinsam.uhr0 * 3600 : 0, ankerlager = new WeakMap();
  function ankerVon(b, f, block) { let a = ankerlager.get(b); if (!a) { const k = stufeAn(b); ankerlager.set(b, a = { block, teil: b.anteil, lauf: b.lauf[k], x: b.cx[k], z: b.cz[k], R: b.R[k], wo: wolkenwind(b, f), wolke: b.wolke }); } return a; }
  /** den Bärten eines neuen Felds ihre Anker geben; quellen: [[Feld oder Vorlauf, Block], …], älteste zuerst */
  function setzeAnker(f, quellen) { const Q = quellen.map(([v, block]) => [v, block, new Map(v.baerte.map((b) => [b.id, b]))]); for (const b of f.baerte) if (b.wolke) b.anker = Q.flatMap(([v, block, M]) => { const q = M.get(b.id); return q?.wolke && !q.umkehr ? [ankerVon(q, v, block)] : []; }); }
  function ankerFuer(b, nr, f) {
    const L = b.anker; if (!L?.length) return ankerVon(b, f, 0); const soll = Math.floor(((nr + 0.6) * b.takt - b.phase + 400 - BLOCK0) / BLOCKZEIT);
    let a = L[0]; for (const q of L) if (q.block <= soll) a = q; return a;
  }
  /** ein Vorlauf, aus dem Wolken gezeigt werden (Nachbarkacheln auf langsamen Geräten): mit denselben Ankern wie ein ausgerechnetes Feld, auch für die Wolken aus dem Block davor */
  function mitAnker(k, block, v, stufe) {
    const s = sicht(v, stufe), davor = vorlaeufe.get(`${k},${block - 1}`), n = davor ? 2 : 1; if (s.anker !== n) { setzeAnker(s, davor ? [[sicht(davor, stufe), block - 1], [s, block]] : [[s, block]]); s.anker = n; } return s;
  }
  /** Ein Bild aus dem Zehn-Minuten-Block davor (Nachbarkachel, die lange keiner gerechnet hat): Welche Bärte stehen, stimmt noch, aber Ort, Laufzeit und Anker ihrer Wolken gelten schon aus dem neuen Vorlauf v.
   *  Sonst stünden sie Hunderte Meter neben denen der anderen. Dieselbe Regel gilt für eigene Bilder und für Listen von anderen Geräten, damit beide dasselbe zeigen */
  function nachgefuehrt(f, v) {
    if (!v || f.stufe >= v.stufe) return f; if (f.neu?.v === v) return f.neu.s; const da = new Map(v.baerte.map((b) => [b.id, b]));
    const s = { ...f, neu: null, baerte: f.baerte.map((b) => { const a = b.wolke && da.get(b.id); return a && a.wolke && !a.umkehr ? { ...a, x: b.x, z: b.z } : b; }) }; f.neu = { v, s }; return s;
  }
  /** Schub nr eines Barts, wie er abreißt: a Anker, st Stärke, dick Dicke der Wolke am Ende des Schubs, zug (s, die sie danach noch saugt), rest (s, in denen sie zerfällt) */
  function schub(b, nr, f) {
    const a = ankerFuer(b, nr, f), an = a.teil * b.takt, w = a.wolke, hoch = w.top - w.basis, dick = Math.min(hoch, 40 + 0.45 * w.w * an) * (0.8 + 0.4 * streu(b.id, nr, 6));
    return { a, ab: nr * b.takt - b.phase + a.lauf + an, st: 0.75 + 0.5 * streu(b.id, nr, 3), dick, zug: glatt(150, 500, dick) * klemme((dick + 400) / Math.max(0.5, 0.5 * w.w), 180, ZUG_MAX), rest: 150 + 220 * streu(b.id, nr, 5) + 0.15 * hoch };      // ab: Tageszeit des Abreißens
  }
  /** alle Schübe eines Felds, die zur Tageszeit tt oder in den ZUG_FRIST Sekunden danach nachziehen */
  const zuglager = new WeakMap();
  function nachzuege(f, tt) {
    const block = Math.floor(tt / ZUG_FRIST), da = zuglager.get(f); if (da && da.block === block) return da.L;
    const L = [], t0 = block * ZUG_FRIST; for (const b of f.baerte) {
      if (!b.wolke || b.umkehr) continue; const k = stufeAn(b), an = b.anteil * b.takt, ku = Math.max(0, k - Math.ceil(ZUG_TIEF / DZB)), vorher = b.lauf[k] - b.lauf[ku], u = t0 - b.lauf[k] + b.phase;
      const weit = 6.5 * b.rMax + 400 + Math.max(Math.hypot(b.cx[k] - b.cx[ku], b.cz[k] - b.cz[ku]), Math.hypot(b.cx[k] - b.cx[b.n - 1], b.cz[k] - b.cz[b.n - 1]));      // die Säule stand schräg im Wind
      for (let nr = Math.floor((u - an + vorher + ZUG_FRIST) / b.takt); u - nr * b.takt <= an + ZUG_MAX + 400; nr--) {
        const q = schub(b, nr, f), a = q.a, AB = Math.max(0, t0 - q.ab); if (AB > q.zug || q.zug <= 0) continue;
        q.b = b; q.nr = nr; q.k = k; q.an = an; q.weit = weit + Math.hypot(a.x - b.cx[k], a.z - b.cz[k]); q.ox = (streu(b.id, nr, 1) - 0.5) * 0.9; q.oz = (streu(b.id, nr, 2) - 0.5) * 0.9; q.x = a.x + a.wo.x * AB; q.z = a.z + a.wo.z * AB; L.push(q);
      }
    }
    zuglager.set(f, { block, L }); return L;
  }
  /** Zuwachs einer Stufengröße je Meter, von Stufenmitte zu Stufenmitte verbunden: ohne Knick an den Stufen */
  function zuwachs(a, n, i, u) {
    const st = (k) => { const j = klemme(k, 1, n - 1); return (a[j] - a[j - 1]) / DZB; }, m = u - 0.5;
    return m < 0 ? mix(st(i + 1), st(i), -m) : mix(st(i + 1), st(i + 2), m);
  }
  /** Querschnitt des mitziehenden Aufwinds in der Höhe y (wie schnitt) */
  function zugschnitt(q, y, t, ring, gew, hag) {
    const b = q.b, zr = y - b.h; if (zr < 0) return null; const x = zr / DZB, i = Math.floor(x); if (i >= b.n - 1) return null; const u = x - i, l = (a) => a[i] + (a[i + 1] - a[i]) * u, unten = b.wolke.basis - ZUG_TIEF, tx = (y - unten) / (ZUG_TIEF - 60); if (tx <= 0) return null;
    const lauf = l(b.lauf), nach = tagesZeit(t) + b.phase - q.nr * b.takt - q.an - lauf, AB = tagesZeit(t) - q.ab; if (nach <= 0 || AB >= q.zug) return null;      // nach: Sekunden, seit der Schub hier durch ist, AB: seit die Wolke abgerissen ist
    const ramp = Math.min(75, 0.3 * q.an, 0.45 * (b.takt - q.an) + 12), r = Math.min(1, nach / ramp), g = r * r * (3 - 2 * r), dg = 6 * r * (1 - r) / ramp, e = ZUG_STARK * q.st * glatt(150, 500, q.dick) * (1 - glatt(0.35 * q.zug, q.zug, AB));
    const T = tx < 1 ? tx * tx * (3 - 2 * tx) : 1, dT = tx < 1 ? 6 * tx * (1 - tx) / (ZUG_TIEF - 60) : 0, R = Math.max(18, l(b.R)), V = l(b.V), dV = zuwachs(b.V, b.n, i, u), dLauf = zuwachs(b.lauf, b.n, i, u);
    // Die Säule richtet sich auf: Ihre letzte Luft zieht mit dem Wind, bis sie unter der Wolke steht, dann wandern beide zusammen
    const m = Math.min(1, nach / Math.max(1, Math.abs(b.lauf[q.k] - lauf))), ab = Math.max(0, AB), a = q.a, ort = (c, o, x0, w) => mix(l(c) + o * R, x0 + o * a.R + w * ab, m);
    return { cx: ort(b.cx, q.ox, a.x, a.wo.x), cz: ort(b.cz, q.oz, a.z, a.wo.z), R, V: V * T * e * g * gew, Vz: ((dV * T + V * dT) * e * g - V * T * e * dg * dLauf) * gew, Vm: 0, dR: zuwachs(b.R, b.n, i, u) / R, ring, b, w: l(b.wk) * T * e * g * gew, boden: 1 - Math.exp(-hag / 20), lx: 0, lz: 0, dreh: 0, oben: 0, zug: true };
  }
  const S = { x: 0, y: 0, z: 0, rand: 0, kern: 0 };
  function schlaeuche(liste, p, aus) {
    aus.x = aus.y = aus.z = aus.rand = aus.kern = 0; let rand2 = 0, oben = 0;
    for (const c of liste) {
      const dx = p.x - c.cx, dz = p.z - c.cz, r2 = dx * dx + dz * dz, q2 = r2 / (c.R * c.R); if (q2 > 36) continue;
      // Der Abwindring sitzt windversetzt: Im Luv ist das Steigen am besten und der Rand weich, wer nach Lee herausfällt, trifft auf das kräftigste Sinken und die ruppigste Luft
      const ex = dx - c.lx * c.R, ez = dz - c.lz * c.R, r2r = ex * ex + ez * ez, q2r = r2r / (c.R * c.R), R4 = RAND ** 4;
      const g = Math.exp(-q2), eR = Math.exp(-q2r * q2r / R4), aussen = 1 - glatt(16, 36, q2);
      const w = c.V / (2 * Math.PI * c.R * c.R) * (2 * g - c.ring * 4 * q2r / R4 * eR);
      // Zustrom: ganze Stromfunktion minus der Teil, den das Gitterfeld schon enthält (dessen Senke ist über ≈ 150 m verschmiert). Kern und Ring je um die eigene Mitte
      const ur = -(c.Vz * (1 - g) - c.V * c.dR * q2 * 2 * g - c.Vm * (1 - c.ring) * (1 - Math.exp(-r2 / 22500))) / (2 * Math.PI * Math.max(r2, 1)) * aussen;
      const rr = c.ring * (c.Vz * (1 - eR) - c.V * c.dR * q2r * 4 * q2r / R4 * eR) / (2 * Math.PI * Math.max(r2r, 1)) * aussen;
      aus.y += w * c.boden; aus.x += ur * dx + rr * ex; aus.z += ur * dz + rr * ez;
      if (c.dreh) { const v = c.dreh * g * 2.33 / c.R; aus.x -= v * dz; aus.z += v * dx; }      // Wirbel mit Kern: am stärksten bei 0,7 R
      const q = Math.sqrt(q2), r = Math.max(1, Math.sqrt(r2)), rd = c.w * Math.exp(-(((q - 1.05) / 0.45) ** 2)) * (1 + 0.9 * (dx * c.lx + dz * c.lz) / r); rand2 += rd * rd; oben = Math.max(oben, c.oben * c.w * g); aus.kern += c.w * g;
    }
    aus.oben = oben; aus.rand = Math.sqrt(rand2); return aus;      // Ränder dicht benachbarter Bärte: Die Energien der Wirbel addieren sich, nicht ihre Geschwindigkeiten
  }

  const kontextNeu = () => ({ s: { x: 0, y: 0, z: 0, sigma: 0, thermik: 1, regen: 0, kalt: 0, wolke: 0 }, hg: 0, hag: 0, u: { x: 0, y: 0, z: 0 }, hang: { x: 0, y: 0, z: 0 }, lee: 0, sf: 0, sg: 0, sx: 0, nah: [], frei: { x: 0, z: 0 }, lage: {} });
  function gitterLesen(f, x, y, z, gew, c) {
    const { n, dx, dy, ny } = f, e = n + 1, fx = klemme((x - f.x0) / dx, 0, n - 0.001), fz = klemme((z - f.z0) / dx, 0, n - 0.001);
    // Gelände des Gitters an dieser Stelle; das echte Gelände ist feiner → Höhe über Grund übertragen, weiter oben gilt die wahre Höhe
    const ci = fx | 0, cj = fz | 0, a = fx - ci, b = fz - cj, o = cj * e + ci, hg = (f.ecken[o] * (1 - a) + f.ecken[o + 1] * a) * (1 - b) + (f.ecken[o + e] * (1 - a) + f.ecken[o + e + 1] * a) * b;
    const yg = y + (hg - c.hg) * Math.exp(-c.hag / 150), fy = klemme((yg - f.y0) / dy, 0, ny - 0.001);
    const drei = (A, nx, nz, nk, px, py, pz) => { px = klemme(px, 0, nx - 1.001); py = klemme(py, 0, nk - 1.001); pz = klemme(pz, 0, nz - 1.001); const i = px | 0, k = py | 0, j = pz | 0, u = px - i, v = py - k, w = pz - j, q = (k * nz + j) * nx + i, L = nx * nz;
      return ((A[q] * (1 - u) + A[q + 1] * u) * (1 - w) + (A[q + nx] * (1 - u) + A[q + nx + 1] * u) * w) * (1 - v) + ((A[q + L] * (1 - u) + A[q + L + 1] * u) * (1 - w) + (A[q + L + nx] * (1 - u) + A[q + L + nx + 1] * u) * w) * v; };
    c.u.x += gew * drei(f.U, e, n, ny, fx, fy - 0.5, fz - 0.5); c.u.y += gew * drei(f.V, n, n, ny + 1, fx - 0.5, fy, fz - 0.5); c.u.z += gew * drei(f.W, n, e, ny, fx - 0.5, fy - 0.5, fz);
    c.lee += gew * drei(f.lee, n, n, ny, fx - 0.5, fy - 0.5, fz - 0.5) / 255; if (c.lee > 0.01) c.leeU = Math.max(c.leeU, drei(f.leeV, n, n, ny, fx - 0.5, fy - 0.5, fz - 0.5) / 8); c.leeN += gew * drei(f.leeS, n, n, ny, fx - 0.5, fy - 0.5, fz - 0.5) / 80;
    const gx = klemme(fx - 0.5, 0, n - 1.001), gz = klemme(fz - 0.5, 0, n - 1.001), i = gx | 0, j = gz | 0, u = gx - i, v = gz - j, q = j * n + i, zwei = (A) => (A[q] * (1 - u) + A[q + 1] * u) * (1 - v) + (A[q + n] * (1 - u) + A[q + n + 1] * u) * v;
    c.hx += gew * zwei(f.HX); c.hz += gew * zwei(f.HZ); c.hd += gew * zwei(f.HD);
    if (y > f.y1) { const o2 = f.tag.hoehenwind(y, f.stand.zi, f.stand.stunde), m = f.tag.hoehenwind(f.y1, f.stand.zi, f.stand.stunde); c.u.x += gew * (o2.x - m.x); c.u.z += gew * (o2.z - m.z); }
  }
  // Schläuche, die um den Piloten infrage kommen: zweimal je Sekunde aus den ≈ 300 des Felds vorgewählt
  function vorwahl(f, p, t, merken) {
    let m = merken?.get(f); if (m && t - m.t < 0.5 && t >= m.t && Math.abs(p.x - m.x) + Math.abs(p.z - m.z) + Math.abs(p.y - m.y) < 40) return m;
    const L = f.baerte.filter((b) => { if (p.y < b.h - 60) return false; const i = klemme(((p.y - b.h) / DZB) | 0, 0, b.n - 1); return Math.hypot(p.x - b.cx[i], p.z - b.cz[i]) < 6.5 * b.rMax + 220; });
    const Z = nachzuege(f, tagesZeit(t)).filter((q) => p.y > q.b.wolke.basis - ZUG_TIEF - 60 && Math.hypot(p.x - q.x, p.z - q.z) < q.weit);
    if (!merken) return { L, Z }; if (!m) merken.set(f, m = {}); m.L = L; m.Z = Z; m.N = null; m.t = t; m.x = p.x; m.y = p.y; m.z = p.z; return m;
  }
  // Bäume und Häuser ringsum: achtmal je Sekunde neu gelesen und weich nachgeführt (ein Pilot), sonst sofort
  function hindernisse(c, p, t, hag, merken) {
    if (hag > 160 || (!hinder && hag > 60)) { c.hi = null; return LEER; } const h = c.hi;
    const lies = () => { const ux = 0.8 * c.frei.x, uz = 0.8 * c.frei.z, a = hinder ? hinder(p.x, p.z, hag, ux, uz) : LEER, b = kante(p.x, p.z, hag, ux, uz); return { w: a.w, schutz: b.schutz ? 1 - (1 - a.schutz) * (1 - b.schutz) : a.schutz, sigma: Math.hypot(a.sigma, b.sigma), hoehe: hinder ? a.hoehe : kronenhoehe(daten ? daten.bodenBei(p.x, p.z) : 0x54, c.hg) }; };
    if (!merken || !h || t < h.t || t - h.t > 1) { const e = { ...lies(), t, ab: t }; e.ziel = { ...e }; if (merken) c.hi = e; return e; }
    if (t - h.ab > 0.125) { h.ziel = lies(); h.ab = t; } const k = 1 - Math.exp(-(t - h.t) / 0.2); h.t = t; for (const n of ["w", "schutz", "sigma", "hoehe"]) h[n] += (h.ziel[n] - h[n]) * k; return h;
  }
  function atem(T, p, t, merken) {
    let s = 0, g = 0; for (const [f, gew] of T) {
      const m = merken?.get(f), N = m?.N ?? f.baerte.filter((b) => !b.umkehr && Math.hypot(b.x - p.x, b.z - p.z) < 520 && Math.abs(b.h - p.y) < 420); if (m) m.N = N;      // die Auswahl reicht etwas weiter als das Gewicht, damit es nicht darauf ankommt, wann sie getroffen wurde
      for (const b of N) { const d = Math.hypot(b.x - p.x, b.z - p.z), w = gew * Math.exp(-d * d / 90000) * (1 - glatt(350, 450, d)) * (1 - glatt(250, 350, Math.abs(b.h - p.y))); if (w <= 0) continue; puls(b, uhr * 3600 + t); s += w * (P.e - (0.1 + 0.9 * b.anteil)); g += w; }
    }
    return g ? klemme(1 + 0.75 * s / Math.max(0.6, g), 0.5, 1.35) : 1;
  }
  function kontext(c, p, t, merken = null) {
    const hg = hoehen.hoehe(p.x, p.z); c.hg = hg > -400 ? hg : p.y - 500; c.hag = Math.max(0.5, p.y - c.hg);
    c.u.x = c.u.y = c.u.z = c.lee = c.leeU = c.leeN = c.sh = c.hx = c.hz = c.hd = 0; c.nah.length = 0;
    if (!jetzt) { const o = { x: 0, z: 0 }; c.sf = c.sg = c.sx = c.schief = 0; c.amBoden = c.randF = 1; c.frei = o; return c; }
    const hag = c.hag, s = c.s, T = anteile(p, t), hier = lageAus(T, c.lage); if (schauer) schauer.wirkung(p, tagesZeit(t), c.hg, hier.lcl, s);
    for (const [f, g] of T) {
      if (g <= 0) continue; gitterLesen(f, p.x, p.y, p.z, g, c);
      const nah = vorwahl(f, p, t, merken); for (const b of nah.L) { if (p.y < b.h) continue; const i = Math.min(b.n - 1, ((p.y - b.h) / DZB) | 0); if (Math.hypot(p.x - b.cx[i], p.z - b.cz[i]) > 6.5 * b.R[i] + 60) continue; const q = schnitt(b, p.y, t, 0.65, g * s.thermik, hag); if (q) c.nah.push(q); }
      for (const z of nah.Z) { const q = zugschnitt(z, p.y, t, 0.65, g * s.thermik, hag); if (q && Math.hypot(p.x - q.cx, p.z - q.cz) < 6.5 * q.R + 60) c.nah.push(q); }
    }
    { const U = Math.hypot(c.u.x, c.u.z), v = U > 0.5 ? 0.4 * glatt(1, 5, U) / U : 0; for (const q of c.nah) { q.lx = v * c.u.x; q.lz = v * c.u.z; } }      // Luv und Lee am Bart
    c.u.x += s.x; c.u.y += s.y; c.u.z += s.z;
    // Boden: durch den Hang weht nichts → Anteil senkrecht zum Gelände verschwindet nahe am Boden; Reibung nach dem logarithmischen Profil
    const g = hoehen.gefaelle(p.x, p.z, 45, 14), nl = Math.hypot(g.x, 1, g.z), un = (-g.x * c.u.x + c.u.y - g.z * c.u.z) / nl, k = Math.exp(-hag / 70);
    c.u.x += g.x / nl * un * k; c.u.y -= un / nl * k; c.u.z += g.z / nl * un * k;
    c.frei.x = c.u.x; c.frei.z = c.u.z;
    // Rauigkeit: Wiese 0,06 m, Ortschaft 0,6 m, Wald 0,8 m; über dem Wald beginnt das Windprofil erst in 0,7-facher Baumhöhe. Waldränder und Häuser in der Nähe: hindernis.js
    const bo = daten ? daten.bodenBei(p.x, p.z) : 0x54, wald = (bo & 15) / 15, z0 = mix(mix(0.06, 0.8, wald), 0.6, daten?.bodenLage ? (daten.bodenLage(p.x, p.z, 2) >> 4) / 15 : 0), hi = hindernisse(c, p, t, hag, merken);
    const d0 = 0.7 * (hi === LEER ? kronenhoehe(bo, c.hg) : hi.hoehe), prof = Math.min(1, Math.log((Math.max(0.5, hag - d0) + z0) / z0) / Math.log((90 - d0 + z0) / z0)), wd = prof * (1 - hi.schutz);
    c.u.x *= wd; c.u.z *= wd; c.u.y = c.u.y * mix(wd, 1, glatt(5, 60, hag)) + hi.w * Math.min(1, hag / 12);
    // Der Hangwind atmet mit den Bärten, die er speist: Flaute, solange die Warmluft darüber noch hängt, Auffrischen, wenn sie abgeht und Luft nachströmt (DHV-info 188). Im Mittel bleibt er gleich
    if (c.hx || c.hz) { const f = atem(T, p, t, merken); c.hx *= f; c.hz *= f; }
    // Hangwindschicht: Profil mit Spitze bei 0,3 der Dicke, hangparallel
    const Sg = Math.hypot(c.hx, c.hz); c.hang.x = c.hang.y = c.hang.z = 0;
    if (Sg > 0.02) { const ge = klemme((g.x * c.hx + g.z * c.hz) / Sg, -1.8, 1.8), nn = Math.hypot(1, ge), zeta = hag / nn / (0.3 * Math.max(20, c.hd)), pr = zeta * Math.exp(1 - zeta) / nn; c.hang.x = c.hx * pr; c.hang.z = c.hz * pr; c.hang.y = Sg * ge * pr; }
    // Turbulenz: Bodenreibung (u* aus dem Wind), Konvektion (w*), Lee. fein ≤ 200 m, grob bis 1 km
    const U = Math.hypot(c.frei.x, c.frei.z), ust = 0.4 * U / Math.log((90 + z0) / z0), inKonv = 1 - glatt(hier.zi - 200, hier.zi + 250, p.y), ws = hier.wStern * inKonv;
    // Lee: am schlimmsten ist die Scherschicht zwischen abgelöster Zone und Wind (lee ≈ 0,5), der Kern dahinter ist ruhiger; je Komponente bis ≈ 0,26·U [A]
    const zi = hier.zi, Uo = Math.max(U, c.leeU), l = c.lee, leeS = Uo * (0.10 * l + 0.16 * Math.sqrt(4 * l * (1 - l))) * 0.95;
    // Windsprung an der Obergrenze der Mischungsschicht: Scherung macht es dort ruppig
    const sprungS = 0.25 * hier.sprung * Math.exp(-(((p.y - zi) / 90) ** 2));
    const reib = 1.25 * ust * Math.exp(-hag / 260);
    // Konvektion: Zwischen den Bärten schwankt die Luft mit rund 0,45·w*, zusammen mit ihnen sind es die gemessenen 0,6 (Lenschow u. a. 2009, Siebesma u. a. 2007): am meisten im unteren
    // Drittel der Mischungsschicht, am Boden und unter der Obergrenze weniger
    const hz = klemme(hag / Math.max(200, zi - c.hg), 0.02, 1), wc = ws * Math.min(1, 1.95 * Math.cbrt(hz) * (1 - 0.8 * hz));
    // In Bodennähe schwankt der Wind waagrecht fast doppelt so stark wie senkrecht (σ_u 2,4, σ_v 1,9, σ_w 1,25·u*; Panofsky & Dutton 1984), in langen Böen
    c.sh = W.turbulenz * Math.sqrt((1.75 * ust * Math.exp(-hag / 260)) ** 2 + (0.35 * ws * Math.exp(-hag / 120)) ** 2);
    c.sf = W.turbulenz * Math.sqrt(0.05 ** 2 + reib ** 2 + (0.18 * wc) ** 2 + leeS ** 2 + (0.8 * c.leeN) ** 2 + sprungS ** 2 + (0.25 * Sg * Math.exp(-hag / Math.max(20, c.hd))) ** 2);
    c.sg = W.turbulenz * Math.sqrt(0.04 ** 2 + (0.35 * reib) ** 2 + (0.40 * wc) ** 2 + (0.7 * leeS) ** 2 + (0.6 * c.leeN) ** 2 + (0.7 * sprungS) ** 2); c.randF = 1 + 0.6 * (1 - hier.ruhig);
    if (hi.sigma > 0.02) { c.sf = Math.hypot(c.sf, W.turbulenz * hi.sigma); c.sg = Math.hypot(c.sg, W.turbulenz * 0.3 * hi.sigma); }      // Wirbel hinter Bäumen und Häusern
    if (s.sigma > 0) { c.sf = Math.hypot(c.sf, W.turbulenz * 0.8 * s.sigma); c.sg = Math.hypot(c.sg, W.turbulenz * 0.7 * s.sigma); }
    // Rotoren: In der Scherschicht zwischen Wind und abgelöster Zone rollen sich kräftige Wirbel von 20–60 m auf (Kelvin-Helmholtz). Ihr Tempo wächst mit dem
    // Windsprung dort (≈ 1,3·U), sie kommen in Schüben und sind es, die einen Schirm zerlegen: Großen Wirbeln folgt er, diese treffen nur einen Teil der Kappe.
    // Stärke [A], geeicht nach Erfahrung (test/harte_luft.mjs): bei 20 km/h ruppig, ab 30 km/h Klapper, bei 35–40 km/h außer Kontrolle
    c.sx = W.turbulenz * Math.hypot(ROTOR * Uo * (0.35 * l + Math.sqrt(4 * l * (1 - l))) * glatt(2, 9, Uo), 0.5 * s.sigma);
    c.schief = 0.25 * inKonv; c.paket = 0.5 + 0.3 * Math.sqrt(4 * l * (1 - l));
    c.amBoden = Math.min(1, hag / 14);
    return c;
  }

  const ctxB = kontextNeu(), W1 = { x: 0, y: 0, z: 0 }, W2 = { x: 0, y: 0, z: 0 }, W3 = { x: 0, y: 0, z: 0 };
  // Turbulenz: Zwei Würfel (fein, grob) voller Wirbel, die mit der Luft ziehen – auch hinauf im Bart und am Hang; die feinen Wirbel tragen dabei
  // die großen mit („random sweeping“, Tennekes 1975). Und sie altern: Das Muster geht nach LEBEN_… Sekunden stufenlos in ein anderes über
  // (cos/sin-Gewichte halten die Stärke gleich). So trifft man beim nächsten Kreis nicht wieder dieselben Böen.
  // In Runden darf keine Böe davon abhängen, welchen Weg jemand geflogen ist, sonst spürt im selben Bart jeder andere Schläge: Dort zählt als Weg der Luft nur ihr Wind am Ort des Piloten mal der Zeit
  // seit der Mitte des Musters (v, höchstens ein Musterleben, am Ende mit Gewicht null). Ort und gemeinsame Uhr legen damit jede Böe fest. Die großen Muster leben dafür kürzer, sonst verzerrt sie das Windgefälle
  const wandel = (T0) => ({ T0, a: 1, b: 0, seit: 0, o: [0, 0, 0, 0, 0, 0] }), wF = wandel(gemeinsam ? RUNDE_FEIN : LEBEN_FEIN), wG = wandel(gemeinsam ? RUNDE_GROB : LEBEN_GROB), wS = wandel(gemeinsam ? RUNDE_SCHARF : LEBEN_SCHARF);
  function altern(w, t) { const u = t / w.T0, n = Math.floor(u), s = (u - n) * Math.PI / 2; w.a = Math.cos(s); w.b = Math.sin(s); w.seit = (u - n) * w.T0; for (let k = 0; k < 6; k++) w.o[k] = WUERFEL * streu(n + (k > 2 ? 1 : 0), k % 3, w.T0); }
  const X1 = { x: 0, y: 0, z: 0 };
  function wirbel(w, M, zelle, x, y, z, aus, v1 = null) {        // Windkomponenten mit Streuung 1; v1: Wind, der die Muster in Runden trägt
    const o = w.o; let u = (M[0] * x + M[1] * y + M[2] * z) / zelle, v = (M[3] * x + M[4] * y + M[5] * z) / zelle, q = (M[6] * x + M[7] * y + M[8] * z) / zelle, du = 0, dv = 0, dq = 0;
    if (v1) { const k = w.T0 / zelle, f = w.seit / w.T0; du = k * (M[0] * v1.x + M[1] * v1.y + M[2] * v1.z); dv = k * (M[3] * v1.x + M[4] * v1.y + M[5] * v1.z); dq = k * (M[6] * v1.x + M[7] * v1.y + M[8] * v1.z); u -= f * du; v -= f * dv; q -= f * dq; }
    X1.x = X1.y = X1.z = 0; lesTurbulenz(T, u + o[0], v + o[1], q + o[2], w.a, X1); lesTurbulenz(T, u + du + o[3], v + dv + o[4], q + dq + o[5], w.b, X1);
    aus.x = M[0] * X1.x + M[3] * X1.y + M[6] * X1.z; aus.y = M[1] * X1.x + M[4] * X1.y + M[7] * X1.z; aus.z = M[2] * X1.x + M[5] * X1.y + M[8] * X1.z;
  }
  /** Fühler: liefert luft(p, t) für EINEN Piloten. Jeder merkt sich seine Umgebung und (allein) den Weg, um den die Luft die Würfel für ihn schon getragen hat. */
  function fuehler() {
    const ctx = kontextNeu(), merk = new WeakMap(), trage = { x: 0, y: 0, z: 0 }, trageF = { x: 0, y: 0, z: 0 }, vG = gemeinsam ? { x: 0, y: 0, z: 0 } : null, vF = gemeinsam ? { x: 0, y: 0, z: 0 } : null; let ctxT = NaN, nr = -1;
  return function luft(p, t) {
    if (nr !== feldNr) { nr = feldNr; ctxT = NaN; }          // neues Feld: Umgebung frisch lesen
    const dt = t - ctxT, neu = t !== ctxT; if (neu) { kontext(ctx, p, t, merk); ctxT = t; } if (t !== wF.t) { wF.t = t; const r = rundenZeit(t); altern(wF, r); altern(wG, r); altern(wS, r); }
    schlaeuche(ctx.nah, p, S);
    // große Wirbel: in der Konvektionsschicht schief verteilt – schmale Heber, dazwischen breites, schwächeres Sinken (Mittel bleibt null)
    if (vG) { vG.x = ctx.frei.x; vG.y = 0; vG.z = ctx.frei.z; }
    wirbel(wG, D_GROB, ZELLE_GROB, p.x - trage.x, p.y - trage.y, p.z - trage.z, W2, vG);
    const auf = klemme(W2.y, -3, 3), sg = Math.sqrt(ctx.sg ** 2 + (W.turbulenz * ctx.randF * (0.09 * S.rand + 0.05 * S.kern)) ** 2), sgw = Math.hypot(sg, ctx.sh), gx = sgw * W2.x, gz = sgw * W2.z, gy = sg * (auf + ctx.schief * (auf * auf - 1));
    if (vF) { vF.x = ctx.u.x + ctx.hang.x; vF.y = ctx.u.y + ctx.hang.y; vF.z = ctx.u.z + ctx.hang.z; }
    else if (neu && dt > 0 && dt < 1) {
      const ux = (ctx.u.x + ctx.hang.x + S.x) * dt, uy = (ctx.u.y + ctx.hang.y + S.y) * dt, uz = (ctx.u.z + ctx.hang.z + S.z) * dt;
      trage.x += ux; trage.y += uy; trage.z += uz; trageF.x += ux + gx * dt; trageF.y += uy + gy * dt; trageF.z += uz + gz * dt;
    }
    // kleine Wirbel kommen in Paketen (Turbulenz ist unstet): Stärke logarithmisch-normal um den Mittelwert, gesteuert vom großen Feld;
    // in der Scherschicht des Lees schärfer (bis ≈ 0,8 [A]): fast ruhig, dann ein Schlag. Die mittlere Energie bleibt gleich
    const sf = Math.sqrt(ctx.sf ** 2 + (W.turbulenz * ctx.randF * Math.hypot(0.13 * S.rand + 0.05 * S.kern, 0.16 * S.oben)) ** 2) * Math.exp(ctx.paket * klemme(W2.x, -2.5, 2.5) - ctx.paket * ctx.paket);
    wirbel(wF, D_FEIN, ZELLE_FEIN, p.x - trageF.x, p.y - trageF.y, p.z - trageF.z, W1, vF);
    // scharfe Wirbel: Rotoren im Lee und am Rand starker Bärte – dort reißt der Aufwind an der ruhigen Luft, umso wilder, je stärker er ist (Ringwirbel)
    const sx = Math.hypot(ctx.sx, W.turbulenz * BARTRAND * (S.rand * Math.min(S.rand, 5) + 0.3 * S.kern * Math.min(S.kern, 5)) / 4);
    if (sx > 0.15) { wirbel(wS, D_SCHARF, ZELLE_SCHARF, p.x - trageF.x, p.y - trageF.y, p.z - trageF.z, W3, vF); const f = sx * Math.exp(0.6 * klemme(W2.z, -2.5, 2.5) - 0.36) / sf; W1.x += f * W3.x; W1.y += f * W3.y; W1.z += f * W3.z; }
    // Geschwindigkeiten in Turbulenz sind fast normalverteilt: Mehr als das Vier- bis Fünffache der Streuung kommt praktisch nicht vor, im Lee auch keine Böe, die viel stärker ist als der Wind darüber.
    // Treffen ein kräftiges Paket und ein großer Wirbel zusammen, wird die Summe deshalb ab 3 σ weich auf 4,5 σ begrenzt
    const bx = sf * W1.x + gx, by = sf * W1.y + gy, bz = sf * W1.z + gz, b = Math.hypot(bx, by, bz), s3 = 3 * Math.sqrt(ctx.sf ** 2 + sgw ** 2 + sx ** 2 + (W.turbulenz * 0.16 * S.oben) ** 2), zahm = b > s3 ? (s3 + 0.5 * s3 * Math.tanh((b - s3) / (0.5 * s3))) / b : 1;
    return { x: ctx.u.x + ctx.hang.x + S.x + zahm * bx, y: ctx.u.y + ctx.hang.y + S.y + zahm * by * ctx.amBoden, z: ctx.u.z + ctx.hang.z + S.z + zahm * bz };
  };
  }
  const luft = fuehler();

  // ------------------------------------------------------------------ zur Anzeige und Prüfung (stört luft() nicht)
  const SB = { x: 0, y: 0, z: 0, rand: 0, kern: 0 }, WB = {}, LB = {};
  function teile(p, t) {
    const c = kontext(ctxB, p, t); schlaeuche(c.nah, p, SB);
    return { boden: c.hg, wind: { x: c.u.x + c.hang.x + SB.x, z: c.u.z + c.hang.z + SB.z }, hang: c.hang.y, umgebung: c.u.y, thermik: SB.y, rand: SB.rand, kern: SB.kern, sigma: Math.hypot(c.sf, c.sg, c.sx, 0.6 * c.sh) + W.turbulenz * 0.13 * SB.rand, lee: c.lee, regen: c.s.regen, kaltluft: c.s.kalt, inWolke: c.s.wolke, schauer: c.s.y, w: c.u.y + c.hang.y + SB.y };
  }

  // ------------------------------------------------------------------ Quellwolken: je Schub eine, solange er über das Kondensationsniveau reicht
  const breite = (dick) => 110 + 1.2 * dick;          // flache Anfangswolken sind klein: nur der Kern des Schubs kommt über die Basis
  let gezeigt = null;
  function wolken(t) {
    if (!G0 || !jetzt) return quellwolken(tagesZeit(t), jetzt);
    // Runde: Jede Wolke gehört der Kachel, in der ihr Bart steht (aus deren Feld, sonst aus dem Vorlauf). So sehen Freunde an verschiedenen Orten dieselbe; weiter weg gilt das eigene Feld
    const da = new Map(), st = stufeBei(t), block = Math.floor(st / VORLAUF), nahe = (f) => Math.hypot(f.i * KACHEL - jetzt.mx, f.j * KACHEL - jetzt.mz) < 36000;      // gezeichnet wird bis 30 km
    // Vorläufe: eigene oder von anderen, der von vor zehn Minuten nur, bis der neue da ist. Ein eigener, dem noch der Block davor fehlt, kennt dessen abgerissene Wolken nicht: dann lieber der von anderen
    for (const b of [block - 1, block]) {
      for (const [k, F] of fremdVor) { const f = F.find((g) => g.stufe === b * VORLAUF); if (f && nahe(f)) da.set(k, sicht(f, st)); }
      for (const [q, v] of vorlaeufe) { const n = q.lastIndexOf(","), k = q.slice(0, n); if (+q.slice(n + 1) === b && !(b > 0 && da.get(k)?.stufe === v.stufe && !vorlaeufe.has(`${k},${b - 1}`))) da.set(k, mitAnker(k, b, v, st)); }
    }
    // Genauer als der Vorlauf (der kennt keine Wolkenschatten) ist das neueste ausgerechnete Bild, gleich von wem, auch wenn es ein paar Minuten alt ist. Eine Regel für alle, sonst zeigt jedes Gerät etwas anderes
    const von = new Map(), ab = (block - 1) * VORLAUF; for (const M of [fremd, bilder, lager]) for (const [k, F] of M) { const f = F.find((g) => g.stufe <= st); if (f && f.stufe >= (von.get(k)?.stufe ?? ab) && (M !== fremd || nahe(f))) von.set(k, f); }
    for (const [k, f] of von) { const v = da.get(k); da.set(k, nachgefuehrt(f.stufe < st ? sicht(f, st) : f, v?.stufe === block * VORLAUF ? v : null)); }
    gezeigt = da;
    const liste = schauer ? schauer.frontwolken(tagesZeit(t), (x, z) => (da.get(`${Math.round(x / KACHEL)},${Math.round(z / KACHEL)}`) ?? jetzt).stand.lcl) : [], schon = new Set();
    // Steht ein Bart an der Kachelgrenze, sehen ihn die Felder beiderseits ein paar Meter verschieden: Es gilt das, dessen Mitte er am nächsten steht, und nicht das, welches dieses Gerät zuerst gerechnet hat (war 173 m)
    const zu = new Map(); for (const [k, f] of da) { const [i, j] = k.split(",").map(Number); for (const b of f.baerte) { if (!b.wolke) continue; const d = mitteAb(b, i, j), q = zu.get(b.id); if (d < RANDBREIT && (!q || d < q.d || d === q.d && k < q.k)) zu.set(b.id, { d, k, f }); } }
    for (const f of new Set([jetzt, ...da.values()])) for (const w of quellwolken(tagesZeit(t), f, (b) => (zu.get(b.id)?.f ?? (da.has(`${Math.round(b.x / KACHEL)},${Math.round(b.z / KACHEL)}`) ? null : jetzt)) === f, false)) if (!schon.has(w.id)) { schon.add(w.id); liste.push(w); }
    return liste;
  }
  /** Quellwolken eines Felds zur Tageszeit tt (s); nimm: welche Bärte, front: mit den Wolken über den Böenfronten */
  function quellwolken(tt, f, nimm = null, front = true) {
    const liste = front && schauer && f ? schauer.frontwolken(tt, f.stand.lcl) : []; if (!f) return liste;
    for (const b of f.baerte) {
      if (!b.wolke || nimm && !nimm(b)) continue;
      const k = stufeAn(b), an = b.anteil * b.takt, u = tt - b.lauf[k] + b.phase, lang = an + ZUG_MAX + 770 + 0.15 * (b.wolke.top - b.wolke.basis);
      for (let nr = Math.floor(u / b.takt); u - nr * b.takt <= lang; nr--) {
        const alter = u - nr * b.takt, q = schub(b, nr, f), a = q.a, AB = tt - q.ab; if (AB > q.zug + q.rest) continue;      // zerfällt in 3–8 Minuten, sobald sie nicht mehr saugt
        let voll = glatt(0, Math.min(420, 0.8 * an + 60), alter) * (1 - glatt(0.7 * q.zug, q.zug + q.rest, AB));
        const ox = (streu(b.id, nr, 1) - 0.5) * 0.9, oz = (streu(b.id, nr, 2) - 0.5) * 0.9, m = glatt(0, 60, AB), x = mix(b.cx[k] + ox * b.R[k], a.x + ox * a.R + a.wo.x * AB, m), z = mix(b.cz[k] + oz * b.R[k], a.z + oz * a.R + a.wo.z * AB, m);
        const kalt = schauer ? schauer.kaltBei(x, z, tt) : 0; if (kalt > 0.95) continue; voll *= 1 - kalt;      // über der Kaltluft fallen die Quellwolken zusammen
        const dick = AB > 0 ? q.dick : Math.min(b.wolke.top - b.wolke.basis, 40 + 0.45 * b.wolke.w * Math.min(alter, an)) * (0.8 + 0.4 * streu(b.id, nr, 6));
        liste.push({ id: b.id * 16 + (nr & 15), x, z, basis: b.wolke.basis, dick, R: Math.max(Math.min(b.wolke.R * 1.5 * Math.sqrt(q.st), breite(dick)), 0.55 * dick) * (0.6 + 0.4 * voll), voll, zieht: AB < 0, saugt: AB < q.zug });
      }
    }
    return liste;
  }

  /** was die Sonne am Boden abschirmt: Quellwolken und Schauer, von zehn Minuten vorher bis zum Ende des Zeitschritts (für feld.js) */
  const schattenZeit = (tt, f) => (f ? [-600, -400, -200, 0, 60, 120].map((d) => { const L = schatten(tt + d, f), A = new Float32Array(L.length * 5); L.forEach((w, i) => { A[i * 5] = w.x; A[i * 5 + 1] = w.z; A[i * 5 + 2] = w.R * 0.85; A[i * 5 + 3] = w.dick === undefined ? w.voll : w.voll * Math.min(1, 0.35 + w.dick / 260); A[i * 5 + 4] = w.basis; }); return [d, A]; }) : null);
  const schatten = (tt, f) => (schauer && f ? [...quellwolken(tt, f), ...schauer.schattenwolken(tt, f.stand.lcl)] : quellwolken(tt, f));

  /** Quellwolken in der weiteren Umgebung (nur fürs Bild): Basis, Anteil bedeckter Felder, Dicke und Radius der hiesigen Wolken */
  function wolkenlage() {
    if (!jetzt) return null; const st = jetzt.stand, mit = jetzt.baerte.filter((b) => b.wolke); if (!mit.length) return { basis: st.lcl, anteil: 0, dick: 0, R: 0 };
    const d = mit.map((b) => b.wolke.top - b.wolke.basis).sort((a, b) => a - b), r = mit.map((b) => b.wolke.R).sort((a, b) => a - b);
    return { basis: st.lcl, anteil: Math.min(1, mit.length / 60) * glatt(-150, 350, st.zi - st.lcl), dick: d[d.length >> 1], R: Math.max(Math.min(r[r.length >> 1] * 1.5, breite(d[d.length >> 1])), 0.5 * d[d.length >> 1]) };
  }

  G0?.wolken?.(nimmWolken);      // was vor dem Start schon ankam, und ab jetzt alles Weitere: Es kommt auch an, während das erste Feld noch rechnet
  const api = {
    luft, fuehler, verwalten, teile, wolken, schauer, zellen: (t) => (schauer ? schauer.zellen(tagesZeit(t)) : []), gefahr: (p, t) => schauer?.gefahr(p, tagesZeit(t)) ?? null,
    /** Schauer an einem Ort: { regen, kalt, wolke, … } ohne den Rest der Luft (für Bild und Ton) */
    wetterBei: (p, t) => { const h = hoehen.hoehe(p.x, p.z); return schauer ? schauer.wirkung(p, tagesZeit(t), h > -400 ? h : 0, jetzt ? lageAus(anteile(p, t), LB).lcl : 2500, WB) : null; },
    /** Himmel über einem Ort (fürs Bild): licht = Anteil der Sonnenstrahlung am Boden (1 = wolkenlos; Quellwolken zeichnet und schattet das Spiel selbst), ueber = Schichtwolken über dem
     *  Punkt (m), zug = ihre Bewegung (m/s), grad = Lufttemperatur dort (°C) */
    himmelBei: (p, t) => {
      if (!jetzt) return null; const h = uhrBei(t), st = { zi: 0, lcl: 0 }; let grad = 0; for (const [f, g] of anteile(p, t)) { const q = f.tag.stand(h); st.zi += g * q.zi; st.lcl += g * q.lcl; grad += g * q.temperatur(p.y); }
      const aus = { licht: 1, ueber: 3000, zug: null, grad }, E = W.echt; if (!tag.echt) return aus;
      const l = E.sonnig(p.x, p.z, h), nass = E.flaechenregen(p.x, p.z, h), quell = glatt(-150, 250, st.zi - st.lcl); aus.licht = Math.min(1, mix(l, Math.max(l, 1), 0.6 * quell * glatt(0.35, 0.7, l)), 1 - 0.85 * glatt(0, 0.25, nass));
      aus.ueber = mix(Math.max(st.lcl + 2200, 4800), st.lcl + 500, glatt(0, 0.3, nass)) - p.y; aus.zug = E.zugwind(); return aus;
    },
    wolkenlage, bereite, wetter: W, uhrBei,
    get feld() { return jetzt; }, get fernfeld() { return fernDa?.f ?? null; }, get stand() { return jetzt?.stand; }, get tag() { return tag; }, get baerte() { return jetzt ? jetzt.baerte : []; }, get arbeitet() { return laeuft; }, bodenBei: (x, z) => daten?.bodenBei(x, z),
    /** nur für Prüfungen: gerechnete Felder der Runde als [Kachel, Feld], und ob die Luft am Ort p schon ganz da ist */
    felder: () => [...lager].flatMap(([k, F]) => F.map((f) => [k, f])), geladen: (p, t) => !G0 || kacheln(p).every(([k, w]) => w <= 0 || lager.get(k)?.some((f) => f.stufe === stufeBei(t))),
    /** nur für Prüfungen: der Anteil, der unter ziehenden Wolken mitwandert */ nachzug: (p, t) => { const c = kontext(ctxB, p, t); schlaeuche(c.nah.filter((q) => q.zug), p, SB); return { x: SB.x, y: SB.y, z: SB.z }; },
    puls: (b, t, k = 0) => { puls(b, uhr * 3600 + t - b.lauf[k]); return P.e; }, ende: () => werk.ende(),
    nimmStellen, nimmHalten, nimmWolken, /** nur für Prüfungen: woher die Wolken jeder Kachel stammen */ wolkenquellen: (id) => [...(gezeigt ?? [])].filter(([, f]) => id === undefined || f.baerte.some((b) => b.id === id)).map(([k, f]) => [k, f.i !== undefined ? (f.vorlauf ? "vorlauf eines anderen" : "anderer") : f.U ? "Feld" : f.anker ? "Vorlauf" : "Bild", f.stufe]), /** kennt die Runde an dieser Stelle die echten Wolken? (sonst malt wolken.js dort passende) */ echteWolken: (x, z) => !!gezeigt?.has(`${Math.round(x / KACHEL)},${Math.round(z / KACHEL)}`), /** Uhr nachstellen (Ortszeit bei Flugzeit 0), wenn dieser Rechner hinter der Rundenzeit zurückbleibt */ stelleUhr: (h) => { uhr = h; }, get uhr0() { return uhr; },
  };
  return api;
}
