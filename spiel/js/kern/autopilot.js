// autopilot.js – ein einfacher Pilot aus Regeln. Ohne three.js. Fliegt die Mitflieger (kern/mitflieger.js) und die Testflüge (test/luft.mjs).
//   bauePilot: die Hände – Kurs halten, Bärte zentrieren, abfangen. Er benutzt nur, was ein Pilot auch merkt: Vario, Kurs, Lage, Ort und den
//              Abstand zum Gelände, nicht das Windfeld selbst.
//   baueAutopilot: beides zusammen, samt Ausflaren vor dem Aufsetzen.
//   baueLotse: der Kopf – wohin als Nächstes (Wolken und Auslöser lesen), am Hang soaren, nicht ins Lee treiben, Abstand zum Hang, zur Basis und
//              zu anderen Schirmen, landen.
//   Mit einer Strecke (kern/strecke.js) fliegt er Kilometer statt Kreise am Hausberg: Er folgt der geplanten Linie, nimmt unterwegs nur Bärte, die sich
//              lohnen (je höher er schon ist, desto wählerischer), dreht bis zur Basis auf, bevor er ein Tal quert, und fährt heim, bevor die Thermik endet.
//   Schauer: Er sieht die Zellen am Himmel. In ihrer Nähe steigt er nicht mehr ein und bleibt weit unter der Basis; reicht die Zeit bis zur Böenfront
//              nicht mehr zum Weiterfliegen, landet er – abseits der Zelle, mit angelegten Ohren und Gas, wenn er sonst nicht rechtzeitig unten wäre.
//
// Zentrieren: Er merkt sich die letzten 40 s (Ort und Steigen), verschiebt die Orte mit der Neigung des Barts im Wind und schätzt daraus, wo der
// Kern sitzt (Glockenprofil, kleinste Fehlerquadrate) – das „Bild vom Bart“ im Kopf. Eingedreht wird zu der Seite, auf der es den Flügel hebt.
// Steigt es nirgends mehr, sucht er weiter. Geprüft mit test/kurbeln.mjs.
import { lageWinkel, klemme, glatt, dreh, v } from "./mathe.js";
import { messwerte } from "./flugmodell.js";
import { steigwert } from "./luft/schichtung.js";
import { kronenhoehe } from "./umfeld.js";
import { fange } from "./stoerung.js";

const KN = 120, KC = 8, KARTEN = new WeakMap();      // Platzkarten: Felder je Seite, Feldgröße (m); gemeinsam für alle, die denselben Platz anfliegen
const FAHRT = 10.8;       // m/s, Trimmgeschwindigkeit eines üblichen Schirms, für Abschätzungen
const wink = (a) => ((a + 540) % 360 + 360) % 360 - 180, RAD = Math.PI / 180;

/**
 * Die Hände und die Hüfte eines ruhigen Piloten: Zwischen dem, was der Kopf will, und der Bremse liegen Arme mit Trägheit. Sie laufen weich an und weich aus
 * (gedämpfte Bewegung zweiter Ordnung), ziehen im Normalflug höchstens ein Viertel des Bremswegs je Sekunde und machen Kleinkram gar nicht erst mit (Spiel).
 * Hastig wird es nur, wenn es sein muss: eile 0 = ruhig, 1 = so schnell ein Mensch kann (Kappe schießt vor, Klapper, Ausflaren). [A]: Zeiten und Spiel geschätzt.
 * fuehre(ein, dt, eile) → dieselbe Steuerung, von Hand ausgeführt
 */
export const HAND = { tempo: 0.25, tempoEile: 3, weich: 3.5, weichEile: 18, spiel: 0.02, gewichtTempo: 0.8, gewichtTempoEile: 3, gewichtWeich: 2.6, gewichtWeichEile: 9, gewichtSpiel: 0.08 };
export function baueHaende() {
  const glied = () => ({ x: 0, v: 0, z: 0 }), l = glied(), r = glied(), g = glied(); let da = false, hast = 0;
  // z: das Ziel, dem die Hand folgt (mit Spiel), x: wo sie ist, v: wie schnell sie zieht
  const zieh = (h, ziel, dt, spiel, weich, tempo) => {
    if (ziel === 0) h.z = Math.abs(h.z) <= spiel ? 0 : h.z; h.z = klemme(h.z, ziel - spiel, ziel + spiel);
    h.v = klemme(h.v + ((h.z - h.x) * weich * weich - 2 * weich * h.v) * dt, -tempo, tempo); return h.x += h.v * dt;
  };
  return { fuehre(ein, dt, eile = 0) {
    if (!da) { da = true; l.x = l.z = ein.bremseL; r.x = r.z = ein.bremseR; g.x = g.z = ein.gewicht; }
    hast = Math.max(eile, hast - dt / 0.6); const w = HAND.weich + (HAND.weichEile - HAND.weich) * hast, t = HAND.tempo + (HAND.tempoEile - HAND.tempo) * hast, p = HAND.spiel * (1 - hast);
    return { ...ein, bremseL: klemme(zieh(l, ein.bremseL, dt, p, w, t), 0, 1), bremseR: klemme(zieh(r, ein.bremseR, dt, p, w, t), 0, 1),
      gewicht: klemme(zieh(g, ein.gewicht, dt, HAND.gewichtSpiel * (1 - hast), HAND.gewichtWeich + (HAND.gewichtWeichEile - HAND.gewichtWeich) * hast, HAND.gewichtTempo + (HAND.gewichtTempoEile - HAND.gewichtTempo) * hast), -1, 1) };
  } };
}

