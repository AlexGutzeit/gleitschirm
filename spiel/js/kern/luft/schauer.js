// schauer.js – Überentwicklung: Quellwolken, die zu Schauer- und Gewitterzellen wachsen, ihr Regen, der Kaltluftausfluss und was er auslöst.
// Ohne three.js (läuft auch in Node).
//
// Lebenslauf einer Zelle (Byers & Braham 1949; Zeiten für einfache Wärmegewitter, Einzelwerte [A])
//  1. Aufbau (≈ 20 min): Der Aufwind trägt weit über das Kondensationsniveau, der Turm wächst auf 6–10 km, unter der Basis saugt es großflächig.
//  2. Reife (≈ 25 min): Regen fällt neben dem Aufwind aus, verdunstet und kühlt die Luft. Sie stürzt mit herab und fließt am Boden auseinander.
//  3. Zerfall (≈ 25 min): Die Kaltluft schneidet den Aufwind vom Warmluftnachschub ab, es regnet aus, der Amboss bleibt stehen.
//
// Kaltluftausfluss: ein Dichtestrom. Seine Front läuft mit c ≈ 1,05·√(g·Δθ/θ·h) – mit Δθ ≈ 5,5 K und h ≈ 750 m gut 12 m/s –, wird mit der Entfernung
//  flacher und langsamer und läuft je Richtung verschieden weit: talaus schnell, Berge über der Kaltluft halten sie auf (Tabelle je Himmelsrichtung).
//  Vor der Front muss die warme Luft nach oben ausweichen: ein Band kräftigen Steigens, dahinter überall Sinken und keine Thermik mehr.
//  Wo die gehobene Luft ihr Kondensationsniveau erreicht, stehen neue Wolken, und manche davon werden zur nächsten Zelle (bis zur dritten Generation).
//
// Wo und wann eine Zelle entsteht: Je Planfeld (9 km) ist der höchste Berg der Kandidat, denn dort löst die Thermik zuerst und am kräftigsten aus. Seine
//  Entstehungsrate (je Stunde) ist ein Produkt aus dem, was die Physik des Tages vorgibt:
//   · Lage: Labilität der Luft darüber (Menü „Schauer“) mal Neigung des Monats,
//   · Wolken: Kommt die Thermik über das Kondensationsniveau (schichtung.js)? Bei Blauthermik wächst nichts,
//   · Thermikstärke der Stunde, mal Heizung am Berg: Sonne auf seinen Hängen (Ostseiten früher, Westseiten später), Schnee heizt nicht,
//   · Höhe des Bergs.
//  Der Zufall (Poisson-Prozess mit dieser Rate) steht für das, was man auch in echt vorher nicht weiß: Feuchte in der Höhe, Einmischen, welcher Bart gewinnt.
//  Je mehr der Tag hergibt, desto wahrscheinlicher, früher und kräftiger die Zelle.
//  Ob sie regnet, entscheidet die Mächtigkeit der Wolke: Unter etwa 2,5–3,5 km (Oberseite wärmer als rund −12 °C) bilden sich kaum Eis und große Tropfen [A];
//  der Turm fällt nach gut einer halben Stunde trocken in sich zusammen. Wie hoch er kommt, begrenzen Tag und Berg, wie viel trockene Luft er dabei einmischt, ist Zufall. Ohne Regen keine Kaltluft, kein Amboss, keine Folgezellen (c.nass 0 … 1).
//
// Massenbilanz: Alle drei Teile (Aufwind, Regenschacht, Ausfluss) sind achsensymmetrische Stromfunktionen ψ(r, z); Radialwind und Vertikalwind folgen aus
//  derselben Größe, es strömt überall gleich viel hinein wie heraus. Nur die Verformung der Front durch das Gelände verletzt das ein wenig.
//
// Orte und Zeiten folgen allein aus Startwert, Gelände und Uhrzeit: In einer Runde mit Freunden steht für alle derselbe Schauer am selben Ort.
import { klemme, glatt, mix } from "../mathe.js";
import { tagUm } from "./umgebung.js";
import { steigwert } from "./schichtung.js";
import { einstrahlung } from "../sonne.js";
import { schneeAnteil } from "../jahreszeit.js";
import { RR, T as TEMP, H0 as UTC0, NH as STUNDEN } from "../wetter/messraster.js";

