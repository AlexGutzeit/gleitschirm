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
- **Mitbewegte Luft:** die eingeschlossene Luft (träge, aber ohne Gewicht) und die Scheinmasse stecken in der Massenmatrix. Beim Codex L sind das rund 8 kg
  Luft in der Kappe und knapp 40 kg senkrechte Scheinmasse.
- **Strömungsabriss mit Verzug:** Die Strömung löst sich nicht im selben Augenblick ab, in dem der Anstellwinkel zu groß wird, und
  legt sich verzögert wieder an.
- **Bremse und Klapper:** Eine gezogene Bremse wölbt das Profil, der Staupunkt bleibt auch bei kleinerem Anstellwinkel unter der Nase. Die Klappgrenze wandert deshalb um das 0,55-Fache der Verschiebung des
  Nullauftriebs mit (Theorie dünner Profile, Glauert 1927, Klappe über 20 bis 30 % der Tiefe). Wirkung auf eine 40 m lange Abwindböe auf einer Seite (Codex L): Mit Händen oben klappt es ab 8,0 m/s, mit Nachziehen nach
  0,4 s ab 9,0, vorgewarnt nach 0,1 s ab 9,6 m/s, und der Klapper bleibt kleiner. So beschreibt es der DHV (Info 186, Seitenklapper). Ständiges Anbremsen bringt wenig, weil der Anstellwinkel dabei sinkt (`test/boe_bremse.mjs`).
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

Dazu stellt es die Nickdämpfung so ein, dass jeder Schirm bei einem festen Bremsweg in die Steilspirale kippt (siehe unten).

Was dabei herauskommt (110 kg Startgewicht, Pilot greift nicht ein; Drehung bis zum Abfangen, Vorschießen der Kappe, Höhenverlust):

| Klasse | Klapper 50 % | Klapper 75 % |
|---|---|---|
| A | 43–46° weg | 88–104° weg, 31–33° vor, 39–41 m |
| B niedrig | 49–58° weg | 67–126° weg, 31–37° vor, 35–45 m |
| B hoch | 57–74° weg | 79–122° weg, 37–42° vor, 39–44 m |
| C | 69–88° weg | 93–152° weg, 43–47° vor, 45–52 m |
| D | 111–125° weg | 166–211° weg, 44–50° vor, 58–60 m |
| CCC | 137–147° weg | 186–197° weg, 41–48° vor, 57–60 m |

Zum Vergleich: Loggermessungen (DHV-info 174) geben beim 75-%-Klapper über die volle Tiefe für gutmütige A-Schirme 45–55° Vornicken, 90–180° Wegdrehen
und 30–39 m, für einfache B 45–65°, 90–270° und 30–49 m, für sportliche B 55–75°, 90–360° und 40–69 m. Wegdrehen und Höhenverlust treffen das, das
Vornicken der A- und B-Schirme bleibt im Spiel 10–15° darunter. D und CCC klappen oft auf der Gegenseite nach und brauchen dann Hilfe vom Piloten.

Vorschießen beim Ausleiten aus dem Fullstall, einmal wie im Zulassungstest (Bremsen zügig frei, kein Abfangen), einmal vorgefüllt und abgefangen:

| Klasse | wie im Test | abgefangen |
|---|---|---|
| A | 30–31° | 26–27° |
| B | 33–41° | 27–29° |
| C | 42–44° | 27–29° |
| D | 48–51° | 27–28° |
| CCC | 53–55°, dabei große Frontklapper | 26–29° |

Die Unterschiede zwischen den Klassen kommen hier zum Teil aus einem Ersatzterm: Solange die Kappe nach dem Abriss noch leer ist, dämpft ein
Beiwert je Klasse das Vornicken. Er ist an den Prüfberichten ausgerichtet, nicht gerechnet. Nach einem Klapper wirkt er nicht, da bleibt der Rest der
Kappe prall.

**Steilspirale:** Sie hat im Modell eine Kippschwelle. Darunter kreist der Schirm steil, aber gleichmäßig, darüber geht er in zwei, drei Umdrehungen auf
die Nase. Mit vollem Gewicht liegt die Schwelle bei 57 % des Bremswegs (A), 54 % (B), 52 % (C), 48 % (D) und 46 % (CCC). Die Reihenfolge ist belegt,
die Zahlen sind gewählt [A]. Base 2 und Leopard bleiben im Prüfprogramm unter 14 m/s Sinken.

### Abgleich mit der Fachliteratur (31.12.2026)

Alle Beiwerte und Annahmen des Schirms wurden gegen Windkanal, Flugmessungen und Prüfnormen gehalten. Geändert hat sich:

| Was | vorher | jetzt | Grund |
|---|---|---|---|
| eingeschlossene Luft (Codex L) | 6 kg | 8 kg | Volumen eines 18-%-Profils |
| Scheinmasse senkrecht | 0,75 · πρc²/4 | 0,84 | Barrows, Streckung der Kappe |
| Dämpfung nach einem Klapper | wie nach einem Abriss | nur die normale | Loggermessungen: Der Schirm nickt schneller |
| Nickdämpfung | nur nach Fläche und Streckung | je Schirm 71–115 % davon | Kippschwelle der Steilspirale |
| Widerstand des eingefallenen Tuchs | A 0,33 … CCC 0,28 | A 0,41 … CCC 0,28 | Wegdrehen und Höhenverlust |
| Last (g), die das Eintwisten bremst | am Schwerpunkt von Schirm und Pilot | am Piloten | dort hängt er; in der Spirale 0,3–0,5 g mehr |

Bestätigt haben sich unter anderem Auftriebsanstieg, größter Auftrieb, Profil- und induzierter Widerstand, das Verhalten beim Schieben (Windkanal von
Belloc), Roll- und Gierdämpfung und die Zeitkonstanten beim Ablösen der Strömung.

