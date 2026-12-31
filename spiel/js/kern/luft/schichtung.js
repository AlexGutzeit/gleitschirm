// schichtung.js – Aufbau der Luft über den Tag: Temperatur, Mischungsschicht, Kondensationsniveau, Höhenwind, Tagesgang des Talwinds.
// Ohne three.js (läuft auch in Node).
//
// Physik
// - Potentielle Temperatur θ(z) = T + 9,8 K/km · z: Luft mit gleichem θ steigt ohne Widerstand, nimmt θ nach oben zu, ist sie stabil.
// - Morgens: freie Atmosphäre mit konstantem Anstieg γ, darunter der Kaltluftsee des Tals (Inversion).
// - Die fühlbare Wärme seit Sonnenaufgang füllt die Schicht von unten: θ_m so, dass ∫ρ·cp·(θ_m − θ₀(z))·a(z) dz = E. a(z) ist der Anteil
//   der Fläche, der in der Höhe z Luft und nicht Berg ist → enge Täler heizen sich schneller auf als die Ebene (Volumeneffekt, TAF).
//   Die Obergrenze zi, an der θ₀(zi) = θ_m, ist die Höhe der Mischungsschicht.
// - Kondensationsniveau aus Temperatur und Feuchte am Boden (125 m je Grad Taupunktdifferenz).
// - Talwind: folgt der Heizung mit zwei bis vier Stunden Verzug (träge Luftmasse des Tals) und setzt erst ein, wenn die Inversion weitgehend
//   ausgeräumt ist (große Täler brauchen länger); nachts kehrt er schwächer um (Bergwind).
//
// ANNAHMEN: Monatswerte für Temperatur und Feuchte an fliegbaren Schönwettertagen der Ostalpen; Schichtung γ und Dunst je nach „Thermik“;
// ein Teil der Wärme (20 %) geht mit den Hang- und Talwinden über das Tal hinaus und fehlt der örtlichen Mischungsschicht.
import { sonnenstand, einstrahlung } from "../sonne.js";
import { klemme, glatt, mix } from "../mathe.js";

export const CP = 1005, RHO = 1.05, G = 9.81;
const FLACH = { x: 0, y: 1, z: 0 };

//        T in 1500 m (°C), Mischungsverhältnis im Tal (g/kg), Jahreszeitfaktor der fühlbaren Wärme (trockener Boden im Frühjahr).
//        Geprüft an sonnigen Tagen 2010–2026 in Kössen und auf der Loferer Alm (GeoSphere Austria): Nachmittagstemperatur auf 1 K, Feuchte = Mitte zwischen Tal und Alm
const MONAT = { 0: [0, 2.6, 0.85], 1: [1, 2.8, 1.0], 2: [3, 3.2, 1.2], 3: [6, 4.5, 1.25], 4: [10, 6.4, 1.1], 5: [13, 8.8, 1.0], 6: [15, 10.0, 1.0], 7: [15, 10.7, 1.05],
  8: [12, 8.3, 1.05], 9: [9, 6.6, 1.0], 10: [4, 4.0, 0.9], 11: [1, 3.0, 0.85] };

// Trübung der Luft nach Monat: Im Sommer ist sie feuchter und dunstiger. Damit trifft die Mittagsstrahlung in Kössen die Messwerte klarer Tage (GeoSphere Austria, 898/905/883/812 W/m² Mai–August)
const TRUEB = { 4: 0.95, 5: 0.92, 6: 0.90, 7: 0.92, 8: 0.96 };

// „Thermik“ im Menü = Luftmasse: γ (K/km) der freien Luft, Durchlässigkeit, Feuchteversatz (g/kg), Höhe der Absinkinversion über dem
// höchsten Kondensationsniveau des Tages (m) und ihre Stärke (K auf 200 m; Sonden an sonnigen Tagen: im Mittel 1,4, oberes Viertel über 2)
export function luftmasse(thermik) {
  const s = klemme((1 - thermik) / 0.4, 0, 1), k = klemme((thermik - 1) / 0.3, 0, 1);      // 0,6 schwach · 1 mittel · 1,3 kräftig
  return { gamma: (3.6 + 1.3 * s - 0.8 * k) / 1000, klar: 1 - 0.18 * s + 0.05 * k, feuchte: 0.5 * s - 0.7 * k, deckel: 450 - 300 * s + 650 * k, sperre: 2 + 2 * s, kaltluft: 8.5 + 1.5 * s };
}

