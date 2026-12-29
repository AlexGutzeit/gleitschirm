# Physik

Was gerechnet wird, woran es geeicht ist und wo geschätzt wurde. Im Code ist jede Annahme mit `[A]` oder `ANNAHME` markiert,
Hilfsterme ohne eigene Herleitung mit `ERSATZTERM`.

## Schirm

Dateien: `spiel/js/kern/flugmodell.js`, `schirm-daten.js`, `schirm-eichung.js`, `mathe.js`. 150 Rechenschritte je Sekunde.

### Modell

- **Kappe:** ein Bogen aus 24 Stücken. Jedes sieht seine eigene Luft (Fahrt, Drehung, Wind an seiner Stelle) und hat eigenen
  Anstellwinkel, eigene Bremse und eigene Füllung. Kurven, Pendeln, Trudeln, Strömungsabriss und Klapper folgen daraus; es gibt keine
  Regel „wenn Bremse über x, dann Stall“.
- **Induzierte Strömung:** Traglinie auf dem Bogen. An jeder Stücksgrenze geht ein Wirbel ab, dessen Stärke der Sprung der
  Zirkulation ist, verzögert um den Aufbau des Nachlaufs.
- **Mitbewegte Luft:** die eingeschlossene Luft (träge, aber ohne Gewicht) und die Scheinmasse stecken in der Massenmatrix.
- **Strömungsabriss mit Verzug:** Die Strömung löst sich nicht im selben Augenblick ab, in dem der Anstellwinkel zu groß wird, und
  legt sich verzögert wieder an.
- **Klapper:** Fällt der Anstellwinkel eines Stücks zu tief, klappt es ein und reißt Nachbarn mit. Geöffnet wird von innen nach außen
  wie ein Reißverschluss: Ein Stück füllt sich, wenn das nächste schon steht.
- **Pilot:** hängt beweglich an den Karabinern. Er pendelt nach und kann sich gegen die Kappe verdrehen. Dreht sie nach einem Klapper
  schnell weg, bleibt er zurück und twistet ein; dann klemmen die Bremsleinen.
- **Verhänger (Krawatte):** Nach einem großen Klapper kann das Ohr zwischen die Leinen schlagen, je sportlicher der Schirm, desto eher [A]. Das Tuch bremst
  außen. Schmal hält man es mit Gewicht, ab etwa einem Viertel der Halbspannweite dreht der Schirm ohne Eingreifen in die Spirale (der Kurvenradius
  fällt unter V²/g), bei der Hälfte trudelt er mit 10 bis 12 m/s. Lösen: Drehung stoppen, Stabiloleine ziehen, pumpen, notfalls Fullstall.
- **Rettungsschirm (`rettung.js`):** hängt als eigener Massenpunkt am 7-m-Seil, füllt sich über drei Durchmesser Weg und sinkt mit gut 5 m/s. Danach holt
  der Pilot den Gleitschirm ein. Aus dem Trimmflug kostet das Öffnen rund 6 m, aus der Spirale gut 20 m; dazu kommen zwei bis drei Sekunden.
- **Zusammenstöße (`zusammenstoss.js`):** Kappen, Leinen und Piloten berühren sich wirklich. Ein Streifschuss an den Flügelenden geht meist gut, wer in die
  Leinen des anderen fliegt, hängt fest. Dann bleibt nur die Rettung.

### Schirmklassen

Zur Wahl stehen 21 Schirme von EN A bis CCC. Fläche, Streckung, Zellen, Gewicht und Gewichtsbereich stammen von den Herstellern
(Quellen in [QUELLEN.md](QUELLEN.md)). Trimm, Vollgas, Gleitzahl und Sinken sind Zielwerte, teils aus Angaben, teils nach Klasse
geschätzt. `test/klassen.mjs` stellt für jeden Schirm Einstellwinkel, Leinenwiderstand und Beschleunigerweg so ein, dass das Modell
diese Werte fliegt, und misst danach das Verhalten. Es sind Nachbildungen; kein Hersteller hat sie geprüft.

Was dabei herauskommt (110 kg Startgewicht, Pilot greift nicht ein; Drehung bis zum Abfangen, Vorschießen der Kappe):

