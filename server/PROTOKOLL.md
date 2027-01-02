# Rundendienst: gemeinsam fliegen

`rundendienst.mjs` ist ein kleines Node-Programm (eine Abhängigkeit: `ws`). Es vermittelt nur: Jeder Browser rechnet seinen eigenen Schirm und einen Anteil der
übrigen Piloten selbst und meldet deren Lage; der Dienst reicht sie weiter. Alles liegt im Speicher, nichts wird auf die Platte geschrieben oder mitgeschrieben.

## Warum alle in derselben Luft fliegen

Auch die Luft rechnet jeder selbst, sie kommt aber überall gleich heraus (`spiel/js/kern/atmosphaere.js`, Angabe `gemeinsam`):

- Uhrzeit und Wetter gibt die Runde vor, die Uhr läuft in Echtzeit ab dem Eröffnen (`uhr`). Wer eine Stunde später dazukommt, startet eine Stunde später am Tag.
- Alle rechnen mit Nullpunkt und Maßstab des Gebiets, in dem die Runde eröffnet wurde (`gebiet`). Kennung, Takt und Kacheln der Luft hängen daran. Starten darf jeder, wo er will, auch in einem
  anderen Gebiet: Das ändert nur seinen Startplatz, nicht seine Welt. Geprüft mit `test/fernstart.mjs`.
- Das Strömungsfeld entsteht in festen Kacheln von 4 km und zu festen Zeiten (alle 120 s); an den Kachelgrenzen wird weich überblendet.
- Ein Feld hängt nur von seiner Kachel und seiner Zeitstufe ab, nie davon, welche Felder ein Rechner vorher schon gerechnet hat. Was es vom vorigen Zustand braucht (Ablösestellen, Schatten der
  Wolken), kommt aus einem „Vorlauf“ derselben Kachel, der alle zehn Minuten neu entsteht. Wer später einsteigt, kommt damit auf dieselben Zahlen.
- Kennung, Takt und Phase eines Barts folgen aus seinem Ort und der Kennung der Runde (`seed`). Wer eine Ablösestelle zuerst findet, meldet sie (`baerte`); die
  erste Meldung gilt, und zwar ab der nächsten Zeitstufe, zu der sie mit 10 s Reserve bei allen angekommen ist (`stufe`; Stellen außerhalb der eigenen Kachel eine Stufe später).
- Eine Ablösestelle gilt 15 Zeitstufen (30 min, `bis`). Steht ihr Bart dann noch, bittet ein Gerät, das dort rechnet, um Verlängerung (`halten`); der Dienst ordnet sie für alle an, und nur, solange
  es alle vor der ersten betroffenen Stufe erfahren. So vergisst jeder dieselbe Stelle zur selben Sekunde, und die Liste wächst nicht mit den Stunden.
- Eine Wolke gehört der Kachel, in der ihr Bart steht. Die Kacheln ringsum rechnet jeder im Leerlauf mit, damit auch dort alle dieselben Wolken sehen. Blitze folgen aus Zelle und Alter des Schauers.
- Auch jede Böe hängt nur vom Ort und von der gemeinsamen Uhr ab: Wer 20 m hinter einem anderen fliegt, trifft denselben Wirbel.
- Reißt eine kräftige Wolke vom Boden ab, zieht sie mit ihrem Aufwind für alle gleich davon (Ort, Zeit und Wind stammen aus dem Vorlauf des Zehn-Minuten-Blocks, in dem sie abreißt).
- Echtes Wetter: Es gelten für alle dieselben Dateien, siehe „Wetterdateien“.

Chrome und Firefox runden Sinus und Exponentialfunktion in der letzten Stelle verschieden. Das macht in der fertigen Luft höchstens 10⁻¹² m/s aus (`test/rechenkern.mjs`). Trotzdem vergleicht jeder
seine Felder mit denen des Ersten (`feld`) und sagt Bescheid, wenn sie nicht passen.

