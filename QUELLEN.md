# Quellen und Lizenzen fremder Daten

Alles, was hier steht, ist frei nutzbar unter der genannten Lizenz. Im Spiel steht die Nennung im Startbildschirm/Impressum.

## Höhendaten

| Daten | Herausgeber | Lizenz | Nennung | geprüft |
|---|---|---|---|---|
| Digitales Geländemodell (DGM) Österreich, 10 m, `ogd-10m-at.zip` (`dhm_at_lamb_10m_2018.tif`, EPSG:31287), https://gis.ktn.gv.at/OGD/Geographie_Planung/ogd-10m-at.zip | Land Kärnten / Geoland.at | CC BY 4.0 (data.gv.at, Datensatz b5de6975-417b-4320-afdb-eb2a9e2a1dbf) | „Datenquelle: geoland.at / Land Kärnten“ | 26.12.2026 über die Katalog-API von data.gv.at |
| Südtirol Digitales Geländemodell DTM 2,5 m (Laserscan), WCS `https://geoservices9.civis.bz.it/geoserver/ows` Coverage `p_bz-Elevation__DigitalTerrainModel-2.5m` (EPSG:25832); vom Dienst auf 10 m (Fenster der z13-Stufe, `quellen/suedtirol-dgm/<gebiet>-10m.bin`) und 40 m (ganz Südtirol, `provinz-40m.bin`) verkleinert geholt (`werkzeug/suedtirol_dgm.mjs`, 27.12.2026); im Spiel vor Copernicus, am Datenrand über 250 m auf Copernicus übergeblendet | Autonome Provinz Bozen – Südtirol, Landesamt für Landeskartografie und Koordinierung der Geodaten | CC0 1.0 (Datenkatalog data.civis.bz.it, Datensatz `modello-digitale-del-terreno-dtm-25m`: Lizenz und „access_constraints“ beide CC0) | keine Pflicht; im Spiel trotzdem „Geländemodell Südtirol: Autonome Provinz Bozen – Südtirol (CC0)“ | 27.12.2026 CKAN-Schnittstelle und WCS-DescribeCoverage |
| Trentino LiDAR-DTM 2014/2018 (Befliegungen 2013–2015, ergänzt 2018), GeoTIFF-Mosaike 5 m und 10 m (`https://siatservices.provincia.tn.it/stemdata/2014_lidar_dtm5m_tif/2014_2018_dtm_5m_bilinear.tif`, ebenso `…dtm10m_tif/2014_2018_dtm_10m_bilinear.tif`; gekachelt, EPSG:25832); per HTTP-Teilabruf nur das Fenster der Region geholt und auf 10 m (2×2-Mittel, z13-Hülle) bzw. 40 m (4×4-Mittel, z11-Hülle) gemittelt (`werkzeug/trentino_dgm.mjs`, `quellen/trentino-dgm/`, 27.12.2026); im Spiel mit Südtirol zu einem Gitter vereint | Provincia Autonoma di Trento – Servizio Geologico | CC BY 4.0 (Metadatenkatalog siat.provincia.tn.it/geonetwork, Datensätze p_TN:9ea7434a-9f0e-4a50-a813-faaf049ce4fe (5 m) und p_TN:fc5cdf91-708c-403b-8727-361f4ddf534e (10 m): „Creative Commons Attribuzione 4.0 Internazionale“) | „Geländemodell Trentino: Provincia Autonoma di Trento (CC BY 4.0)“ | 27.12.2026 CSW GetRecordById |
| Copernicus DEM GLO-30 (Oberflächenmodell mit Wald und Gebäuden, 30 m), Kacheln N46–N48 × E011–E013 (Kössen), N46–N48 × E009–E010 (Tannheimer Tal, 27.12.2026) N45 × E011–E013 (Hochpustertal, 27.12.2026) und N45–N47 × E014 (Oberes Drautal, 27.12.2026) und N45 × E010 (Region Dolomiten bis Drautal, 27.12.2026), N45 × E009 und N48 × E014 (nur Ränder der 3D-Karte, 28.12.2026), AWS `copernicus-dem-30m`; im Spiel pauschal 7 m abgesenkt (mittlerer Versatz zum DGM) | ESA / Copernicus | frei, Nennung nötig; bei veränderten Daten Hinweis „verändert“ | Wortlaut laut Lizenz Art. 6(b) für veränderte Daten: „produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved“, dazu nach Art. 6(c) der Haftungssatz („The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30“, Übersetzung erlaubt); kein Eindruck amtlicher Billigung (6d) | 26.12.2026 Lizenz-PDF `License-COPDEM-30.pdf` (documentation.dataspace.copernicus.eu) gelesen, Nennung im Spiel angepasst |
| TINITALY 1.1, Geländemodell Italien 10 m (EPSG:32632), WCS `https://tinitaly.pi.ingv.it/TINItaly_1_1/wcs`, in Feldern von 10 × 10 km geholt (`werkzeug/tinitaly_dgm.mjs`, 28.12.2026, `quellen/tinitaly/`); Region Bassano bis Meduno, dort anstelle von Copernicus | INGV (Istituto Nazionale di Geofisica e Vulcanologia) | CC BY 4.0 | „Tarquini S., I. Isola, M. Favalli, A. Battistini, G. Dotta (2023). TINITALY, a digital elevation model of Italy with a 10 meters cell size (Version 1.1). INGV. https://doi.org/10.13127/tinitaly/1.1“ | 28.12.2026 Downloadseite, Beleg `daten/lizenzen/tinitaly-download-2026-12-28.html` |