| Klasse | Klapper 50 % | Klapper 75 % |
|---|---|---|
| A | 39–40° | 62–70° weg, 27° vor |
| B niedrig | 42–47° | 77–83° weg, 26–34° vor |
| B hoch | 46–61° | 96–106° weg, 33–43° vor |
| C | 64–86° | 71–114° weg, 43–53° vor |
| D | 109–122° | 176–189° weg, 47–52° vor |
| CCC | 106–132° | 189–200° weg, 40–46° vor, öffnet nicht von allein |

Zum Vergleich die veröffentlichten Prüfberichte beim 75-%-Klapper: A dreht weniger als 90° weg und nickt 15–45° vor, B und C liegen meist
bei 90–180° und 15–45°, einzelne C-Zweileiner bei 45–60°.

Vorschießen beim Ausleiten aus dem Fullstall, einmal wie im Zulassungstest (Bremsen zügig frei, kein Abfangen), einmal vorgefüllt und abgefangen:

| Klasse | wie im Test | abgefangen |
|---|---|---|
| A | 30–32° | 27° |
| B | 34–42° | 27–30° |
| C | 43–45° | 28–29° |
| D | 49–51° | 27–28° |
| CCC | 54–56°, dabei große Frontklapper | 27–30° |

Die Unterschiede zwischen den Klassen kommen hier zum Teil aus einem Ersatzterm: Solange die Kappe nach dem Abriss noch leer ist, dämpft ein
Beiwert je Klasse das Vornicken. Er ist an den Prüfberichten ausgerichtet, nicht gerechnet.

### Bekannte Schwächen

- Leinen sind immer gespannt. Die Kappe verformt sich nur durch Bremse, Klapper, Verhänger und Abriss.
- Nick-, Roll- und Gierdämpfung und die Wirkung der Gewichtsverlagerung enthalten Ersatzterme.

### Quellen

- Sheldahl & Klimas 1981, Sandia SAND80-2114: Profilbeiwerte über 0–180° (Tangentialkraft im Abriss → Nasensog)
- Leishman & Beddoes 1989: dynamischer Strömungsabriss
- Slegers & Costello 2005, J. Guidance 28(4), Tab. 2: Cn_r = −0,085, Cl_p = −0,052 (Gleitfallschirm, Flugdaten)
- Zhao, Tao, Sun, Sun 2023, Automatika 64(2), 291–303, Tab. 1: Cn_r = −0,012, Cl_p = −0,08
- Belloc 2015, J. Aircraft 52(2), Windkanal eines steifen Gleitschirm-Referenzflügels; ausgewertet in Heatwole, „glidersim“, Kap. 9
- Lissaman & Brown 1993: Scheinmasse von Gleitfallschirmen

## Luft

Dateien: `spiel/js/kern/atmosphaere.js` und `spiel/js/kern/luft/`. Die Luft wird nicht aus fertigen „Bärten“ zusammengesetzt, sondern
aus Sonne, Boden, Gelände und Schichtung gerechnet. Alle zwei Minuten entsteht im Hintergrund ein neues Windfeld von 12 × 12 km um den
Piloten; dazwischen wird übergeblendet.

### Tagesgang (`schichtung.js`)

- Morgens liegt ein Kaltluftsee im Tal. Die Sonne füllt die Luft von unten mit Wärme, die durchmischte Schicht wächst, bis die Energie
  aufgebraucht ist. Weil im engen Tal weniger Luft zu heizen ist als über der Ebene, geht es dort schneller.
- Aus Temperatur und Feuchte am Boden folgt die Basis der Quellwolken.
- Der Höhenwind ist in der durchmischten Schicht fast gleich stark und springt an ihrer Obergrenze. Dort ist es ruppig.

### Boden und Hang (`feld.js`)

- Einstrahlung je Hang mit Bergschatten, Wärme je nach Bodenart (Fels, Wiese, Wald, Wasser) und Schnee. Wald und Fels geben Wärme
  verzögert ab, darum trägt es über ihnen abends länger.
- Hangwind: Die warme Luft gleitet hinauf und sammelt unterwegs Wärme. Im Schatten kehrt er um.
- Thermik entsteht, wo diese Luft den Hang verlässt: an Kanten, Graten, Gipfeln und vor kalten Flächen. Benachbarte Ablösungen laufen
  zu einem Schlauch zusammen.