// Neigung zu Wärmegewittern über das Jahr, zusätzlich zu dem, was Temperatur und Feuchte des Monats ohnehin hergeben. Geeicht, bis die Häufigkeit zu den Messwerten passt:
// Tage mit sonnigem Vormittag und Regen danach in Kössen, Kufstein, Kitzbühel 2010–2025 (GeoSphere Austria): April 7, Mai 18, Juni 22, Juli 24, August 20, September 10 %
const MONATE = [0, 0, 0.2, 0.8, 0.95, 1, 1, 0.9, 0.85, 0.3, 0, 0];
const RATE = 0.20, H0 = 11, NH = 19, DH = 0.5;                       // je Stunde bei vollen Bedingungen, geeicht: An einem durchschnittlichen Julitag mit sonnigem Morgen (Neigung 1) trifft der Regen einen Ort mit rund 25 % Wahrscheinlichkeit; Stundenraster ab 11 Uhr
const RASTER = 9000, WEIT = 42000, NA = 48, NT = 90, DTF = 60;         // m Planfeld, m Umkreis; Fronttabelle: Richtungen, Schritte je 60 s
const T_AUF = 1200, T_REIF = 1500, T_AUS = 1500, T_POOL = T_AUF + 180;  // s
const T_MITTE = T_AUF + 750;                                           // s: Mitte des kräftigen Regens
const LEBEN = T_POOL + NT * DTF;                                       // so lange wirkt die Zelle samt Ausfluss nach
// Wie kalt der Ausfluss wird, hängt daran, wie trocken die Luft unter und neben der Wolke ist und wie dicht der Regen fällt; das weiß man vorher nicht. Spanne geeicht an 9.657 Schauern
// nach sonnigem Vormittag, Mai–September, 13–20 Uhr, an Talstationen (MeteoSchweiz, GeoSphere Austria, DWD 2022–2026): stärkste Böe beim Schauer im Viertel der Fälle unter 28 km/h, in der
// Mitte 36, im oberen Viertel über 49, im stärksten Zehntel über 62; Abkühlung in der Mitte 7 K, im stärksten Viertel über 9 K (enthält die fehlende Sonne)
const KALT = [0.2, 1.7, 2];
const BOEE = 1.25;                                                     // Wind im Kopf der Front gegenüber ihrem Tempo
const DELTA = 700;                                                     // m: Breite der Hebungszone an der Front
const zufallswert = (a, b, c = 0) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); h ^= h >>> 16; h = Math.imul(h, 2246822519); h ^= h >>> 13; return (h >>> 0) / 4294967296; };
const dGlatt = (a, b, x) => { const t = klemme((x - a) / (b - a), 0, 1); return 6 * t * (1 - t) / (b - a); };

export const frontTempo = (dTheta = 5.5, h = 750) => 1.05 * Math.sqrt(9.81 * dTheta / 300 * h);

/** Verlauf einer Zelle: a = Alter in s. auf: Aufwind, regen: Regen und Regenschacht, turm: erreichte Höhe (Anteil), amboss, dichte: Deckkraft der Wolke, aus: Auflösung, regenSeit: s seit dem ersten Tropfen */
export function verlauf(a) {
  return {
    auf: glatt(0, 800, a) * (1 - glatt(T_AUF + 500, T_AUF + T_REIF, a)),
    regen: glatt(T_AUF, T_AUF + 420, a) * (1 - glatt(T_AUF + T_REIF - 200, T_AUF + T_REIF + T_AUS, a)),
    turm: mix(0.12, 1, glatt(0, T_AUF + 300, a)), amboss: glatt(T_AUF, T_AUF + 1500, a),
    dichte: glatt(0, 260, a) * (1 - glatt(T_AUF + T_REIF + 600, T_AUF + T_REIF + T_AUS + 1500, a)),
    aus: glatt(T_AUF + T_REIF, T_AUF + T_REIF + T_AUS, a), regenSeit: a - T_AUF,          // aus: der Turm löst sich von unten auf, der Amboss bleibt
  };
}