## Luftbilder

| Daten | Herausgeber | Lizenz | Nennung | geprüft |
|---|---|---|---|---|
| basemap.at Orthofoto (`bmaporthofoto30cm`, Web-Mercator-Kacheln), nur Österreich | basemap.at (österreichische Länder) | CC BY 4.0 | „Datenquelle: basemap.at“ mit Link | Faktenblatt; Kacheln abgerufen 26.12.2026 |
| DOP40 Bayern, WMS `https://geoservices.bayern.de/od/wms/dop/v1/dop40` Ebene `by_dop40c`, EPSG:3857 | Landesamt für Digitalisierung, Breitband und Vermessung (Bayerische Vermessungsverwaltung) | CC BY 4.0 (laut GetCapabilities: „AccessConstraints: CC BY 4.0“, „Fees: kostenfrei“) | „Datenquelle: Bayerische Vermessungsverwaltung – www.geodaten.bayern.de“ | 26.12.2026 GetCapabilities |

| Südtirol Orthofoto 2023 (20 cm), WMS `https://geoservices.buergernetz.bz.it/mapproxy/ows` Ebene `p_bz-Orthoimagery:Aerial-2023-RGB`, EPSG:3857, PNG mit Durchsicht außerhalb Südtirols (Hochpustertal, 27.12.2026) | Autonome Provinz Bozen – Südtirol, Landesamt für Landeskartografie und Koordinierung der Geodaten | im Datenkatalog (data.civis.bz.it, Datensatz `ortofoto-2023`) als CC0 eingetragen, in der Beschreibung und unter „access_constraints“ aber CC BY 4.0 → wir halten uns an CC BY 4.0 | „Orthofoto 2023: Autonome Provinz Bozen – Südtirol“ mit Link | 27.12.2026 CKAN-Schnittstelle des Datenkatalogs und WMS-GetCapabilities (Fees: none, AccessConstraints: none) |
| Trentino Ortofoto PAT 2015 RGB (20 cm), WMS `https://siat.provincia.tn.it/geoserver/stem/ecw-rgb-2015/wms` Ebene `ecw-rgb-2015`, EPSG:3857, JPEG; außerhalb der Provinz weißes Rauschen statt Durchsicht → im Werkzeug mit der OSM-Provinzgrenze maskiert (`werkzeug/grenze.py`, `luftbild.py`), nur Kacheln abgefragt, die die Provinz berühren (Sella/Fassatal, 27.12.2026) | Provincia Autonoma di Trento | CC BY 4.0 (Metadatenkatalog siat.provincia.tn.it/geonetwork, CSW: „Creative Commons Attribuzione 4.0 Internazionale“, „no limitations to public access“) | „Ortofoto 2015: Provincia Autonoma di Trento“ mit Link | 27.12.2026 CSW-Abfrage und WMS-GetCapabilities |
| AGEA Ortofoto Flug 2024 (Veneto) und Flug 2023 (Friaul, wo 2024 fehlt), 20 cm, WMTS `https://geoportale.agea.gov.it/image/rest/services/AgEA/Ortofoto_AgEA_2024/ImageServer/WMTS` (ebenso `…_2023`), EPSG:3857, JPEG; Region Bassano bis Meduno (28.12.2026). **Nicht** über den WMS der Region Veneto holen (dort andere Bedingungen) | AgEA (Agenzia per le Erogazioni in Agricoltura) | CC BY 4.0 (Note legali des Geoportals nennen die GeoTIFF; die Einträge im staatlichen Metadatenkatalog RNDT `agea:OI:ORTOIMMAGINI:m005`/`m006` nennen CC BY 4.0 samt WMTS als Zugang) | „Ortofoto © AgEA 2023/2024, CC BY 4.0, bearbeitet“ | 28.12.2026, Belege `daten/lizenzen/agea-*.json` |
| Sentinel-2 cloudless 2016 (`s2cloudless_3857`, WMTS `tiles.maps.eox.at`), nur für die groben Stufen z11/z12 und die Ränder der 3D-Karte (28.12.2026), farblich an basemap.at angeglichen | EOX IT Services GmbH | CC BY 4.0 (nur der Jahrgang 2016; spätere Jahrgänge CC BY-NC-SA) | „Sentinel-2 cloudless – https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017)“ | 26.12.2026 EOX-Lizenzseite und Ankündigung 2019 |