export function bauePilot(S, { einstieg = 0.4, radius = 37, hoehe = null, drehsinn = null, haende = true } = {}) {
  const hand = haende ? baueHaende() : null; let dnGlatt = 0, drehGlatt = null, gasIst = 0, v = 0, vLang = 0, nickAlt = null, modus = "gleiten", seit = 0, richtung = 1, hAlt = null, eAlt = null, i = 0, wx = 0, wz = 0, probe = 0, seite = 0, schaetz = 0, kern = null, vMax = 0, leer = 0; const spur = [];
  const M = { modus, steigen: 0, lang: 0, kurbeln: 0, mitte: null, erwartet: 0, luft: 0 };
  /**
   * Wo sitzt der Kern? Glockenprofil an die letzten 40 s gelegt: Für jeden denkbaren Mittelpunkt im Umkreis wird ausgerechnet, wie gut ein Bart dort das
   * gemessene Steigen erklärt (kleinste Fehlerquadrate, frische Werte zählen mehr). mx, mz: Zug der Achse mit dem Wind (m/s)
   */
  function schaetzeKern(z, mx, mz, bart) {
    const n = spur.length; if (n < 8) return null; const X = new Float64Array(n), Z = new Float64Array(n), W = new Float64Array(n), G = new Float64Array(n); let sg = 0, sw = 0, ax = 0, az = 0, aw = 0;
    for (let k = 0; k < n; k++) { const q = spur[k], a = z.t - q.t, g = Math.exp(-a / 22); X[k] = q.x + mx * a; Z[k] = q.z + mz * a; W[k] = q.v + 1.2; G[k] = g; sg += g; sw += g * W[k]; const e = g * Math.exp(q.v / 0.9); ax += X[k] * e; az += Z[k] * e; aw += e; }
    const bx = kern ? kern.x : ax / aw, bz = kern ? kern.z : az / aw; let best = null, wert = 1e18;
    const pruefe = (cx, cz, R) => {
      let gg = 0, gw = 0, g1 = 0; const R2 = R * R; for (let k = 0; k < n; k++) { const f = Math.exp(-((X[k] - cx) ** 2 + (Z[k] - cz) ** 2) / R2), g = G[k]; gg += g * f * f; gw += g * f * W[k]; g1 += g * f; }
      const det = gg * (sg + 2) - g1 * g1; if (det < 1e-6) return;                   // w = stark · Glocke + rest; der Rest wird sacht zur Null gezogen
      const stark = klemme((gw * (sg + 2) - g1 * sw) / det, 0, 12), rest = klemme((sw - stark * g1) / (sg + 2), -1.5, 0.8); let f2 = 0; for (let k = 0; k < n; k++) { const f = Math.exp(-((X[k] - cx) ** 2 + (Z[k] - cz) ** 2) / R2); f2 += G[k] * (W[k] - stark * f - rest) ** 2; }
      const weit = Math.hypot(cx - bx, cz - bz), fehl = f2 / sg + 0.00006 * weit * weit + (bart ? 0.00004 * ((cx - bart.x) ** 2 + (cz - bart.z) ** 2) : 0) + (stark < 1.2 ? 0.5 : 0); if (fehl < wert) { wert = fehl; best = { x: cx, z: cz, R, stark, rest, fehl }; }
    };
    for (const R of [60, 100]) for (let a = -120; a <= 120; a += 30) for (let b = -120; b <= 120; b += 30) if (a * a + b * b < 17000) pruefe(bx + a, bz + b, R);
    if (best) { const { x, z: q, R } = best; for (let a = -20; a <= 20; a += 10) for (let b = -20; b <= 20; b += 10) if (a || b) pruefe(x + a, q + b, R); }
    return best;
  }
  /**
   * zielKurs in Grad oder null; aufwind: false = nicht kreisen; ausweichen: −1 links, 1 rechts, 0 nein; eilig: enger drehen (Hang); gas: Beschleuniger 0…1;
   * bart: { x, z }, wo nach Auslöser und Wolke ein Bart stehen sollte (oder null); herum: Drehsinn, den der Hang erzwingt (−1, 1 oder 0). Rückgabe: Steuerung für schritt()
   */
  function steuere(z, luft, dt, zielKurs, aufwind = true, ausweichen = 0, eilig = false, gas = 0, bart = null, herum = 0) {
    // Gespürt wird nicht jedes Zucken, sondern wie die Kappe in den letzten Zehntelsekunden dreht und nickt
    const m = messwerte(S, z, luft), L = lageWinkel(z.qq), nick = L.nick ?? 0; if (nickAlt !== null) dnGlatt += (klemme((nick - nickAlt) / dt, -90, 90) - dnGlatt) * Math.min(1, dt / 0.15); nickAlt = nick;
    drehGlatt = drehGlatt === null ? -m.drehrate : drehGlatt + (-m.drehrate - drehGlatt) * Math.min(1, dt / 0.35); const dn = dnGlatt, dreht = drehGlatt; /* rechtsherum positiv */
    const vz = hAlt === null ? 0 : (z.p.y - hAlt) / dt; hAlt = z.p.y; const vg = dreh(z.qq, z.vb);
    v += (vz - v) * Math.min(1, dt / 0.9); vLang += (vz - vLang) * Math.min(1, dt / 16); seit += dt;
    // Trägt oder zieht die Luft? Steigen gegenüber dem Eigensinken, wie beim Vario mit Totalenergie-Ausgleich: Höhe, die nur gegen Fahrt getauscht wird, zählt nicht
    const e = z.p.y + m.fahrt * m.fahrt / 19.62; if (eAlt !== null) M.luft += ((e - eAlt) / dt + 1.15 + 0.03 * Math.abs(dreht) - M.luft) * Math.min(1, dt / 3.5); eAlt = e;
    // Winddrift: Geschwindigkeit über Grund minus Fahrt in Blickrichtung, langsam gemittelt
    const kr = m.kurs * RAD; wx += (vg.x - Math.sin(kr) * m.fahrt - wx) * Math.min(1, dt / 8); wz += (vg.z + Math.cos(kr) * m.fahrt - wz) * Math.min(1, dt / 8);
    probe -= dt; if (probe <= 0) {
      // Was die Karabiner melden: Auf welcher Seite hebt es den Flügel? (Aufwind rechts minus links, ± 4 m)
      const q = dreh(z.qq, { x: 4, y: 0, z: 0 }), re = luft({ x: z.p.x + q.x, y: z.p.y + q.y, z: z.p.z + q.z }, z.t).y, li = luft({ x: z.p.x - q.x, y: z.p.y - q.y, z: z.p.z - q.z }, z.t).y; seite += (re - li - seite) * 0.3;
      probe = 0.6; spur.push({ x: z.p.x, z: z.p.z, t: z.t, v }); while (spur.length && z.t - spur[0].t > 40) spur.shift();
    }
    const bodenNah = hoehe ? z.p.y - hoehe(z.p.x, z.p.z) : 1e4;
    let soll = 0;                                                   // gewünschte Drehrate °/s
    if (modus === "gleiten") {
      vMax = v > einstieg ? Math.max(vMax, v) : 0;
      // eindrehen, wenn es trägt und nicht mehr besser wird (oder schon 5 s trägt): so liegt der erste Kreis eher um den Kern als an seinem Rand
      if (aufwind && v > einstieg && seit > 2.5 && bodenNah > 50 && (v < vMax - 0.25 || (leer += dt) > 3.5)) {
        modus = "kurbeln"; seit = 0; vLang = Math.max(0, v); leer = 0; kern = null; schaetz = 4; const ab = z.t - 14; while (spur.length && spur[0].t < ab) spur.shift();
        richtung = drehsinn?.(z) || herum || (Math.abs(seite) > 0.04 ? Math.sign(seite) : (z.t * 10 | 0) % 2 ? 1 : -1);      // drehsinn: Kreist dort schon jemand, gilt seine Richtung
      } else { if (v <= einstieg) leer = 0; if (zielKurs !== null) { const ab = wink(zielKurs - m.kurs), frei = eilig ? 0 : 3; soll = klemme(Math.sign(ab) * Math.max(0, Math.abs(ab) - frei) * (eilig ? 0.8 : 0.5), eilig ? -26 : -18, eilig ? 26 : 18); } }      // drei Grad daneben lässt er den Schirm laufen
    }
    if (modus === "kurbeln") {
      M.kurbeln += dt;
      // Die Bartachse neigt sich mit dem Wind: Beim Steigen wandert sie in seiner Richtung, langsamer als die Luft selbst
      const zug = klemme(kern ? vLang / Math.max(1.2, 0.55 * kern.stark) : vLang / (Math.max(0, vLang) + 1.3), 0, 0.95), mx = wx * zug, mz = wz * zug;
      if (kern) { kern.x += mx * dt; kern.z += mz * dt; }
      if ((schaetz -= dt) <= 0) { schaetz = 1; const k = schaetzeKern(z, mx, mz, bart); if (k) { if (kern) { kern.x += (k.x - kern.x) * 0.45; kern.z += (k.z - kern.z) * 0.45; kern.stark = k.stark; kern.rest = k.rest; kern.R = k.R; } else kern = k; M.erwartet = kern.stark * Math.exp(-((radius / kern.R) ** 2)) + kern.rest - 1.25; } }
      if (!kern) soll = richtung * 17;
      else {
        // Bis die Schräglage folgt, vergehen gut 1,5 s: gesteuert wird nach dem Ort und Kurs, die er dann hat
        const T = 1.8, ux = vg.x - mx, uz = vg.z - mz, u = Math.hypot(ux, uz) || 1, b0 = Math.atan2(ux, -uz), b1 = b0 + dreht * T * RAD / 2, bahn = (b0 + dreht * T * RAD) / RAD;
        const dx = z.p.x + Math.sin(b1) * u * T - kern.x, dz = z.p.z - Math.cos(b1) * u * T - kern.z, d = Math.hypot(dx, dz) || 1;
        // Kurs auf dem Kreis (rechtsherum: Tangente), nach innen gedreht, wenn er zu weit draußen ist
        const tangente = Math.atan2(-dz * richtung, -dx * richtung) / RAD, innen = Math.atan((d - radius) / radius * 1.1) / RAD * richtung, fehler = wink(tangente + innen - bahn);     // Kurs: 0 = Nord (−z), 90 = Ost (+x)
        // Weit draußen auf der falschen Seite kürzer herum: nie gegen den eigenen Drehsinn, sonst wird es eine Acht im Bart
        soll = klemme(richtung * (m.fahrt / radius / RAD) + fehler * 0.45, -24, 24); if (soll * richtung < 0) soll = d > 2.2 * radius ? 0 : richtung * 4;
      }
      M.mitte = kern;
      // Aufgeben: Im Mittel geht es abwärts. Sagt das Bild vom Bart, dass gleich daneben noch ein Kern steht, bekommt er etwas mehr Zeit
      leer = vLang < 0 ? leer + dt : 0;
      if (bodenNah < 25 || seit > 24 && leer > (M.erwartet > 0.4 ? 22 : 3) || !aufwind) { M.ende = { grund: bodenNah < 25 ? "Boden" : !aufwind ? "Kopf" : "aus", dauer: seit, lang: vLang }; modus = "gleiten"; seit = -10; leer = vMax = 0; kern = null; }
    }
    if (ausweichen) soll = ausweichen * 24;
    M.modus = modus; M.nickt = dn; M.soll = soll; M.dreht = dreht; M.steigen = v; M.lang = vLang; M.wind = { x: wx, z: wz };
    const f = klemme((soll - dreht) * 0.012 + soll * 0.009, -0.5, 0.5); i = klemme(i + (soll - dreht) * dt * 0.003, -0.15, 0.15);
    const b0 = (modus === "kurbeln" ? 0.12 : 0.04) + klemme((-dn - 7) * 0.014, 0, 0.35), r = f + i;      // schießt die Kappe vor, beidseits abfangen; kleines Nicken macht der Schirm allein
    // Beschleuniger: langsam treten, sofort lösen, wenn die Kappe nickt oder eine Kurve kommt
    const g = modus === "gleiten" && !ausweichen && Math.abs(soll) < 12 && Math.abs(dn) < 14 ? gas : 0; gasIst += klemme(g - gasIst, -1.6 * dt, 0.2 * dt); M.gas = gasIst;
    const ein = { bremseL: klemme(b0 * (1 - gasIst) + Math.max(0, -r), 0, 0.75), bremseR: klemme(b0 * (1 - gasIst) + Math.max(0, r), 0, 0.75), gewicht: klemme(soll / 18, -1, 1), beschleuniger: gasIst };
    M.eile = Math.max(klemme((-dn - 12) / 25, 0, 0.5), ausweichen ? 0.35 : eilig ? 0.25 : 0); return hand ? hand.fuehre(ein, dt, M.eile) : ein;
  }
  return { steuere, zustand: M };
}

/**
 * Hände und Kopf zusammen: steuere(z, luft, dt) → Steuerung für schritt(). S: Schirm, übrige Angaben wie bei baueLotse und bauePilot.
 * zustand.agl: Höhe der Füße über Grund (m), zustand.boden: Geländehöhe (m, unter −400: unbekannt)
 */
export function baueAutopilot({ S, H, hand = {}, verzug = 0.6, ...rest }) {
  const pilot = bauePilot(S, { hoehe: (x, z) => H.hoehe(x, z), ...hand, haende: false }), haende = baueHaende(), lotse = baueLotse({ H, P: pilot, gleiten: S.d.ziel.gleiten * 0.72, ...rest }), M = { agl: 999, boden: 0, not: null }, F = { verzug }; let naht = 1, flare = 1, schwebt = 0, gezogen = 0;
  const fuss = v(S.rPilot.x, S.rPilot.y - 0.35, S.rPilot.z);
  return { pilot, lotse, zustand: M, steuere(z, luft, dt) {
    const L = lotse.denke(z, dt), ein = pilot.steuere(z, luft, dt, L.kurs, L.aufwind, L.ausweichen, L.eilig, L.gas, L.bart, L.herum);
    const vorher = M.agl; M.boden = H.hoehe(z.p.x, z.p.z); M.agl = M.boden > -400 ? z.p.y + dreh(z.qq, fuss).y - M.boden : 999;
    if (M.agl < 40 && vorher < 40) naht += ((vorher - M.agl) / dt - naht) * Math.min(1, dt / 0.4); else naht = 1;      // so schnell kommt der Boden näher (am Hang mehr als das Sinken)
    if (L.ohren) { ein.ohren = 1; ein.beschleuniger = 0.5; }
    if (L.bremse) { ein.bremseL = Math.min(0.7, ein.bremseL + L.bremse); ein.bremseR = Math.min(0.7, ein.bremseR + L.bremse); }
    // Ausflaren nach der Zeit bis zum Boden: im Flachen ab 3,5 m, bergauf kommt er schneller, also höher. Der höchste Wert klingt nur langsam ab,
    // sonst löste das Bremsen (der Boden kommt langsamer) die Bremse gleich wieder. Voll durchgezogen wird erst unter 3,5 m, höher risse es ab.
    flare = M.agl < 14 ? Math.max(naht, flare - 0.5 * dt) : 1; const rest = M.agl / klemme(flare, 1.2, 4); let zug = klemme((3.1 - rest) / 2.5, 0, M.agl < 3.5 ? 1 : 0.2 + 0.35 * glatt(0.2, 1.2, naht));      // steigt er schon weg, nicht weiter ziehen, sonst kippt der Schirm danach nach vorn
    // Fällt der Boden so schnell wie der Schirm (bergab) oder hält ihn eine Blase, schwebte er mit wenig Bremse endlos in 3 m Höhe weiter: nach und nach tiefer ziehen,
    // langsam geflogen ist der Gleitwinkel steiler als der Hang
    schwebt = M.agl < 5 && naht < 0.7 ? schwebt + dt : Math.max(0, schwebt - 2 * dt); if (schwebt > 1.2) zug = Math.max(zug, klemme((schwebt - 1.2) * 0.3, 0, M.agl < 1.5 ? 0.9 : 0.6));
    // Einmal gezogen, gibt er kurz vor dem Boden kaum noch nach: Loslassen ließe die Kappe vorschießen und den Schirm Fahrt holen
    gezogen = M.agl < 10 ? Math.max(zug, gezogen - (M.agl < 4.5 ? 0.12 : 0.22) * dt) : 0; zug = Math.max(zug, gezogen);
    if (M.agl < 12) zug = Math.max(zug, klemme((-pilot.zustand.nickt - 4) * 0.035, 0, 0.5));      // dicht am Boden darf die Kappe nicht vorschießen: sofort abfangen
    if (zug > 0) { if (M.agl < 3.5) ein.bremseL = ein.bremseR = Math.max(zug, 0.2); else { ein.bremseL = Math.max(ein.bremseL, zug); ein.bremseR = Math.max(ein.bremseR, zug); } ein.beschleuniger = 0; }
    // Trägt ihn kurz vor dem Aufsetzen noch eine Blase weiter und voraus steht ein Baum oder Haus: Fahrt wegbremsen und vorher hinstellen
    if (M.agl < 6 && L.davor < 1e9) { const zeit = (L.davor - 5) / Math.max(3, Math.hypot(z.vb.x, z.vb.z)), b = klemme((5 - zeit) / 2.5, 0, M.agl < 1.2 ? 1 : M.agl < 3.5 ? 0.75 : 0.5); ein.bremseL = Math.max(ein.bremseL, b); ein.bremseR = Math.max(ein.bremseR, b); }
    // Klapper, Abriss, Verhänger: Das geht allem anderen vor (stoerung.js), außer kurz vor dem Aufsetzen
    M.not = M.agl > 3.5 ? fange(S, z, ein, F, dt, M.agl) : null;
    return haende.fuehre(M.not || ein, dt, M.not ? 1 : Math.max(pilot.zustand.eile, zug > 0 ? 0.5 : M.agl < 60 ? 0.12 : 0));      // dicht am Boden entschlossener
  } };
}

