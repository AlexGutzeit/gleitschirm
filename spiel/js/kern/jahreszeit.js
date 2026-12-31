// jahreszeit.js – Schneegrenze und Grün nach Monat, gemeinsam für den Gelände-Shader (welt/gelaende.js, gleiche Formel in
// GLSL, dort zusätzlich fleckig) und die Thermik (kern/atmosphaere.js: über Schnee kaum fühlbare Wärme). Ohne three.js.
//
// Physik: Die Luftbilder sind Sommeraufnahmen. Im Frühjahr liegt oberhalb der Schneegrenze noch geschlossener Schnee; auf
// Nordhängen (wenig Einstrahlung) reicht er tiefer als auf Südhängen. Steiler Fels (über ≈ 50°) hält keinen Schnee. Schnee wirft
// 60–90 % der Sonnenstrahlung zurück und schmilzt mit dem Rest, statt die Luft zu heizen → dort lösen keine Thermiken aus.
//
// Mitte des Monats am Nordalpenrand (Kössen, Tannheimer Tal), nach Süden verschoben um schneeVersatz() (siehe unten).
// März–Mai, Oktober und November nach Messwerten: Höhe, in der an 32 Stationen der österreichischen Nordalpen 2006–2026 an jedem zweiten Tag Schnee lag
// (GeoSphere Austria, Tagesklima: 900 / 1360 / 1820 / 2120 / 1540 m), davon rund ein Drittel des Wegs zum früheren Schätzwert zurück, weil Flugtage milder sind
// als der Durchschnitt [A]. Juni–September geschätzt [A], dort gibt es kaum Stationen. Ein einzelnes Jahr kann um mehrere hundert Meter abweichen.
import { glatt } from "./mathe.js";

const GRENZE = {           // monat (0 = Januar, wie im Menü) → [Nordhang, Südhang] in m
  0: [ 500,  850],         // Januar (gemessen an 132 Stationen von Vorarlberg bis Oberösterreich und der Nordostschweiz: jeder zweite Tag Schnee ab 525 m; Dezember 775 m, Februar 650 m)
  1: [ 550,  950],         // Februar: Südhänge apern an sonnigen Tagen schon aus [A]
  11: [ 600, 1000],        // Dezember
  2: [ 850, 1250],         // März
  3: [1250, 1650],         // April
  4: [1700, 2050],         // Mai
  5: [2300, 2650],         // Juni: Schneefelder in Karen und Rinnen
  6: [2750, 3050],         // Juli: Reste in Nordkaren
  7: [3000, 3300],         // August: nur Gletscher (im Luftbild ohnehin weiß)
  8: [3000, 3300],         // September
  9: [2000, 2500],         // Oktober: erster Schnee auf Nordhängen
  10: [1500, 2000],        // November
};
export const KEIN_SCHNEE = { nord: 9000, sued: 9000 };

export function schneeGrenze(monat, plus = 0) {
  const g = GRENZE[monat], k = Math.min(1, 2 * baumSchnee(monat));      // halt: n.y, ab dem Schnee liegen bleibt bzw. geschlossen liegt; kalter Schnee hält auch noch auf 50° [A]
  return g ? { nord: g[0] + plus, sued: g[1] + plus, halt: [0.5 - 0.08 * k, 0.77 - 0.11 * k] } : KEIN_SCHNEE;
}