Prüfung: `test/gleicheluft.mjs` (fünf Rechner, vier davon steigen später ein; Prüfsumme jedes Felds), `test/gemeinsam.mjs` (zwei Rechner, einer kommt später dazu) und `test/runde.mjs` (zwei Browser).

## Nachrichten (JSON)

| vom Browser | Bedeutung |
|---|---|
| `liste {v}` | Runden mitlesen; `v` ist der Stand des Protokolls |
| `erstelle {name, runde?, gebiet, ort, wetter, bots, offen, kraft}` | Runde eröffnen; `kraft` 1 (Handy) oder 2 (Rechner): Anteil an den Bots. `wetter` darf `datum` (JJJJ-MM-TT) enthalten: Dann fliegen alle im echten Wetter dieses Tages, auch heute und morgen (Vorhersage) |
| `anfragen {runde, name, kraft}` / `zuruecknehmen` | mitfliegen; ist die Runde `offen`, sofort |
| `antwort {id, ja}`, `offen {an}` | nur wer die Runde leitet |
| `zurueck {schluessel}` | nach einem Abriss auf den alten Platz (120 s lang) |
| `flieger {neu: [{k, schirm, bot, farben, helm, jacke, ab, start}]}`, `fort {k: […]}` | Schirme an- und abmelden; `k` 0 ist der eigene, 1–31 sind Bots; `ab`: neuer Flug, die Spur beginnt von vorn; `start {gebiet, ort}`: wo er beginnt. Alle bekommen es mit der Uhrzeit in `piloten` (`start {gebiet, ort, uhr}`, `uhr` in ms seit Beginn der Runde) |
| `rechnet {an}` | gelandet: übernimmt keine Bots mehr |
| `baerte {neu: [[id, x, z, h, umkehr, stufe, takt], …]}` | neue Ablösestellen; `stufe`: letzte Zeitstufe, für die sie noch nicht gilt |
| binär, erstes Byte 3 | Wolken einer Kachel (4 km) zu einer Zeitstufe, Aufbau in `spiel/js/kern/wolkenliste.js`. Zweites Byte 0: genau gerechnet, 1: Vorlauf eines Zehn-Minuten-Blocks (Stufe durch 5 teilbar), damit auch ein Späteinsteiger sofort denselben Himmel sieht. Wer eine Kachel gerechnet hat, schickt sie; der Dienst reicht die erste je Art, Kachel und Zeitstufe roh an alle anderen weiter und hält die zwei neuesten für Späteinsteiger bereit, höchstens neun Stufen alt. Nur, wenn `kann` in `drin` das Wort `wolken` enthält. Nur fürs Bild: Die Luft rechnet jedes Gerät selbst |
| `halten {ids: […], bis}` | diese Ablösestellen werden noch gebraucht, bitte bis zur Zeitstufe `bis` verlängern |
| `wetter {k, h, n}` | „Ich habe Wetterdatei `k` mit Prüfsumme `h` und `n` Byte“ (`h` „0“: gibt es dort nicht); zurück kommt `wetter {k, h}` mit der Prüfsumme, die in der Runde gilt |
| `wetterBitte {k}` | diese Datei bitte schicken; antwortet der Dienst mit `wetter {k, h: null, bitte}`, hat sie (noch) niemand |
| `feld {k, w}` | acht Kennzahlen eines Strömungsfelds; zurück kommen die des Ersten, wenn es schon welche gibt |
| `funk {text}`, `uhr {c}`, `verlasse` | |

Zurück kommen `runden`, `drin` (alles zum Einsteigen), `piloten`, `flieger`, `fort`, `anteil`, `baerte`, `halten`, `anfrage`, `anfrageWeg`, `warte`, `absage`, `funk`, `melde`, `uhr`, `vorbei`, `fehler`.

## Lagen (Bytes)

`1`, Anzahl, dann je Schirm 40 Byte (`spiel/js/netz/mitpiloten.js`): Nummer (`Platz·32 + k`), Zeitstempel (10 ms), Ort (cm), Fahrt (cm/s), Lage (Quaternion), Bremsen, Gas,
Gewicht, Füllung links und rechts, Pendeln des Piloten, Merkmale (1 kreist, 2 gelandet, 4 Autopilot, 8 Ohren, 16 B-Stall, 32 verhängt, 64 Rettungsschirm offen), Steigen. Weitergabe: unter 1 km zehnmal, bis 4 km dreimal, weiter weg einmal je Sekunde.