/**
 * Der Kopf dazu. H: Höhen, A: Atmosphäre, P: Pilot (bauePilot), kurs: Startkurs (°)
 * verkehr(): andere Schirme { p, v: Geschwindigkeit in der Welt, kurbelt, steigen }; naeheZu(): Ort, in dessen Umkreis er bleiben möchte (oder null)
 * hindernis(x, z, r) → höchster Punkt von Leitungen und Seilbahnen im Umkreis r (kern/leitungen.js), sonst −1e9.
 * steht(x, z, r) → höchster Punkt der Bäume und Häuser im Umkreis r, soweit geladen (kern/umfeld.js), sonst −1e9. Unterwegs rechnet er überall mit der
 *   Kronenhöhe, die Bodenkarte und Meereshöhe erwarten lassen; rund um den Landeplatz und tief unten zählen nur die einzelnen Bäume, die er sieht.
 * landeplaetze: [{ x, z, h }] in Weltachsen. Ohne Landeplatz in Reichweite geht es talwärts.
 * strecke: { weg: verfolge(route), ende: Flugzeit (s), zu der die Thermik aufhört, heim(x, z, t) → Heimweg oder null } oder null (bleibt in der Gegend);
 *   im Flug wechseln mit setzeStrecke() oder weg.setze(neue Route)
 */