/** talgross: 0 kurzes Seitental … 1 großes Haupttal (Inntal), siehe Talwind
 *  hypso: Funktion z → Anteil Luft in dieser Höhe (0…1); talboden: tiefste Höhe der Umgebung (m) */
export function baueTag({ lat, lon, jahr = 2026, monat, tag = 15, thermik = 1, talboden, hypso = () => 1, wind = 3, windRichtung = 0, bezugHoehe = 1500, feuchtePlus = 0, labil = 0, talgross = 0.4 }) {
  const [t1500, rMonat, jahrF] = MONAT[monat] ?? MONAT[6], M = luftmasse(thermik);
  const zb = talboden, r = Math.max(1.5, (rMonat + M.feuchte + feuchtePlus + 0.5 * labil) * Math.exp(-(zb - 600) / 4000));   // die Monatswerte gelten für 600 m; Hochtäler sind trockener [A]
  const th1500 = t1500 + 14.7;                                    // θ in °C, bezogen auf Meereshöhe 0
  // Kaltluftsee: Sonnige Morgen sind in Kössen am Boden 12–14 K kälter (θ) als auf der Loferer Alm (GeoSphere 2010–2026); in der Tiefe ist der See etwas schwächer als in 2 m Höhe [A]
  const kalt = M.kaltluft, hKalt = 380, klar = M.klar * (TRUEB[monat] ?? 1);
  const th0 = (z) => th1500 + M.gamma * (z - 1500) - kalt * Math.exp(-Math.max(0, z - zb) / hKalt);
  const sonne = (h) => sonnenstand(lat, lon, jahr, monat, tag, h);

  // fühlbare Wärme auf ebener Fläche im Gebietsmittel (W/m²): 0,30 der Strahlung minus nächtliche Ausstrahlung
  const strahlung = (h) => { const s = sonne(h); return s.richtung.y > 0 ? einstrahlung(FLACH, s.richtung, zb + 600) * klar : 0; };
  // Nachmittags geht mehr Energie in die Verdunstung (trockene Luft, offene Spaltöffnungen), der Boden strahlt wärmer ab: Der fühlbare Wärmestrom
  // kippt über Bewuchs schon 1,5–2 Stunden vor Sonnenuntergang. nachmittag: 0 bis kurz nach dem Höchststand, 1 am Abend (nach dem Sonnenazimut).
  const nachmittag = (h) => glatt(195, 285, sonne(h).azimut);
  const waermeFlach = (h) => { const nm = nachmittag(h); return 0.30 * jahrF * (1 - 0.18 * nm) * strahlung(h) - 28 - 30 * nm; };

  // Tabelle: Energie, die nötig ist, bis die Mischungsschicht zi erreicht (Schritte 25 m)
  const DZ = 25, NZ = 200, noetig = new Float64Array(NZ + 1);
  for (let k = 1; k <= NZ; k++) {
    const thm = th0(zb + k * DZ); let e = 0;
    for (let i = 0; i < k; i++) { const z = zb + (i + 0.5) * DZ; e += Math.max(0, thm - th0(z)) * Math.max(0.12, hypso(z)) * DZ; }
    noetig[k] = Math.max(noetig[k - 1] + 1, e * RHO * CP);
  }
  // Tagesgang in 10-Minuten-Schritten ab Sonnenaufgang: Energie und Talwind
  const DT = 1 / 6, NT = 24 * 6 + 1, energie = new Float64Array(NT), talw = new Float64Array(NT);
  const traege = 3 + 1.8 * talgross, kraft = 1.03 + 0.27 * talgross; let e = 0, tw = -0.35;
  const ziAus = (en) => { let k = 1; while (k < NZ && noetig[k] < en) k++; const f = klemme((en - noetig[k - 1]) / (noetig[k] - noetig[k - 1]), 0, 1); return zb + (k - 1 + f) * DZ; };
  for (let i = 0; i < NT; i++) {
    const h = i * DT, H = waermeFlach(h);
    if (H > 0) e += H * 0.80 * 1.25 * DT * 3600;       // 1,25: Einmischen warmer Luft von oben
    else if (h > 12) e = e;                            // abends bleibt die durchmischte Schicht als Restschicht stehen
    energie[i] = e;
    // Antrieb: Heizung (bezogen auf 215 W/m²), gebremst von der trägen Luftmasse des Tals: 3 h in kurzen, 4,8 h in großen Tälern. Damit schlägt der Wind im Inntal erst um den
    // Sonnenhöchststand um und weht gegen 17 Uhr am stärksten (Lehner u. a. 2019, Babić u. a. 2021), in kurzen Tälern 1–2 h früher [A]; frei erst, wenn die Mischungsschicht gut 500 m über dem Talboden ist
    const frei = glatt(250 + 350 * talgross, 700 + 600 * talgross, ziAus(e) - zb), soll = H > 0 ? H / 215 * frei - 0.25 * (1 - frei) : -0.35;
    tw += ((soll > 0 ? kraft : 1) * soll - tw) * DT / (H > 0 ? traege : 3.2);
    talw[i] = tw;
  }
  const lies = (a, h) => { const x = klemme(h / DT, 0, NT - 1.001), i = Math.floor(x); return a[i] + (a[i + 1] - a[i]) * (x - i); };

  // Sättigung (Magnus) und Taupunkt am Talboden
  const druck = (z) => 1013.25 * Math.pow(1 - 2.25577e-5 * z, 5.2559);
  const dampf = druck(zb) * r / (622 + r), lnv = Math.log(dampf / 6.112), taupunkt = 243.5 * lnv / (17.67 - lnv);

  // Absinkinversion: großräumig, sie liegt den ganzen Tag gleich hoch, über der höchsten Basis des Tages (nicht über der jeweiligen)
  const basisBei = (en) => zb + 125 * Math.max(0, Math.max(th0(zb), th0(en > 0 ? ziAus(en) : zb)) - 0.0098 * zb + 0.7 - taupunkt), decke = basisBei(e) + M.deckel;

  /** Zustand der Luft zur Ortszeit h */
  function stand(h) {
    const E = lies(energie, h), H = waermeFlach(h);
    let zi = E > 0 ? ziAus(E) : zb;
    const thm = Math.max(th0(zb), th0(zi));
    const tBoden = thm - 0.0098 * zb;
    const lcl = zb + 125 * Math.max(0, tBoden + 0.7 - taupunkt);           // die aufsteigende Luft ist gut ein halbes Grad wärmer
    zi = Math.min(zi, decke);
    // Labile Lage (0…2): Die Sperrschicht über den Quellwolken löst sich zum Nachmittag hin auf, die Wolken türmen sich – das Vorzeichen der Überentwicklung (schauer.js)
    const turm = decke + 750 * labil * glatt(11.5, 15, h) * (1 - glatt(18, 20, h));
    // Gegen Abend kühlt der Talgrund aus: flache Bodeninversion (dort endet die Thermik zuerst)
    const abend = h > 12 ? glatt(0, 1, -H / 28) : 0;
    const theta = (z) => {
      const frei = th0(z) + kalt * Math.exp(-Math.max(0, z - zb) / hKalt) * 0;
      let v = z < zi ? thm : Math.max(thm, frei);
      if (z > turm) v += M.sperre * Math.min(1, (z - turm) / 200);
      return v - abend * 3 * Math.exp(-Math.max(0, z - zb) / 120);
    };
    return { stunde: h, zb, zi, thm, lcl, decke, theta, H, talwind: lies(talw, h), talwindNeu: glatt(0.12, 0.3, lies(talw, h) - lies(talw, h - 0.75)) * glatt(0.05, 0.35, lies(talw, h)) * (h < 16 ? 1 : 0), temperatur: (z) => theta(z) - 0.0098 * z, taupunkt, feuchte: r, waermeAnteil: 0.30, jahrF, klar, gamma: M.gamma, energie: E, kalt, hKalt, nachmittag: nachmittag(h) };
  }

  // Höhenwind: am Startplatz (bezugHoehe) wie gewählt. In der durchmischten Schicht (unter zi) weht er in allen Höhen fast gleich, denn die
  // Thermik rührt ihn um (gemessen rund 20 % Zunahme je 1000 m); darüber fehlt diese Bremse. An der Obergrenze springt er deshalb: rund 15 % stärker und 10° nach rechts gedreht
  // auf 150 m Höhe, darüber +30 % und 4° je 1000 m (Reibung und Ekman-Drehung; Aufbau nach Stull 1988, Zahlen aus 146 Radiosonden sonniger Tage in Süddeutschland, DWD). Ohne Mischungsschicht
  // (nachts, früh) nimmt er gleichmäßig zu. Was Gelände und Boden daraus machen, rechnet das Strömungsfeld.
  const form = (z, zi) => { const d = (z - zi) / 1000, u = glatt(zi - 75, zi + 75, z), tief = zi - zb > 300 ? 0.20 : 0.30; return { f: d < 0 ? 1 + tief * d + 0.15 * u : 1 + 0.30 * d + 0.15 * u, a: (d < 0 ? 3 * d : 4 * d) + 10 * u }; };
  function hoehenwind(z, zi = zb) {
    const o = form(z, zi), b = form(bezugHoehe, zi), f = klemme(o.f / b.f, 0.55, 2.2);
    const a = (windRichtung + klemme(o.a - b.a, -25, 35)) * Math.PI / 180, U = wind * f;
    return { x: -Math.sin(a) * U, z: Math.cos(a) * U, U, aus: (a * 180 / Math.PI + 360) % 360 };
  }
  return { stand, sonne, hoehenwind, strahlung, waermeFlach, zb, gamma: M.gamma, klar, jahrF, monat, wind, windRichtung };
}