// Wie viel höher (m) die Schneegrenze weiter im Süden liegt als am Nordalpenrand, nach Monat: inneralpin (Engadin, Inntal, Pustertal) und am Südrand (Tessin bis Karnische Alpen).
// Gemessen: Höhe, in der an jedem zweiten Tag Schnee liegt, 2006–2026, Monatswerte von 332 Stationen (MeteoSchweiz, GeoSphere Austria), davon 98 inneralpin, 13 am Südrand, 52 in Osttirol und Kärnten.
// Im Hochwinter liegt der Schnee inneralpin so tief wie im Norden, erst im Frühjahr apert es dort viel höher hinauf aus; am Südrand bleiben die Täler auch im Januar meist grün.
// Südrand April bis November und alles von Juni bis September: ergänzt [A]
const INNEN = [-25, -50, 150, 250, 200, 200, 200, 200, 200, 250, 100, -25], SUED = [400, 250, 275, 200, 100, 100, 100, 100, 100, 150, 200, 300];
const linie = (L, x) => { let i = 0; while (i < L.length - 2 && x > L[i + 1][0]) i++; const [a, b] = [L[i], L[i + 1]], t = Math.min(1, Math.max(0, (x - a[0]) / (b[0] - a[0]))); return a[1] + (b[1] - a[1]) * t; };
// geographische Breite von Nordrand, Hauptkamm und Südrand entlang der Alpen (Länge, Breite) [A]
const NORDRAND = [[8.4, 47.05], [9.5, 47.25], [10.5, 47.45], [12, 47.6], [14.5, 47.6]], KAMM = [[8.4, 46.6], [9.5, 46.65], [10.5, 46.75], [12, 46.85], [14.5, 46.8]], SUEDRAND = [[8.4, 46.15], [9.5, 46.1], [10.5, 46], [12, 46.05], [13, 46.3], [14.5, 46.45]];
/** Verschiebung der Schneegrenze am Ort gegenüber dem Nordalpenrand (m); ändert sich über den Alpenbogen stetig, der Osten des Südrands ist nasser und schneereicher [A] */
export function schneeVersatz(lat, lon, monat) {
  const n = linie(NORDRAND, lon), k = linie(KAMM, lon), s = linie(SUEDRAND, lon), innen = glatt(0, 1, (n - lat) / (n - k)), sued = glatt(0, 1, (k - lat) / (k - s)), i = INNEN[monat] ?? 0, u = (SUED[monat] ?? 0) * (1 - 0.4 * glatt(12.3, 13.3, lon));
  return innen * (i + (u - i) * sued);
}

// Grün der Wiesen und Laubwälder: Mitte des Monats steht das Frühjahrsgrün bis zu dieser Höhe (Wiese, Laub), im Herbst ist es darüber schon
// vergilbt. ANNAHME nach Phänologie der Nordalpen (Wiesen grünen Mitte April bis ≈ 900 m, Buchenaustrieb etwa zwei Wochen nach dem Gras,
// Laubfärbung Mitte Oktober ab ≈ 700 m; gemähte Talwiesen bleiben bis zum Schnee grün, Almgras wird strohig). Der Alpensüdrand ist im Tal früher dran, das ist nicht nachgebildet.
// Winter: Laubwald überall kahl, das Gras strohig und stumpf; im Dezember ist es ganz unten noch grün [A].
const GRUEN = { 0: [250, -900, 0], 1: [250, -900, 0], 11: [200, -600, 0], 2: [350, 50, 0], 3: [900, 600, 0], 4: [1550, 1300, 0], 5: [2200, 2000, 0], 8: [2250, 1500, 1], 9: [1700, 750, 1], 10: [1150, 150, 1] };
// Schnee auf den Bäumen (0…1): An sonnigen Flugtagen ist er meist schon halb abgerutscht oder verweht, im Frühjahr fällt er nach Stunden [A]
const BAUMSCHNEE = { 0: 0.55, 1: 0.5, 2: 0.25, 3: 0.08, 10: 0.2, 11: 0.5 };
export const baumSchnee = (monat) => BAUMSCHNEE[monat] || 0;
// Seen, die über dieser Höhe liegen, tragen eine verschneite Eisdecke. Anhalt: Silsersee und St. Moritzersee (1.770–1.800 m) frieren um Weihnachten zu und tauen Mitte Mai auf, der Davosersee (1.560 m)
// trägt von Januar bis April; tiefe Seen unter 1.100 m (Achensee, Walchensee) bleiben meist offen. Tiefe und Größe zählen hier nicht [A]
const EIS = { 0: 1200, 1: 1100, 2: 1400, 3: 1650, 4: 2050, 5: 2450, 10: 2300, 11: 1600 };
export const eisGrenze = (monat) => EIS[monat] ?? 9000;
export function vegetation(monat) { const g = GRUEN[monat]; return g ? { wiese: g[0], laub: g[1], herbst: g[2] } : { wiese: 9000, laub: 9000, herbst: 0 }; }

/** Schneebedeckung 0…1 am Ort: h Meereshöhe, n Flächennormale (Weltachsen, z = Süd), sg aus schneeGrenze(). Ohne Flecken. */
export function schneeAnteil(h, n, sg = KEIN_SCHNEE) {
  if (h < sg.nord - 200) return 0;
  const hor = Math.hypot(n.x, n.z), sued = hor > 1e-3 ? n.z / hor * glatt(0.02, 0.15, hor) : 0;   // +1 = Südhang
  const hs = sg.nord + (sg.sued - sg.nord) * (0.5 + 0.5 * sued);
  return glatt(hs - 150, hs + 150, h) * glatt(sg.halt?.[0] ?? 0.5, sg.halt?.[1] ?? 0.77, n.y);      // n.y 0,5 = 60°, 0,77 = 40° Neigung
}
