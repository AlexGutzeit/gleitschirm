// schirm-daten.js – Kennwerte der Schirme, geordnet nach Leistungsklassen.
// Herkunft: [H] = Herstellerangabe bzw. Prüfbericht (Quellen in QUELLEN.md), [M] = Messung eines Magazins oder Testers, [I] = aus einem
// echten IGC-Flug abgeleitet, [A] = Annahme (geschätzt, am Flugmodell geeicht). Maße, Gewichte und Gewichtsbereiche sind belegt. Polaren
// und Profildaten veröffentlicht kein Hersteller, Gleitzahlen nur wenige: Alles, was das Flugverhalten bestimmt, ist Nachbildung – so
// abgestimmt, dass die Klasse im Muster der EN 926-2 herauskommt (test/klassen.mjs). Keine Aussage über den echten Schirm!
//
// Profil (je Flügelstück, Winkel in Grad, Beiwerte auf die Stückfläche):
//   a0 Auftriebsanstieg je rad · alpha0 Nullauftriebswinkel · alphaMax Abrisswinkel (ungebremst)
//   bremseAlpha0 / bremseAlphaMax: Verschiebung bei voller Bremse (mehr Wölbung → mehr Auftrieb, früherer Abriss)
//   cd0, k2, clMinD: Profilwiderstand cd = cd0 + k2·(cl − clMinD)² · cdBremse: Zusatzwiderstand bei voller Bremse
//   cm0, cmBremse: Nickmoment um die Viertelsehne (positiv = Nase hoch) · cmAbriss: Druckpunkt wandert abgerissen nach
//   hinten · nasensog: Tangentialkraft zur Vorderkante im Abriss (dicke, runde Nase), siehe PHYSIK.md
// Klapper: alphaKlapp = Anstellwinkel, unter dem die Eintrittskante einfällt · ausbreitung = wie weit ein Klapper zu den
//   Nachbarn durchreißt (0…1) · oeffnen = Wiederöffnen je Sekunde ohne Zutun · pumpen = Zusatz durch Bremsbewegung ·
//   cdTuch = Widerstand des eingefallenen Tuchs · tuchInnen = wo er angreift (0 außen … 1 Faltlinie; außen → dreht stärker weg) ·
//   stallDaempfung = wie stark die noch schlaffe Kappe das Vorschießen nach dem Fullstall bremst, Vielfaches von nickGrund (siehe flugmodell.js, geeicht nach dem
//   Muster der EN 926-2: A bis 30°, B und C 30–60°)
//   krawatte = Neigung, dass sich nach einem großen Klapper das Ohr in den Leinen verhängt (je Sekunde; gestreckte Flügel mit langen Enden öfter)
//   ohrFest = so viel Grad tiefer klappt der Stabilo (geschlossene Zellen, Stabiloleine)
import { EICHUNG } from "./schirm-eichung.js";

// Gemeinsames [A]
const GRUND = {
  bogenExponent: 1.5,         // Form des Bogens (größer = Mitte flacher, Ohren stärker gekrümmt)
  sehnenSpitze: 0.05,         // Flächentiefe an der Spitze relativ zur Mitte, sonst elliptisch (Codex: größte Tiefe 2,66 m [H])
  pfeilung: 0.5,              // 1 = Hinterkante gerade, 0 = Viertelsehne gerade; 0,47 = gerade 60-%-Linie wie Bellocs Referenzflügel
  schraenkung: 5.0,           // Grad × (1 − cos Bogenwinkel): die steilen Ohren etwas stärker angestellt
  beschleunigerOhr: 0.5,      // so viel weniger wirkt der Beschleuniger an den Ohren
  bremsBereich: [0.0, 0.5],   // Bremswirkung ab diesem Anteil der Halbspannweite voll
  rollDaempfung: 400,         // Nm·s je rad bei Trimmfahrt (Ersatz für Pilot/Leinen/Kappenverformung)
  pilotCdA: 0.30,             // m² Pilot + Gurtzeug (Liegegurtzeug)
  ohrAnteil: 0.37,            // Ohren: so viel der Halbspannweite klappt weg (≈ 26 % der Fläche)
  cdOhr: 0.28,                // Widerstandsbeiwert des gefalteten, schlagenden Tuchs auf seine Fläche. Mit Gas sinkt der Schirm damit nur ≈ 2,8 m/s (Testberichte 3–4,5);
                              // mehr Fläche oder Widerstand macht ihn aber nur langsamer und bringt ihn an den Sackflug → so gelassen
  bremsWeg: 75,               // cm Handweg bei voller Bremse im Modell (Hände oben → unter das Sitzbrett)
};
const PROFIL = { a0: 5.4, alpha0: -3.0, alphaMax: 11.5, bremseAlpha0: -20.0, bremseAlphaMax: -10, stallBreite: 3.0, cd0: 0.0160, k2: 0.010, clMinD: 0.3,
  cdBremse: 0.22, cm0: -0.02, cmBremse: -0.03, cmAbriss: 0.25, nasensog: 0.08 };

