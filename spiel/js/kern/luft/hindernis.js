// hindernis.js – was Waldränder, Baumreihen und Häuser mit dem Wind machen: Aufwind an der Luvkante, Lee und Wirbel dahinter. Ohne three.js.
//
// Physik
// - Eine Kante der Höhe H verdrängt die Luft nach oben. Für eine flache Stufe gilt in reibungsfreier Strömung (Potentialtheorie, dünne Hindernisse):
//   w(s, y) = U/π · Σ ΔH · y / (s² + y²), s = Weg seit der Kante, y = Höhe über Grund. Mit 25 m hohem Wald und 25 km/h Wind sind das über der Kante
//   1,9 m/s in 30 m und 1,1 m/s in 50 m Höhe: Soaren geht gerade so über den Wipfeln, 100 m weiter draußen trägt nichts mehr.
// - Hinter der Kante legt sich die Strömung nicht sofort an: Das Nachlaufgebiet wird erst nach gut dem Siebenfachen der Höhe flach (Rückenstufe, Windschutz-Messungen).
//   Darin ist der Wind schwächer, am oberen Rand wirbelt es, und die Luft kommt von oben nach: Im Lee sinkt es. Ganz erholt ist der Wind erst nach dem 30-Fachen.
// - Den kleinen Aufwind dicht an der Rückwand, den ein geschlossener Wirbel hinter einer Mauer hat, gibt es hier mit Absicht nicht: Bäume lassen Wind durch (unter rund
//   30 % Durchlässigkeit kehrt sich die Strömung überhaupt erst um), der Wirbel hinter ihnen sitzt nicht fest. Für den Piloten bleiben Sinken und Böen (Hinweis von Alex, 31.12.2026).
// Woher die Höhen kommen: aus genau den Bäumen und Häusern, die das Spiel zeigt (umfeld.js), gemittelt über 12-m-Felder. Lichter Bestand zählt anteilig.
import { klemme, glatt } from "../mathe.js";

const G = 12, WEIT = 600, VOR = 156, LEE = 7;              // Feldgröße, Blick gegen den Wind und voraus (m), Neigung des Nachlaufs 1 : LEE
export const LEER = Object.freeze({ w: 0, schutz: 0, sigma: 0, hoehe: 0 });

