# Physik

Was gerechnet wird, woran es geeicht ist und wo geschätzt wurde.

## Schirm

Dateien: `spiel/js/kern/flugmodell.js`, `schirm-daten.js`, `mathe.js`.

Starrer Körper aus Schirm und Pilot. Die Kappe ist ein Bogen aus 24 Stücken mit eigener Anströmung, Polare, Bremse und Füllung;
die induzierte Strömung kommt aus einer diskreten Traglinie (Wirbel an den Stücksgrenzen). Eingeschlossene Luft und Scheinmasse
stecken in der Massenmatrix.

Eichstand der Nachbildung „C-Schirm, Streckung 6,1“ mit 110 kg Startgewicht:

| | Modell | Vergleich |
|---|---|---|
| Trimm | 39,0 km/h, 1,04 m/s, Gleitzahl 10,4 | 39 km/h (Hersteller), Gleitzahl ≈ 10,3 |
| geringstes Sinken | 1,03 m/s bei 20 % Bremse | ≈ 1,05 m/s (Annahme) |
| Vollgas | 55,2 km/h, 1,90 m/s | 55 km/h (Hersteller) |
| Kurven | 50 % innen: 25 s je Kreis | echter Flug: 24–28 s |
| Ohren (27 % Fläche) | ≈ 2,2 m/s Sinken, mit Vollgas 2,8 | Erfahrung 2,5–3,5 m/s |
| flach fallend, Bremse los | fliegt nach 2–3 s wieder an | EN 926-2: Sackflug endet von selbst |

Bekannte Schwächen des starren Körpers: Nach einem Klapper schiebt der Schirm, statt mit Schräglage um die Kurve zu fliegen; beim
Ausleiten aus dem Fullstall taucht das ganze System ab statt nur der Kappe; Gewichtsverlagerung allein dreht zu schwach.

### Quellen

- Sheldahl & Klimas 1981, Sandia SAND80-2114: Profilbeiwerte über 0–180° (Tangentialkraft im Abriss → Nasensog)
- Slegers & Costello 2005, J. Guidance 28(4), Tab. 2: Cn_r = −0,085, Cl_p = −0,052 (Gleitfallschirm, Flugdaten)
- Zhao, Tao, Sun, Sun 2023, Automatika 64(2), 291–303, Tab. 1: Cn_r = −0,012, Cl_p = −0,08
- Belloc 2015, J. Aircraft 52(2), Windkanal eines steifen Gleitschirm-Referenzflügels; ausgewertet in Heatwole, „glidersim“, Kap. 9
- Lissaman & Brown 1993: Scheinmasse von Gleitfallschirmen

## Luft

Datei: `spiel/js/kern/atmosphaere.js`. Die Annahmen stehen dort im Kopf.

- Grundwind mit logarithmischem Bodenprofil, Hangaufwind aus der Umströmung des Geländes, im Lee gedämpfter Abwind mit Turbulenz
- Thermik: Auslöser auf sonnigen, gewölbten Geländeformen, Stärke aus dem fühlbaren Wärmestrom über die
  Konvektionsgeschwindigkeit nach Deardorff, Querschnitt nach Allen 2006 (NASA), über Schnee fast keine