// grund, zug: Anteil des Öffnens von selbst bzw. durch das offene Nachbarstück (Reißverschluss) · tuchKlein: kleine Klapper hängen dichter an der Faltlinie
const KLAPP = { grund: 0.85, zug: 1.6, tuchKlein: 0.6 };

// Klassen [A], geeicht nach EN-Prüfberichten je eines Vertreters und DHV-Loggermessungen (Klapper: Wegdrehen, Vornicken)
const KLASSEN = {
  A: { gruppe: "EN A – Einstieg", klasse: "EN A", leinen: 3, art: "Gutmütig: viel Bremsweg, öffnet Klapper schnell von selbst.",
    gierDaempfung: -0.045, gewichtWirkung: 1.25, stallDaempfung: 2.4, bremsTotweg: 0.12, beschleunigerOhr: 0.3, schraenkung: 4.0,
    profil: { alphaMax: 12.5, bremseAlphaMax: -8.5, cd0: 0.0190, cmAbriss: 0.18 },
    klapp: { alphaKlapp: -3.6, ausbreitung: 0.40, oeffnen: 0.90, pumpen: 2.5, cdTuch: 0.41, tuchInnen: 0.08, ohrFest: 7, krawatte: 0.03 } },
  B1: { gruppe: "EN B – unterer Bereich", klasse: "EN B", leinen: 3, art: "Ruhig und unkompliziert, etwas mehr Leistung.",
    gierDaempfung: -0.041, gewichtWirkung: 1.28, stallDaempfung: 2.0, bremsTotweg: 0.10, beschleunigerOhr: 0.35, schraenkung: 4.3,
    profil: { alphaMax: 12.2, bremseAlphaMax: -8.8, cd0: 0.0180, cmAbriss: 0.20 },
    klapp: { alphaKlapp: -3.6, ausbreitung: 0.45, oeffnen: 0.88, pumpen: 2.5, cdTuch: 0.41, tuchInnen: 0.06, ohrFest: 7, krawatte: 0.05 } },
  B2: { gruppe: "EN B – oberer Bereich", klasse: "EN B", leinen: 3, art: "Streckenschirm mit Reserven: wendig, dreht nach Klappern spürbar weg.",
    gierDaempfung: -0.038, gewichtWirkung: 1.3, stallDaempfung: 1.6, bremsTotweg: 0.09, beschleunigerOhr: 0.45, schraenkung: 4.6,
    profil: { alphaMax: 12.0, bremseAlphaMax: -9.0, cd0: 0.0170, cmAbriss: 0.22 },
    klapp: { alphaKlapp: -3.6, ausbreitung: 0.50, oeffnen: 0.83, pumpen: 2.7, cdTuch: 0.37, tuchInnen: 0.05, ohrFest: 6, krawatte: 0.08 } },
  C3: { gruppe: "EN C – Dreileiner und 2,5-Leiner", klasse: "EN C", leinen: 3, art: "Sportlich und wendig, verlangt aktives Fliegen.",
    gierDaempfung: -0.036, gewichtWirkung: 1.3, stallDaempfung: 1.4, bremsTotweg: 0.08, beschleunigerOhr: 0.5, schraenkung: 4.8,
    profil: { alphaMax: 11.8, bremseAlphaMax: -9.3, cd0: 0.0162, cmAbriss: 0.24 },
    klapp: { alphaKlapp: -3.7, ausbreitung: 0.55, oeffnen: 0.80, pumpen: 3.0, cdTuch: 0.34, tuchInnen: 0.05, ohrFest: 6, krawatte: 0.12 } },
  C2: { gruppe: "EN C – Zweileiner", klasse: "EN C", leinen: 2, art: "Schnell und stabil im Gas: klappt selten, dann aber deutlich.",
    gierDaempfung: -0.035, gewichtWirkung: 1.3, stallDaempfung: 1.35, bremsTotweg: 0.08, beschleunigerOhr: 0.6, schraenkung: 5.0,
    profil: { alphaMax: 11.5, bremseAlphaMax: -9.6, cd0: 0.0155, cmAbriss: 0.25 },
    klapp: { alphaKlapp: -3.8, ausbreitung: 0.60, oeffnen: 0.78, pumpen: 3.0, cdTuch: 0.31, tuchInnen: 0.05, ohrFest: 6, krawatte: 0.16 } },
  D: { gruppe: "EN D – Zweileiner", klasse: "EN D", leinen: 2, art: "Hohe Leistung, kurzer Bremsweg: Klapper und Abriss brauchen sofort den Piloten.",
    gierDaempfung: -0.032, gewichtWirkung: 1.3, stallDaempfung: 1.0, bremsTotweg: 0.06, beschleunigerOhr: 0.7, schraenkung: 5.0,
    profil: { alphaMax: 11.5, bremseAlphaMax: -12.0, cd0: 0.0138, cmAbriss: 0.30 },
    klapp: { alphaKlapp: -4.0, ausbreitung: 0.68, oeffnen: 0.68, pumpen: 3.8, cdTuch: 0.28, tuchInnen: 0.06, ohrFest: 5, krawatte: 0.25 } },
  W: { gruppe: "CCC – Wettbewerb", klasse: "CCC", leinen: 2, art: "Nur für Könner: am schnellsten und am weitesten, Klapper drehen weit und öffnen kaum allein.",
    gierDaempfung: -0.030, gewichtWirkung: 1.3, stallDaempfung: 0.8, bremsTotweg: 0.05, beschleunigerOhr: 0.75, schraenkung: 5.0,
    profil: { alphaMax: 11.5, bremseAlphaMax: -13.0, cd0: 0.0124, cmAbriss: 0.33 },
    klapp: { alphaKlapp: -4.3, ausbreitung: 0.75, oeffnen: 0.58, pumpen: 4.2, cdTuch: 0.28, tuchInnen: 0.04, ohrFest: 4, krawatte: 0.35 } },
};