/** wahl: { labil 0…2 (0 = keine Überentwicklung), monat, wind (m/s), windRichtung (°) }; Zeiten in Sekunden seit Mitternacht (Ortszeit) */
export function baueSchauer({ hoehen, wahl, seed = 7 }) {
  const echt = wahl.echt || null, labil = echt ? 1.3 : klemme(wahl.labil || 0, 0, 2), neigung = echt ? 1 : labil * MONATE[wahl.monat ?? 6]; if (!(neigung > 0.02)) return null;
  const a0 = (wahl.windRichtung || 0) * Math.PI / 180, hoch = echt?.zugwind(), U = hoch ? Math.hypot(hoch.x, hoch.z) / 0.8 : 1.4 * (wahl.wind || 0), zugAlle = hoch ?? { x: -Math.sin(a0) * U * 0.8, z: Math.cos(a0) * U * 0.8 };      // Zellen ziehen mit dem Wind in der Höhe
  const felder = new Map(); let alle = [], plant = null, fern = null;
  const h11 = (x, z) => { const h = hoehen.hoehe(x, z, 11); return h > -400 ? h : null; };

  /** höchster Punkt im Umkreis: Zellen entstehen über den Bergen, die zuerst und am stärksten heizen */
  function gipfel(x, z, r) { let b = null; for (let j = -r; j <= r; j += r / 6) for (let i = -r; i <= r; i += r / 6) { const h = h11(x + i, z + j); if (h !== null && (!b || h > b.h)) b = { x: x + i, z: z + j, h }; } return b; }
  // Tagesgang der Luft je 2×2 Planfelder: hängt nur vom Ort ab, damit in einer Runde alle dasselbe rechnen
  const tage = new Map();
  function tagBei(i, j) { const a = i >> 1, b = j >> 1, k = `${a},${b}`; let T = tage.get(k); if (!T) tage.set(k, T = { tag: tagUm(hoehen, (2 * a + 1) * RASTER, (2 * b + 1) * RASTER, wahl, 11, 800), staende: new Map() }); return T; }
  /** Was der Tag zur Stunde h hergibt (0 … gut 1): Wolkenbildung × Thermikstärke. An Bergen steigt es höher als im Gebietsmittel, deshalb zählt schon etwas Abstand nach unten */
  function tagesgang(T, h) {
    const k = Math.round(h / DH); let v = T.staende.get(k); if (v !== undefined) return v;
    const st = T.tag.stand(k * DH), w = steigwert(st); v = glatt(-260, 160, st.zi - st.lcl) * glatt(0.4, 1.4, w) * (w / 2.5) ** 1.5; T.staende.set(k, v); return v;
  }
  // Bis aus Quellwolken ein Schauer wird, vergehen Stunden: Erst müssen viele von ihnen die trockene Luft darüber anfeuchten. An sonnigen Tagen beginnt der Regen in Kössen,
  // Kufstein und Kitzbühel im Mittel erst zwischen 18 und 19 Uhr, vor 16 Uhr an höchstens jedem sechsten Tag (GeoSphere Austria 2010–2025);
  // in gewittriger Luft (labil > 1) geht es rund eine Stunde schneller [A]
  const eilig = Math.max(0, labil - 1), reife = (h) => glatt(13 - 0.75 * eilig, 17.5 - eilig, h);
  /** Heizung am Berg gegenüber ebenem, schneefreiem Boden: Sonne auf den Hängen im Umkreis von 1,6 km, Schnee heizt nicht */
  function heizung(ort, T) {
    const F = []; for (let b = -1600; b <= 1600; b += 640) for (let a = -1600; a <= 1600; a += 640) { const x = ort.x + a, z = ort.z + b, o = h11(x + 250, z), w = h11(x - 250, z), s = h11(x, z + 250), n = h11(x, z - 250); if (o === null || w === null || s === null || n === null) continue;
      const nx = (w - o) / 500, nz = (n - s) / 500, l = Math.hypot(nx, 1, nz), N = { x: nx / l, y: 1 / l, z: nz / l }, h = (o + w + s + n) / 4; F.push({ N, frei: (1 - schneeAnteil(h, N, T.tag.schnee)) / N.y }); }
    const OBEN = { x: 0, y: 1, z: 0 };
    return (h) => { const s = T.tag.sonne(h - 0.75).richtung, flach = einstrahlung(OBEN, s, 1500); if (!F.length || flach < 1) return 0; let q = 0; for (const f of F) q += einstrahlung(f.N, s, 1500) * f.frei; return Math.min(1.6, q / F.length / flach); };      // der Boden gibt die Wärme etwas verzögert ab
  }
  /** kraft 0…1: was Tag und Berg hergeben, bestimmt die Höhe des Turms mit (null: ausgewachsene Schauerzelle, für Prüfungen).
   *  mess { nass, kalt, zug }: gemessener Schauer; dann ist ort die Mitte des Regens zur Zeit seiner größten Stärke (T_MITTE nach t0), zug seine eigene Zugbahn (m/s) */
  function neueZelle(id, ort, t0, staerke, gen, kraft = null, mess = null) {
    let tief = 1e9; for (let k = 0; k < 24; k++) for (const r of [1500, 3000, 4500]) { const h = h11(ort.x + r * Math.cos(k * Math.PI / 12), ort.z + r * Math.sin(k * Math.PI / 12)); if (h !== null) tief = Math.min(tief, h); }
    const c = { id, x: ort.x, z: ort.z, h: ort.h, tief: tief < 1e8 ? tief : ort.h, t0, s: staerke, gen, seite: zufallswert(id, 21) * 2 * Math.PI, hub: (kraft === null ? mix(3600, 6400, zufallswert(id, 22)) : mix(1400, 6400, kraft * zufallswert(id, 22) ** 0.7)) * (0.75 + 0.25 * labil), front: new Float32Array(NA * NT) };
    c.nass = kraft === null ? 1 : glatt(2500, 3700, c.hub * c.s); c.kalt = kraft === null ? 1 : mix(KALT[0], KALT[1], zufallswert(id, 24) ** KALT[2]); if (mess) { c.nass = mess.nass; c.kalt = mess.kalt; } c.sk = c.s * mix(0.55, 1, c.nass) * c.kalt; c.eile = mix(1.5, 1, c.nass);      // sk: Stärke der Kaltluft, eile: trockene Türme leben kürzer
    const zug = c.zug = mess?.zug ?? zugAlle;
    // Regen fällt neben dem Aufwind, meist zur Leeseite hin versetzt
    const w = U > 1.5 ? Math.atan2(zug.z, zug.x) + (zufallswert(id, 23) - 0.5) * 1.2 : c.seite; c.rx = Math.cos(w) * 1300 * staerke; c.rz = Math.sin(w) * 1300 * staerke;
    if (mess) { c.x -= c.rx + zug.x * T_MITTE; c.z -= c.rz + zug.z * T_MITTE; }
    // Weg der Front je Richtung: Gelände, das über die Kaltluft hinausragt, bremst sie
    for (let k = 0; k < NA; k++) { const ca = Math.cos(k * 2 * Math.PI / NA), sa = Math.sin(k * 2 * Math.PI / NA); let r = 900 * staerke, hoch = -1e9;
      const X = c.x + c.rx + zug.x * T_POOL, Z = c.z + c.rz + zug.z * T_POOL;
      for (let n = 0; n < NT; n++) { c.front[k * NT + n] = r; const h = h11(X + ca * (r + 400), Z + sa * (r + 400)); if (h !== null) hoch = Math.max(hoch, h, mix(h, hoch, 0.75));
        const ueber = (hoch - c.tief) / tiefe(c, r, n * DTF); r += tempo(c, r, n * DTF) * (1 - 0.8 * glatt(1.1, 2.6, ueber)) * DTF; } }
    return c;
  }
  // Dicke (m) und Fronttempo (m/s) der Kaltluft nach Entfernung und Zeit seit dem ersten Ausfließen
  const tiefe = (c, r, tau) => 750 * c.sk * (1 - 0.55 * glatt(2000, 10000, r)) * mix(0.75, 1, glatt(0, 500, tau));
  const tempo = (c, r, tau) => frontTempo(5.5 * c.sk) * (1 - 0.8 * glatt(1500, 9500, r)) * (1 - 0.92 * glatt(1700, 4200, tau));
  /** Radius, Tempo der Front in Richtung w (rad, 0 = Ost, im Sinn x → z) */
  function frontBei(c, w, tau) {
    const a = ((w / (2 * Math.PI)) % 1 + 1) % 1 * NA, i = Math.floor(a), u = a - i, n = klemme(tau / DTF, 0, NT - 1.001), m = Math.floor(n), v = n - m, A = (i % NA) * NT + m, B = ((i + 1) % NA) * NT + m, F = c.front;
    return { r: (F[A] * (1 - u) + F[B] * u) * (1 - v) + (F[A + 1] * (1 - u) + F[B + 1] * u) * v, c: ((F[A + 1] - F[A]) * (1 - u) + (F[B + 1] - F[B]) * u) / DTF };
  }
  /** Echter Tag: Schauer stehen dort und dann, wo Radar und Stationen Regen gemessen haben. Je Planfeld und Stunde zählt der stärkste Punkt, wenn er alles im Umkreis von 5 km
   *  übertrifft und deutlich nasser ist als die weitere Umgebung; gleichmäßiger Regen über der Fläche ist kein Schauer (echt.flaechenregen). Wie kalt der Ausfluss wird, sagt der gemessene
   *  Temperatursturz (7 K = mittlerer Schauer, siehe KALT) */
  function planeGemessen(i, j) {
    const M = echt.M, L = [], fz = 12 - echt.utc(12), RING = [[1.6, 6], [3.2, 8], [5, 12]];
    for (let s = 1; s < STUNDEN; s++) { let b = null; const regen = (x, z) => { const r = M.wert(RR, x, z, UTC0 + s); return r === r ? r : 0; };
      for (let q = 0; q < 8; q++) for (let p = 0; p < 8; p++) { const x = (i + (p + 0.5) / 8) * RASTER, z = (j + (q + 0.5) / 8) * RASTER, r = regen(x, z); if (r >= 1 && (!b || r > b.r)) b = { x, z, r }; } if (!b) continue;
      let hoechst = true; for (const [km, n] of RING) for (let k = 0; k < n && hoechst; k++) if (regen(b.x + km * 1000 * Math.cos(k * 2 * Math.PI / n), b.z + km * 1000 * Math.sin(k * 2 * Math.PI / n)) > b.r) hoechst = false; if (!hoechst) continue;
      let fern = 0; for (let k = 0; k < 12; k++) fern += regen(b.x + 10000 * Math.cos(k * Math.PI / 6), b.z + 10000 * Math.sin(k * Math.PI / 6)) / 12; if (b.r < 2 * fern) continue;
      const id = Math.floor(zufallswert(i * 64 + s, j, 4711) * 1073741824), sturz = M.wert(TEMP, b.x, b.z, UTC0 + Math.max(0, s - 2)) - M.wert(TEMP, b.x, b.z, UTC0 + s), h = h11(b.x, b.z); if (h === null) continue;
      // Wann in dieser Stunde? Wenn das wandernde Regenband hier am kräftigsten ist; mit ihm zieht auch die Zelle
      let wann = s - 0.5 + (zufallswert(id, 2) - 0.5) / 3, r0 = 0.5; for (let k = 0; k <= 12; k++) { const r = echt.R.regen(b.x, b.z, UTC0 + s - 1 + k / 12); if (r > r0) { r0 = r; wann = s - 1 + k / 12; } } const v = r0 > 0.5 ? echt.R.zug(b.x, b.z, Math.max(0, Math.min(STUNDEN - 2, Math.floor(wann)))) : null, bahn = v ? { x: v.x, z: v.z } : null;
      L.push(neueZelle(id, { x: b.x, z: b.z, h }, (UTC0 + wann + fz) * 3600 - T_MITTE, mix(0.72, 1.22, glatt(1, 22, b.r)), 0, glatt(0.5, 12, b.r), { nass: glatt(0.4, 2.5, b.r), kalt: klemme((sturz === sturz ? sturz : 4) / 7, 0.25, 1.6), zug: bahn })); }
    return L;
  }
  /** Zellen eines Planfelds samt ihrer Ableger */
  function planeFeld(i, j) {
    if (echt) return planeGemessen(i, j);
    const id = Math.floor(zufallswert(i, j, seed) * 1073741824), L = [], ort = gipfel((i + 0.5) * RASTER, (j + 0.5) * RASTER, RASTER * 0.42); if (!ort) return L;
    const basis = RATE * neigung * (0.35 + 0.65 * glatt(700, 1600, ort.h)), ziel = -Math.log(1 - zufallswert(id, 3)); if (ziel > basis * NH * DH * 1.6) return L;        // mehr gibt kein Tag her
    const T = tagBei(i, j), heiz = heizung(ort, T); let summe = 0, t0 = null, K = 0;
    for (let n = 0; n < NH; n++) { const h = H0 + (n + 0.5) * DH, r = tagesgang(T, h) * heiz(h), d = basis * r * reife(h) * DH; if (summe + d > ziel) { t0 = (H0 + (n + (ziel - summe) / d) * DH) * 3600; K = klemme(r, 0, 1); break; } summe += d; }
    if (t0 === null) return L;
    L.push(neueZelle(id, ort, t0, klemme(0.68 + 0.3 * K + 0.24 * zufallswert(id, 4), 0.7, 1.22), 0, K));
    // Ableger: wo die Front warme Luft gegen einen Berg hebt
    for (let q = 0; q < L.length && L.length < 5; q++) { const e = L[q]; if (e.gen >= 2 || e.nass < 0.3) continue;
      for (let n = 0; n < 3; n++) { const s = e.id * 7 + n + 1, tau = mix(720, 1800, zufallswert(s, 5)), w = zufallswert(s, 6) * 2 * Math.PI, r = frontBei(e, w, tau).r, X = e.x + e.rx + e.zug.x * T_POOL + Math.cos(w) * r, Z = e.z + e.rz + e.zug.z * T_POOL + Math.sin(w) * r, o = gipfel(X, Z, 1400), t0 = e.t0 + T_POOL + tau + 240, r0 = tagesgang(T, t0 / 3600);
        if (!o || r < 3200 || zufallswert(s, 7) > 0.27 * neigung * Math.min(1.2, r0) * (0.5 + 0.5 * glatt(200, 900, o.h - e.tief)) || L.some((g) => Math.hypot(g.x - o.x, g.z - o.z) < 3500)) continue;
        L.push(neueZelle(Math.floor(zufallswert(s, 8) * 1073741824), o, t0, e.s * mix(0.8, 1.08, zufallswert(s, 9)), e.gen + 1, klemme(r0, 0, 1))); } }
    return L;
  }
  /** Umkreis des Piloten planen; lädt dafür die groben Höhen nach */
  async function plane(x, z) {
    const lauf = []; for (let j = Math.floor((z - WEIT) / RASTER); j <= Math.floor((z + WEIT) / RASTER); j++) for (let i = Math.floor((x - WEIT) / RASTER); i <= Math.floor((x + WEIT) / RASTER); i++) if (!felder.has(`${i},${j}`)) lauf.push([i, j]);
    fern = { x, z }; if (!lauf.length) return; await Promise.all([hoehen.ladeUm?.(x, z, WEIT + 20000, 11), echt?.ladeUm(x, z, WEIT + 13000)]);
    for (const [i, j] of lauf) { felder.set(`${i},${j}`, planeFeld(i, j)); if (typeof window !== "undefined") await new Promise((r) => setTimeout(r)); }
    for (const k of [...felder.keys()]) { const [i, j] = k.split(",").map(Number); if (Math.hypot((i + 0.5) * RASTER - x, (j + 0.5) * RASTER - z) > 2.2 * WEIT) felder.delete(k); }
    alle = [...felder.values()].flat(); merk.t = NaN;
  }
  function verwalten(p) { if (plant || (fern && Math.hypot(p.x - fern.x, p.z - fern.z) < 6000)) return plant; return plant = plane(p.x, p.z).catch((e) => console.warn("Schauer:", e.message)).finally(() => { plant = null; }); }

  // ------------------------------------------------------------------ Stand zu einer Zeit
  const merk = { t: NaN, L: [] };
  /** alle Zellen, die gerade leben oder deren Kaltluft noch läuft, mit Ort, Verlauf und Radien */
  function zellen(t) {
    if (Math.abs(t - merk.t) < 0.25) return merk.L; merk.t = t; merk.L = [];
    for (const c of alle) { const a = t - c.t0; if (a < 0 || a > LEBEN) continue; const v = verlauf(a * c.eile), zug = c.zug, tau = a - T_POOL, zeitZug = Math.min(a, T_AUF + T_REIF + T_AUS);
      v.regen *= c.nass; v.amboss *= c.nass; merk.L.push({ c, zug, id: c.id, a, ...v, nass: c.nass, s: c.s, gen: c.gen, h: c.h, tief: c.tief, x: c.x + zug.x * zeitZug, z: c.z + zug.z * zeitZug, rx: c.x + c.rx + zug.x * zeitZug, rz: c.z + c.rz + zug.z * zeitZug, R: 1150 * c.s, Rr: 950 * c.s, hub: c.hub * c.s * v.turm,
        px: c.x + c.rx + zug.x * T_POOL, pz: c.z + c.rz + zug.z * T_POOL, tau, kalt: tau > 0 && c.nass > 0.05 ? c.nass * glatt(0, 240, tau) * (1 - glatt(NT * DTF - 1500, NT * DTF, tau)) : 0 }); }
    return merk.L;
  }

  /** Wirkung am Ort p: aus = { x, y, z (m/s), sigma (Turbulenz m/s), thermik (Faktor), regen 0…1, kalt 0…1, wolke 0…1 }; hg: Boden, basis: Kondensationsniveau */
  function wirkung(p, t, hg, basis, aus) {
    aus.x = aus.y = aus.z = aus.sigma = aus.regen = aus.kalt = aus.wolke = 0; aus.thermik = 1; const hag = Math.max(0, p.y - hg); let s2 = 0;
    for (const Z of zellen(t)) {
      const dx = p.x - Z.x, dz = p.z - Z.z, r2 = dx * dx + dz * dz; if (r2 > 2.6e8) continue;
      // --- Aufwind: unter der Basis mit der Höhe zunehmend (großräumiger Sog), stärkster Wert in der Wolkenmitte
      if (Z.auf > 0 && r2 < 1.4e8) {
        const zb = Math.max(300, basis - Z.tief), y = Math.max(0, p.y - Z.tief), H = zb + Z.hub, wB = 6.5 * Z.s * mix(0.7, 1, Z.nass), wM = 15 * Z.s * mix(0.6, 1, Z.nass), m = zb + 0.45 * Z.hub; let w, dw;
        if (y < zb) { w = wB * y / zb; dw = wB / zb; } else if (y < m) { const u = (y - zb) / (m - zb); w = mix(wB, wM, u); dw = (wM - wB) / (m - zb); } else if (y < H) { const u = (y - m) / (H - m); w = wM * (1 - u * u); dw = -2 * wM * u / (H - m); } else { w = 0; dw = 0; }
        const R2 = Z.R * Z.R, g = Math.exp(-r2 / R2), ring = 0.6, RR = 4 * Z.R, h4 = (r2 / (RR * RR)) ** 2, e4 = Math.exp(-h4), F = 1 - g - ring * (1 - e4);          // ring: Ausgleichssinken im Umkreis von einigen Kilometern
        aus.y += Z.auf * w * (g - ring * 2 * h4 / Math.max(1e-6, r2 / R2) * e4); const ur = -Z.auf * dw * R2 * F / (2 * Math.max(1, r2)); aus.x += ur * dx; aus.z += ur * dz;
        if (p.y > basis - 50 && y < H) s2 += (3.0 * Z.s * Z.dichte * Math.exp(-((r2 / (1.9 * R2)) ** 2))) ** 2;
        s2 += (0.9 * Z.auf * g) ** 2;
      }
      if (p.y > basis && p.y < basis + Z.hub) aus.wolke = Math.max(aus.wolke, Math.exp(-((r2 / (2.6 * Z.R * Z.R)) ** 2)) * Z.dichte * (1 - Z.aus));
      // --- Regenschacht: fallende Kaltluft, am Boden läuft sie auseinander
      if (Z.regen > 0) {
        const ax = p.x - Z.rx, az = p.z - Z.rz, q2 = (ax * ax + az * az) / (Z.Rr * Z.Rr);
        if (q2 < 60) {
          const oben = basis - Z.tief + 0.35 * Z.hub, y = Math.max(0, p.y - hg), k = 900, u = klemme(y / k, 0, 1), auf = u * (2 - u), dAuf = u < 1 ? 2 * (1 - u) / k : 0, ab = 1 - glatt(oben, oben + 1500, p.y - Z.tief), dAb = -dGlatt(oben, oben + 1500, p.y - Z.tief);
          const W = 6.5 * Z.s * Z.regen * (0.4 + 0.6 * Z.c.kalt), g = Math.exp(-q2), h4 = (q2 / 10) ** 2, e4 = Math.exp(-h4);        // ausgeglichen im Umkreis von gut 3 Radien
          aus.y -= W * auf * ab * (g - 2 * h4 / Math.max(1e-6, q2) * e4); const ur = W * (dAuf * ab + auf * dAb) * (e4 - g) / (2 * Math.max(0.02, q2)); aus.x += ur * ax; aus.z += ur * az;
          const naess = Z.regen * Math.exp(-((q2 / 1.7) ** 2)) * ab; aus.regen = Math.max(aus.regen, naess); s2 += (1.6 * naess * (0.4 + 0.6 * Z.c.kalt)) ** 2; }
      }
      // --- Kaltluft: Ausfluss am Boden, Hebung an der Front, Sinken dahinter
      if (Z.kalt > 0) {
        const ax = p.x - Z.px, az = p.z - Z.pz, r = Math.hypot(ax, az) || 1, f = frontBei(Z.c, Math.atan2(az, ax), Z.tau); if (r > f.r + 3500) continue;
        const h = tiefe(Z.c, f.r, Z.tau), c = BOEE * Math.max(f.c, 0) * Z.kalt, zeta = hag / h, P = h * zeta * Math.exp(-zeta), dP = (1 - zeta) * Math.exp(-zeta);
        const S = 1 - glatt(f.r - 0.35 * DELTA, f.r + 0.65 * DELTA, r), dS = -dGlatt(f.r - 0.35 * DELTA, f.r + 0.65 * DELTA, r), wind = c * r / f.r * S * dP;
        aus.x += wind * ax / r; aus.z += wind * az / r; aus.y -= c / f.r * (2 * S + r * dS) * P;
        const kraft = Math.min(1.2, c / 11), nahF = Math.exp(-(((r - f.r) / 550) ** 2)); s2 += (2.1 * kraft * nahF * Math.exp(-zeta / 1.6)) ** 2 + (1.1 * kraft * S * Math.exp(-zeta)) ** 2;
        // hinter der Front kein Nachschub vom Boden mehr, davor läuft warme Luft zusammen: stärkere Bärte
        aus.thermik *= (1 - 0.93 * S * Z.kalt * (1 - 0.6 * glatt(2700, 5400, Z.tau))) * (1 + 0.5 * kraft * (1 - S) * Math.exp(-(((r - f.r - 1000) / 1000) ** 2))); aus.kalt = Math.max(aus.kalt, S * Z.kalt);
      }
    }
    if (echt) { const r = nass(p, t, aus); if (r > 0) { const unter = 1 - glatt(basis + 1200, basis + 2600, p.y); aus.regen = Math.max(aus.regen, r * unter); aus.wolke = Math.max(aus.wolke, glatt(basis + 50, basis + 450, p.y) * (1 - glatt(basis + 2200, basis + 3200, p.y)) * Math.min(1, 4 * r)); } }
    aus.sigma = Math.sqrt(s2); return aus;
  }
  // Landregen am Ort (0…1): ändert sich langsam, also je Fühler nur alle 20 s oder 300 m neu gelesen
  const nassMerk = new WeakMap(); function nass(p, t, wer) { let m = nassMerk.get(wer); if (!m || Math.abs(t - m.t) > 20 || Math.abs(p.x - m.x) + Math.abs(p.z - m.z) > 300) nassMerk.set(wer, m = { t, x: p.x, z: p.z, r: echt.flaechenregen(p.x, p.z, t / 3600) }); return m.r; }

  /** Anteil Kaltluft am Boden (0…1) an einem Ort: dort stehen keine neuen Bärte und Quellwolken */
  function kaltBei(x, z, t) {
    let k = 0; for (const Z of zellen(t)) { if (Z.kalt <= 0) continue; const ax = x - Z.px, az = z - Z.pz, r = Math.hypot(ax, az); if (r > 16000) continue; k = Math.max(k, Z.kalt * (1 - 0.6 * glatt(2700, 5400, Z.tau)) * (1 - glatt(-300, 500, r - frontBei(Z.c, Math.atan2(az, ax), Z.tau).r))); }
    return k;
  }

  /** neue Quellwolken über der Front: [{ x, z, basis, dick, R, voll, zieht }] im Format von atmosphaere.wolken */
  function frontwolken(t, basis) {      // basis: Höhe (m), oder (x, z) → Höhe, wo die Wolke entstand
    const L = [], TAKT = 300, DAUER = 780;
    for (const Z of zellen(t)) { if (Z.tau < 200 || Z.kalt <= 0 || Z.nass < 0.3) continue;
      for (let n = Math.max(0, Math.floor((Z.tau - DAUER) / TAKT)); n * TAKT <= Z.tau; n++) for (let k = 0; k < 14; k++) {
        const s = Z.id * 31 + n * 14 + k; if (zufallswert(s, 31) > 0.30 + 0.16 * labil) continue; const w = (k + zufallswert(s, 32)) * 2 * Math.PI / 14, tau = n * TAKT, a = Z.tau - tau, f = frontBei(Z.c, w, tau); if (a > DAUER || f.c < 2.5) continue;
        const X = Z.px + Math.cos(w) * (f.r + 350), Y = Z.pz + Math.sin(w) * (f.r + 350), voll = glatt(0, 240, a) * (1 - glatt(DAUER - 330, DAUER, a)), dick = mix(250, 1300, zufallswert(s, 33) ** 1.5) * glatt(0, 420, a) + 80;
        L.push({ id: 5e9 + s % 1e9, x: X + Z.zug.x * a, z: Y + Z.zug.z * a, basis: typeof basis === "function" ? basis(X, Y) : basis, dick, R: (170 + 0.42 * dick) * (0.6 + 0.4 * voll), voll, zieht: a < 400 }); } }
    return L;
  }
  /** Schatten der Schauerwolken für die Bodenheizung, im Format der Quellwolken */
  const schattenwolken = (t, basis) => zellen(t).filter((Z) => Z.dichte > 0.05).map((Z) => ({ x: Z.x, z: Z.z, basis, R: Z.R * (1.7 + 1.9 * Z.amboss), voll: Z.dichte }));

  /** Lage für Autopilot und Anzeige: nächste gefährliche Zelle { d (m bis zum Aufwind bzw. Regen), x, z, a, front: s bis zur Front (0 = schon da, Infinity = kommt nicht) } */
  function gefahr(p, t) {
    let best = null;
    for (const Z of zellen(t)) { if (Z.dichte < 0.15 && Z.kalt <= 0) continue; const d = Math.min(Math.hypot(p.x - Z.x, p.z - Z.z) - 1.4 * Z.R, Math.hypot(p.x - Z.rx, p.z - Z.rz) - 1.2 * Z.Rr), ax = p.x - Z.px, az = p.z - Z.pz, r = Math.hypot(ax, az), w = Math.atan2(az, ax); let front = Infinity;
      if (Z.nass > 0.05) for (let q = Math.max(0, Z.tau); q < NT * DTF; q += 60) { const f = frontBei(Z.c, w, q); if (f.r >= r) { if (f.c > 2 || q === Math.max(0, Z.tau)) front = q - Z.tau; break; } if (f.c < 1.2 && q > 1200) break; }
      const n = { id: Z.id, d, x: Z.x, z: Z.z, a: Z.a, front, regen: Z.regen }; if (!best || Math.min(n.d / 9, n.front) < Math.min(best.d / 9, best.front)) best = n; }
    return best;
  }
  return { plane, verwalten, zellen, wirkung, kaltBei, frontwolken, schattenwolken, gefahr, frontBei, labil, neigung, zug: zugAlle, get alle() { return alle; }, /** nur für Prüfungen */ setze(L) { alle = L; merk.t = NaN; }, neueZelle };
}