export function baueLotse({ H, A, P, kurs, verkehr = () => [], naeheZu = () => null, landeplaetze = [], gleiten = 7, strecke = null, hindernis = null, steht = null }) {
  let nSchauer = 0, runterBis = 0; const L = { kurs, wunsch: kurs, eilig: false, aufwind: false, ausweichen: 0, landen: null, ziel: null, soart: 0, bremse: 0, gas: 0, reise: null, bart: null, herum: 0, schauer: null, ohren: false, davor: 1e9 }, meiden = new Map(), versuche = new Map(), besucht = new Map(); let nZiel = 0, nAbstand = 0, ausAb = -9, hangBis = -9, soartAb = 0, wendeAb = -99, vorBis = -9, talBis = -9, leeNah = false, an = null, zeitJetzt = 0, eng = false, durch = null, kreist = null, zuflucht = null;
  const grund = (x, z) => H.hoehe(x, z), krone = (x, z) => { const b = A.bodenBei?.(x, z); return b === undefined ? 0 : kronenhoehe(b, grund(x, z)); }, decke = hindernis || steht ? (x, z, r) => Math.max(grund(x, z), hindernis ? hindernis(x, z, r) : -1e9, steht ? steht(x, z, Math.min(r ?? 8, 12)) : -1e9) : grund,
    oben = (x, z) => Math.max(decke(x, z), grund(x, z) + krone(x, z)), imWeg = (x, z) => Math.max(hindernis ? hindernis(x, z, 9) : -1e9, steht ? steht(x, z, 7) : -1e9), wind = () => (sack.anteil > 0 ? { x: sack.wx, z: sack.wz } : P.zustand.wind || { x: 0, z: 0 });
  // Windsack: Die eigene Abdrift verrät nur den Wind in Flughöhe, am Boden zieht nachmittags oft der Talwind ganz anders. Wie ein Pilot schaut
  // er deshalb beim Anflug auf den Windsack (Bodenwind am Platz, über gut 20 s gemittelt); bei einer Außenlandung auf Gras, Bäume und Rauch
  // [Annahme: erkennt er unter 200 m genauso]. Ab 250 m über dem Platz zählt der Bodenwind immer mehr, unter 100 m nur noch er.
  const sack = { l: null, x: 0, z: 0, t: -1e9, anteil: 0, wx: 0, wz: 0 };
  function schauWindsack(p, t) {
    const l = L.landen, h = l ? p.y - platzHoehe(l) : 1e9;
    if (!l || h > (l.wiese ? 200 : 400) || Math.hypot(l.x - p.x, l.z - p.z) > 1200) { sack.anteil = 0; sack.l = null; return; }
    const u = A.teile({ x: l.x, y: platzHoehe(l) + 8, z: l.z }, t).wind;
    if (sack.l !== l) { sack.l = l; sack.x = u.x; sack.z = u.z; } else { const k = Math.min(1, (t - sack.t) / 22); sack.x += (u.x - sack.x) * k; sack.z += (u.z - sack.z) * k; }
    sack.t = t; const e = P.zustand.wind || { x: 0, z: 0 }, a = sack.anteil = klemme((250 - h) / 150, 0, 1); sack.wx = e.x + (sack.x - e.x) * a; sack.wz = e.z + (sack.z - e.z) * a;
  }
  // Gleitzahl über Grund in Richtung (ex, ez): gegen den Wind schrumpft sie, mit ihm wächst sie
  function gleitGrund(ex, ez) { const w = wind(), l = w.x * ex + w.z * ez, q = w.z * ex - w.x * ez; return gleiten * klemme((l + Math.sqrt(Math.max(0, FAHRT * FAHRT - q * q))) / FAHRT, 0.15, 1.8); }
  const gleitZu = (p, x, z, d) => gleitGrund((x - p.x) / (d || 1), (z - p.z) / (d || 1));
  // freie Sicht: bleibt der Gleitpfad mit 40 m Luft über dem Gelände, über Wald 20 m über den Kronen?
  const frei = (p, x, z, d, gz) => { for (let s = 0.2; s < 1; s += 0.2) { const a = p.x + (x - p.x) * s, b = p.z + (z - p.z) * s; if (grund(a, b) + Math.max(40, krone(a, b) + 20) > p.y - d * s / gz) return false; } return true; };
  // Steuerkurs, mit dem er bei diesem Wind über Grund Richtung (ex, ez) fliegt
  function vorhalten(ex, ez) { const w = wind(), l = w.x * ex + w.z * ez, qx = w.x - l * ex, qz = w.z - l * ez, r = Math.sqrt(Math.max(4, FAHRT * FAHRT - qx * qx - qz * qz)); return Math.atan2(r * ex - qx, -(r * ez - qz)) / RAD; }
  // Hangaufwind an einem Ort, geschätzt wie draußen: Wind mal Steigung, mit der Höhe über dem Hang weniger
  function hangaufwind(x, z, y) { const w = wind(), g = H.gefaelle(x, z, 120); return { g, auf: (w.x * g.x + w.z * g.z) * Math.exp(-Math.max(0, y - grund(x, z)) / 350) }; }
  /** Soaren: Kurs im Aufwindband vor dem Hang, quer zum Hang hin und her, gewendet wird immer vom Hang weg. null: hier trägt kein Hang */
  function soaren(z, jetzt) {
    const p = z.p, w = wind(), ww = Math.hypot(w.x, w.z); if (ww < 1.8) return null;
    const ux = w.x / ww, uz = w.z / ww; let b = null, wert = L.soart ? 0.55 : 0.9;
    for (const o of [-150, -75, 0, 75, 150, 250, 350]) {            // Band quer zum Hang suchen, > 0 = weiter vorn
      const x = p.x - ux * o, zz = p.z - uz * o; if (p.y - grund(x, zz) < Math.max(50, krone(x, zz) + 25)) continue;
      const h = hangaufwind(x, zz, p.y), v = h.auf - Math.abs(o) * 0.0012; if (v > wert) { wert = v; b = { x, z: zz, g: h.g }; }
    }
    if (!b) return null;
    // Wie weit trägt der Hang nach links und rechts? Der Höhenlinie 500 m folgen
    const bahn = (seite) => { let x = b.x, zz = b.z, g = b.g, s = 0, erst = null; for (let k = 0; k < 4; k++) { const l = Math.hypot(g.x, g.z) || 1; x += -g.z / l * seite * 125; zz += g.x / l * seite * 125; erst ??= { x, z: zz }; const h = hangaufwind(x, zz, p.y); g = h.g; if (p.y - grund(x, zz) < Math.max(35, krone(x, zz) + 15)) break; s += Math.max(0, h.auf) * (k < 2 ? 1.5 : 1); } return { s, erst }; };
    const li = bahn(-1), re = bahn(1);
    if (!L.soart) { L.soart = re.s > li.s ? 1 : -1; soartAb = z.t; wendeAb = z.t; }
    else { const jetztS = L.soart > 0 ? re.s : li.s, andersS = L.soart > 0 ? li.s : re.s; if (z.t - wendeAb > 14 && (jetztS < 0.45 * andersS || jetztS < wert * 1.4 && andersS > jetztS)) { L.soart = -L.soart; wendeAb = z.t; } }
    const zu = (L.soart > 0 ? re : li).erst, dx = zu.x - p.x, dz = zu.z - p.z, d = Math.hypot(dx, dz) || 1, k = vorhalten(dx / d, dz / d);
    return Math.abs(wink(k - jetzt)) > 100 ? Math.atan2(-b.g.x, b.g.z) / RAD : k;
  }
  /** Rückweg nach Luv: Mit wie viel Luft käme er im Gleitflug gegen den Wind über den Grat bzw. über das Plateau bis zur Hangkante? (weder Grat noch Kante: sehr viel) */
  function rueckweg(x, y, z) {
    const w = wind(), ww = Math.hypot(w.x, w.z); if (ww < 2.5) return 1e9;
    const ex = -w.x / ww, ez = -w.z / ww, gz = gleitGrund(ex, ez), h0 = grund(x, z); let grat = 1e9, alles = 1e9;
    for (let s = 100; s <= 1500; s += 100) {
      const h = grund(x + ex * s, z + ez * s); if (h < h0 - 80) return Math.min(alles, grat);      // Hangkante: dahinter geht es hinunter
      const l = y - s / gz - h; alles = Math.min(alles, l); if (h > h0 + 30) grat = Math.min(grat, l);
    }
    return grat;
  }
  /** Zwei Kreise weiter gedacht: Trägt ihn die Drift hinter den Grat, sodass er nicht mehr nach vorn käme? */
  function treibtInsLee(p) { const w = wind(), t = 45; return rueckweg(p.x + w.x * t, p.y + klemme(P.zustand.lang, -1, 2) * 0.6 * t, p.z + w.z * t) < 60 && rueckweg(p.x, p.y, p.z) > 0; }
  /** Ein Ziel jenseits eines Grats mit dem Wind: nur mit reichlich Höhe darüber hinweg */
  function leeHinter(p, x, z, d) {
    const w = wind(), ww = Math.hypot(w.x, w.z); if (ww < 2.5 || (w.x * (x - p.x) + w.z * (z - p.z)) < 0.3 * d * ww) return false;
    const hz = grund(x, z), gz = gleitZu(p, x, z, d); for (let s = 0.1; s < 1; s += 0.1) { const h = grund(p.x + (x - p.x) * s, p.z + (z - p.z) * s); if (h > hz + 60 && p.y - d * s / gz < h + 100 + 25 * ww) return true; }
    return false;
  }
  // Die nächsten 10 s im Voraus: kleinster Abstand zum Gelände, wenn er auf kursSoll eindreht (oder mit kreisen weiter so kreist). Der Wind trägt
  // ihn dabei mit – am Hang mit Wind von hinten wird es sonst zu spät bemerkt.
  function voraus(z, kursJetzt, kursSoll, kreisen = null, D = z.t < 35 || nahPlatz(z.p) ? decke : oben) {      // beim Start und am Platz steht kein Wald im Weg, den man nicht sähe
    const w = wind(); let x = z.p.x, y = z.p.y, zz = z.p.z, k = kursJetzt, min = 1e9, r = P.zustand.dreht || 0;
    for (let t = 1; t <= 10; t++) {
      r += ((kreisen ?? klemme(wink(kursSoll - k) * 0.6, -18, 18)) - r) * 0.5; k += r; const sx = Math.sin(k * RAD), sz = -Math.cos(k * RAD); x += sx * FAHRT + w.x; zz += sz * FAHRT + w.z; y -= kreisen === null ? 1.3 : 0.5;
      let c = y - D(x, zz); if (c < 260 && t > 1) c = Math.min(c, y - D(x + sx * 45, zz + sz * 45) + 22, y - D(x - sz * 45, zz + sx * 45) + 22, y - D(x + sz * 45, zz - sx * 45) + 22);      // eine Wand daneben oder davor zählt auch, wenn unter ihm noch Luft ist
      if (c < min) min = c;
    }
    return min;
  }
  // Kurs mit genug Luft, der dem Wunsch am nächsten kommt; gibt es keinen, der mit der meisten
  function freierKurs(z, kursJetzt, wunsch, soll) {
    let best = wunsch, viel = -1e9, eigen = null;
    for (const ab of [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180]) { const c = voraus(z, kursJetzt, wunsch + ab); if (c >= soll) return [wunsch + ab, c]; eigen ??= c; if (c > viel) { viel = c; best = wunsch + ab; } }
    return eigen > viel - 8 ? [wunsch, eigen] : [best, viel];      // über ebenem Boden ist ein Kurs so gut wie der andere
  }
  function waehle(z) {
    const p = z.p, um = naeheZu(), andere = verkehr(); let best = null, wert = 0;
    for (const b of A.baerte) {
      if ((meiden.get(b.id) || 0) > z.t || b.umkehr || beimSchauer(b.x, b.z)) continue;
      const k = Math.min(b.n - 2, Math.max(0, Math.round((p.y - b.h) / 25)));
      // knapp unter der Basis erst einmal weg vom alten Bart
      if (p.y < b.h + 40 || b.top < p.y + 150 || (p.y > A.stand.lcl - 250 && Math.hypot(b.x - p.x, b.z - p.z) < 1500)) continue;
      const d = Math.hypot(b.cx[k] - p.x, b.cz[k] - p.z), gz = gleitZu(p, b.cx[k], b.cz[k], d); if (d > 4500 || p.y - d / gz < b.h + 60) continue;
      let v = b.wk[k] * (0.4 + 0.6 * A.puls(b, z.t + d / 10, k)) / (400 + d);
      const g = H.gefaelle(b.x, b.z, 200), w = wind(); if (w.x * g.x + w.z * g.z < -0.5) v *= 0.4;      // Auslöser im Lee: zerrissen, ungern
      if (um) v /= 1 + (Math.hypot(b.cx[k] - um.x, b.cz[k] - um.z) / 2200) ** 2;
      for (const a of andere) if (a.kurbelt && a.steigen > 0.6 && Math.hypot(a.p.x - b.cx[k], a.p.z - b.cz[k]) < 120) { v *= 1.6; break; }     // dort steigt schon einer
      if (v > wert && frei(p, b.cx[k], b.cz[k], d, gz) && !leeHinter(p, b.cx[k], b.cz[k], d)) { wert = v; best = { b, k }; }
    }
    return best;
  }
  // Schauer: stufe 1 = in der Nähe (Abstand halten), 2 = runter und landen. Die Front lässt sich draußen an Staub, Bäumen und Wasser nur ungefähr ablesen,
  // hier kennt er ihre Ankunft auf ein paar Minuten [A]
  function schauHimmel(z, agl) {
    let g = A.gefahr?.(z.p, z.t) ?? null; if (g && g.front === 0 && g.a > 3400 && g.d > 3000) g = null;      // längst durchgezogen, die Luft beruhigt sich
    const vorher = L.schauer?.stufe || 0, stufe = !g ? 0 : g.front < Math.max(780, agl / 1.7 + 300) || g.d < 2500 ? 2 : g.d < 6000 || g.front < 2400 ? (vorher === 2 ? 2 : 1) : 0; if (stufe === 2) runterBis = z.t + 90; if (stufe < 2 && vorher === 2 && z.t < runterBis) return; L.schauer = stufe ? { ...g, stufe } : null;
  }
  const beimSchauer = (x, z, r = 3800) => L.schauer && Math.hypot(x - L.schauer.x, z - L.schauer.z) < r;
  const achse = (b, y) => { const k = klemme(Math.round((y - b.h) / 25), 0, b.n - 1); return { x: b.cx[k], z: b.cz[k], w: b.wk[k], k }; };
  /** Bart abhaken – aber nur, wenn er wirklich dort war: Unterwegs in einer Blase gekreist zu haben sagt nichts über das Ziel */
  function hakeAb(p, b, bis) { const a = achse(b, p.y); if (Math.hypot(a.x - p.x, a.z - p.z) < 280) meiden.set(b.id, bis); }
  /** Er kreist oder hat gerade aufgehört: Aus einem guten Bart gefallen darf er es noch einmal versuchen, sonst ist der Bart für eine Weile erledigt */
  function buche(z) {
    const kurbelt = P.zustand.modus === "kurbeln", p = z.p;
    if (kurbelt) { if (!kreist) { kreist = { b: null, t: z.t, y: p.y }; let d0 = 280; for (const b of A.baerte) { if (b.umkehr || p.y < b.h || p.y > b.top) continue; const a = achse(b, p.y), d = Math.hypot(a.x - p.x, a.z - p.z); if (d < d0) { d0 = d; kreist.b = b; } } } L.bart = kreist.b ? achse(kreist.b, p.y) : null; durch = null; return; }
    if (!kreist) return; const { b, y } = kreist; kreist = null; L.bart = null; if (!b) return;
    const n = (versuche.get(b.id) || 0) + 1, oben = p.y > Math.min(b.top, A.stand.lcl) - 300; versuche.set(b.id, p.y > y + 150 ? 0 : n);
    if (oben || n > 2 || p.y > y + 150) { meiden.set(b.id, z.t + 240); versuche.set(b.id, 0); } else meiden.set(b.id, z.t + 6);
  }
  // ------------------------------------------------------------------ Streckenflug
  const reise = { geht: false, fehlt: 0, mc: 0.5, wartet: 0, raus: -9, seit: 0, heim: false, tempo: 5, anfang: null, neuAb: 0 };
  /** Kommt er jetzt über die nächste Lücke? Gleitet in Gedanken die Strecke entlang bis dorthin, wo es wieder trägt. fehlt: Höhe, die noch nötig ist (m) */
  function voraussicht(p, W) {
    let y = p.y, x = p.x, zz = p.z, gut = 0, trug = true, fehlt = -1e9, n = W.letzter();
    for (let k = 1; k <= n && k < 60; k++) {
      const q = W.ab(k), d = Math.hypot(q.x - x, q.z - zz); if (d > 1) y -= d / (gleitGrund((q.x - x) / d, (q.z - zz) / d) * 0.87); x = q.x; zz = q.z;
      const h = grund(x, zz); if (h > -400) fehlt = Math.max(fehlt, h + 110 - y);                                  // der Weg selbst muss frei sein
      if (q.f >= 0.5) { if (!trug || k === 1 && W.hier.f < 0.5) { fehlt = Math.max(fehlt, Math.max(k >= n - 4 ? 0 : q.hoch - 650, h + 150) - y); break; } gut += d; if (gut > 3000) break; } else trug = false;
    }
    return fehlt;
  }
  /** Linie mit dem meisten Aufwind in den nächsten 2,4 km, möglichst entlang der Strecke: Kurs über Grund */
  function trageLinie(p, zuX, zuZ, streng) {
    const d0 = Math.hypot(zuX - p.x, zuZ - p.z) || 1, basis = Math.atan2(zuX - p.x, -(zuZ - p.z)) / RAD, w = wind(); let best = basis, wert = -1e9;
    for (const o of [0, 12, -12, 25, -25, 40, -40, 58, -58]) {
      const a = (basis + o) * RAD, ex = Math.sin(a), ez = -Math.cos(a), gz = gleitGrund(ex, ez); let auf = 0, n = 0, zu = 0;
      for (let s = 250; s <= Math.min(2400, d0 + 400); s += 270) {
        const x = p.x + ex * s, zz = p.z + ez * s, y = p.y - s / gz, h = grund(x, zz); n++; if (h > y - 60) { zu += 1; if (s < 900) zu += 1; }
        const g = H.gefaelle(x, zz, 150), wg = w.x * g.x + w.z * g.z; auf += klemme(wg, -1.5, 2.5) * Math.exp(-Math.max(0, y - h) / 350) * (wg < 0 ? 1.4 : 1);
        for (const b of A.baerte) { if (b.umkehr || b.h > y || b.top < y) continue; const k = klemme(Math.round((y - b.h) / 25), 0, b.n - 1), q2 = (b.cx[k] - x) ** 2 + (b.cz[k] - zz) ** 2; if (q2 < 90000) auf += 0.35 * b.wk[k] * (0.3 + 0.7 * A.puls(b, zeitJetzt + s / 10, k)) * Math.exp(-q2 / 22000); }
      }
      const v = 10 * Math.cos(o * RAD) + 4.5 * auf / Math.max(1, n) - zu * (streng ? 6 : 3); if (v > wert) { wert = v; best = basis + o; }
    }
    return best;
  }
  /** Der lohnendste Bart für die Strecke: Wegstück und Höhengewinn je Zeit. null: weiterfliegen ist besser. knapp: Hauptsache wieder hinauf */
  function bartAmWeg(z, W, geht, mc, tief) {
    const p = z.p, dach = A.stand.lcl - 150, knapp = !geht || tief; let best = null, wert = knapp ? 0.4 : 5.2;
    for (const b of A.baerte) {
      if ((meiden.get(b.id) || 0) > z.t || b.umkehr || p.y < b.h + 40 || b.top < p.y + 120 || beimSchauer(b.x, b.z)) continue;
      let { x, z: zz } = achse(b, p.y), d = Math.hypot(x - p.x, zz - p.z); if (d > 6000) continue;
      const gz = gleitZu(p, x, zz, d), an = p.y - d / gz; if (an < b.h + 60) continue; const a = achse(b, an); x = a.x; zz = a.z; d = Math.hypot(x - p.x, zz - p.z);
      // nahe am Fuß ist ein Bart eng und zerrissen; und was in Ablöseblasen kommt, kann bei der Ankunft gerade Pause haben
      const puls = A.puls(b, z.t + d / 10, a.k), schon = L.ziel?.b === b; let w = 0.42 * b.wk[Math.min(b.n - 1, a.k + 4)] * (knapp ? 0.15 + 0.85 * puls : 0.35 + 0.65 * puls) * klemme((an - b.h - 20) / 260, 0.35, 1) - 0.7;
      const g = H.gefaelle(b.x, b.z, 200), wi = wind(); if (wi.x * g.x + wi.z * g.z < -0.5) w *= 0.5;
      for (const a of verkehr()) if (a.kurbelt && a.steigen > 0.6 && Math.hypot(a.p.x - x, a.p.z - zz) < 130) { w = Math.max(w * 1.3, 0.8 * a.steigen); break; }
      if (w < (knapp ? 0.2 : 0.8 * mc)) continue;
      const o = W.fortschritt(x, zz); if (o.quer > (knapp ? 5000 : 2200)) continue;
      const oben = Math.min(b.top - 80, dach), hoch = Math.max(0, oben - an), T = d / 10 + hoch / w; if (oben < an + 80) continue;
      const v = ((knapp ? 0.3 : 1) * o.s - 0.5 * Math.max(0, o.quer - 400) * (geht ? 1 : 0.3) + 4.5 * (oben - p.y)) / Math.max(20, T) * (schon ? 1.35 : 1);      // ein Ziel nicht ohne Not wechseln
      if (v > wert && frei(p, x, zz, d, gz) && !leeHinter(p, x, zz, d)) { wert = v; best = { b, k: a.k, w }; }
    }
    return best;
  }
  /** Reicht die Höhe nicht für den nächsten Schritt: dorthin, wo es nach Sonne, Wind und Form am ehesten trägt – nicht weiter in die Lücke hinein */
  function sucheZuflucht(z, W) {
    const p = z.p, TK = W.route.TK; if (!TK) return null; const F = TK.stunde(A.uhrBei(z.t)).F, n = TK.n, k0 = TK.feld(p.x, p.z); if (k0 < 0) return null;
    if (zuflucht && z.t < zuflucht.bis) { const d = Math.hypot(zuflucht.x - p.x, zuflucht.z - p.z); if (d > 350) return zuflucht; besucht.set(zuflucht.k, z.t + 420); }
    let best = null, wert = 0.3;
    for (let b = -5; b <= 5; b++) for (let a = -5; a <= 5; a++) {
      const i = k0 % n + a, j = (k0 / n | 0) + b, k = j * n + i; if (i < 0 || j < 0 || i >= n || j >= n || !(F[k] > 0.35) || !TK.fein[k] || (besucht.get(k) || 0) > z.t) continue;
      const o = TK.linie(k, A.uhrBei(z.t)), d = Math.hypot(o.x - p.x, o.z - p.z) || 1, gz = gleitZu(p, o.x, o.z, d) * 0.9, an = p.y - d / gz, h = grund(o.x, o.z); if (!(h > -400) || an < h + 90 && an < TK.hoch[k] - 500) continue;
      const v = F[k] - d / 9000 + 0.35 * klemme((an - TK.hoch[k] + 300) / 600, -0.5, 1); if (v > wert && frei(p, o.x, o.z, Math.max(1, d - 400), gz) && !leeHinter(p, o.x, o.z, d)) { wert = v; best = { x: o.x, z: o.z, k, bis: z.t + d / 7 + 60 }; }
    }
    return zuflucht = best;
  }
  /** Kurs auf einen Bart. Kurz davor den Kurs halten und hindurch: Erst wenn er drüben nichts gespürt hat, taugt der Bart nichts */
  function fliegeZu(z, b) {
    const p = z.p, a = achse(b.b, p.y), d = Math.hypot(a.x - p.x, a.z - p.z) || 1;
    if (durch?.b === b.b) { if (z.t > durch.bis) { meiden.set(b.b.id, z.t + 240); durch = null; } return; }
    L.wunsch = vorhalten((a.x - p.x) / d, (a.z - p.z) / d); if (d < 45) durch = { b: b.b, bis: z.t + 7 };
  }
  /** Jede Sekunde: Lage auf der Strecke beurteilen. Setzt reise.* und, im Gleiten, L.wunsch. true: die Strecke bestimmt, wohin es geht */
  function streckenKopf(z, jetzt) {
    const p = z.p, W = strecke.weg; if (W.route !== reise.route) { reise.route = W.route; reise.anfang = null; reise.heim = false; reise.wartet = 0; if (L.reise === "fertig") { L.reise = null; L.landen = null; } }      // neuer Plan, auch mitten im Flug
    const w = W.nimm(p); if (w) L.wendeNeu = w; if (W.fertig || L.reise === "fertig") { L.reise = "fertig"; return false; }
    const st = A.stand, tagW = steigwert(st), dach = Math.min(st.lcl - 130, Math.max(st.zi, st.lcl - 400) - 40), hier = W.hier, boden = Math.max(grund(p.x, p.z), hier.hoch - 500), agl = p.y - grund(p.x, p.z);
    reise.anfang ??= { t: z.t, s: W.rest }; const gefl = z.t - reise.anfang.t; reise.tempo = klemme((5 * 9000 + reise.anfang.s - W.rest) / (9000 + gefl), 4.2, 8);      // anfangs die übliche Reisegeschwindigkeit, mit der Zeit die eigene
    // Zu spät dran? Dann direkt heim
    if (!reise.heim && strecke.heim && gefl > 1800 && W.rest / reise.tempo > strecke.ende - z.t + 600) { reise.heim = true; const r = strecke.heim(p.x, p.z, z.t); if (r && r.punkte.at(-1).s < W.rest - 3000) { W.setze(r); reise.route = r; L.wendeNeu = "Heimweg"; reise.anfang = { t: z.t, s: W.rest }; } }
    // Weit neben der Linie gelandet (Bart geholt, ausgewichen)? Dann von hier aus neu zur nächsten Wende; und wenn die Thermik vorbei ist, landen gehen
    if (z.t > reise.neuAb && Math.hypot(hier.x - p.x, hier.z - p.z) > 2300 && p.y > dach - 900) { reise.neuAb = z.t + 150; const vorher = W.rest; if (W.vonHier(p, A.uhrBei(z.t), H)) reise.anfang.s += W.rest - vorher; }
    if (z.t > strecke.ende && p.y < dach - 500) { L.reise = "fertig"; L.wendeNeu ??= "Abend"; return false; }
    const fehlt = voraussicht(p, W), nachsicht = klemme((reise.wartet - 420) * 0.5, 0, 400), anteil = klemme((p.y - boden) / Math.max(200, dach - boden), 0, 1);
    reise.fehlt = fehlt; reise.geht = fehlt - nachsicht <= 0 || p.y > dach - 60 && fehlt < 350;
    reise.wartet = reise.geht ? Math.max(0, reise.wartet - 2) : reise.wartet + 1;
    const tief = anteil < 0.30 || agl < 260; reise.mc = reise.geht ? tagW * (0.12 + 0.42 * anteil) : 0.1; reise.tief = tief;
    L.reise = P.zustand.modus === "kurbeln" ? "steigt" : reise.geht ? "gleitet" : "sucht";
    if (P.zustand.modus !== "gleiten") return true;
    const am = agl < 450 && z.t > talBis && !L.landen ? soaren(z, jetzt) : null, b = bartAmWeg(z, W, reise.geht, reise.mc, tief); L.ziel = b;
    if (am === null || b) L.soart = 0;
    if (b) { L.landen = null; zuflucht = null; fliegeZu(z, b); return true; }
    if (!reise.geht || tief) {
      if (am !== null && (P.zustand.lang > -0.6 || z.t - soartAb < 40)) { L.landen = null; L.wunsch = am; return true; }      // am Hang warten, bis sich etwas löst
      const n = waehle(z); if (n) { L.soart = 0; L.ziel = n; L.landen = null; fliegeZu(z, n); return true; }
      const f = !reise.geht || agl < 400 ? sucheZuflucht(z, W) : null; if (f && !(agl < 200 && fehlt > 150)) { L.soart = 0; L.landen = null; const k = trageLinie(p, f.x, f.z, true) * RAD; L.wunsch = vorhalten(Math.sin(k), -Math.cos(k)); return true; }
      if (agl < 300 && fehlt > 150) return false;             // nichts geht mehr: landen (unten, wie ohne Strecke)
    }
    L.soart = 0; L.landen = null;
    const q = W.vor(klemme(900 + 0.6 * agl, 1100, 2200)), k = trageLinie(p, q.x, q.z, !reise.geht) * RAD; L.wunsch = vorhalten(Math.sin(k), -Math.cos(k));
    return true;
  }
  const platzHoehe = (l) => { const h = grund(l.x, l.z); return h > -400 ? h : l.h ?? 1e9; };      // Gelände dort evtl. erst später geladen
  const nahPlatz = (p) => L.landen && Math.hypot(L.landen.x - p.x, L.landen.z - p.z) < 600;
  /**
   * Höhe (m), die er am gewählten Landeplatz übrig hätte, wenn er jetzt geradeaus hinflöge. Ist sie knapp, wird nicht mehr „noch ein bisschen“ gekreist: Ein
   * schwacher Bart kostet beim Zentrieren schnell 50 m, und genau die fehlen dann über dem letzten Wald vor dem Platz
   */
  const reserve = (p) => { const l = L.landen; if (!l || l.wiese) return 1e9; const d = Math.hypot(l.x - p.x, l.z - p.z); return p.y - d / (gleitZu(p, l.x, l.z, d) * 0.9) - platzHoehe(l); };
  function lande(z) {
    const p = z.p; let best = null, d0 = 1e9;
    for (const l of landeplaetze) { if (beimSchauer(l.x, l.z, 2600)) continue; const d = Math.hypot(l.x - p.x, l.z - p.z), gz = gleitZu(p, l.x, l.z, d); if (d < d0 && p.y - d / (gz * 0.9) > platzHoehe(l) + 20 && frei(p, l.x, l.z, d, gz)) { d0 = d; best = l; } }
    return best;
  }
  /**
   * Außenlandung: die ebenste offene Fläche in Reichweite. Die Bodenkarte (104-m-Felder: Wald- und Wärmeanteil) trennt Wiese und Acker von Wald,
   * Fels, Ort und Wasser; Wiesen mit einer Leitung oder einem Lift darüber sind zweite Wahl. Ohne Karte zählt nur die Neigung.
   */
  function wiese(z, agl) {
    const p = z.p, alt = L.landen, offen = (x, zz) => { const b = A.bodenBei?.(x, zz) ?? 0x60, warm = b >> 4; return 1 - Math.min(1, (b & 15) / 6) - (warm < 5 || warm > 8 ? 0.6 : 0); };
    let wert = -1e9, best = null;
    for (const d of agl > 130 ? [240, 400, 600, 900, 1200, 1600, 2000, 2500] : [90, 160, 240, 340, 460, 600, 800, 1000]) for (let k = 0; k < 16; k++) {
      const x = p.x + Math.sin(k * 22.5 * RAD) * d, zz = p.z - Math.cos(k * 22.5 * RAD) * d, h = grund(x, zz), gz = gleitZu(p, x, zz, d); if (!(h > -400) || p.y - d / (gz * 0.9) < h + 25) continue;
      let knapp = false; for (let s = 0.2; s < 0.9 && !knapp; s += 0.2) knapp = p.y - d * s / gz - oben(p.x + (x - p.x) * s, p.z + (zz - p.z) * s) < 12; if (knapp) continue;
      const g = H.gefaelle(x, zz, 90), n = Math.hypot(g.x, g.z); let o = offen(x, zz); for (const [a, b] of [[60, 0], [-60, 0], [0, 60], [0, -60]]) o = Math.min(o, offen(x + a, zz + b) + 0.2);
      let wand = 0; for (let q = 0; q < 8; q++) wand = Math.max(wand, grund(x + Math.sin(q * 45 * RAD) * 170, zz + Math.cos(q * 45 * RAD) * 170) - h - 20);      // Platz zum Höhe abbauen?
      const seil = (hindernis && hindernis(x, zz, 90) > h ? 45 : 0) + (steht && steht(x, zz, 30) > h + 2 ? 20 : 0);      // Leitung oder Lift über der Wiese, Baum oder Haus darauf
      const v = o * 60 - Math.max(0, n - 0.04) * 260 - wand * 0.9 - seil - d * 0.02 - (beimSchauer(x, zz, 3000) ? 40 : 0); if (v > wert) { wert = v; best = { x, z: zz, h, wiese: true, wert: v + d * 0.02 }; }
    }
    // von weiter oben nur echte Wiesen (sonst weiter talwärts); eine Notlösung (Wald, Hang) darf er jederzeit gegen etwas Besseres tauschen
    return best && best.wert > (alt ? alt.wert + 10 : agl > 130 ? 35 : agl > 60 ? -15 : -1e9) ? best : alt;
  }
  /** Wie weit (m) kommt er, wenn er von Kurs jetzt auf Kurs soll eindreht, bis ein Seil, Mast, Baum oder Haus im Weg ist? Bis 150 m oder zum Boden; 1e9: frei */
  function seilVoraus(p, jetzt, soll) {
    if (!hindernis && !steht) return 1e9; const w = wind(), dt = 0.8; let { x, y, z: zz } = p, k = jetzt, r = klemme(P.zustand.dreht || 0, -20, 20), weg = 0, unten = 0;
    while (weg < 150) {
      r += (klemme(wink(soll - k) * 0.6, -18, 18) - r) * 0.45; k += r * dt; const ux = Math.sin(k * RAD) * FAHRT + w.x, uz = -Math.cos(k * RAD) * FAHRT + w.z; x += ux * dt; zz += uz * dt; y -= (1.2 + 0.03 * Math.abs(r)) * dt; weg += Math.max(2, Math.hypot(ux, uz)) * dt;
      const g = grund(x, zz); if (y < g + 1) { if (++unten > 3) return 1e9; y = g + 1; }      // beim Ausflaren schwebt er noch gut 20 m weiter
      if (imWeg(x, zz) > Math.max(y - 5, g + 1)) return weg;                 // 5 m: Beine und Pendeln; unter Seilen hindurch fliegt er nicht
    }
    return 1e9;
  }
  /** Tief über dem Ende des Platzes: Geht es geradeaus noch, ohne Seil, Wald oder steiles Gelände am Aufsetzpunkt? */
  function geradeausFrei(p, w) {
    if (seilVoraus(p, w, w) < 1e9) return false; const fx = Math.sin(w * RAD), fz = -Math.cos(w * RAD), gz = gleitGrund(fx, fz);
    for (let d = 10; d < 500; d += 10) { const x = p.x + fx * d, zz = p.z + fz * d; if (p.y - d / gz > grund(x, zz) + 1) continue; const s = (grund(x + fx * 30, zz + fz * 30) - grund(x - fx * 30, zz - fz * 30)) / 60; return s > -0.08 && s < 0.2 && !(A.bodenBei && (A.bodenBei(x, zz) & 15) > 6); }
    return false;
  }
  /**
   * Tief unten zählt nicht mehr der Platz, sondern wo er heil steht: unter allen Richtungen, in die er mit der Resthöhe noch eindrehen kann, die mit
   * Gegenwind, flachem Boden (leicht bergauf ist gut, quer zum Hang geht), ohne Wald und Seile. Jede Richtung wird samt Kurve bis zum Boden vorausgeflogen.
   */
  function heileRichtung(p, jetzt, agl, bisher) {
    const w = wind(), l = L.landen, sink = klemme(FAHRT * 0.76 / gleiten, 0.8, 1.35); let wert = -1e9, neu = jetzt;
    const spiel = klemme((agl - 5) * 6, 0, 150), wahl = [0]; for (let k = 15; k <= spiel; k += 15) wahl.push(k, -k); if (bisher !== null && Math.abs(wink(bisher - jetzt)) <= spiel + 20) wahl.push(wink(bisher - jetzt));
    for (const dk of wahl) {
      const soll = jetzt + dk, dt = 0.6; let { x, y, z: zz } = p, k = jetzt, r = klemme(P.zustand.dreht || 0, -20, 20), s = 0, n = 0;
      for (; n < 90 && y > grund(x, zz) + 0.5; n++) {
        r += (klemme(wink(soll - k) * 0.6, -18, 18) - r) * 0.4; k += r * dt; x += (Math.sin(k * RAD) * FAHRT + w.x) * dt; zz += (-Math.cos(k * RAD) * FAHRT + w.z) * dt; y -= (sink + 0.03 * Math.abs(r)) * dt;
        if (imWeg(x, zz) > y - 5) { s -= 200 - 2 * n; break; }
      }
      if (steht) for (const d of [10, 20]) if (steht(x + Math.sin(k * RAD) * d, zz - Math.cos(k * RAD) * d, 7) > grund(x, zz) + 1) { s -= d === 10 ? 120 : 60; break; }      // Ausschweben
      const fx = Math.sin(k * RAD), fz = -Math.cos(k * RAD), rueck = w.x * fx + w.z * fz, lg = (grund(x + fx * 25, zz + fz * 25) - grund(x - fx * 25, zz - fz * 25)) / 50, qu = (grund(x - fz * 20, zz + fx * 20) - grund(x + fz * 20, zz - fx * 20)) / 40;
      s += -rueck * 6 - 3 * Math.max(0, rueck - 1) ** 2 - 250 * Math.max(0, lg - 0.1) - 400 * Math.max(0, -0.04 - lg) - 150 * Math.max(0, Math.abs(qu) - 0.08) - 2 * Math.max(0, Math.abs(wink(soll - k)) - 10)
        - 0.05 * Math.abs(dk) - (steht ? 0.09 : 0.04) * Math.hypot(x - l.x, zz - l.z) - (A.bodenBei && (A.bodenBei(x, zz) & 15) > 6 ? 60 : 0) + (bisher !== null && Math.abs(wink(soll - bisher)) < 12 ? 6 : 0);
      if (s > wert) { wert = s; neu = soll; }
    }
    return neu;
  }
  /** Karte des Platzes (960 m, 8-m-Felder): Boden und höchstes Hindernis im Umkreis von 9 m. Wird beim Heranfliegen in Häppchen gefüllt, alle zwei Minuten neu (Bäume laden nach) */
  function platzkarte(l, t) {
    let K = KARTEN.get(l); if (!K || t - K.t > 120 || t < K.t) KARTEN.set(l, K = { alt: K?.da === KN * KN ? K : null, t, da: 0, x0: l.x - KN * KC / 2, z0: l.z - KN * KC / 2, boden: new Float32Array(KN * KN), oben: new Float32Array(KN * KN) });
    for (let n = 0; K.da < KN * KN && n < 250; n++, K.da++) { const x = K.x0 + (K.da % KN + 0.5) * KC, z = K.z0 + (Math.floor(K.da / KN) + 0.5) * KC; K.boden[K.da] = grund(x, z); K.oben[K.da] = Math.max(hindernis ? hindernis(x, z, 11) : -1e9, steht(x, z, 9)); }
    return K.da === KN * KN ? K : K.alt;
  }
  /**
   * Die letzten 50 m Höhe: Jeder Plan ist „Kurs k1 für T1 Sekunden, dann Kurs k2 bis zum Boden“. Alle werden samt Kurven auf der Platzkarte vorausgeflogen; es gewinnt,
   * wer frei über alles hinwegkommt und gegen den Wind, auf flachem Boden und nah am Platz aufsetzt. Fünfmal je Sekunde wird der Plan nachgerechnet, einmal je
   * Sekunde (oder wenn er schlechter wird) ganz neu gesucht (rund 1 ms am Laptop); der bisherige Plan hat einen Bonus.
   * null: Karte fehlt noch oder er ist außerhalb
   */
  function plane(p, jetzt, t) {
    const l = L.landen, K = platzkarte(l, t); if (!K) return null; const feld = (x, z) => { const i = Math.floor((x - K.x0) / KC), j = Math.floor((z - K.z0) / KC); return i < 0 || j < 0 || i >= KN || j >= KN ? -1 : j * KN + i; }; if (feld(p.x, p.z) < 0) return null;
    const w = wind(), dt = 0.8, sink = klemme(FAHRT * 0.76 / gleiten, 0.8, 1.35), r0 = klemme(P.zustand.dreht || 0, -20, 20), hoehe = (x, z) => { const q = feld(x, z); return q < 0 ? 1e4 : K.boden[q]; };
    // Eine Blase am Landeplatz trägt noch ein paar Sekunden weiter, zum Boden hin immer weniger; wer das nicht einrechnet, schwebt über den Platz hinaus in die Bäume [A]
    const trag = klemme(P.zustand.luft, -0.7, 1.5), hier = Math.max(8, p.y - K.boden[feld(p.x, p.z)]);
    const wert = (k1, T1, k2) => {
      let { x, y, z } = p, k = jetzt, r = r0, eng = 12, gerade = 0, T = 0, q = feld(p.x, p.z);
      for (; T < 110; T += dt) {
        r += (klemme(wink((T < T1 ? k1 : k2) - k) * 0.6, -18, 18) - r) * 0.4; k += r * dt; const vk = FAHRT * (1 + 0.009 * Math.abs(r)); x += (Math.sin(k * RAD) * vk + w.x) * dt; z += (-Math.cos(k * RAD) * vk + w.z) * dt; y -= (sink + 0.03 * Math.abs(r) - trag * Math.exp(-T / 9) * klemme((y - K.boden[q]) / hier, 0, 1)) * dt; gerade = Math.abs(r) < 4 ? gerade + dt : 0;
        q = feld(x, z); const m = q < 0 ? 0 : y - K.oben[q]; if (m < 1.5) return (q < 0 ? -500 : -420) + 4 * T - 0.3 * Math.hypot(x - l.x, z - l.z); if (m < eng) eng = m; if (y < K.boden[q] + 0.7) break;
      }
      const fx = Math.sin(k * RAD), fz = -Math.cos(k * RAD), rueck = w.x * fx + w.z * fz, lg = (hoehe(x + fx * 24, z + fz * 24) - hoehe(x - fx * 24, z - fz * 24)) / 48, qu = (hoehe(x - fz * 20, z + fx * 20) - hoehe(x + fz * 20, z - fx * 20)) / 40;
      const ab = Math.min(lg, (hoehe(x + fx * 60, z + fz * 60) - hoehe(x, z)) / 60);      // hinter dem Aufsetzpunkt bergab: dort schwebt er weiter
      let s = -0.35 * Math.max(0, Math.hypot(x - l.x, z - l.z) - 12) - 500 * Math.max(0, -0.02 - ab) - 6 * rueck - 3 * Math.max(0, rueck - 1) ** 2 - 250 * Math.max(0, lg - 0.1) - 150 * Math.max(0, Math.abs(qu) - 0.08) - 15 * Math.max(0, 3 - gerade) - 5 * Math.max(0, 11 - eng) - 8 * Math.max(0, 8 - eng) - 45 * Math.max(0, 5 - eng) - 0.15 * Math.min(T1, T);
      for (const d of [8, 16, 24, 32, 42, 54]) { const f = feld(x + fx * d, z + fz * d); if (f < 0 || K.oben[f] > K.boden[f] + 1) { s -= 175 - 3 * d; break; } }      // ausschweben
      return s;
    };
    const alt = an.plan, T0 = alt ? Math.max(0, alt.bis - t) : 0; let best = alt ? { k1: alt.k1, T1: T0, k2: alt.k2 } : { k1: jetzt, T1: 0, k2: jetzt }, w0 = wert(best.k1, best.T1, best.k2) + (alt ? 8 : 0);
    const nimm = (k1, T1, k2) => { const s = wert(k1, T1, k2); if (s > w0) { w0 = s; best = { k1, T1, k2 }; } };
    const hoch = p.y - K.boden[feld(p.x, p.z)], voll = !alt || t - alt.voll > 0.9 || w0 < alt.wert - 25;
    if (voll) for (let a = 0; a < 16; a++) { nimm(jetzt + a * 22.5, 0, jetzt + a * 22.5); if (hoch > 9) for (const T1 of hoch > 32 ? [5, 10, 16, 23, 31] : [4, 8, 13, 19]) for (let b = 0; b < 16; b++) if (b !== a) nimm(jetzt + a * 22.5, T1, jetzt + b * 22.5); }
    for (const d of [11, -11, 5, -5]) { nimm(best.k1, best.T1, best.k2 + d); if (best.T1) nimm(best.k1 + d, best.T1, best.k2); }
    an.plan = { k1: best.k1, k2: best.k2, bis: t + best.T1, wert: w0, voll: voll ? t : alt.voll }; return best.T1 > 0.1 ? best.k1 : best.k2;
  }
  /**
   * Landeanflug: Kurs in der Nähe des Platzes. Endteilrichtung möglichst gegen den Wind und mit freiem Anflug; vor dem Platz (leeseitig) Höhe in
   * Achten abbauen, dann auf dem Gleitpfad hinein, zuletzt geradeaus in Endteilrichtung ausflaren.
   */
  function anflug(z, jetzt) { const p = z.p, soll = anflugKurs(z, jetzt), agl = p.y - grund(p.x, p.z); return agl > 7 && !an.geplant && !(an.tief !== undefined && agl < 30) ? freiHerum(p, jetzt, soll) : soll; }
  // Größere Kurven im Anflug: Führt der kurze Weg herum in den Hang oder in ein Seil, der lange aber nicht, dann den langen
  function freiHerum(p, jetzt, soll) {
    const d = wink(soll - jetzt); if (Math.abs(d) < 50) return soll; const w = wind();
    const luft = (weg) => {
      const dt = 0.6, s = Math.sign(weg); let { x, y, z: zz } = p, k = jetzt, r = klemme(P.zustand.dreht || 0, -20, 20), rest = Math.abs(weg), min = 1e9;
      for (let n = 0; n < 40 && rest > 0; n++) { r += (s * 17 - r) * 0.4; k += r * dt; rest -= s * r * dt; const sx = Math.sin(k * RAD), sz = -Math.cos(k * RAD); x += (sx * FAHRT + w.x) * dt; zz += (sz * FAHRT + w.z) * dt; y -= 1.7 * dt; min = Math.min(min, y - decke(x, zz, 8), y - grund(x + sx * 18, zz + sz * 18)); }
      return min;
    };
    const kurz = luft(d); if (kurz > 14) return soll; const lang = luft(d - 360 * Math.sign(d)); return lang > kurz + 6 ? jetzt - Math.sign(d) * 110 : soll;
  }
  function anflugKurs(z, jetzt) {
    const p = z.p, l = L.landen, hl = platzHoehe(l), h = p.y - hl, w = sack.l === l ? { x: sack.x, z: sack.z } : wind();
    if (!an || an.l !== l || h > 110 && z.t - an.t > 12) {
      let wert = -1e9, neu = null;
      for (let k = 0; k < 16; k++) {
        const fx = Math.sin(k * 22.5 * RAD), fz = -Math.cos(k * 22.5 * RAD), gz = gleitGrund(fx, fz) * 1.15; let luft = 1e9;
        for (const [s, q] of [[60, 0], [120, 0], [180, 0], [240, 0], [150, 60], [150, -60]]) luft = Math.min(luft, hl + s / gz + (q ? 12 : 0) - decke(l.x - fx * s - fz * q, l.z - fz * s + fx * q, 35));
        const steigt = (grund(l.x + fx * 60, l.z + fz * 60) - grund(l.x - fx * 80, l.z - fz * 80)) / 1.4;      // %, am Hang wird bergauf gelandet
        const rueck = w.x * fx + w.z * fz, auslauf = Math.max(0, grund(l.x + fx * 120, l.z + fz * 120) - hl - 14, grund(l.x + fx * 220, l.z + fz * 220) - hl - 28);      // steigt es hinter dem Platz an? Dort endet, wer zu weit kommt
        const v = -auslauf * 0.7 - rueck * 6 - 3 * Math.max(0, rueck - 1) ** 2 + (Math.min(luft, 6) - 6) * 5 + klemme(steigt, -20, 8) * 2.5 + (an?.k === k ? 4 : 0);     // lieber Seitenwind als über Hindernisse
        if (v > wert) { wert = v; neu = { l, k, fx, fz, luft, seite: an?.l === l ? an.seite : grund(l.x - fx * 150 + fz * 70, l.z - fz * 150 - fx * 70) > grund(l.x - fx * 150 - fz * 70, l.z - fz * 150 + fx * 70) ? 1 : -1, ende: an?.l === l && an.ende, t: z.t }; }
      }
      an = neu;
    }
    const { fx, fz } = an, kf = Math.atan2(fx, -fz) / RAD, dx = l.x - p.x, dz = l.z - p.z, d = Math.hypot(dx, dz) || 1, a = dx * fx + dz * fz, q = -dx * -fz - dz * fx, agl = p.y - grund(p.x, p.z);
    const rest = h * gleitGrund(dx / d, dz / d) * 1.15 - d - 0.25 * Math.abs(wink(Math.atan2(dx, -dz) / RAD - jetzt));      // so weit käme er über den Platz hinaus; das Eindrehen kostet Höhe
    // zu hoch im Endteil: anbremsen, dann sinkt er steiler. Ab 18 m langsam lösen und Fahrt holen, sonst fehlt sie beim Ausflaren
    L.bremse += klemme((an.ende && agl > 18 ? klemme((a < 30 ? h * 6 - 20 : rest) / 60, 0, 0.4) : 0) - L.bremse, -0.02, 0.04);
    if (an.ende && a < -50 && agl > 25 && !(agl < 50 && geradeausFrei(p, kf))) { an.ende = false; if (l.wiese) l.wert = -1e9; }      // darüber hinausgeschwebt: neu ansetzen bzw. eine andere Wiese
    if (steht && agl < 220) platzkarte(l, z.t); an.geplant = false;
    // Am Hang zählt auch die Höhe über dem Platz: Fällt das Gelände davor ab, hat er dort noch viel Luft unter sich, zurück zum Platz reicht sie aber nicht mehr
    if (steht && (agl < 50 || h < 55 && d < 460) && agl > 6) { const k = plane(p, jetzt, z.t); if (k !== null) { an.geplant = true; an.ende = false; L.bremse = 0; return an.tief = k; } } else if (agl > 60 && h > 65) an.plan = null;
    if (agl < 7) return an.tief ?? kf;
    if (agl < 30 && !an.ende || an.ende && a < 20 || an.tief !== undefined && agl < 35) { L.bremse = Math.min(L.bremse, 0.2); return an.tief = heileRichtung(p, jetzt, agl, an.tief ?? (an.ende ? kf : null)); }
    an.tief = undefined; if (agl < 12) return kf;
    // Steht vor dem Platz etwas, muss er hinein, solange der Gleitpfad noch darüber hinwegführt – nicht erst, wenn die Höhe gerade für den Platz reicht
    if (steht && d > 50 && !an.ende) { const gz = gleitGrund(dx / d, dz / d); let ueber = 1e9; for (let s = 15; s < d; s += 15) ueber = Math.min(ueber, p.y - s / gz - imWeg(p.x + dx / d * s, p.z + dz / d * s)); if (ueber < 16) return vorhalten(dx / d, dz / d); }
    if (an.ende ? rest < 110 : a > 0.6 * d && rest < 60 || rest < 20) { an.ende = a > 20; return vorhalten(dx / d, dz / d); }
    if (agl < 48 && a < 60 && Math.abs(wink(kf - jetzt)) < 35 && geradeausFrei(p, kf)) { an.ende = true; return kf; }      // zu hoch, aber vorn ist es frei: lang landen statt tief kreisen
    an.ende = false; const vw = dreh(z.qq, z.vb); if ((q + 3 * (vw.z * fx - vw.x * fz)) * an.seite > 45) an.seite = -an.seite;      // vorausschauend wenden
    let vor = klemme(0.5 * h * gleitGrund(fx, fz), 60, an.luft < 5 ? 130 : 180);
    // nicht weiter hinter Bäume und Häuser, als er mit Reserve wieder darüber hinwegkommt
    if (steht) { const gz = gleitGrund(fx, fz) * 0.9; for (let s = 20; s < vor; s += 20) { const o = imWeg(l.x - fx * s, l.z - fz * s) - hl; if (o > 2) vor = Math.min(vor, Math.max(60, s + (h - o - 18) * gz)); } }
    const tx = l.x - fx * vor - fz * 60 * an.seite - p.x, tz = l.z - fz * vor + fx * 60 * an.seite - p.z, td = Math.hypot(tx, tz) || 1, k = vorhalten(tx / td, tz / td);
    return td < klemme(2.2 * h, 45, 150) && Math.abs(wink(k - jetzt)) > 100 ? kf : k;                 // gewendet wird gegen den Wind
  }
  /** Ohren mit Gas, wenn er vor der Front sonst nicht unten wäre oder es ihn hinaufzieht – nur, wenn der Platz dann noch erreichbar bleibt; tief unten wieder auf */
  function ohrenNoetig(z, agl, fort) {
    const s = L.schauer; if (!fort || agl < (L.ohren ? 130 : 230) || P.zustand.modus !== "gleiten") { L.ohren = false; return; }
    const l = L.landen, d = l ? Math.hypot(l.x - z.p.x, l.z - z.p.z) : 0, zeit = Math.max(60, s.front - 120); L.ohren = P.zustand.lang > 0.4 || d < 2.4 * agl && (agl / zeit > 1.3 || L.ohren && agl / zeit > 1);
  }
  /** vor jedem Rechenschritt; dt in s */
  function denke(z, dt) {
    const p = z.p, zu = (x, zz) => Math.atan2(x - p.x, -(zz - p.z)) / RAD; zeitJetzt = z.t;
    nZiel -= dt; nAbstand -= dt;
    if (nZiel <= 0) {                                         // jede Sekunde: Ziel wählen wie ein Pilot, der Wolken und Auslöser liest
      nZiel = 1; buche(z); if (++nSchauer % 3 === 0) schauHimmel(z, p.y - grund(p.x, p.z)); const fort = L.schauer?.stufe === 2 && z.t > 40; if (fort && strecke && L.reise !== "fertig") { L.reise = "fertig"; L.wendeNeu ??= "Schauer"; }
      const hg = grund(p.x, p.z), agl = p.y - hg, blick = dreh(z.qq, v(0, 0, -1)), jetzt = Math.atan2(blick.x, -blick.z) / RAD, unterwegs = strecke && z.t > 40 && streckenKopf(z, jetzt);
      ohrenNoetig(z, agl, fort);
      if (unterwegs) { if (z.t < vorBis) L.wunsch = Math.atan2(-wind().x, wind().z) / RAD; }
      else if (P.zustand.modus === "gleiten") {
        let am = z.t > Math.max(25, talBis) && agl < 500 && !(L.landen && (agl < 60 || !L.soart && reserve(p) < 120)) && L.reise !== "fertig" && !fort ? soaren(z, jetzt) : null;
        if (am === null) L.soart = 0;
        else if (P.zustand.lang < -0.5 && z.t - soartAb > 20 && agl < 150) { talBis = z.t + 50; L.soart = 0; am = null; }      // trägt nicht: raus ins Tal, solange noch Luft ist
        // Erst am Hang Höhe machen, solange es steigt, dann zum nächsten Bart
        const steigtNoch = am !== null && (z.t - soartAb < 40 || P.zustand.lang > 0.25), b = L.landen && agl < 90 || steigtNoch || L.reise === "fertig" || fort ? null : waehle(z); L.ziel = b;
        if (z.t < vorBis) L.wunsch = Math.atan2(-wind().x, wind().z) / RAD;
        else if (b) { L.soart = 0; L.landen = null; fliegeZu(z, b); }
        else if (am !== null) { L.landen = null; L.wunsch = am; }
        else if (fort && L.schauer.d < 1500 && agl > 300 && !nahPlatz(p)) L.wunsch = Math.atan2(p.x - L.schauer.x, -(p.z - L.schauer.z)) / RAD;      // erst einmal weg von der Zelle
        else if (z.t > 60) {                                  // nichts mehr in Reichweite: Landeplatz, sonst talwärts
          if (!nahPlatz(p)) {
            const neu = lande(z), l = L.landen;
            if (neu || !l || l.wiese || agl > 250) L.landen = neu || l;       // hat er sich entschieden, bleibt er dabei …
            else {      // … außer es reicht sicher nicht mehr (Talwind, Abwind): dann rechtzeitig eine gute Wiese in Reichweite, statt zu kurz in den Hang zu kommen
              const d = Math.hypot(l.x - p.x, l.z - p.z); if (p.y - d / (gleitZu(p, l.x, l.z, d) * 1.25) < platzHoehe(l) - 10) { L.landen = null; const w = wiese(z, agl); L.landen = w && w.wert > 20 ? w : l; }
            }
          }
          if (!L.landen && agl < (fort ? 900 : 350) || L.landen?.wiese && L.landen.wert < 35 && !an?.ende) L.landen = wiese(z, agl);
          if (L.landen) L.wunsch = zu(L.landen.x, L.landen.z);
          else if ((L.reise === "fertig" || fort) && landeplaetze.length) { const l = landeplaetze.reduce((a, b) => (Math.hypot(a.x - p.x, a.z - p.z) < Math.hypot(b.x - p.x, b.z - p.z) ? a : b)); L.wunsch = zu(l.x, l.z); }
          else if (agl < 400) { const g = H.gefaelle(p.x, p.z, 200); if (Math.hypot(g.x, g.z) > 0.03) L.wunsch = Math.atan2(-g.x, g.z) / RAD; }
          // Aufgesetzt wird immer gegen den Wind, auch bei einer Außenlandung: in den letzten 45 m über flachem Boden eindrehen
          const w = wind(), g = H.gefaelle(p.x, p.z, 80); if (!nahPlatz(p) && agl < 45 && Math.hypot(w.x, w.z) > 1.2 && Math.hypot(g.x, g.z) < 0.18) L.wunsch = Math.atan2(-w.x, w.z) / RAD;
        }
      }
    }
    if (nAbstand <= 0) {
      nAbstand = 0.2; schauWindsack(p, z.t);
      // Gelände voraus: den Kurs nehmen, auf dem genug Luft bleibt. Beim Start (35 m über Grund) genügt weniger als später
      const blick = dreh(z.qq, v(0, 0, -1)), jetzt = Math.atan2(blick.x, -blick.z) / RAD, agl = p.y - grund(p.x, p.z), soll = z.t < 35 ? klemme(0.7 * agl, 12, 45) : klemme(0.8 * agl, 28, 45), platz = P.zustand.modus === "gleiten" && nahPlatz(p);
      if (z.t < (L.soart ? 25 : 35)) L.wunsch = kurs;
// gerade noch über den Grat zurück, oder der Kreis treibt dahinter: jetzt nach vorn fliegen
      if (agl < 700 && z.t > 25 && z.t > vorBis) { const r = rueckweg(p.x, p.y, p.z); if (r < 90 && r > 0 || P.zustand.modus === "kurbeln" && treibtInsLee(p)) { vorBis = z.t + 12; hangBis = z.t + 12; L.hang = "Grat"; L.wunsch = Math.atan2(-wind().x, wind().z) / RAD; if (kreist?.b) hakeAb(p, kreist.b, z.t + 60); } }
      leeNah = agl < 700 && treibtInsLee(p);
      // Am Hang entscheidet der Platz, wie herum gekreist wird; ist auf keiner Seite genug, gar nicht
      eng = false; L.herum = 0; if (P.zustand.modus === "gleiten" && agl < 350) { const re = voraus(z, jetzt, 0, 17), li = voraus(z, jetzt, 0, -17); if (Math.min(re, li) < 60) L.herum = re > li ? 1 : -1; eng = Math.max(re, li) < 42; }
      if (P.zustand.modus === "kurbeln" && agl < 110 && P.zustand.lang < -0.3) { hangBis = z.t + 10; L.hang = "tief"; if (kreist?.b) hakeAb(p, kreist.b, z.t + 60); }      // tief über dem Hang im Sinken weiterkreisen: nein
      if (P.zustand.modus === "kurbeln" && agl < 400 && voraus(z, jetzt, 0, P.zustand.dreht) < 40) { hangBis = z.t + 6; L.hang = "Kreis in den Hang"; if (kreist?.b) hakeAb(p, kreist.b, z.t + 45); }      // der nächste Kreis ginge in den Hang
      if (platz) L.wunsch = anflug(z, jetzt); else { L.bremse = 0; if (!L.landen) an = null; }
      const vor = (w, d) => p.y - decke(p.x + Math.sin(w * RAD) * d, p.z - Math.cos(w * RAD) * d);
      if (platz && (an?.geplant || agl < 35 && p.y - platzHoehe(L.landen) < agl + 6 || an?.ende) || agl > 900) { L.kurs = L.wunsch; L.eilig = false; }
      else { const [k, luft] = freierKurs(z, jetzt, L.wunsch, platz ? klemme(0.5 * agl, 16, 40) : soll); L.kurs = k; L.eilig = Math.min(luft, agl) < 75; }
      // Tief und kurz vor dem Aufsetzen: nie auf eine Leitung zu – der nächste freie Kurs, notfalls der mit dem längsten Weg davor
      if ((hindernis || steht) && agl < 70 && agl > 2.5 && !(platz && an?.geplant) && seilVoraus(p, jetzt, L.kurs) < 1e9) {
        let best = L.kurs, wert = -1e9; for (let o = 0; o <= (agl < 6 ? 45 : 150); o += 15) for (const s of o ? [1, -1] : [1]) { const k = L.kurs + s * o, d = Math.min(220, seilVoraus(p, jetzt, k)) - 0.4 * o - 0.1 * Math.abs(wink(k - jetzt)) - (vor(k, 40) < 6 ? 80 : 0); if (d > wert) { wert = d; best = k; } }
        L.kurs = best;
      }
      L.davor = 1e9; if ((hindernis || steht) && agl < 9) for (let d = 5; d <= 75; d += 5) { const x = p.x + Math.sin(jetzt * RAD) * d, zz = p.z - Math.cos(jetzt * RAD) * d; if (imWeg(x, zz) > Math.max(p.y - 5, grund(x, zz) + 1)) { L.davor = d; break; } }
      // Andere Schirme: Kommt einer in den nächsten 6 s näher als 28 m, wegdrehen – von ihm weg, bei Gegenverkehr nach rechts
      if (z.t - ausAb > 1.6) L.ausweichen = 0;
      const vw = dreh(z.qq, z.vb); let naechster = 28;
      for (const a of verkehr()) {
        const rx = a.p.x - p.x, ry = (a.p.y - p.y) * 1.6, rz = a.p.z - p.z; if (rx * rx + ry * ry + rz * rz > 200 * 200) continue;
        const ux = a.v.x - vw.x, uy = (a.v.y - vw.y) * 1.6, uz = a.v.z - vw.z, u2 = ux * ux + uy * uy + uz * uz + 1e-6, t = klemme(-(rx * ux + ry * uy + rz * uz) / u2, 0, 6), nah = Math.hypot(rx + ux * t, ry + uy * t, rz + uz * t);
        if (nah >= naechster) continue; naechster = nah;
        const seite = (vw.x * rz - vw.z * rx) / (Math.hypot(vw.x, vw.z) * Math.hypot(rx, rz) + 1e-6);      // > 0: der andere ist rechts
        const neu = Math.abs(seite) < 0.17 && vw.x * a.v.x + vw.z * a.v.z < 0 ? 1 : seite > 0 ? -1 : 1;
        const w = Math.atan2(vw.x, -vw.z) / RAD; if (vor(w + neu * 60, 70) > 30) { L.ausweichen = neu; ausAb = z.t; }      // nicht in den Hang ausweichen
      }
    }
    // Im Hangwind nicht kreisen – das trägt ihn über den Grat ins Lee. Erst mit Luft und wenn es deutlich besser steigt, ist es ein Bart
    const amHang = L.soart && P.zustand.modus === "gleiten" && (p.y - grund(p.x, p.z) < 100 || P.zustand.steigen < 1.5);
    let will = true;
    if (strecke && L.reise === "fertig") will = false;
    else if (strecke && z.t > 40) {
      const Z = P.zustand;
      if (Z.modus === "kurbeln") { reise.seit += dt; if (reise.geht && reise.seit > 28 && Z.lang < 0.75 * reise.mc || !reise.geht && reise.seit > 40 && Z.lang < 0.05) { reise.raus = z.t + 9; if (kreist?.b) hakeAb(p, kreist.b, z.t + 200); } }
      else { reise.seit = 0; will = Z.steigen > (reise.geht && !reise.tief ? 0.35 + reise.mc : 0.4);
        // Auf dem Weg zu einem guten Bart nicht an jeder Blase hängen bleiben: Jeder vergebliche Kreis kostet 30–50 m
        if (L.ziel) { const a = achse(L.ziel.b, p.y), d = Math.hypot(a.x - p.x, a.z - p.z); if (d < 160) will = Z.steigen > 0.2; else if (d > 350) will = Z.steigen > Math.max(0.9, 0.7 * (L.ziel.w ?? 1)); } }
      if (z.t < reise.raus) will = false;
      // Beschleuniger: im Sinken und gegen den Wind, nie bodennah und nie, wenn es knapp wird
      const agl = p.y - grund(p.x, p.z), w = wind(), kr = L.kurs * RAD, gegen = -(w.x * Math.sin(kr) - w.z * Math.cos(kr));
      L.gas = Z.modus === "gleiten" && reise.geht && agl > 250 && !L.landen && !L.ausweichen ? klemme(0.12 * reise.mc + 0.22 * klemme(-0.9 - Z.steigen, 0, 2) + 0.06 * klemme(gegen, 0, 5), 0, 0.55) * (Z.steigen > 0.3 ? 0 : 1) : 0;
    }
    // Landeplatz gegen kräftigen Wind (Talwind am Nachmittag, oben stärker als am Boden): Mit Trimmfahrt stünde er fast auf der Stelle und käme zu kurz.
    // Beschleuniger nach dem Gegenwind, solange er Luft unter sich hat; nicht im geplanten Endteil
    if (L.landen && !an?.geplant) {
      const l = L.landen, dx = l.x - p.x, dz = l.z - p.z, d = Math.hypot(dx, dz) || 1, w = wind(), gegen = -(w.x * dx + w.z * dz) / d, hin = Math.abs(wink(Math.atan2(dx, -dz) / RAD - L.kurs)) < 45;
      L.gas = hin && d > 150 && p.y - grund(p.x, p.z) > 60 && p.y - platzHoehe(l) < d * 0.8 && !L.ausweichen ? klemme((gegen - 4.5) / 6, 0, 0.6) : 0;
    } else if (!strecke) L.gas = 0;
    if (L.schauer?.stufe === 2) will = false;
    // Auf dem Weg zum Landeplatz mit knapper Höhe zählt nur ein Bart, der wirklich trägt; steigt es im Kreis nicht, sofort weiter
    if (L.landen && reserve(p) < 120) { const Z = P.zustand; if (Z.modus === "kurbeln" ? Z.lang < 0.3 : Z.steigen < 1.3) will = false; }
    if (eng && P.zustand.modus === "gleiten") will = false;
    L.warum = !will ? L.reise === "fertig" ? "fertig" : "Strecke" : z.t <= hangBis ? L.hang || "Hang" : amHang ? "am Hang" : leeNah ? "Lee" : L.landen ? "landen" : "Basis";
    L.aufwind = will && z.t > 35 && z.t > hangBis && !amHang && !leeNah && !(L.landen && p.y - platzHoehe(L.landen) < 90) && p.y < A.stand.lcl - (L.schauer ? 450 : 120) - 25 * Math.max(0, P.zustand.lang);
    return L;
  }
  return { denke, zustand: L, reise, get anflug() { return an; }, setzeStrecke(s) { strecke = s; if (!s) { L.reise = null; L.gas = 0; } } };
}