### Talwind (`werkzeug/talwind.mjs`)

Aus einem Höhenmodell des Alpenraums werden Talachsen und Einzugsgebiete bestimmt: Was über den Hängen aufsteigt, muss durch den
Talquerschnitt nachströmen. Je größer das Einzugsgebiet und je enger das Tal, desto kräftiger weht es, höchstens 8 m/s. Der Talwind
folgt der Sonne mit rund drei Stunden Verzug und kehrt nachts schwächer um.

### Massenerhalt

Höhenwind, Talwind, Lee und Hangwind ergeben zusammen noch kein mögliches Windfeld. Eine Potentialgleichung ändert sie so wenig wie nötig,
bis überall gleich viel Luft hinein- wie herausströmt. **Hangwind und Bärte saugen darin Luft an**: Was aufsteigt, fehlt anderswo. So
entstehen Hangaufwind, Düsen, Zustrom zum Bart und das Absinken über der Talmitte. Stabile Luft weicht eher seitlich aus, als über den
Berg zu gehen. Der verbleibende Fehler liegt in der Prüfung bei höchstens 0,003 % je Sekunde.

### Thermikschlauch (`bart.js`, `atmosphaere.js`)

- Jeder Schlauch ist eine Auftriebsfahne: Er saugt auf ganzer Höhe Luft an, wird breiter und verliert Auftrieb, sobald die Luft um ihn
  stabil wird. Daraus folgen Steigen, Durchmesser und Obergrenze.
- Die warme Luft löst sich in Schüben. Unter dem Ende eines Schubs ist der Bart aus, weiter oben zieht er noch.
- Er neigt sich mit dem Wind. Starker Wind reißt am Rand Luft ab; der Bart wird schwächer, nicht breiter.
- Läuft an einem großen Hang sehr viel Wärme zusammen, wird der Bart vor allem breiter statt immer schneller: Ab etwa 2½ · w* (an einem guten
  Julitag rund 6 m/s im Kern) zählt zusätzliches Steigen nur noch zu 30 %, der Volumenstrom bleibt gleich (Annahme).
- Aufwind, Zustrom und Abwindring stammen aus einer Stromfunktion und passen deshalb zusammen.
- Unter mächtigen Wolken zieht es auf den letzten 400 m kräftiger. Wolken werfen Schatten auf ihren eigenen Auslöser.
- Abends fließt Kaltluft von den Hängen und hebt die warme Talluft: großflächige, ruhige Umkehrthermik.

### Lee und Turbulenz (`turbulenz.js`)

- Hinter steilen Graten löst sich die Strömung ab. In der Ablösezone weht es schwach zurück, am schlimmsten ist die Scherschicht am Rand.
- In der Scherschicht und am Rand starker Bärte sitzen dazu scharfe Wirbel von 2 bis 70 m Größe. Geeicht an der Erfahrung [A]: Bei 20 km/h Wind ist das Lee
  unangenehm, bei 28 km/h klappt binnen 45 s etwa jeder fünfte Schirm, bei 35 km/h jeder zweite.
- Jeder Schirm zieht eine Wirbelschleppe hinter sich her (`wirbel.js`): gut 0,6 m/s abwärts in der Mitte, nach 20 s fast weg.
- Turbulenz kommt aus vorgerechneten Wirbeln aller Größen (Energie nach Kolmogorow, ohne Quellen und Senken). Die Stärke folgt
  Bodenreibung, Thermik, Lee und Windsprung. Die Wirbel ziehen mit der Luft und altern, beim nächsten Kreis trifft man also nicht wieder
  dieselben.

### Schauer und Böenfront (`schauer.js`)

Nur wenn im Menü Schauer zugelassen sind. Ob und wann über einem Berg eine Zelle entsteht, folgt aus einer Rate je Stunde: Labilität und Jahreszeit,
mal Tageszustand der Luft (kommt die Thermik über das Kondensationsniveau, wie kräftig ist sie?), mal Heizung am Berg (Sonne auf den Hängen, Schnee, Höhe).
Bei Blauthermik wächst nichts. Der Zufall steht für das, was man vorher nicht weiß: Feuchte in der Höhe und eingemischte trockene Luft. Erst Wolken ab etwa
3 km Mächtigkeit regnen; kleinere Türme fallen nach gut einer halben Stunde trocken zusammen und schicken keine Kaltluft los.

