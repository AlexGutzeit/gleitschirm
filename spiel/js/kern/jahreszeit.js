// jahreszeit.js – Schneegrenze und Grün nach Monat, gemeinsam für den Gelände-Shader (welt/gelaende.js, gleiche Formel in
// GLSL, dort zusätzlich fleckig) und die Thermik (kern/atmosphaere.js: über Schnee kaum fühlbare Wärme). Ohne three.js.
//
// Physik: Die Luftbilder sind Sommeraufnahmen. Im Frühjahr liegt oberhalb der Schneegrenze noch geschlossener Schnee; auf
// Nordhängen (wenig Einstrahlung) reicht er tiefer als auf Südhängen. Steiler Fels (über ≈ 50°) hält keinen Schnee. Schnee wirft
// 60–90 % der Sonnenstrahlung zurück und schmilzt mit dem Rest, statt die Luft zu heizen → dort lösen keine Thermiken aus.
//
// Mitte des Monats am Nordalpenrand (Kössen, Tannheimer Tal), je Gebiet verschoben um gebiet.schneegrenzePlus (inneralpin trockener und sonniger → höher).
// März–Mai, Oktober und November nach Messwerten: Höhe, in der an 32 Stationen der österreichischen Nordalpen 2006–2026 an jedem zweiten Tag Schnee lag
// (GeoSphere Austria, Tagesklima: 900 / 1360 / 1820 / 2120 / 1540 m), davon rund ein Drittel des Wegs zum früheren Schätzwert zurück, weil Flugtage milder sind
// als der Durchschnitt [A]. Juni–September geschätzt [A], dort gibt es kaum Stationen. Ein einzelnes Jahr kann um mehrere hundert Meter abweichen.
import { glatt } from "./mathe.js";

const GRENZE = {           // monat (0 = Januar, wie im Menü) → [Nordhang, Südhang] in m
  0: [ 500,  850],         // Januar (Messung wie unten: jeder zweite Tag Schnee ab 500 m; Dezember 580 m, Februar 500 m)
  1: [ 500,  900],         // Februar: Südhänge apern an sonnigen Tagen schon aus [A]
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
  const g = GRENZE[monat];
  return g ? { nord: g[0] + plus, sued: g[1] + plus } : KEIN_SCHNEE;
}

// Grün der Wiesen und Laubwälder: Mitte des Monats steht das Frühjahrsgrün bis zu dieser Höhe (Wiese, Laub), im Herbst ist es darüber schon
// vergilbt. ANNAHME nach Phänologie der Nordalpen (Wiesen grünen Mitte April bis ≈ 900 m, Buchenaustrieb etwa zwei Wochen nach dem Gras,
// Laubfärbung Mitte Oktober ab ≈ 700 m; gemähte Talwiesen bleiben bis zum Schnee grün, Almgras wird strohig). Der Alpensüdrand ist im Tal früher dran, das ist nicht nachgebildet.
const GRUEN = { 2: [350, 50, 0], 3: [900, 600, 0], 4: [1550, 1300, 0], 5: [2200, 2000, 0], 8: [2250, 1500, 1], 9: [1700, 750, 1], 10: [1150, 150, 1] };
export function vegetation(monat) { const g = GRUEN[monat]; return g ? { wiese: g[0], laub: g[1], herbst: g[2] } : { wiese: 9000, laub: 9000, herbst: 0 }; }

/** Schneebedeckung 0…1 am Ort: h Meereshöhe, n Flächennormale (Weltachsen, z = Süd), sg aus schneeGrenze(). Ohne Flecken. */
export function schneeAnteil(h, n, sg = KEIN_SCHNEE) {
  if (h < sg.nord - 200) return 0;
  const hor = Math.hypot(n.x, n.z), sued = hor > 1e-3 ? n.z / hor * glatt(0.02, 0.15, hor) : 0;   // +1 = Südhang
  const hs = sg.nord + (sg.sued - sg.nord) * (0.5 + 0.5 * sued);
  return glatt(hs - 150, hs + 150, h) * glatt(0.5, 0.77, n.y);      // n.y 0,5 = 60°, 0,77 = 40° Neigung
}
