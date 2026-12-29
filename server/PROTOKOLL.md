# Rundendienst: gemeinsam fliegen

`rundendienst.mjs` ist ein kleines Node-Programm (eine Abhängigkeit: `ws`). Es vermittelt nur: Jeder Browser rechnet seinen eigenen Schirm und einen Anteil der
übrigen Piloten selbst und meldet deren Lage; der Dienst reicht sie weiter. Alles liegt im Speicher, nichts wird auf die Platte geschrieben oder mitgeschrieben.

## Warum alle in derselben Luft fliegen

Auch die Luft rechnet jeder selbst, sie kommt aber überall gleich heraus (`spiel/js/kern/atmosphaere.js`, Angabe `gemeinsam`):

- Uhrzeit und Wetter gibt die Runde vor, die Uhr läuft in Echtzeit ab dem Eröffnen (`uhr`).
- Das Strömungsfeld entsteht in festen Kacheln von 4 km und zu festen Zeiten (alle 120 s); an den Kachelgrenzen wird weich überblendet.
- Kennung, Takt und Phase eines Barts folgen aus seinem Ort und der Kennung der Runde (`seed`). Wer eine Ablösestelle zuerst findet, meldet sie (`baerte`); die
  erste Meldung gilt. Gerechnet wird immer mit den Stellen aus früheren Zeitstufen, damit es auf die Laufzeit der Meldung nicht ankommt.
- Böen sind für jeden Schirm eigene (wie draußen), ihre Stärke ist gleich.

Prüfung: `test/gemeinsam.mjs` (zwei Rechner, einer kommt später dazu) und `test/runde.mjs` (zwei Browser).

## Nachrichten (JSON)

| vom Browser | Bedeutung |
|---|---|
| `liste {v}` | Runden mitlesen; `v` ist der Stand des Protokolls |
| `erstelle {name, runde?, gebiet, ort, wetter, bots, offen, kraft}` | Runde eröffnen; `kraft` 1 (Handy) oder 2 (Rechner): Anteil an den Bots |
| `anfragen {runde, name, kraft}` / `zuruecknehmen` | mitfliegen; ist die Runde `offen`, sofort |
| `antwort {id, ja}`, `offen {an}` | nur wer die Runde leitet |
| `zurueck {schluessel}` | nach einem Abriss auf den alten Platz (120 s lang) |
| `flieger {neu: [{k, schirm, bot, farben, helm, jacke, ab}]}`, `fort {k: […]}` | Schirme an- und abmelden; `k` 0 ist der eigene, 1–31 sind Bots; `ab`: neuer Flug, die Spur beginnt von vorn |
| `rechnet {an}` | gelandet: übernimmt keine Bots mehr |
| `baerte {neu: [[id, x, z, h, umkehr, stufe, takt], …]}` | neue Ablösestellen |
| `funk {text}`, `uhr {c}`, `verlasse` | |

Zurück kommen `runden`, `drin` (alles zum Einsteigen), `piloten`, `flieger`, `fort`, `anteil`, `baerte`, `anfrage`, `anfrageWeg`, `warte`, `absage`, `funk`, `melde`, `uhr`, `vorbei`, `fehler`.

## Lagen (Bytes)

`1`, Anzahl, dann je Schirm 40 Byte (`spiel/js/netz/mitpiloten.js`): Nummer (`Platz·32 + k`), Zeitstempel (10 ms), Ort (cm), Fahrt (cm/s), Lage (Quaternion), Bremsen, Gas,
Gewicht, Füllung links und rechts, Pendeln des Piloten, Merkmale (1 kreist, 2 gelandet, 4 Autopilot, 8 Ohren, 16 B-Stall, 32 verhängt, 64 Rettungsschirm offen), Steigen. Weitergabe: unter 1 km zehnmal, bis 4 km dreimal, weiter weg einmal je Sekunde.

## Zusammenstöße

Jeder Rechner rechnet die Wirkung auf seine eigenen Schirme und behandelt die der anderen als gegeben (`spiel/js/kern/zusammenstoss.js`). Damit beide Seiten dasselbe
erleben, meldet jeder „verhängt“ in den Merkmalen; wer den anderen dann auch nur leicht berührt, verhängt sich ebenfalls. Der Dienst reicht das nur weiter.

## Grenzen

8 Runden, je 16 Leute und 32 Schirme; je Leitung 60 Nachrichten und 60 kB je Sekunde; Namen ohne Steuer- und Sonderzeichen. Gemessen (`last.mjs`): 32 Leute mit 64
Schirmen dicht beieinander brauchen knapp 6 % eines Kerns und 80 MB, je Gerät 12 kB/s.

Umgebung: `PORT`, `HOST`, `GS_HERKUNFT` (erlaubte Seiten, mit Komma getrennt), `GS_PROXY=1` (Adresse aus `X-Forwarded-For`), `GS_RUNDEN`, `GS_PILOTEN`, `GS_FLIEGER`,
`GS_VERBINDUNGEN`, `GS_PRO_ADRESSE`, `GS_RUNDEN_PRO_ADRESSE`, `GS_GNADE`, `GS_LEER`.

## Starten

`npm install && node rundendienst.mjs`, Prüfung mit `node probe.mjs`. Das Spiel sucht den Dienst neben seiner eigenen Adresse unter `…/ws`, auf `localhost` unter Port 8791.
Hinter einem Webserver, zum Beispiel Caddy: `handle /pfad/zum/spiel/ws { reverse_proxy 127.0.0.1:8791 }`. Vorlage für systemd: `gleitschirm-runden.service`.