export function baueHindernisse(umfeld) {
  let felder = new Map(), stand = -1;
  const feld = (i, j) => { const k = i * 1000003 + j; let h = felder.get(k); if (h === undefined) { if (felder.size > 60000) felder = new Map(); felder.set(k, h = umfeld.hoeheUeber(i * G, j * G, G)); } return h; };
  const hoehe = (x, z) => { const a = x / G - 0.5, b = z / G - 0.5, i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j; return (feld(i, j) * (1 - u) + feld(i + 1, j) * u) * (1 - v) + (feld(i, j + 1) * (1 - u) + feld(i + 1, j + 1) * u) * v; };
  const n = Math.round((WEIT + VOR) / G), H = new Float32Array(n + 1);
  /** x, z: Ort · hag: Höhe über Grund · (ux, uz): Wind in rund 30 m Höhe. Rückgabe: w Aufwind (m/s), schutz Anteil, um den der Wind geschwächt ist (über 1: er weht zurück), sigma zusätzliche Böen (m/s) */
  return function wirkung(x, z, hag, ux, uz) {
    if (stand !== umfeld.stand) { stand = umfeld.stand; felder = new Map(); }
    const U = Math.hypot(ux, uz); if (U < 0.5 || hag > 160 || !(umfeld.zahl.baeume + umfeld.zahl.haeuser)) return LEER;
    const ex = ux / U, ez = uz / U; let nach = 0, gross = 0, seit = 0, breit = 0, da = 0, spitze = 0, w = 0; const rest = () => (gross > 0 ? 1 - glatt(3, 32, seit / gross) : 0); let stau = 0; const y = Math.max(5, hag), i0 = WEIT / G;
    for (let i = 0; i <= n; i++) { const s = i * G - WEIT, X = x + ex * s, Z = z + ez * s, h = (2 * hoehe(X, Z) + hoehe(X - ez * 14, Z + ex * 14) + hoehe(X + ez * 14, Z - ex * 14)) / 4; nach = Math.max(h, nach - G / LEE); H[i] = nach; if (i === i0) { da = h; spitze = nach; } if (i <= i0) { if (h >= gross * rest()) { if (seit > 3 * G) breit = 0; gross = h; seit = 0; breit += h > 1 ? G : 0; } else seit += G; } }
    for (let i = i0 + 1; i <= n; i++) if (H[i] > 1) stau = Math.max(stau, 0.3 * glatt(1, 5, H[i]) * (1 - glatt(0.5, 5, (i - i0) * G / H[i])) * (1 - glatt(0.7, 1.4, hag / H[i])));      // vor der Reihe staut es sich 2–5 Höhen weit
    for (let i = 0; i < n; i++) { const d = H[i + 1] - H[i]; if (d) { const s = i * G + G / 2 - WEIT; w += d * y / (s * s + y * y); } }
    w *= U / Math.PI * (1 - glatt(70, 160, hag));
    // Nachlauf: wo die Bäume niedriger sind als die Kante, von der die Strömung kommt. Gemessener Restwind hinter Nadelbäumen bei 5/10/15/20/30 Höhen:
    // 30/50/60/75/95 % (Univ. Nebraska, „How windbreaks work“), hier 35/44/59/75/99 %. Die Wirbel beruhigen sich schneller als der Wind sich erholt
    const lee = klemme((gross - da) / Math.max(2, gross), 0, 1) * glatt(1, 5, gross) * rest(), hoch = Math.max(3, gross), im = 1 - glatt(0.7, 1.7, hag / hoch);
    if (hag < spitze) w *= 1 - lee * (1 - hag / spitze);        // unter der abgelösten Strömung steht die Luft fast, statt abzusinken
    // Wirbel sitzen in der Scherschicht um die Höhe der Kronen, sie wird nach hinten breiter
    const dick = 0.4 * hoch + 0.06 * seit, rand = Math.exp(-(((hag - 0.8 * hoch) / dick) ** 2));
    // Leerotor: Hinter einem dichten, tiefen Wald weht es am Boden schwach gegen den Wind zurück (wie hinter einer Stufe), hinter einer einzelnen Reihe nur stark gebremst
    // vorwärts, weil sie durchlässig ist. Das Ganze pulsiert (Böen oben) [A]
    const q = seit / hoch, hh = hag / hoch, rotor = lee * glatt(1.5, 6, gross) * (1 - glatt(3.5, 6.5, q)), tief = 1 - glatt(0.35, 0.9, hh), schutz = 0.66 * lee * im + (0.09 + 0.4 * glatt(20, 90, breit)) * rotor * tief * glatt(0.2, 1, q);
    // Lee heißt Sinken: Der Wind nimmt nach hinten wieder zu, die fehlende Luft kommt von oben. Zusammen mit dem Abstieg der Strömung oben
    // (Potentialteil) kommt hinter den Bäumen gerade so viel Luft herunter, wie davor hochgeht: U · H je Meter Breite (geprüft in waldkante.mjs)
    w -= (0.015 + 0.025 * glatt(20, 90, breit)) * U * lee * glatt(1.5, 6, gross) * glatt(0, 1.2, q) * (1 - glatt(4.5, 9, q)) * glatt(0.1, 0.7, hh) * (1 - glatt(1.2, 2.5, hh));
    return { w, schutz: Math.max(schutz, stau), sigma: U * lee * Math.exp(-Math.max(0, q - 5) / 7) * (0.17 * rand + 0.06 * tief * (1 - glatt(4, 9, q))), hoehe: da };
  };
}

/** Lee hinter der Luvkante einer Hochfläche (Toplanden): Über einem scharfen Knick reißt die Strömung ab und legt sich erst nach dem 3- bis 6-Fachen der Kantenhöhe wieder an; über einer
 *  runden Schulter gar nicht (DHV-info 190). Kante ab ≈ 30° Knick, voll ab 42° auf 45 m gemessen, Höhe höchstens 100 m gezählt; die Blase ist ein Drittel so hoch wie die Kante [A] */
export function baueKanten(hoehen) {
  const D = 15, n = 40, h = new Float32Array(n + 1);
  return function kante(x, z, hag, ux, uz) {
    const U = Math.hypot(ux, uz); if (U < 1.5 || hag > 60) return LEER; const ex = ux / U, ez = uz / U;
    for (let i = 0; i <= n; i++) h[i] = hoehen.hoehe(x - ex * i * D, z - ez * i * D); if (!(h[n] > -400)) return LEER;
    let schutz = 0, sigma = 0; const L1 = 3 + 3 * glatt(4.2, 8.3, U);
    for (let i = 1; i <= n - 10; i++) {
      const vor = (h[i] - h[i + 3]) / (3 * D), v = Math.min(3, i), nach = Math.max(-0.3, (h[i - v] - h[i]) / (v * D)); if (vor < 0.4 || h[0] < h[i] - 0.15 * i * D) continue;
      const k = glatt(28, 42, (Math.atan(vor) - Math.atan(nach)) * 57.3); if (k <= 0) continue; const H = Math.min(100, h[i] - h[i + 10]), q = i * D / (H * L1), hh = hag / (0.33 * H); if (q > 1.4) continue;
      const nah = glatt(10, 40, i * D); schutz = Math.max(schutz, 0.7 * k * nah * (1 - glatt(0.6, 1, q)) * (1 - glatt(0.7, 1.5, hh))); sigma = Math.max(sigma, 0.17 * U * k * nah * (1 - glatt(0.8, 1.4, q)) * Math.exp(-(((hh - 0.9) / 0.8) ** 2)));
    }
    return schutz || sigma ? { w: 0, schutz, sigma, hoehe: 0 } : LEER;
  };
}