Bearbeitung (Hinweis nach CC BY 4.0): Farbe aller feinen Luftbilder angeglichen (`werkzeug/farbe.py`); in der feinsten Stufe z15
Gebäude anhand der OSM-Umrisse herausretuschiert und ein leichter Bodenschatten ergänzt (`werkzeug/haeuser_bild.py`, Ausgangsbilder in
`bild-mit-haeusern/`). Im Spiel unter „Quellen“ vermerkt.

## Bodenbedeckung

| Daten | Herausgeber | Lizenz | Nennung | geprüft |
|---|---|---|---|---|
| ESA WorldCover 10 m 2021 v200, Kacheln N45E012 (Kössen, Hochpustertal, Oberes Drautal) und N45E009 (Tannheimer Tal, 27.12.2026; Region Dolomiten bis Drautal braucht beide, `werkzeug/worldcover.mjs` setzt die Ausschnitte zusammen) (`esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/…_N45E012_Map.tif`), nur Ausschnitt des Gebiets per Teilabruf; daraus Waldanteil (Klasse 10) je z15-Kachel (`werkzeug/wald.mjs`) und Klassenkarte der z13-Ausdehnung für die Luftbildfarbe (`werkzeug/bedeckung.mjs`, 27.12.2026) | ESA / WorldCover-Konsortium | CC BY 4.0 | „© ESA WorldCover project / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium“ | 26.12.2026 Download-Seite worldcover2021.esa.int und Zenodo 10.5281/zenodo.7254221 |

## Karten- und Ortsdaten