### Bekannte Schwächen

- Leinen sind immer gespannt. Die Kappe verformt sich nur durch Bremse, Klapper, Verhänger und Abriss.
- Nick-, Roll- und Gierdämpfung und die Wirkung der Gewichtsverlagerung enthalten Ersatzterme. Die Nickdämpfung ist größer, als die Strömung am Profil allein
  hergibt; der Rest steht für Pilot, Leinen und nachgiebiges Tuch.
- Angelegte Ohren mit Vollgas sinken im Spiel mit 2,7–3,0 m/s, Testberichte nennen 3–4,5 m/s. Mehr Fläche oder Widerstand macht den Schirm im Modell nur
  langsamer und bringt ihn an den Sackflug, deshalb bleibt es so.
- Aus dem B-Stall schießen die A-Schirme 34° vor, Tests zeigen 15–30°.
- Die Last in der Steilspirale ist vermutlich 15–25 % zu klein.

### Quellen

- Sheldahl & Klimas 1981, Sandia SAND80-2114: Profilbeiwerte über 0–180° (Tangentialkraft im Abriss → Nasensog)
- Leishman & Beddoes 1989: dynamischer Strömungsabriss
- Slegers & Costello 2005, J. Guidance 28(4), Tab. 2: Cn_r = −0,085, Cl_p = −0,052 (Gleitfallschirm, Flugdaten)
- Zhao, Tao, Sun, Sun 2023, Automatika 64(2), 291–303, Tab. 1: Cn_r = −0,012, Cl_p = −0,08
- Belloc 2015, J. Aircraft 52(2), Windkanal eines steifen Gleitschirm-Referenzflügels; ausgewertet in Heatwole, „glidersim“, Kap. 9
- Lissaman & Brown 1993: Scheinmasse von Gleitfallschirmen
- [Heatwole: Bauteile eines Gleitschirmmodells](https://pfheatwole.github.io/thesis/paraglider_components.html) (Luft in der Kappe, Scheinmasse nach Barrows, Leinen)
  und [glidersim](https://github.com/pfheatwole/glidersim) (Profilbeiwerte mit Bremse)
- [Belloc u. a. 2016](https://hal.archives-ouvertes.fr/hal-01450388/file/Belloc_16637.pdf): Strömungsrechnung am Gleitschirmprofil
- [Benedetti: Flugmechanik des Gleitschirms](https://repositorio.ufmg.br//bitstreams/41ade2ec-9281-41d7-9a9d-3c7998f8ffb7/download): Perioden und Dämpfung des Nickens
- [Ward 2014](https://www.camm.gatech.edu/images/9/9c/Ward_2014_ParafoilControlUsingPayloadWeightShift.pdf) und
  [Toglia](https://rosa.uniroma1.it/rosa00/dis_technical_reports/article/download/8850/8821): Beiwerte aus Flugversuchen (Rollen, Gieren, Schieben)
- [DHV-info 174](https://www.dhv.de/media/DHVmagazin/Archiv/2012/dhvinfo174.pdf): Loggermessungen zu Klappern, Ohren, B-Stall und Spirale nach Klassen
- [EN 926-2, Entwurf](https://xcmag.com/wp-content/uploads/2012/08/DraftEN926-2.pdf): Prüfflüge und Grenzen der Klassen

## Luft

Dateien: `spiel/js/kern/atmosphaere.js` und `spiel/js/kern/luft/`. Die Luft wird nicht aus fertigen „Bärten“ zusammengesetzt, sondern
aus Sonne, Boden, Gelände und Schichtung gerechnet. Alle zwei Minuten entsteht im Hintergrund ein neues Windfeld von 12 × 12 km um den
Piloten; dazwischen wird übergeblendet.

Am 31.12.2026 wurden alle Formeln und Festwerte mit Fachliteratur und Messreihen verglichen und, wo sie belegt abwichen, berichtigt.

### Zwei Stufen

- **Grob:** 48 × 48 km im 750-m-Raster. Hier entsteht, wie die Berge ringsum den Wind umlenken, bremsen und bündeln.
- **Fein:** 12 × 12 km im 125-m-Raster um den Piloten. Der Wind am Rand und die Abschirmung durch ferne Berge kommen aus der groben Stufe,
  dazu Hangwind, Talwind, Lee und Thermik.

### Tagesgang (`schichtung.js`)

- Morgens liegt ein Kaltluftsee im Tal, am Boden rund 8,5 K kälter, als es die Luft darüber erwarten ließe. Die Sonne füllt die Luft von unten mit Wärme, die durchmischte Schicht wächst, bis die Energie
  aufgebraucht ist. Weil im engen Tal weniger Luft zu heizen ist als über der Ebene, geht es dort schneller.
- Aus Temperatur und Feuchte am Boden folgt die Basis der Quellwolken. Darüber liegt eine Absinkinversion, den ganzen Tag gleich hoch, meist 2 K stark.
- Hänge und Gipfel, die über die Mischungsschicht des Tals ragen, bauen sich in der Sonne ihre eigene, dünnere. So trägt es vormittags oben schon,
  während das Tal noch unter Kaltluft liegt.
- Der Höhenwind nimmt in der durchmischten Schicht um rund 20 % je 1000 m zu und springt an ihrer Obergrenze. Dort ist es ruppig.
- **Gegenprobe:** An sonnigen Tagen 2010–2026 in Kössen liegt die gerechnete Temperatur im April und Juli von 12 bis 16 Uhr MESZ höchstens 0,5 K neben der gemessenen,
  im September bis 1,6 K. Frühmorgens ist es im Spiel noch bis zu 4 K zu warm.

### Boden und Hang (`feld.js`)

- **Schnee:** Schneegrenze je Monat und Ort nach Schneetagen von 332 Stationen in der Schweiz und Österreich, 2006–2026: Höhe, in der an jedem zweiten Tag Schnee liegt
  (Nordrand im Januar 525 m, Südrand 925 m). Am Nordhang reicht der Schnee tiefer als am Südhang. Offener Schnee wirft den größten Teil der Sonne zurück, dunkler Nadelwald
  heizt auch im Hochwinter noch knapp halb so viel wie im Sommer.
- **Winterluft:** Kaltluftsee, Tagesgang und Schichtung von November bis Februar sind an 275 Stationen geeicht. Eine mittlere Talstation (650 m) hat an sonnigen Nachmittagen im Januar
  2,8 °C gemessen und 3,6 °C im Spiel; einzelne Orte weichen um bis zu 5 K ab (Hochtäler zu kalt, Hangstationen auch). Bärte bringen im Dezember und Januar meist 0,3–0,6 m/s, im
  Februar rund 1 m/s.
- Einstrahlung je Hang mit Bergschatten, Wärme je nach Bodenart und Schnee. Wiesen und Felder stecken im Sommer das meiste in die Verdunstung: Nur
  rund 15 % der Strahlung heizen die Luft, im März und April gut 20 %, über Wald rund 40 %. Über Talwiesen ist gegen 17 Uhr Schluss, über Wald, Fels und an
  Südhängen erst zwischen 19 und 20 Uhr.
- **Hangwind:** Die warme Luft gleitet hinauf und sammelt unterwegs Wärme. Im Schatten kehrt er um. Er pulst mit den Bärten, die er speist, und wird am unteren
  Hang von kräftigem Talwind aufgezehrt.
- Thermik entsteht, wo diese Luft den Hang verlässt: an Kanten, Graten, Gipfeln und vor kalten Flächen. Benachbarte Ablösungen laufen
  zu einem Schlauch zusammen.
- **Schattenkanten** lösen aus: Wo ein Berg- oder Wolkenschatten ankommt, gleitet die kühle Luft unter die warme und schiebt einen Schub an. Im Schatten selbst
  hört die Thermik nach wenigen Minuten auf und braucht danach rund zehn Minuten, bis sie wieder da ist.
- **Bodenkanten** lösen aus: Waldränder, Ufer und Ortsränder, umso mehr, je größer die offene warme Fläche im Luv ist und je mehr Wind die Luft gegen die Kante drückt.
- **Talboden:** Was an den Hängen aufsteigt, sinkt über der Talmitte ab. Dort laufen sich Bärte meist auf halber Höhe tot; tragen tun die Hänge.

### Wind am Hang, Lee

- **Windband:** Vor einem 350 bis 400 m hohen Grat trägt es bei 22 km/h mit gut 2 m/s, am besten 100 bis 200 m davor. Weit über dem Grat reicht das Steigen auch
  über ihn hinaus und dahinter.
- **Lee:** Ab etwa 14 bis 20° Hangneigung löst sich die Strömung im Lee ab, auf gut zwei bis dreieinhalb Grathöhen; stabile Luft dämpft das. Das gilt auch für den Talwind hinter Spornen.
  Der unruhige Nachlauf reicht bis zum Neunfachen der Höhe.
- **Bäume und Häuser (`hindernis.js`):** Vor einer Baumreihe oder einem Waldrand steigt es, dahinter sinkt es, und der Wind ist auf ein Viertel bis zwei Drittel geschwächt. Die Wirkung klingt
  mit dem Abstand aus; hinter Waldrändern weht es dicht am Boden etwas zurück.
- **Toplanden:** Hinter einer scharfen Kante steht über der Hochfläche ein Lee von drei- bis sechsfacher Kantenhöhe, hinter einer runden Schulter nicht.

### Talwind (`werkzeug/talwind.mjs`)

Aus einem Höhenmodell des Alpenraums werden Talachsen und Einzugsgebiete bestimmt: Was über den Hängen aufsteigt, muss durch den
Talquerschnitt nachströmen. Die reine Massenbilanz macht große Täler aber zu stark und kleine zu schwach. Deshalb ist die Formel an 164 Talstationen angepasst:
Der Wind hängt vor allem von der Taltiefe ab, nur wenig vom Einzugsgebiet, und nimmt nach Osten ab. Rund um jede Messstation wird die Karte
auf den gemessenen Wind nachgeführt, im selben Tal etwa 4 km weit. So stimmen auch Täler, in denen es „verkehrt“ weht: Galtür, St. Anton, Bruneck,
das Oberengadin (Malojawind), die Lenzerheide und Sterzing.

- **Messwerte:** rund 350 Stationen der Schweiz, Österreichs, Bayerns, Südtirols und der Lombardei, Stundenwerte ganzer Jahre. Es zählen nur trockene Sonnentage mit
  schwachem Höhenwind, kein Regen im Umkreis von 25 km. So steckt kein Schauerwind und kein Föhn darin.
- **Gegenprobe:** An den Talstationen liegt der Wind um 16 Uhr im Juli in der Mitte (Median) 2,6 km/h neben der Messung, Richtung eingerechnet; vor der Eichung waren es 5,0 km/h.
- **Tagesgang:** Der Talwind folgt der Sonne mit vier Stunden Verzug in kurzen und gut sechs in großen Tälern und kehrt nachts schwächer um. Über Schnee fehlt ihm der Antrieb.
  Angepasst an 157 Talstationen in allen zwölf Monaten, mittlerer Fehler 11 % der Julistärke.
- An gewöhnlichen Tagen füllt er nur das untere Viertel bis Drittel des Tals. Setzt er ein, bringt er kühlere Luft: Die Thermik über dem Talboden macht dann bis zu
  eine Stunde Pause.
- **Seewind am Bodensee:** An sonnigen Tagen strömt die Luft vom kühlen See auf die Ufer, nachts schwächer zurück. An 133 trockenen Sonnentagen (Juni bis August 2022–2026, 14 Uhr)
  wehten in Friedrichshafen 8 km/h aus Südwest, in Altenrhein 7,5 aus Nordwest, in Güttingen 7 aus Nordost, in Lindau 12 aus West; 17 km landein ist davon kaum noch etwas übrig.
  Die Karte rechnet den Seewind aus der Form des Sees und trifft zehn Uferstationen im Mittel auf 3,9 km/h (vorher 6,2); in Lindau und Steckborn weht es im Spiel noch zu schwach.
- Auch der Seewind weht nur, solange der Wind in der Höhe schwach ist.

### Winde aus dem Flachland (`regional.js`)

An sonnigen Tagen heizen sich die Alpen stärker als das Flachland, und die Ebenen strömen nach. Im Norden heißt das Bayerischer Wind, im Süden saugt die Poebene ebenso.

- **Tageslauf:** setzt am Alpenrand gegen 10 bis 11 Uhr ein, ist um 16 bis 17 Uhr am stärksten und gegen 22 Uhr vorbei; nachts weht es schwächer hinaus. Tief im Gebirge kommt er bis zu drei Stunden später.
- **Stärke:** knapp 2,3 m/s in freier Luft, an freien Hügeln rund 6 km/h, von März bis August fast gleich, im Winter kaum noch. Im Schweizer Mittelland nur halb so stark.
- **Richtung:** Bodensee Nordwest, Bayern und Salzburg fast Nord, Alpensüdseite Süd; er dreht im Lauf des Nachmittags nach rechts.
- **Höhe:** bis gut 2000 m, darüber fließt die Luft schwach zurück. Südhänge am Nordrand geraten nachmittags ins Lee.
- **Gegenprobe** an freien Hügeln, Zusatzwind um 16 Uhr, gemessen / Spiel: Sulzberg 5,7 / 5,9 km/h, Loferer Alm 6,5 / 5,6, Frasdorf 4,8 / 5,7, Altenrhein 4,6 / 5,0, Villacher Alpe 4,1 / 3,8.
  Zu schwach bleibt er am Kolomansberg (5,4 / 1,1) und am Feuerkogel (6,1 / 2,6).

### Wind am Startplatz

Hangwind, Talwind und Höhenwind liegen in Schichten übereinander. Welcher am Startplatz anliegt, hängt von seiner Höhe, der Tageszeit und der Form des Geländes ab: Ein Gipfelstart steht im Höhenwind, ein Hang tief im Tal merkt
oft wenig davon. An der Grenze zweier Schichten schert der Wind, dort ist es unruhig. Kräftiger Wind in der Höhe und eine durchmischte Schicht, die bis hinauf reicht, holen ihn herunter (Zardi und Whiteman 2012). Viele Startplätze der Alpen liegen
selbst schon im Höhenwind; ab etwa 20 km/h in 1500 m rät der DHV zur Vorsicht (DHV-info 171).

- **Im Menü** wird das Strömungsfeld um den gewählten Startplatz gerechnet; „Wind nach Höhe“ liest es vom Talboden bis 4000 m ab.
- **„Heute startbar“** auf der 3D-Karte braucht den Wind an allen Startplätzen auf einmal. Dafür ist je Platz eine Tafel mit demselben Modell vorgerechnet: 36 Fälle ohne Höhenwind (Monat, Uhrzeit), 48 mit (Richtung, Stärke, Wetterlage).
  Dazwischen wird gemittelt. Gegen die direkte Rechnung bei zufälligem Wetter (72 Fälle an 6 Plätzen): in der Mitte 1,0 bis 1,4 km/h und 1 bis 2° daneben, 90 % gleich beurteilt. Nur nach dem Höhenwind beurteilt wären es 71 %.
- **Startbar** heißt: höchstens 28 km/h und höchstens 60° von der Seite, bei weniger als 6 km/h bis 90° [A]. Böen und Ablösungen zählen nicht mit.

### Massenerhalt

Höhenwind, Talwind, Lee und Hangwind ergeben zusammen noch kein mögliches Windfeld. Eine Potentialgleichung ändert sie so wenig wie nötig,
bis überall gleich viel Luft hinein- wie herausströmt. **Hangwind und Bärte saugen darin Luft an**: Was aufsteigt, fehlt anderswo. So
entstehen Hangaufwind, Düsen, Zustrom zum Bart und das Absinken über der Talmitte. Stabile Luft weicht eher seitlich aus, als über den
Berg zu gehen. Der verbleibende Fehler liegt in der Prüfung bei höchstens 0,002 % je Sekunde.

### Thermikschlauch (`bart.js`, `atmosphaere.js`)

- Jeder Schlauch ist eine Auftriebsfahne: Er saugt auf ganzer Höhe Luft an, wird breiter und verliert Auftrieb, sobald die Luft um ihn
  stabil wird. Daraus folgen Steigen, Durchmesser und Obergrenze.
- Die warme Luft löst sich in Schüben. Unter dem Ende eines Schubs ist der Bart aus, weiter oben zieht er noch.
- Im Wind liegt der Abwindring auf der Leeseite; dort ist der Rand ruppiger als im Luv. Nahe am Boden dreht sich mancher Schub leicht.
- Er neigt sich mit dem Wind. Starker Wind reißt am Rand Luft ab; der Bart wird schwächer, nicht breiter.
- Läuft an einem großen Hang sehr viel Wärme zusammen, wird der Bart vor allem breiter statt immer schneller: Ab etwa 2½ · w* (an einem guten
  Julitag rund 6 m/s im Kern) zählt zusätzliches Steigen nur noch zu 30 %, der Volumenstrom bleibt gleich (Annahme).
- Aufwind, Zustrom und Abwindring stammen aus einer Stromfunktion und passen deshalb zusammen.
- Unter mächtigen Wolken zieht es auf den letzten 400 m kräftiger. Wolken werfen Schatten auf ihren eigenen Auslöser.
- **Abgerissene Wolken** ziehen mit dem Höhenwind davon. Flache (unter etwa 150 m dick) verlieren das Steigen sofort und zerfallen in 3–8 Minuten. Kräftige leben noch von ihrer
  Kondensationswärme: Sie saugen 3–12 Minuten weiter Luft von unten an, so lange, wie sich die Wolke samt dieser Schicht einmal umwälzt, und der Aufwind wandert unter ihnen mit (bis 550 m unter
  die Basis, anfangs 70 % des Schubs, dann schwächer [A]). Löst er sich von der Basis, zerfällt die Wolke. In einer feinen Wolkensimulation ist es ebenso: Der Aufwind unter der Wolke zieht mit,
  dicke Wolken halten ihn weit über die Hälfte ihres Lebens, flache verlieren ihn gleich (Gu, Plant & Holloway 2024). Gemessen im Spiel (Kössen, Juli, 13 Uhr): Wolken werden im Mittel 8, jede zehnte
  über 12 Minuten alt; wer 150 m unter einer kräftigen mitkreist, steigt noch einige Minuten mit 0,5 bis 1,5 m/s (`test/nachzug.mjs`, `test/wolkenzug.mjs`).
- Abends fließt Kaltluft von den Hängen und hebt die warme Talluft: breite, ruhige Umkehrthermik. Wer vorsichtig kreist, steigt typisch mit 0,4 m/s, an
  guten Stellen mit 0,8. Die Luft selbst steigt dort mit 1 bis 1,5 m/s, selten mit 2, denn das Eigensinken im Kreis (1,2 m/s) kommt dazu. Wie stark,
  hängt von der Kaltluft der Hänge im Umkreis von 1,5 km ab; über weiten Talböden ist es fast nichts. Sie sammelt sich auf gut 300 m Breite über der
  Talmitte (so passt der Volumenstrom zum Hangabwind), setzt im Juli gegen 18:30 Uhr ein, ist gegen 20 Uhr am stärksten und reicht bis knapp unter die
  Kämme. Die Stärke stammt aus Pilotenerfahrung, nachgeflogen mit `test/umkehr_kreis.mjs`.

### Lee und Turbulenz (`turbulenz.js`)

- Hinter steilen Graten löst sich die Strömung ab. In der Ablösezone weht es schwach zurück, am schlimmsten ist die Scherschicht am Rand.
- In der Scherschicht und am Rand starker Bärte sitzen dazu scharfe Wirbel von 2 bis 70 m Größe. Geeicht an der Erfahrung [A]: Bei 20 km/h Wind ist das Lee
  unangenehm, bei 28 km/h klappt binnen 45 s etwa jeder sechste Schirm, bei 35 km/h jeder zweite.
- Jeder Schirm zieht eine Wirbelschleppe hinter sich her (`wirbel.js`): gut 0,6 m/s abwärts in der Mitte, nach 20 s fast weg.
- Turbulenz kommt aus vorgerechneten Wirbeln aller Größen (Energie nach Kolmogorow, ohne Quellen und Senken). Die Stärke folgt
  Bodenreibung, Thermik, Lee und Windsprung. Die Wirbel ziehen mit der Luft und altern, beim nächsten Kreis trifft man also nicht wieder
  dieselben.
- Fallen ein kräftiger Bart- oder Leewirbel und ein großer Bodenwirbel zusammen, wird die Summe ab dem Dreifachen der Streuung weich auf höchstens das
  Viereinhalbfache begrenzt. Geschwindigkeiten in Turbulenz sind fast normalverteilt, stärkere Ausreißer kommen praktisch nicht vor. Im Lee bei 30 km/h Höhenwind
  bleiben die Spitzen damit bei rund 40 km/h, kaum mehr als der Wind darüber.

### Schauer und Böenfront (`schauer.js`)

Nur wenn im Menü Schauer zugelassen sind. Ob und wann über einem Berg eine Zelle entsteht, folgt aus einer Rate je Stunde: Labilität und Jahreszeit,
mal Reifezeit (bis aus Quellwolken Regen wird, vergehen Stunden: im Juli entstehen die Zellen im Mittel gegen 16:30 Uhr, in gewittriger Luft eine Stunde früher), mal Tageszustand der Luft (kommt die Thermik über das Kondensationsniveau, wie kräftig ist sie?), mal Heizung am Berg (Sonne auf den Hängen, Schnee, Höhe).
Bei Blauthermik wächst nichts. Der Zufall steht für das, was man vorher nicht weiß: Feuchte in der Höhe und eingemischte trockene Luft. Erst Wolken ab etwa
3 km Mächtigkeit regnen; kleinere Türme fallen nach gut einer halben Stunde trocken zusammen und schicken keine Kaltluft los.

- **Aufbau (≈ 20 min):** Der Turm wächst auf 6 bis 10 km, unter der Basis saugt es großflächig.
- **Reife (≈ 25 min):** Regen fällt neben dem Aufwind aus und kühlt die Luft. Sie stürzt mit herab und läuft am Boden als Dichtestrom auseinander: meist
  4 bis 12 m/s, selten bis 20 m/s, je nachdem, wie trocken die Luft unter der Wolke ist (Zufall je Zelle). Täler leiten sie, Berge halten sie auf.
- **Böen gegen Messung:** 9.657 Schauer nach sonnigem Vormittag an Talstationen. Stärkste Böe am Boden, gemessen / Spiel: schwächstes Viertel unter 28 / 28 km/h,
  Mitte 36 / 39, oberes Viertel über 49 / 48, stärkstes Zehntel über 62 / 56. Zwei Stunden vorher sind es 22 km/h.
- **Vor der Front** wird die warme Luft gehoben: kräftiges, großflächiges Steigen, stärkere Bärte, neue Wolken, manchmal die nächste Zelle. **Dahinter** ist die Thermik aus.
- **Zerfall (≈ 25 min):** Die Kaltluft schneidet den Nachschub ab, der Turm löst sich von unten auf, der Amboss bleibt.
- Aufwind, Regenschacht und Ausfluss stammen wie die Bärte aus Stromfunktionen; es strömt überall so viel hinein wie heraus.
- Regen macht das Obersegel rau, die Strömung reißt früher ab [A].

### Echtes Wetter eines Tages (`kern/wetter/`)

Statt Monat und Reglern gelten Messwerte eines Tages. Das Strömungsfeld, die Bärte, Lee und Turbulenz rechnen genauso wie sonst, nur ihre Eingaben kommen aus drei Quellen:

- **INCA** (GeoSphere Austria): stündlich auf 1 km Temperatur, Taupunkt, Wind, Sonne und Regen, aus Stationen, Radar, Satellit und Wettermodell. Reicht von der Zentralschweiz bis hinter Wien und im Süden
  bis etwa Rovereto; darüber hinaus gelten die nächsten Messpunkte.
- **Ballonaufstiege** rund um die Alpen (IGRA): Schichtung und Wind in der Höhe, zwischen den Orten und Zeiten gemittelt.
- **SNOWGRID**: Welche Höhe trennt verschneite und schneefreie Punkte am besten? Westlich von 9,6° und südlich von 46,2° gilt der Monatswert.

Daraus entstehen (`tagesgang.js`, `echt.js`):

- *Morgenprofil* aus den Hangpunkten des Rasters und dem Ballon; tagsüber ändert es sich mit den späteren Aufstiegen.
- *Höhe der Thermik* wie in der Segelflug-Wetterberatung: Luft mit der gemessenen Temperatur in 2 m Höhe (Tal und Hänge, dazu 0,5 K für die Feuchte) steigt, bis sie so warm ist wie ihre Umgebung. Zu einem Fünftel zählt die eigene
  Wärmebilanz aus der gemessenen Sonne. Geprüft an 22 Tagen 2026 gegen die Wolkenmeldungen der Flugplätze Innsbruck und Salzburg: An den zwölf Tagen mit Quellwolken endet die Thermik im Mittel 130 m über deren Untergrenze und
  zeigt in 71 % der Stunden Wolken, an den zehn wolkenlosen Tagen in 15 %. Nasser Boden heizt weniger.
- *Wolkenuntergrenze* aus Temperatur und Taupunkt, gemittelt über Tal und Hänge bis 1300 m darüber. An 14 Tagen gegen die gemessene Untergrenze der Flugplätze: Salzburg im Mittel 40 m daneben (Streuung 60 m),
  Innsbruck 11 m (Streuung 240 m).
- *Wind* aus Ballon und Raster; der Talwind aus dem Druckunterschied wie sonst, zur Hälfte nach den Messwerten im Tal verschoben, wenn dort genug Punkte liegen.
- *Temperatur am Start* im Wetterbericht: Median der Messpunkte im Umkreis von 3 km und 300 Höhenmetern, auf die Starthöhe umgerechnet. Liegt Kaltluft im Tal, ist es oben so mild wie gemessen.
- *Sonne* je Ort (gut 5 km): heizt den Hang und bestimmt, wie bedeckt der Himmel aussieht. Quellwolken zeichnet das Spiel selbst; ihr Schatten zählt deshalb nur einmal [A].
- *Schauer*: Zellen stehen, wo und wann das Raster nasse Stunden zeigt (ab 0,2 mm), und ziehen mit dem Wind in 3 bis 4 km. Fällt der Regen flächig, ist es Schichtregen ohne Böenfront. Unter etwa 1 °C schneit es.
- *Regenfront* (`regenzug.js`): Das Raster kennt nur Stundensummen. Blendet man dazwischen über, regnet es überall zugleich stärker. Deshalb sucht das Spiel, wohin sich das Muster von Stunde zu Stunde verschoben hat
  (Fenster ±24 km, bis 54 km/h, leichte Vorgabe zum Höhenwind), und schärft die Stundensumme entlang dieses Wegs zurück (Entfaltung nach Richardson 1972 und Lucy 1974). Die Summe je Stunde bleibt gleich. Wer weiter vorn
  steht, bekommt die Front zuerst und sieht sie vorher als dunkle Wand. Fällt die Temperatur dabei um mehr als 3 bis 5 K, springen Temperatur, Wind und Licht mit dem Regen.
  Geprüft an 10-Minuten-Werten von 17 Stationen um Kössen: Der Regenbeginn liegt am 14.07.2026 im Mittel 13 statt 39 Minuten daneben, am 31.05.2026 11 statt 24. An Tagen mit einzelnen Schauern bringt es wenig:
  Der Beginn stimmt gleich gut oder besser, die Menge 5 bis 11 % schlechter.

**Heute und morgen** (`vorhersage.js`): Am Boden tritt die stündliche Vorhersage der GeoSphere (nwp-v2, 1 km) an die Stelle der Messwerte, heute ab der laufenden Stunde, davor gilt INCA. Der Übergang
klingt über drei Stunden ab. Schichtung und Höhenwind liefert das Wettermodell ICON über Open-Meteo, alle drei Stunden ein Profil an bis zu fünf Orten. Antwortet GeoSphere nicht, kommen auch die Bodenwerte von dort, an einem Punkt je 13 km, mit dem Höhengang dieser Punkte auf das Gelände umgerechnet; einzelne Täler sind dann gröber. Die Rechnung danach ist dieselbe. Wie gut das trifft
(`test/vorhersage.mjs`: Vortageslauf ICON-D2 gegen INCA, Juni bis August 2026, 18 Orte, 8 bis 17 Uhr UTC; die Vorhersage der GeoSphere selbst hat kein Archiv, ICON-D2 steht stellvertretend [A]):

| Größe | mittlerer Fehler | 80 % der Stunden unter |
|---|---|---|
| Temperatur | 1,2 °C | 2,0 °C |
| Taupunkt | 1,7 °C | 2,7 °C |
| Wind am Startplatz / Landeplatz | 5,7 / 3,6 km/h | 9,0 / 5,8 km/h |
| Wolkenuntergrenze (trockene Mittagsstunden) | 300 m, im Mittel 120 m zu tief | 480 m |
| Sonne am ganzen Tag | 9 % (Median) | 24 % |

Ob es an einem Ort regnet (ab 1 mm), stimmt an 85 % der Tage. Wo und wann ein einzelner Schauer fällt, weiß keine Vorhersage. Fürs Spiel reicht das, für die Entscheidung am Startplatz nicht.

Grenzen: Ein Raster von 1 km und einer Stunde kennt keine einzelne Böe und keine Kaltfront auf die Minute; auf rund eine Viertelstunde stimmt sie (siehe Regenfront). Blitze sind nicht gemessen, das Spiel setzt sie nach der Stärke des Schauers. Westlich von Vorarlberg stützen wenige
Messstellen das Raster, dort überwiegt beim Talwind die eigene Rechnung.

### Andere Piloten (`mitflieger.js`, `autopilot.js`)

- Jeder Mitflieger rechnet dasselbe Flugmodell in derselben Luft, nur gröber: 10 statt 24 Flügelstücke, 50 statt 150 Schritte je Sekunde.
  In ruhiger Luft weicht die Fahrt höchstens 0,1 km/h ab, das Sinken höchstens 0,03 m/s.
- Am Steuer sitzen Regeln. Die Hände merken nur, was ein Pilot merkt: Vario, Kurs, Lage, Hangabstand. Der Kopf wählt das nächste Ziel und
  kennt dafür die Bärte; das steht für das Lesen von Wolken und Auslösern [A].
- Zwischen Kopf und Bremse liegen Arme (`baueHaende`): Sie laufen weich an und aus, ziehen im Normalflug höchstens ein Viertel des Bremswegs je Sekunde und
  machen Kleinkram unter 2 % nicht mit. Kleines Nicken und bis zu drei Grad Kursabweichung lässt der Pilot den Schirm selbst ausgleichen. Schnell wird er nur,
  wenn es sein muss: vorschießende Kappe, Ausweichen, Ausflaren, Klapper (dann bis zum dreifachen Bremsweg je Sekunde). Tempo und Spiel sind geschätzt [A].
- Wer dazukommt, kreist in der Richtung dessen, der schon drin ist. Droht eine Annäherung unter 28 m, wird ausgewichen, bei
  Gegenverkehr nach rechts. Geht nichts mehr, suchen sie den Landeplatz und landen gegen den Wind.
- Klappt es, reagieren sie wie im Sicherheitstraining (`stoerung.js`): Kurs halten, pumpen, Hände hoch beim Abriss. Bleibt der Schirm außer Kontrolle
  oder ist der Boden nah, ziehen sie den Rettungsschirm.
- Ferne Schirme sind bis 2,2-fach vergrößert gezeichnet, weil ein Bildschirm gröber auflöst als das Auge [A].

### Annahmen und Grenzen

- Monatswerte für Temperatur und Feuchte gelten für fliegbare Schönwettertage der Ostalpen. Wetterfronten und Föhn gibt es nur im echten Wetter eines Tages; Schauer haben keine Windscherung, keinen Hagel.
- Das Gitter hat 125 m Maschenweite. Kleinere Kanten kennt die Thermik nicht; eine ortsfeste Streuung steht dafür.
- Wie viel Wärme im geordneten Kern eines Barts aufsteigt, ist geschätzt und an üblichen Steigwerten der Ostalpen geeicht.
- Rotoren sind scharfe Wirbel und Gegenströmung, keine einzelne stehende Walze.
- Es fehlen: Wolkenstraßen, Leewellen, Gletscherwind, Seewindfront und der Unterschied zwischen nassem und dürrem Boden.
- Geschätzt und ohne belegte Zahl: Wolkensog, Stärke der Kanten-Auslöser, Drehung am Boden.

### Messwerte und Quellen

Gemessen (selbst ausgezählt):

- GeoSphere Austria, Stundenwerte Kössen und Loferer Alm 2010–2026: Kaltluftsee, Tagesgang, Strahlung, Talwindzeit; Kössen, Kufstein, Kitzbühel 2010–2025: Häufigkeit der Schauer; 32 Stationen der
  Nordalpen 2006–2026: Schneegrenze (CC BY 4.0, https://data.hub.geosphere.at)
- Tage mit Schneedecke, Monatswerte 2006–2026 von 332 Stationen: MeteoSchweiz (CC BY 4.0, https://data.geo.admin.ch/ch.meteoschweiz.ogd-nime) und GeoSphere Austria (klima-v2-1m, CC BY 4.0)
- Betts & Ball 1997, Rückstrahlung über verschneitem Nadelwald: https://alanbetts.com/research/paper/albedo-over-the-boreal-forest/
- Deutscher Wetterdienst, Radiosonden sonniger Tage in Süddeutschland: Schichtung, Sperrschicht, Wind mit der Höhe (https://opendata.dwd.de)
- Talwind, Winde aus dem Flachland und Schauerböen, Stundenwerte 2022–2026: MeteoSchweiz (CC BY 4.0, https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn), GeoSphere Austria (CC BY 4.0, https://data.hub.geosphere.at),
  Deutscher Wetterdienst (CC BY 4.0, https://opendata.dwd.de/climate_environment/CDC/); Sommer 2026: Autonome Provinz Bozen (CC0, https://mobility.api.opendatahub.com), ARPA Lombardia (CC0, https://www.dati.lombardia.it)
- i-Box, Inntal 2014–2020: Wärmestrom über Wiesen und Hängen (https://zenodo.org/records/7845856)
- Echtes Wetter: INCA (https://data.hub.geosphere.at/dataset/inca-v1-1h-1km) und SNOWGRID (https://data.hub.geosphere.at/dataset/snowgrid_cl-v2-1d-1km), GeoSphere Austria, CC BY 4.0; Vorhersage: nwp-v2-1h-1km (https://data.hub.geosphere.at/dataset/nwp-v2-1h-1km) und ICON über Open-Meteo (https://open-meteo.com), beide CC BY 4.0; Ballonaufstiege: Integrated Global Radiosonde
  Archive Version 2, NOAA NCEI, Durre u. a. 2016 (https://doi.org/10.7289/V5X63K0Q); Wolkenuntergrenze zum Prüfen: METAR Innsbruck und Salzburg 2026 (https://mesonet.agron.iastate.edu)

Boden und Wärme:

- Hammerle u. a. 2008, Neustift: Wärmestrom über Wiesen im Jahreslauf (https://bg.copernicus.org/articles/5/421/2008/bg-5-421-2008.pdf)
- LITFASS-2003: Wald gegen Gras und Acker (https://ams.confex.com/ams/pdfpapers/77913.pdf) · Riviera-Projekt, Tessin (https://ams.confex.com/ams/pdfpapers/77159.pdf)
- Gu, Plant & Holloway 2024: Aufwind unter der Wolke und Lebenslauf flacher Quellwolken, J. Adv. Model. Earth Syst. 16, https://doi.org/10.1029/2023MS003986
- Lohou & Patton 2014; Horn u. a. 2015; Schumann u. a. 2002: Wolkenschatten
- Whiteman 1980: Ausräumen der Talinversion

Hangwind, Talwind, Wind über Bergen:

- Alpenpumpen, Bayerischer Wind: VERTIKATOR (https://www.imk-tro.kit.edu/poster/VERTIKATOR-Pumpen1.pdf); Winkler & Lugauer 2007 (https://www.meetings.copernicus.org/www.cosis.net/abstracts/DACH2007/00192/DACH2007-J-00192-2.pdf);
  Graf u. a. 2016 (https://www.frontiersin.org/articles/10.3389/feart.2016.00005)
- Ora und Pelér: Garda Trentino (https://www.gardatrentino.it/en/outdoor/water-sports/winds)
- Mahrt 1982; [Zardi & Whiteman 2012](https://www.chem.pmf.hr/_download/repository/Zardi-Whiteman_Chptr2.pdf): Hangwinde und Talwinde, Messwerte, Schichtung gegen den Höhenwind
- [DHV-info 171](https://www.dhv.de/media/jahre/2024/07_wetter/Wetterwissen/DHVmagazin_Artikel/Grundlagen/08_2011_171_grundlagen_hoehenwind.pdf): Höhenwind am Startplatz, Windgramm
- Vergeiner & Dreiseitl 1987; Steinacker 1984: Volumeneffekt und Talwind · Weigel & Rotach 2004, Weigel u. a. 2006: Luft im Riviera-Tal
- Schmidli u. a. 2018; Lehner u. a. 2019; Babić u. a. 2021; Goger & Dipankar (https://arxiv.org/pdf/2311.05528): Tagesgang und Stärke der Talwinde
- Lubitz & White 2007; Menke u. a. 2019 (https://acp.copernicus.org/articles/19/2713/2019/): Überhöhung am Kamm, Ablösung und Nachlauf im Lee
- Sasaki-Verfahren wie in WindNinja, Hangwindansatz wie in CALMET, Nachlaufzonen nach Röckle

Bäume und Häuser:

- Univ. of Nebraska, „How Windbreaks Work“ (https://www.env.nm.gov/wp-content/uploads/sites/2/2017/02/How_windbreaks_work.pdf)
- Cassiani u. a. 2008; Liu u. a. 2014 (https://pmc.ncbi.nlm.nih.gov/articles/PMC4196098); Lee u. a. 2023 (https://www.mdpi.com/2076-3417/13/14/8310)

Thermik und Turbulenz:

- Morton, Taylor & Turner 1956; Siebesma u. a. 2007: Auftriebsfahnen und Einmischung · Allen 2006; Childress 2010: Größe und Abstand erflogener Aufwinde
- Lenschow u. a. 2009; Panofsky & Dutton 1984: Schwankungen zwischen den Bärten und am Boden
- Deardorff: Konvektionsgeschwindigkeit · Stull 1988: Grenzschicht · Kolmogorow: Energieverteilung · Tennekes 1975: große Wirbel tragen kleine
- Byers & Braham 1949 (Thunderstorm Project): Lebenslauf einer Gewitterzelle · Benjamin 1968, Simpson 1997: Dichteströme und Böenfronten

Fliegerische Fachliteratur (nur Sachverhalte übernommen):

- DHV-Magazin, Wetterwissen (Ausgaben 165, 170, 174, 180, 188, 190, 192, 250, 251, 254): Wolkenschatten, Talwind, Turbulenz, Auslöser, Sonnenstand, Sperrschicht (https://www.dhv.de)
- KIT, „Thermik von A bis Z“ (https://www.imk-tro.kit.edu/download/Thermik_von_A_bis_Z.pdf) · FAA Glider Flying Handbook, Kap. 9
- Cross Country Magazine und SkyNomad: Auslöser, Lee, Soaren an Waldkanten
