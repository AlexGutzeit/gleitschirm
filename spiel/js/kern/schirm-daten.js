// schirm-daten.js – Kennwerte der Schirme.
// Herkunft je Wert: [H] = Herstellerangabe, [I] = aus einem echten IGC-Flug abgeleitet, [A] = Annahme (geschätzt,
// am Flugmodell geeicht). Genaue Polaren und Profildaten veröffentlicht kein Hersteller; alles mit [A] ist Nachbildung.
//
// Profil (je Flügelstück, Winkel in Grad, Beiwerte auf die Stückfläche):
//   a0 Auftriebsanstieg je rad · alpha0 Nullauftriebswinkel · alphaMax Abrisswinkel (ungebremst)
//   bremseAlpha0 / bremseAlphaMax: Verschiebung bei voller Bremse (mehr Wölbung → mehr Auftrieb, früherer Abriss)
//   cd0, k2, clMinD: Profilwiderstand cd = cd0 + k2·(cl − clMinD)² · cdBremse: Zusatzwiderstand bei voller Bremse
//   cm0, cmBremse: Nickmoment um die Viertelsehne (positiv = Nase hoch) · cmAbriss: Druckpunkt wandert abgerissen nach
//   hinten · nasensog: Tangentialkraft zur Vorderkante im Abriss (dicke, runde Nase), siehe PHYSIK.md
// Klapper: alphaKlapp = Anstellwinkel, unter dem die Eintrittskante einfällt · ausbreitung = wie weit ein Klapper zu den
//   Nachbarn durchreißt (0…1) · oeffnen = Wiederöffnen je Sekunde ohne Zutun · pumpen = Zusatz durch Bremsbewegung ·
//   cdTuch = Widerstand des eingefallenen Tuchs · ohrFest = so viel Grad tiefer klappt der Stabilo

export const SCHIRME = {
  codexL: {
    name: "Nova Codex L",
    hinweis: "Nachbildung aus veröffentlichten Kennwerten, geeicht an einem echten Flug – nicht vom Hersteller.",
    klasse: "EN C", leinen: 2, zellen: 65,
    flaecheFlach: 27.15,      // [H] m²
    streckungFlach: 6.1,      // [H]
    streckungProj: 4.72,      // [H]
    gewichtSchirm: 5.0,       // [H] kg
    startgewicht: [100, 130], // [H, Händlerangabe – beim Hersteller für L noch „in Arbeit“] kg
    leinenHoehe: 7.6,         // [A] m Karabiner → Kappenmitte
    bogenExponent: 1.5,       // [A] Form des Bogens (größer = Mitte flacher, Ohren stärker gekrümmt)
    sehnenSpitze: 0.36,       // [A] Flächentiefe an der Spitze relativ zur Mitte
    pfeilung: 0.5,            // [A] 1 = Hinterkante gerade, 0 = Viertelsehne gerade; 0,47 = gerade 60-%-Linie wie Bellocs Referenzflügel
    schraenkung: 5.0,         // [A] Grad × (1 − cos Bogenwinkel): die steilen Ohren etwas stärker angestellt
    einstellwinkel: 1.532,    // geeicht 26.12.2026 (Wirbelmodell) auf Trimm 39 km/h (node test/eichen.mjs sucht ihn neu)
    beschleunigerWinkel: 5.0, // [A] Grad weniger Anstellung bei Vollgas (A gegen B ≈ 9–10 cm auf ≈ 1 m Abstand)
    beschleunigerOhr: 0.6,    // [A] so viel weniger wirkt er an den Ohren (Stabiloleine am B-Gurt)
    bremsTotweg: 0.08,        // [A] erster Teil des Bremswegs fast ohne Wirkung
    bremsBereich: [0.0, 0.5], // [A] Bremswirkung ab diesem Anteil der Halbspannweite voll
    profil: {
      a0: 5.4, alpha0: -3.0, alphaMax: 11.5, bremseAlpha0: -20.0, bremseAlphaMax: -10.5, stallBreite: 3.0,
      cd0: 0.0160, k2: 0.010, clMinD: 0.3, cdBremse: 0.22, cm0: -0.02, cmBremse: -0.03, cmAbriss: 0.25, nasensog: 0.08,
    },
    nickDaempfung: 1600,      // [A] Nm·s je rad bei Trimmfahrt (Ersatz für Pilot/Leinen/Kappenverformung)
    rollDaempfung: 400,       // [A] Nm·s je rad (ebenso; das Wirbelmodell dämpft schon selbst)
    gierDaempfung: -0.045,    // [A] Cn_r; Flugdaten Gleitfallschirme −0,012 … −0,085
    pilotCdA: 0.30,           // [A] m² Pilot + Gurtzeug
    leinenCdA: 0.15,          // [A] m² Leinen (Zweileiner, dünn)
    klapp: { alphaKlapp: -3.5, ausbreitung: 0.55, oeffnen: 1.0, pumpen: 2.5, cdTuch: 0.25, ohrFest: 6 },
    // [A] cdTuch: Widerstand des eingefallenen Tuchs je Fläche (Ohrenanlegen → ≈ 2,2 m/s Sinken); ohrFest: Stabilo klappt erst
    // so viele Grad tiefer (geschlossene Stabilozellen, Stabiloleine) – sonst klappt beim Schieben das Gegenohr
    ziel: { trimm: 39, vollgas: 55, minSinken: 1.05, gleiten: 10.3 }, // [I für Trimm/Vollgas, sonst A] km/h, m/s
  },
};

export const PILOT = {
  startgewicht: 110,   // kg gesamt (Pilot + Ausrüstung + Schirm) – [A], später einstellbar
  gewichtVerlagerung: 0.13, // m seitlicher Ausschlag des Piloten bei vollem Gewicht
};