/** Luft-Anteil je Höhe aus einer Liste von Geländehöhen (Hypsometrie), als Funktion */
export function hypsometrie(hoehen) {
  const h = Float32Array.from(hoehen).filter((x) => x > -400).sort(), n = h.length;
  return (z) => { let a = 0, b = n; while (a < b) { const m = (a + b) >> 1; if (h[m] < z) a = m + 1; else b = m; } return n ? a / n : 1; };
}

/** erwartetes Steigen (m/s) eines guten Barts, abzüglich Eigensinken; Verhältnis zu w* aus Testflügen (test/luft.mjs) */
export function steigwert(st) {
  const ws = Math.cbrt(Math.max(0, G / 288 * st.H * Math.max(100, st.zi - st.zb) / (RHO * CP)));
  return Math.max(0, 1.25 * ws - 0.5);
}
/** Wie hoch die Thermik über einem Hang der Höhe h reicht. Unten ist das die Mischungsschicht des Tals; Hänge und Gipfel, die darüber hinausragen, bauen sich in der Sonne ihre
 *  eigene, dünnere (Riviera-Projekt: Hänge heizen kräftig, die Talluft bleibt stabil). Drei Zehntel der Wärme bleiben am Ort, der Rest fließt mit dem Hangwind ab [A] */