// Ein Schirm = Maße [H] + Ziel der Eichung (Trimm und Vollgas in km/h auf 1200 m bei 110 kg, Gleitzahl, geringstes Sinken) + Farben (eigene Wahl)
function schirm(id, kl, name, [flaecheFlach, streckungFlach, flaecheProj, zellen, gewichtSchirm, startgewicht], ziel, farben, extra = {}) {
  const k = KLASSEN[kl], spann = Math.sqrt(flaecheFlach * streckungFlach);
  return { name, hinweis: "Nachbildung aus veröffentlichten Maßen, nicht vom Hersteller.", ...GRUND, ...k,
    flaecheFlach, streckungFlach, streckungProj: extra.streckungProj, zellen, gewichtSchirm, startgewicht,
    leinenHoehe: +(5.0 + 0.245 * spann).toFixed(2),      // m Karabiner → Kappenmitte; Verhältnis wie beim Codex (8,19 m [H]) [A]
    // Nicken dämpft mit Fläche × Flächentiefe² (= Fläche² / Streckung): tiefe Einsteigerflügel stärker als schmale Wettkampfflügel; Nm·s je rad.
    // Ersatz für die Dämpfung des gekrümmt angeströmten Profils (allein ≈ 330–650) und für Pilot, Leinen und Tuch. Geeicht an der Kippschwelle der Steilspirale:
    // Mit vollem Gewicht und gut halbem Bremsweg geht der Schirm in zwei, drei Umdrehungen auf die Nase, darunter kreist er (klassen.mjs --eichen=spirale).
    // nickGrund: Bezug für die schlaffe Kappe nach dem Abriss (stallDaempfung) und die Ausleitung des B-Stalls
    nickDaempfung: Math.round(675 + 6 * flaecheFlach ** 2 / streckungFlach), nickGrund: Math.round(900 + 8 * flaecheFlach ** 2 / streckungFlach),
    ziel: { trimm: ziel[0], vollgas: ziel[1], gleiten: ziel[2], minSinken: ziel[3] },
    farben: { a: farben[0], b: farben[1], c: farben[2], muster: farben[3] },
    einstellwinkel: 1.5, leinenCdA: 0.18, beschleunigerWinkel: 5,   // Startwerte, bis geeicht ist
    ...extra, profil: { ...PROFIL, ...k.profil, ...extra.profil }, klapp: { ...KLAPP, ...k.klapp, ...extra.klapp }, ...EICHUNG[id] };
}
const S = {
  // Fläche und Streckung ausgelegt, projizierte Fläche, Zellen, Schirm kg, Startgewicht kg | Trimm, Vollgas, Gleitzahl, Sinken | Farben
  moxie: ["A", "Ozone Moxie L", [28.76, 4.81, 24.3, 38, 5.49, [90, 120]], [37.5, 46.5, 8.5, 1.15], [0xf2efe6, 0x2f8f8a, 0x57b8a6, 0], { streckungProj: 3.37 }],
  magic2: ["A", "BGD Magic 2 L", [29.0, 4.9, 24.7, 38, 5.4, [100, 125]], [37.5, 47.5, 8.8, 1.12], [0xf6d33c, 0x33363c, 0xe07a1f, 3], { streckungProj: 3.5 }],
  koyot6: ["A", "Niviuk Koyot 6 28", [28.0, 4.7, 24.2, 38, 5.42, [95, 119]], [37.5, 46.5, 8.5, 1.16], [0x7ac142, 0x2c4f2f, 0xf1f3ee, 1], { streckungProj: 3.7 }],
  epsilon: ["B1", "Advance Epsilon DLS 28", [27.6, 5.14, 23.3, 47, 4.35, [91, 118]], [38, 50, 9.2, 1.12], [0xf3f1ec, 0xd8482c, 0xf08a2c, 0], { streckungProj: 3.67 }],
  buzz7: ["B1", "Ozone Buzz Z7 L", [29.0, 5.15, 24.4, 48, 5.43, [95, 115]], [38, 49, 9.2, 1.08], [0x3aa0d8, 0x1c3f66, 0xf0f4f7, 1], { streckungProj: 3.62 }],
  evora: ["B1", "Gin Evora L", [29.68, 5.3, 25.53, 51, 5.3, [100, 120]], [38, 49, 9.3, 1.06], [0xf28c28, 0x5b2a1d, 0xf7e6c8, 2], { streckungProj: 3.92 }],
  rush6: ["B2", "Ozone Rush 6 L", [26.7, 5.7, 22.64, 62, 5.39, [95, 115]], [39, 51.5, 9.7, 1.08], [0xe5382e, 0x2b2d33, 0xf4f4f2, 1], { streckungProj: 4.18, leinen: 2.5 }],
  iota: ["B2", "Advance Iota DLS 27", [27.23, 5.6, 23.13, 59, 4.6, [92, 114]], [39, 51.5, 9.7, 1.08], [0xf5f2ea, 0x3b7fc4, 0x234a86, 3], { streckungProj: 4.15 }],
  ikuma3: ["B2", "Niviuk Ikuma 3 28", [27.8, 5.7, 23.69, 62, 5.0, [95, 115]], [39, 52, 9.8, 1.06], [0xa7d129, 0x3c4a1f, 0xeef3e2, 0], { streckungProj: 4.4, leinen: 2.5 }],
  base2: ["B2", "BGD Base 2 L", [29.0, 5.7, 24.6, 57, 5.7, [100, 125]], [38.5, 50.5, 9.8, 1.03], [0xef6b9a, 0x5a2350, 0xf7c948, 1], { streckungProj: 4.4 }],
  sigma: ["C3", "Advance Sigma DLS 26", [25.47, 6.1, 21.7, 65, 4.35, [92, 114]], [39.5, 51.5, 10.0, 1.09], [0xf4f2ee, 0x202226, 0xe8a020, 1], { streckungProj: 4.5 }],
  artik7: ["C3", "Niviuk Artik 7 P 26", [26.0, 6.2, 22.17, 66, 3.75, [95, 115]], [39.5, 53.5, 10.1, 1.07], [0xe8edf0, 0x6fb1c9, 0x255e78, 3], { streckungProj: 4.78, leinen: 2.5 }],
  lynx2: ["C3", "BGD Lynx 2 L", [27.0, 6.2, 22.9, 65, 4.3, [100, 120]], [39, 53.5, 10.1, 1.05], [0x8b3fa8, 0x2f1940, 0xf0e7f5, 2], { streckungProj: 4.6, leinen: 2.5 }],
  codexL: ["C2", "Nova Codex L", [27.15, 6.1, 23.28, 65, 5.0, [100, 130]], [39, 55, 10.3, 1.05], [0xeeeff0, 0x47719e, 0xcc453f, 0], { streckungProj: 4.72, leinenHoehe: 8.19,
    hinweis: "Nachbildung aus veröffentlichten Maßen, Fahrt an einem echten Flug geeicht – nicht vom Hersteller." }],
  photon: ["C2", "Ozone Photon L", [25.5, 6.5, 21.5, 71, 5.27, [100, 115]], [39.5, 57, 10.6, 1.05], [0x2f6fd0, 0x14264a, 0xf2c62e, 3], { streckungProj: 4.7 }],
  artikR2: ["C2", "Niviuk Artik R 2 25", [25.5, 6.5, 21.83, 68, 4.9, [100, 115]], [39.5, 56.5, 10.6, 1.05], [0xf2f4f5, 0xd23b3b, 0x7d1a22, 1], { streckungProj: 5.02 }],
  bonanza3: ["C2", "Gin Bonanza 3 L", [26.9, 6.3, 22.83, 65, 5.55, [105, 125]], [39, 55.5, 10.4, 1.05], [0xffc845, 0xb2401c, 0xf6f0e4, 0], { streckungProj: 4.81 }],
  zeno2: ["D", "Ozone Zeno 2 ML", [24.1, 6.9, 20.3, 78, 5.22, [95, 110]], [40, 61, 11.0, 1.03], [0xf3f4f6, 0x1f2229, 0x2fb7c9, 1], { streckungProj: 5.1 }],
  leopard: ["D", "Gin Leopard M", [24.22, 6.93, 20.8, 86, 5.65, [95, 112]], [40, 60.5, 11.0, 1.03], [0xf0b429, 0x2a2320, 0xd9541e, 3], { streckungProj: 5.51, gewichtWirkung: 1.6 }],
  enzo3: ["W", "Ozone Enzo 3 M", [23.7, 7.55, 20.1, 101, 5.9, [95, 115]], [40.5, 62, 11.6, 0.99], [0xf5f6f7, 0xc62828, 0x23262c, 1], { streckungProj: 5.5 }],
  boomerang12: ["W", "Gin Boomerang 12 ML", [24.3, 7.55, 20.54, 105, 6.1, [105, 117]], [40.5, 62.5, 11.7, 0.98], [0xe9eef2, 0x20417a, 0x4aa3df, 3], { streckungProj: 5.73, gewichtWirkung: 1.6 }],
};
export const SCHIRME = Object.fromEntries(Object.entries(S).map(([id, w]) => [id, schirm(id, ...w)]));
export const STANDARD_SCHIRM = "codexL";

export const PILOT = {
  startgewicht: 110,        // kg gesamt (Pilot + Ausrüstung + Schirm) – [A], im Menü einstellbar
  gewichtVerlagerung: 0.16, // m seitlicher Ausschlag des Piloten bei vollem Gewicht [A] (30.12.2026: 0,13 → 0,16, Wunsch Alex; EN C damit 13° Schräglage und ≈ 51 s je Kreis nur mit Gewicht)
};
// Pilot für einen Schirm: Startgewicht im zugelassenen Bereich halten
export function pilotFuer(d, startgewicht = PILOT.startgewicht) {
  return { ...PILOT, startgewicht: Math.min(d.startgewicht[1], Math.max(d.startgewicht[0], startgewicht)) };
}
