// jahreszeit.js – Schneegrenze nach Monat und Hangrichtung, gemeinsam für den Gelände-Shader (welt/gelaende.js, gleiche Formel in
// GLSL, dort zusätzlich fleckig) und die Thermik (kern/atmosphaere.js: über Schnee kaum fühlbare Wärme). Ohne three.js.
//
// Physik: Die Luftbilder sind Sommeraufnahmen. Im Frühjahr liegt oberhalb der Schneegrenze noch geschlossener Schnee; auf
// Nordhängen (wenig Einstrahlung) reicht er tiefer als auf Südhängen. Steiler Fels (über ≈ 50°) hält keinen Schnee. Schnee wirft
// 60–90 % der Sonnenstrahlung zurück und schmilzt mit dem Rest, statt die Luft zu heizen → dort lösen keine Thermiken aus.
//
// ANNAHME (Erfahrungswerte, keine Messreihe): mittlere Lage Mitte des Monats am Nordalpenrand (Kössen, Tannheimer Tal), je Gebiet
// verschoben um gebiet.schneegrenzePlus (inneralpin trockener und sonniger → höher). Ein Jahr kann um mehrere hundert Meter abweichen;
// der Oktober setzt einen frühen Wintereinbruch voraus, der auf Nordhängen liegen blieb.
const GRENZE = {           // monat (0 = Januar, wie im Menü) → [Nordhang, Südhang] in m
  3: [1350, 1750],         // April
  4: [1800, 2150],         // Mai
  5: [2300, 2650],         // Juni: Schneefelder in Karen und Rinnen
  6: [2750, 3050],         // Juli: Reste in Nordkaren
  7: [3000, 3300],         // August: nur Gletscher (im Luftbild ohnehin weiß)
  8: [3000, 3300],         // September
  9: [2200, 2700],         // Oktober: erster Schnee auf Nordhängen
};
export const KEIN_SCHNEE = { nord: 9000, sued: 9000 };

export function schneeGrenze(monat, plus = 0) {
  const g = GRENZE[monat];
  return g ? { nord: g[0] + plus, sued: g[1] + plus } : KEIN_SCHNEE;
}

function glatt(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

/** Schneebedeckung 0…1 am Ort: h Meereshöhe, n Flächennormale (Weltachsen, z = Süd), sg aus schneeGrenze(). Ohne Flecken. */
export function schneeAnteil(h, n, sg = KEIN_SCHNEE) {
  if (h < sg.nord - 200) return 0;
  const hor = Math.hypot(n.x, n.z), sued = hor > 1e-3 ? n.z / hor * glatt(0.02, 0.15, hor) : 0;   // +1 = Südhang
  const hs = sg.nord + (sg.sued - sg.nord) * (0.5 + 0.5 * sued);
  return glatt(hs - 150, hs + 150, h) * glatt(0.5, 0.77, n.y);      // n.y 0,5 = 60°, 0,77 = 40° Neigung
}