| Daten | Herausgeber | Lizenz | Nennung |
|---|---|---|---|
| Startplätze, Landeplätze, Gipfel (OpenStreetMap; Tannheimer Tal: Overpass-Abfrage 27.12.2026 nach sport=free_flying, natural=peak, aerialway=station; ebenso Hochpustertal und Oberes Drautal am 27.12.2026; Region Dolomiten bis Drautal 27.12.2026 inkl. Gröden, Kronplatz, Rodeneck/Lüsen, Lienz, Sella/Fassatal (Col Rodella, Passo Sella, Campitello, Canazei) und Seiser Alm) | OpenStreetMap-Mitwirkende | ODbL | „© OpenStreetMap-Mitwirkende“ |
| Gebäudeumrisse (OpenStreetMap; eine Overpass-Abfrage am 26.12.2026, Datenstand 2026-12-26T19:22Z, Rohdaten `quellen/osm/koessen-gebaeude.json`; Tannheimer Tal am 27.12.2026, Datenstand 2026-12-27T10:26Z, `quellen/osm/neunerkoepfle-gebaeude.json`; Hochpustertal 2026-12-27T13:37Z `sillian-gebaeude.json`; Oberes Drautal 2026-12-27T13:55Z `embergeralm-gebaeude.json`; Region Dolomiten bis Drautal je z15-Rechteck eine Abfrage, 2026-12-27T17:50Z (Sella/Fassatal und Seiser Alm am 27.12.2026 abends), `pustertal-gebaeude-<S_W_N_O>.json` nach der Fläche benannt); `werkzeug/haeuser.mjs` → `haus/15/x/y.json`. Diese Kacheln sind eine abgeleitete Datenbank und stehen ebenfalls unter ODbL 1.0; ergänzt um die Dachfarbe je Gebäude aus dem Luftbild (`werkzeug/haeuser_bild.py`, basemap.at bzw. DOP40, CC BY 4.0) | OpenStreetMap-Mitwirkende | ODbL 1.0 | „© OpenStreetMap-Mitwirkende“ mit Link auf openstreetmap.org/copyright (im Spiel unter „Quellen“) |
| Seen und Flüsse (OpenStreetMap: natural=water, waterway=riverbank, landuse=reservoir, waterway=river/canal als Linie; eine Overpass-Abfrage am 26.12.2026 für die gröbste Stufe, Rohdaten `quellen/osm/koessen-wasser.json`, Tannheimer Tal 27.12.2026 `quellen/osm/neunerkoepfle-wasser.json`, ebenso `sillian-wasser.json`, `embergeralm-wasser.json` und `pustertal-wasser.json`); `werkzeug/wasser.py` → `wasser/z/x/y.png` (Wasseranteil, Uferabstand, fließend) und `wasser/index.json` (Pegel aus dem Höhenmodell). Abgeleitete Datenbank, ebenfalls ODbL 1.0 | OpenStreetMap-Mitwirkende | ODbL 1.0 | „© OpenStreetMap-Mitwirkende“ (im Spiel unter „Quellen“) |
| Provinzgrenze Trentino (OpenStreetMap-Relation 45756 „Provincia di Trento“, Overpass 27.12.2026, `quellen/grenzen/trentino.json`, `werkzeug/grenze.py`): nur als Maske für das Trentiner Luftbild, wird nicht ausgeliefert | OpenStreetMap-Mitwirkende | ODbL 1.0 | „© OpenStreetMap-Mitwirkende“ (im Spiel unter „Quellen“) |
| Bodentextur `spiel/texturen/boden.jpg` (nur Helligkeit, großräumig ausgeglichen; `werkzeug/bodentextur.py`) aus Poly Haven „Leafy Grass“ und „Rock Face 03“ (Kopie aus der Drachenwacht, dort seit 19.12.2026 im Einsatz) | Poly Haven | CC0 | keine Pflicht; im Spiel trotzdem genannt |

## Schirmdaten (technische Kennwerte)

Fläche, Streckung, Zellenzahl, Gewicht und Gewichtsbereich der nachgebildeten Schirme stehen auf den Seiten der Hersteller, Angaben zum
Verhalten in den veröffentlichten Prüfberichten nach EN 926-2 (abgerufen 27./28.12.2026). Übernommen sind nur einzelne Zahlen, keine Texte, Bilder,
Logos oder Muster; Farben und Formen im Spiel sind eigene. Alle Namen gehören ihren Herstellern, keiner hat mitgewirkt oder geprüft.

| Hersteller | Schirme | Seite |
|---|---|---|
| Ozone | Moxie, Buzz Z7, Rush 6, Photon, Zeno 2, Enzo 3 | https://flyozone.com/paragliders/products/gliders/ |
| Niviuk | Koyot 6, Ikuma 3, Artik 7 P, Artik R 2 | https://niviuk.com/en/ |
| BGD | Magic 2, Base 2, Lynx 2 | https://www.flybgd.com/en/paragliders/ |
| Advance | Epsilon DLS, Iota DLS, Sigma DLS | https://www.advance.swiss/en/products/paragliders/ |
| Gin | Evora, Bonanza 3, Leopard, Boomerang 12 | https://www.gingliders.com/en/paragliders/ |
| Nova | Codex (Handbuch und DHV-Prüfbericht) | https://www.nova.eu/de/gleitschirme/codex |

Prüfberichte: https://para-test.com (Moxie L, Buzz Z7 L, Rush 6 L, Iota 3 DLS 27, Sigma 12 DLS 26, Artik 7 P 26, Artik R 2 25, Zeno 2 ML). Tests mit
gemessenen Geschwindigkeiten: https://xcmag.com/gear-guide/paraglider-reviews/ und https://ziadbassil.blogspot.com. Fehlende Werte sind nach Klasse
geschätzt.