export function hangOben(st, h) {
  const nah = glatt(st.zi - 400, st.zi - 100, h); if (!nah || !(st.energie > 0)) return st.zi;
  const g = st.gamma + st.kalt / st.hKalt * Math.exp(-Math.max(0, h - st.zb) / st.hKalt); return Math.max(st.zi, h + nah * Math.min(900, Math.sqrt(0.6 * st.energie / (RHO * CP * g))));
}
/** Quellwolken: 0 keine, 1 einzelne kleine, 2 gut entwickelte */
export function wolkenArt(st) { const d = st.zi - st.lcl; return steigwert(st) < 0.3 || d < -240 ? 0 : d < -130 ? 1 : 2; }

/** Zeitpunkte des Tages: erste brauchbare Thermik, Ende, erste Quellwolke, größte Höhe */
export function kennzeiten(tag, startHoehe) {
  const hoch = Math.max(startHoehe + 150, tag.zb + 600);              // Thermik zählt erst, wenn sie gut über den Startplatz reicht: aus dem Tal oder vom Hang selbst
  let ab = null, bis = null, wolke = null, zi = 0; for (let s = 7; s <= 21; s += 0.25) { const st = tag.stand(s), v = steigwert(st); if (v > 0.8 && (st.zi > hoch || hangOben(st, startHoehe) > startHoehe + 320)) { ab ??= s; bis = s; } if (wolkenArt(st) > 0) wolke ??= s; zi = Math.max(zi, st.zi); }
  return { ab, bis, wolke, zi };
}