## Wetterdateien

Kurz: Alle fliegen mit denselben Dateien oder gar nicht. Ohne Messwertraster startet niemand. Nebendateien (Ballone, Schneelage, Regenkarte) dürfen fehlen, aber nur für alle zugleich: Bekommt sie das
Gerät nicht, das die Runde führt, meldet es `h` „0“, und die Runde fliegt ohne sie. Fehlt sie nur einem Mitflieger, startet er erst, wenn er sie von den anderen hat. Jedes Gerät liefert eine Datei nach der
anderen; ein Tag hat rund 14 Dateien mit zusammen etwa 6 MB, das dauert gut 10 s.

Der Dienst fragt selbst nie im Netz. Jeder Browser holt die Dateien beim Wetterdienst und meldet ihre Prüfsumme; die erste Meldung gilt für die ganze Runde. Hat ein Browser eine andere
Fassung (die Vorhersage ändert sich alle drei Stunden) oder bekommt er gar keine, bittet er darum (`wetterBitte`). Liegt die Datei nicht schon im Speicher des Dienstes, fragt dieser einen, der sie hat
(`wetterGib {k, nr}`), prüft die Prüfsumme und reicht sie weiter (`wetterKommt {k, nr, n, h}`, dann die Stücke). Ein Stück: `2`, `0`, Nummer (2 Byte), Länge der Datei (4), Stelle (4), höchstens
16 kB Inhalt. Was „heute“ gemessen und was vorhergesagt ist, richtet sich nach dem Beginn der Runde (`runde.ab`). Ob ein Dienst das kann, steht in `kann` (in `runden` und `drin`); ohne ihn holt jeder
für sich, und heute/morgen gibt es in Runden nicht.

## Zusammenstöße

Jeder Rechner rechnet die Wirkung auf seine eigenen Schirme und behandelt die der anderen als gegeben (`spiel/js/kern/zusammenstoss.js`). Damit beide Seiten dasselbe
erleben, meldet jeder „verhängt“ in den Merkmalen; wer den anderen dann auch nur leicht berührt, verhängt sich ebenfalls. Der Dienst reicht das nur weiter.

## Grenzen

8 Runden, je 16 Leute und 32 Schirme; je Leitung 60 Nachrichten und 60 kB je Sekunde, dazu 80 Stücke von Wetterdateien (je Datei höchstens 3 MB, zusammen 48 MB im Speicher); Namen ohne Steuer- und Sonderzeichen. Gemessen (`last.mjs`): 32 Leute mit 64
Schirmen dicht beieinander brauchen knapp 6 % eines Kerns und 80 MB, je Gerät 12 kB/s.

Umgebung: `PORT`, `HOST`, `GS_HERKUNFT` (erlaubte Seiten, mit Komma getrennt), `GS_PROXY=1` (Adresse aus `X-Forwarded-For`), `GS_RUNDEN`, `GS_PILOTEN`, `GS_FLIEGER`,
`GS_VERBINDUNGEN`, `GS_WETTER` (MB), `GS_PRO_ADRESSE`, `GS_RUNDEN_PRO_ADRESSE`, `GS_GNADE`, `GS_LEER`. Je Adresse sind höchstens drei Runden offen; eine verlassene, auf Rückkehrer wartende Runde macht dabei sofort Platz für eine neue.

## Starten

`npm install && node rundendienst.mjs`, Prüfung mit `node probe.mjs`. Das Spiel sucht den Dienst neben seiner eigenen Adresse unter `…/ws`, auf `localhost` unter Port 8791.
Hinter einem Webserver, zum Beispiel Caddy: `handle /pfad/zum/spiel/ws { reverse_proxy 127.0.0.1:8791 }`. Vorlage für systemd: `gleitschirm-runden.service`.