- **Aufbau (≈ 20 min):** Der Turm wächst auf 6 bis 10 km, unter der Basis saugt es großflächig.
- **Reife (≈ 25 min):** Regen fällt neben dem Aufwind aus und kühlt die Luft. Sie stürzt mit herab und läuft am Boden als Dichtestrom auseinander: rund 12 m/s, am Kopf mit
  Böen. Täler leiten sie, Berge halten sie auf.
- **Vor der Front** wird die warme Luft gehoben: kräftiges, großflächiges Steigen, stärkere Bärte, neue Wolken, manchmal die nächste Zelle. **Dahinter** ist die Thermik aus.
- **Zerfall (≈ 25 min):** Die Kaltluft schneidet den Nachschub ab, der Turm löst sich von unten auf, der Amboss bleibt.
- Aufwind, Regenschacht und Ausfluss stammen wie die Bärte aus Stromfunktionen; es strömt überall so viel hinein wie heraus.
- Regen macht das Obersegel rau, die Strömung reißt früher ab [A].

### Andere Piloten (`mitflieger.js`, `autopilot.js`)

- Jeder Mitflieger rechnet dasselbe Flugmodell in derselben Luft, nur gröber: 10 statt 24 Flügelstücke, 50 statt 150 Schritte je Sekunde.
  In ruhiger Luft weicht die Fahrt höchstens 0,1 km/h ab, das Sinken höchstens 0,03 m/s.
- Am Steuer sitzen Regeln. Die Hände merken nur, was ein Pilot merkt: Vario, Kurs, Lage, Hangabstand. Der Kopf wählt das nächste Ziel und
  kennt dafür die Bärte; das steht für das Lesen von Wolken und Auslösern [A].
- Wer dazukommt, kreist in der Richtung dessen, der schon drin ist. Droht eine Annäherung unter 28 m, wird ausgewichen, bei
  Gegenverkehr nach rechts. Geht nichts mehr, suchen sie den Landeplatz und landen gegen den Wind.
- Klappt es, reagieren sie wie im Sicherheitstraining (`stoerung.js`): Kurs halten, pumpen, Hände hoch beim Abriss. Bleibt der Schirm außer Kontrolle
  oder ist der Boden nah, ziehen sie den Rettungsschirm.
- Ferne Schirme sind bis 2,2-fach vergrößert gezeichnet, weil ein Bildschirm gröber auflöst als das Auge [A].

### Annahmen und Grenzen

- Monatswerte für Temperatur und Feuchte gelten für fliegbare Schönwettertage der Ostalpen. Wetterfronten und Föhn gibt es nicht; Schauer haben keine Windscherung, keinen Hagel.
- Das Gitter hat 125 m Maschenweite. Kleinere Kanten kennt die Thermik nicht; eine ortsfeste Streuung steht dafür.
- Wie viel Wärme im geordneten Kern eines Barts aufsteigt, ist geschätzt und an üblichen Steigwerten der Ostalpen geeicht.
- Rotoren sind scharfe Wirbel und Gegenströmung, keine einzelne stehende Walze. Wolkenstraßen fehlen.

### Quellen

- Mahrt 1982; Zardi & Whiteman 2013: Hangwinde und Talwinde, Messwerte
- Vergeiner & Dreiseitl 1987; Steinacker 1984: Volumeneffekt und Talwind
- Morton, Taylor & Turner 1956; Siebesma u. a. 2007: Auftriebsfahnen und Einmischung
- Sasaki-Verfahren wie in WindNinja, Hangwindansatz wie in CALMET, Nachlaufzonen nach Röckle
- Byers & Braham 1949 (Thunderstorm Project): Lebenslauf einer Gewitterzelle · Benjamin 1968, Simpson 1997: Dichteströme und Böenfronten
- Deardorff: Konvektionsgeschwindigkeit · Stull 1988: Grenzschicht · Kolmogorow: Energieverteilung · Tennekes 1975: große Wirbel tragen kleine
