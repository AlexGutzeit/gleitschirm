// haupt.js – Gleitschirm-Simulation: Laden, Startmenü, Hauptschleife (Physik mit festem Schritt, Zeichnen je Bild), Anzeige.
import * as THREE from "../vendor/three.module.js";
import { Hoehen } from "./kern/gelaende-daten.js";
import { Verbund } from "./kern/verbund.js";
import { sonnenstand, utcVersatz } from "./kern/sonne.js";
import { schneeGrenze, schneeVersatz, vegetation, baumSchnee, eisGrenze } from "./kern/jahreszeit.js";
import { Luftdaten, tagUm } from "./kern/luft/umgebung.js";
import { regionalText } from "./kern/luft/regional.js";
import { baueAtmosphaere } from "./kern/atmosphaere.js";
import { SCHIRME, STANDARD_SCHIRM, pilotFuer } from "./kern/schirm-daten.js";
import { baueSchirm, startZustand, schritt, messwerte, naesse } from "./kern/flugmodell.js";
import { wirfRetter } from "./kern/rettung.js";
import { lageWinkel, dreh, drehZurueck, v } from "./kern/mathe.js";
import { abruf, netz, setzeWeiche } from "./welt/abruf.js";
import { vorrat } from "./welt/vorrat.js";
import { Geladen, installiereOhneNetz, richteStartOhneNetzEin } from "./ohnenetz.js";
import { Gelaende } from "./welt/gelaende.js";
import { Himmel } from "./welt/himmel.js";
import { Schirm3D } from "./welt/schirm3d.js";
import { ladeFigur } from "./welt/pilotfigur.js";
import { baueMitflieger } from "./kern/mitflieger.js";
import { baueAutopilot } from "./kern/autopilot.js"; import { klapperArt } from "./kern/stoerung.js";
import { Mitflieger3D } from "./welt/mitflieger3d.js";
import { Wald } from "./welt/wald.js";
import { vonVorn } from "./welt/tiefe.js";
import { Haeuser } from "./welt/haeuser.js";
import { Bauwerke } from "./welt/bauwerke.js";
import { Werke, schirmPunkte } from "./kern/bauwerke.js"; import { Umfeld, freihalten } from "./kern/umfeld.js";
import { Leitungen, schirmMass, ARTEN } from "./kern/leitungen.js";
import { Leitungsbild } from "./welt/leitungen.js";
import { Wolken } from "./welt/wolken.js";
import { Wetterbild } from "./welt/wetterbild.js";
import { Spiegel } from "./welt/spiegel.js";
import { Steuerung } from "./steuerung.js";
import { Kamera } from "./kamera.js";
import { Bordcomputer } from "./instrument.js";
import { Ton } from "./ton.js";
import { heim, installiereZurueck } from "./zurueck.js";
import { Tonregler, tonstand } from "./tonregler.js";
import { Empfindlichkeit } from "./empfindlich.js";
import { Klangorte } from "./welt/klangorte.js";
import { Windsaecke } from "./welt/windsack.js";
import { Bergschatten } from "./welt/bergschatten.js";
import { Schlagschatten } from "./welt/schlagschatten.js";
import { setzeSchirmSchatten } from "./welt/schirmschatten.js";
import { Nachbild } from "./welt/nachbild.js";
import { Grafik, grafikstand } from "./grafik.js";
import { Karte3D, vorschauPunkt } from "./karte3d.js";
import { Betrachter } from "./betrachter.js";
import { Flugplan, zielText } from "./planung.js";
import { Bordkarte } from "./bordkarte.js";
import { Flugschreiber, schreibeIGC, werteAus } from "./kern/flugdatei.js";
import { Flugspeicher, dateiname, ladeHerunter } from "./flugspeicher.js";
import { Runde } from "./netz/runde.js"; import { Rundenkarte } from "./netz/rundenkarte.js";
import { installiereAktuell } from "./aktuell.js";
import { installierePlatz, istVoll } from "./platz.js";
import { installiereVollbild } from "./vollbild.js";
import { zeichneTag, kennzeiten, steigwert, hangluft, wolkenArt, echtText, vorhersageText } from "./wetterbericht.js";
import { windprofil, zeichneProfil, profilText, scherung } from "./windprofil.js";
import { Startwindtafel, startwind, startbar, aufHoehe } from "./kern/startwind.js";
import { EchtesWetter } from "./kern/wetter/echt.js"; import { ERSTER_TAG } from "./kern/wetter/messraster.js"; import { holeWetter, holeSonden } from "./wetterabruf.js";

const $ = (id) => document.getElementById(id);
const DT = 1 / 150;
const parameter = new URLSearchParams(location.search);
// Gebiet: ?gebiet=… oder zuletzt gewählt (Menü lädt die Seite mit dem neuen Gebiet neu)
const GEBIETE = { koessen: "Kössen und Chiemgau (Unterberghorn, Hochries, Kampenwand, Hochfelln)", allgaeu: "Allgäu und Ammergau (Oberstdorf, Neunerköpfle, Tegelberg, Garmisch)",
  vorarlberg: "Vorarlberg und Alpstein (Andelsbuch, Bezau, Diedamskopf, Pfänder, Schnifis, Ebenalp, Hoher Kasten)",
  zentralschweiz: "Zentralschweiz und Glarnerland (Rotenflue, Stoos, Hoch-Ybrig, Andermatt, Disentis, Flims, Braunwald, Amden)",
  bernina: "Oberengadin, Bernina und Veltlin (Muottas Muragl, Corvatsch, Diavolezza, Livigno, Savognin, Puschlav, Sondrio, Comer See Nord)",
  tessin: "Tessin, Lago Maggiore und Comer See (Bellinzona, Locarno, Monte Tamaro, Monte Lema, Monte Generoso, Misox, Laveno, Cornizzolo)",
  bergamo: "Bergamasker Alpen und Iseosee (Valcava, Linzone, Presolana, Monte Farno, Bobbio, Monte Guglielmo, Brescia)",
  ennstal: "Ennstal, Pyhrn-Priel und Gesäuse (Hinterstoder, Rosenau, Micheldorf, Kaiserau, Lachtal, Sandkogel, Pöls)",
  tauern: "Innsbruck bis Gastein (Nordkette, Stubai, Oetz, Zillertal, Gerlos, Gastein, Lungau)",
  meran: "Davos bis Meran (Klosters, Unterengadin, Reschen, Vinschgau, Sölden, Passeier, Sterzing)",
  gardasee: "Gardasee und westliches Trentino (Malcesine, Monte Baldo, Etschtal, Molveno, Paganella, Val di Sole)",
  kaernten: "Kärnten und Karawanken (Gerlitzen, Ossiacher See, Wörthersee, Dobratsch, Karawanken)",
  julisch: "Julische Alpen bis Ljubljana (Stol, Tolmin, Bohinj, Bled, Lijak, Krvavec)",
  tegernsee: "Isarwinkel bis Achensee (Brauneck, Blomberg, Tegernsee, Wallberg, Sudelfeld, Rofan)",
  salzburg: "Salzburger Land bis Dachstein (Gaisberg, Bischling, Schmittenhöhe, Zwölferhorn, Loser, Krippenstein, Planai)",
  pustertal: "Dolomiten bis Drautal (Gröden, Sella, Kronplatz, Sillian, Lienz, Emberger Alm)",
  grappa: "Bassano bis Meduno (Semonzo, Monte Grappa, Feltre, Belluno, Aviano, Gemona)" };
// frühere Einzelgebiete gehören jetzt zur durchfliegbaren Region: alte Links und die gemerkte Wahl führen dorthin, zum passenden Startplatz
const FRUEHER = { neunerkoepfle: ["allgaeu", "Neunerköpfle"], sillian: ["pustertal", "Thurntaler"], embergeralm: ["pustertal", "Emberger"] };
const GEBIET_ROH = [parameter.get("gebiet"), localStorage.getItem("gleitschirm.gebiet"), "koessen"].find((g) => g && (g in GEBIETE || g in FRUEHER));
const GEBIET = FRUEHER[GEBIET_ROH]?.[0] ?? GEBIET_ROH;
if (FRUEHER[GEBIET_ROH] && localStorage.getItem("gleitschirm.gebiet") === GEBIET_ROH) localStorage.setItem("gleitschirm.gebiet", GEBIET);
const BASIS = parameter.get("daten") || `kacheln/${GEBIET}/`;
const JAHR = 2026;
const TEST = parameter.has("test");        // Prüfskripte: kein Mausfang, keine Pause beim Verlust

addEventListener("error", (e) => { $("fehler").hidden = false; $("fehler").textContent = `Fehler: ${e.message}\n${e.filename}:${e.lineno}`; });
addEventListener("unhandledrejection", (e) => { $("fehler").hidden = false; $("fehler").textContent = `Fehler: ${e.reason?.message || e.reason}`; });

let flug = null;           // laufender Flug: { z, atmo, e, start, ... }
let laeuft = false, pausiert = false, karteImFlug = false;

// ------------------------------------------------------------------ Grundgerüst
const flaeche = $("flaeche");
const istTouch = matchMedia("(pointer: coarse)").matches;
if (istTouch) document.body.classList.add("touch");
// Grafikstufe: gemerkt oder ?grafik=niedrig … extrem (zum Prüfen); ?festQ hält die Automatik an
const grafikWahl = grafikstand(JSON.parse(localStorage.getItem("gleitschirm.einst") || "{}").grafik), grafikZwang = parameter.get("grafik");
const renderer = new THREE.WebGLRenderer({ canvas: flaeche, antialias: false, logarithmicDepthBuffer: true, powerPreference: "high-performance" });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setOpaqueSort(vonVorn);   // von vorn nach hinten: Verdecktes wird übersprungen
// Tonwert: bis 0,55 unverändert, darüber weiche Schulter statt hartem Abschneiden (Kalkfels in der Sonne, Wolken, Schnee behalten
// Zeichnung). Verhältnis der Farben bleibt, nur sehr Helles bleicht etwas aus. ?ton=aus zum Vergleichen.
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace("vec3 CustomToneMapping( vec3 color ) { return color; }", `vec3 CustomToneMapping( vec3 color ) {
  float m = max( color.r, max( color.g, color.b ) ); if ( m <= 0.55 ) return color;
  float n = 0.55 + 0.45 * ( 1.0 - exp( - ( m - 0.55 ) / 0.45 ) );
  return mix( color * ( n / m ), vec3( n ), 0.25 * smoothstep( 0.9, 2.2, m ) );
}`);
if (!location.search.includes("ton=aus")) renderer.toneMapping = THREE.CustomToneMapping;
const szene = new THREE.Scene();
const kamera = new Kamera(innerWidth / innerHeight);
function groesse() { renderer.setSize(innerWidth, innerHeight, false); kamera.kam.aspect = innerWidth / innerHeight; kamera.kam.updateProjectionMatrix(); }
addEventListener("resize", groesse); groesse();

const himmel = new Himmel(szene);
const gebiet = await abruf(BASIS + "gebiet.json", "json");
// Alle Gebiete gehören zur selben Welt (kern/verbund.js): Man fliegt einfach hinüber, dazwischen liegt grobes Gelände. Geladen wird nur, was
// in Sichtweite ist. Fehlt ein Gebiet (Ordner nicht da), geht es ohne.
const nachbarn = parameter.has("daten") || parameter.has("allein") ? [] : await Promise.all(Object.keys(GEBIETE).filter((n) => n !== GEBIET).map(async (n) => {
  const g = await abruf(`kacheln/${n}/gebiet.json`, "json").catch(() => null); return g && { ordner: `kacheln/${n}/`, gebiet: g }; }));
const verbund = new Verbund([{ ordner: BASIS, gebiet }, ...nachbarn.filter(Boolean)]);
setzeWeiche((url) => verbund.weiche(url));
const wasser = verbund.wasserIndex((url) => abruf(url, "json"));
const holen = (pfad) => abruf(BASIS + pfad).then((b) => { if (!b) throw Object.assign(new Error(`${pfad} gibt es nicht`), { gibtEsNicht: true }); return b; });
const H = new Hoehen({ ...gebiet, stufen: verbund.stufen }, holen), geladen = new Geladen(H, BASIS);
const luftdaten = new Luftdaten(H, holen, verbund.gebiete.map((g) => (pfad) => abruf(g.ordner + pfad)));     // Bodenwärme und Talachsen für die Luft
const figurBereit = ladeFigur();                                    // Pilotenfigur (0,4 MB) läuft nebenher; gebraucht wird sie erst beim Losfliegen
const gelaende = new Gelaende(szene, H, renderer, himmel.licht, { basis: BASIS, wasser });
const umfeld = new Umfeld(H), steht = (x, z, r) => umfeld.obenBei(x, z, r);      // Bäume und Häuser, wie sie im Bild stehen, als Hindernisse
const haeuser = new Haeuser(szene, H, himmel.licht, { basis: BASIS, umfeld });
const bauwerke = new Bauwerke(haeuser.gruppe, H, himmel.licht), werke = new Werke(H);      // Neuschwanstein und andere: weithin sichtbar und fest
for (const g of verbund.gebiete) if (g.gebiet.bauwerke?.length) abruf(`${g.ordner}bauwerke.json`, "json").then((d) => { bauwerke.dazu(d); werke.dazu(d); }).catch((e) => console.warn("Bauwerke", g.ordner, e));
renderer.domElement.addEventListener("webglcontextrestored", () => gelaende.neuLaden());
// Freileitungen, Seilbahnen, Zäune: Hindernisse für alle, die fliegen, und ihr Bild
const leitungsKacheln = verbund.leitungsIndex((url) => abruf(url, "json"));
const leitungen = new Leitungen(H, async (pfad) => ((await leitungsKacheln).has(pfad.slice(11, -5)) ? abruf(BASIS + pfad, "json") : null));
const leitungsbild = new Leitungsbild(szene, H, himmel.licht, leitungen), hindernis = (x, z, r) => Math.max(leitungen.obenBei(x, z, r), werke.obenBei(x, z, r));
const wald = new Wald(szene, H, himmel.licht, { basis: BASIS, haeuser, leitungen, umfeld, frei: freihalten(H, verbund.gebiete.flatMap((g) => g.gebiet.startplaetze || []), verbund.landeplaetze), wasserU: gelaende.wasserU });
const steuerung = new Steuerung(flaeche);
const bord = new Bordcomputer();
const ton = new Ton(new Klangorte(H, BASIS, wasser), H);
// Schirm: im Menü wählbar; Flugmodell und 3D-Modell werden beim Losfliegen gebaut, wenn sich Schirm oder Gewicht geändert haben
let S = null, schirm3d = null, schirmWahl = "";
function nimmSchirm(id, gewicht) {
  const d = SCHIRME[id] || SCHIRME[STANDARD_SCHIRM], pilot = pilotFuer(d, gewicht), key = `${d.name}|${pilot.startgewicht}`;
  if (key === schirmWahl) return;
  schirm3d?.entferne();
  schirmWahl = key; S = baueSchirm(d, pilot); S.mass = schirmMass(S); S.punkte = schirmPunkte(S); schirm3d = new Schirm3D(szene, S, himmel.licht); schirm3d.gruppe.visible = false;
}
const wolken = new Wolken(szene, renderer, himmel.licht, { hoehen: H, max: 14000 });
const windsaecke = new Windsaecke(szene, H, verbund.landeplaetze);
const wetterbild = new Wetterbild(szene, himmel, wolken, H);      // Regen, Nebel in Wolken, Blitze
const mitflieger3d = new Mitflieger3D(szene, himmel.licht);
// Spiegelbild für Seen und Flüsse (zweiter Durchgang; Größe je nach Grafikstufe)
const spiegel = new Spiegel(renderer, gelaende.wasserU);
spiegel.vorher = (h) => gelaende.unterWasser(h); spiegel.tausche = (an) => gelaende.spiegelFassung(an);
spiegel.ausblenden = [wald.fern, mitflieger3d.gruppe, wetterbild.tropfen, wetterbild.dunst];   // Bäume in der Fernform fehlen im Spiegelbild (das Luftbild zeigt den Wald dort ohnehin dunkel)

// Licht: Bergschatten und Himmelsanteil aus den Höhendaten, Schlagschatten von Bäumen und Häusern, Nachbearbeitung
const bergschatten = new Bergschatten(H, himmel.licht);
const schlag = new Schlagschatten(renderer, himmel.licht, [wald.gruppe, haeuser.gruppe]);
const nachbild = new Nachbild(renderer, himmel.licht);

// Startplätze mit Höhe und Startrichtung: bergab nach dem Gelände; nennt die Quelle eine Himmelsrichtung (gebiet.json „richtung“), bleibt
// die Startrichtung höchstens 35° neben ihr – auf Kuppen und schmalen Rücken zeigt das örtliche Gefälle sonst leicht zur falschen Seite
const SEKTOR = { N: 0, NO: 45, O: 90, SO: 135, S: 180, SW: 225, W: 270, NW: 315 };
const platzListe = (g) => (verbund.gebiete.find((q) => q.ordner === (g === GEBIET ? BASIS : `kacheln/${g}/`))?.gebiet.startplaetze ?? []).map((s) => ({ ...s, sektor: SEKTOR[s.richtung], richtung: SEKTOR[s.richtung], welt: H.geoZuWelt(s.lat, s.lon) }));
// Gebiet, aus dem die Startplätze im Menü stammen: das der Welt, nur in einer Runde darf es ein anderes sein (nimmStartGebiet)
let startGebiet = GEBIET; const startplaetze = platzListe(GEBIET);

// ------------------------------------------------------------------ Menü
const einst = JSON.parse(localStorage.getItem("gleitschirm.einst") || "{}");
for (const [id, k] of [["wMonat", "monat"], ["wZeit", "zeit"], ["wRichtung", "windaus"], ["wWind", "wind"], ["wThermik", "thermik"], ["wLabil", "labil"], ["wSicht", "sicht"], ["wPiloten", "piloten"], ["wStrecke", "strecke"], ["wArt", "wetterart"]])
  if (einst[k] != null) $(id).value = einst[k];
// alphabetisch (bis zu 31 Plätze), vorgewählt bleibt der erste der Gebietsdatei
const fuelleStart = (nr = 0) => { $("wStart").textContent = ""; startplaetze.map((s, i) => [s.name, i]).sort((a, b) => a[0].localeCompare(b[0], "de", { numeric: true })).forEach(([name, i]) => { const o = document.createElement("option"); o.value = i; o.textContent = name; $("wStart").append(o); }); $("wStart").value = nr < startplaetze.length ? nr : 0; }; fuelleStart();
const startFrueher = FRUEHER[GEBIET_ROH] ? startplaetze.findIndex((s) => s.name.includes(FRUEHER[GEBIET_ROH][1])) : -1;
const startGemerkt = startFrueher >= 0 ? startFrueher : einst.startJe?.[GEBIET] ?? (GEBIET === "koessen" ? einst.start : null);
if (startGemerkt != null && startGemerkt < startplaetze.length) $("wStart").value = startGemerkt;
// Schirme nach Klassen, darunter die Drachen aus der Drachenwacht: ein Spaß neben der Simulation, ohne Thermik quer durch die Alpen
const DRACHEN = { "drache-feuer": { name: "Feuerdrache", art: "feuer", speit: "speit Feuer" }, "drache-wasser": { name: "Wasserdrache", art: "wasser", speit: "speit Wasser" } };
{
  const gruppen = new Map();
  for (const [id, d] of Object.entries(SCHIRME)) {
    if (!gruppen.has(d.gruppe)) { const g = document.createElement("optgroup"); g.label = d.gruppe; gruppen.set(d.gruppe, g); $("wSchirm").append(g); }
    const o = document.createElement("option"); o.value = id; o.textContent = d.name; gruppen.get(d.gruppe).append(o);
  }
  const g = document.createElement("optgroup"); g.label = "Drachen (nur zum Spaß)"; for (const [id, d] of Object.entries(DRACHEN)) { const o = document.createElement("option"); o.value = id; o.textContent = d.name; g.append(o); } $("wSchirm").append(g);
  $("wSchirm").value = SCHIRME[einst.schirm] || DRACHEN[einst.schirm] ? einst.schirm : STANDARD_SCHIRM;
  if (einst.gewicht != null) $("wGewicht").value = einst.gewicht;
}
// Regler auf den zugelassenen Bereich des Schirms; das eigene Gewicht bleibt gemerkt, auch wenn ein Schirm es gerade nicht zulässt
let meinGewicht = +$("wGewicht").value, meinSchirm = SCHIRME[einst.gleiter] ? einst.gleiter : STANDARD_SCHIRM;      // meinSchirm: der letzte Gleitschirm, falls gerade ein Drache gewählt ist
function zeigeSchirm() {
  const D = DRACHEN[$("wSchirm").value]; $("wGewicht").disabled = $("wStrecke").disabled = !!D; if (!$("losfliegen").disabled) $("zuschauen").disabled = !!D; if (!D) meinSchirm = $("wSchirm").value;
  if (D) { $("gewichtText").textContent = "–"; $("schirmInfo").innerHTML = `<b>${D.name}</b> · fliegt aus eigener Kraft, bis 345 km/h · ${D.speit}<br>Der Wind versetzt ihn, im Aufwind kreist er mit stillen Flügeln wie ein Adler<span class="grau">Kein Autopilot, kein Eintrag im Flugbuch. Bedienung unten unter „Steuerung“.</span>`; return; }
  const d = SCHIRME[$("wSchirm").value], r = $("wGewicht"), g = pilotFuer(d, meinGewicht).startgewicht;
  [r.min, r.max] = d.startgewicht; r.value = g; $("gewichtText").textContent = `${g} kg`;
  const z = (x, n = 1) => x.toFixed(n).replace(".", ",");
  $("schirmInfo").innerHTML = `<b>${d.klasse}</b> · ${d.flaecheFlach.toFixed(1).replace(".", ",")} m² · Streckung ${z(d.streckungFlach)} · ${d.leinen === 2 ? "Zweileiner" : d.leinen === 2.5 ? "2,5-Leiner" : "Dreileiner"} · zugelassen ${d.startgewicht[0]}–${d.startgewicht[1]} kg<br>`
    + `im Spiel: Trimm ${d.ziel.trimm} · Vollgas ${d.ziel.vollgas} km/h · Gleitzahl ${z(d.ziel.gleiten)}<span class="grau">${d.art || ""}</span>`;
}
$("wSchirm").addEventListener("input", zeigeSchirm);
$("wGewicht").addEventListener("input", () => { meinGewicht = +$("wGewicht").value; zeigeSchirm(); });
zeigeSchirm();
// Gebietswahl und Überschrift
for (const [k, n] of Object.entries(GEBIETE)) { const o = document.createElement("option"); o.value = k; o.textContent = n; $("wGebiet").append(o); }
$("wGebiet").value = GEBIET;
$("wGebiet").addEventListener("change", () => {
  if (runde?.drin) return void nimmStartGebiet($("wGebiet").value);
  localStorage.setItem("gleitschirm.gebiet", $("wGebiet").value);
  const u = new URL(location.href); if (u.searchParams.has("gebiet")) u.searchParams.set("gebiet", $("wGebiet").value);
  $("losfliegen").disabled = true; $("losfliegen").textContent = "Gebiet wird geladen …";
  location.href = u.href;
});
// 3D-Karte: alle Gebiete als schwebende Insel; ein Platz in einem anderen Gebiet lädt dieses gleich mit dem gewählten Start
const karte = new Karte3D({ feld: $("karte"), renderer, nachbild, verbund, geladen, touch: istTouch, get gebiet() { return startGebiet; }, ort: (lat, lon) => ortWort(H.geoZuWelt(lat, lon)), start: () => +$("wStart").value || 0, get begleiter() { return runde?.drin ? rundenkarte : null; }, wind: () => startwetter(),
  tag: () => { const { sonne, schnee } = wetterAus(leseMenue()); return { sonne, schnee, gruen: vegetation(leseMenue().monat) }; },
  nimm: (g, nr) => {
    if (g === startGebiet) { $("wStart").value = nr; $("wStart").dispatchEvent(new Event("input", { bubbles: true })); return; } if (runde?.drin) return void nimmStartGebiet(g, nr);
    leseMenue(); const e = JSON.parse(localStorage.getItem("gleitschirm.einst") || "{}"); e.startJe = { ...e.startJe, [g]: nr }; localStorage.setItem("gleitschirm.einst", JSON.stringify(e));
    $("wGebiet").value = g; $("wGebiet").dispatchEvent(new Event("change"));
  } });
$("karteAuf").onclick = () => karte.oeffne();
// Flugbuch: gespeicherte Flüge und IGC-Dateien ansehen und vergleichen; aus dem Menü oder nach der Landung
const speicher = new Flugspeicher();
const betrachter = new Betrachter({ feld: $("flugbuch"), karte, speicher, touch: istTouch, orte: verbund.gebiete.flatMap((g) => g.gebiet.startplaetze), zu: () => { if (flug?.gelandet) pause(true, ...flug.tafel); else zaehleFluege(); } });
async function zaehleFluege() { const n = (await speicher.liste().catch(() => [])).length; $("buchZahl").textContent = n ? `${n === 1 ? "Ein Flug" : `${n} Flüge`} · ansehen, vergleichen, IGC laden` : "Flüge ansehen und vergleichen, IGC-Dateien laden"; }
$("buchAuf").onclick = () => betrachter.oeffne(); zaehleFluege();
const zeigeVorschau = () => vorschauPunkt($("karteAuf"), $("karteAufPunkt"), startGebiet, +$("wStart").value || 0);
zeigeVorschau(); $("wStart").addEventListener("input", zeigeVorschau); addEventListener("resize", zeigeVorschau);
function zeigeTitel() { const g = verbund.gebiete.find((q) => q.ordner === `kacheln/${startGebiet}/`)?.gebiet ?? gebiet; $("gebietTitel").textContent = `${g.name} · ${g.untertitel || g.startplaetze[0]?.name || ""}`; document.title = `Gleitschirm – ${g.name}`; } zeigeTitel();
// Sonne am Ort: Zwischen dem Tessin und dem Ennstal liegen 22 Minuten Sonnenzeit
const sonneAn = (p, e, stunde) => { const g = H.weltZuGeo(p.x, p.z), { jahr, monat, tag } = tagVon(e); return sonnenstand(g.lat, g.lon, jahr, monat, tag, stunde); };
const uhr = (h) => { const m = Math.floor(h * 60 + 1e-6); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`; };
const RICHTUNG = ["Nord", "Nordost", "Ost", "Südost", "Süd", "Südwest", "West", "Nordwest"];
const himmelsrichtung = (g) => RICHTUNG[Math.round(((g % 360) + 360) % 360 / 45) % 8];

// Lautstärken (Vario, Umgebung): Regler im Startmenü und in der Pause
const tonregler = new Tonregler(ton, tonstand(einst.tonstand, einst.ton), { orte: [$("tonMenue"), $("tonPause")],
  merke: (s) => { const e = JSON.parse(localStorage.getItem("gleitschirm.einst") || "{}"); delete e.ton; e.tonstand = s; localStorage.setItem("gleitschirm.einst", JSON.stringify(e)); } });

// Empfindlichkeit der Bremsen für Maus und Daumen
const empfindlich = new Empfindlichkeit(steuerung, einst.empfindlich, { orte: [$("steuerMenue"), $("steuerPause")], touch: istTouch, merke: (s) => { const e = JSON.parse(localStorage.getItem("gleitschirm.einst") || "{}"); e.empfindlich = s; localStorage.setItem("gleitschirm.einst", JSON.stringify(e)); } });

// Grafikstufe: Auswahl im Startmenü und in der Pause, sonst Automatik
const grafik = new Grafik({ renderer, gelaende, wald, haeuser, bauwerke, wolken, spiegel, schlag, nachbild, groesse, ohneSpiegel: parameter.has("ohneSpiegel") }, grafikWahl, { touch: istTouch, zwang: grafikZwang, fest: parameter.has("festQ"),
  orte: [$("grafikMenue"), $("grafikPause")], merke: (s) => { const e = JSON.parse(localStorage.getItem("gleitschirm.einst") || "{}"); e.grafik = s; localStorage.setItem("gleitschirm.einst", JSON.stringify(e)); } });

// Windrichtung (woher): „passend zum Startplatz“ = genau von vorn auf den Starthang (Startrichtung aus dem Gelände), sonst die gewählte
function windAus(start) {
  const w = $("wRichtung").value;
  return w === "auto" ? Math.round((startplaetze[start]?.richtung ?? 315) / 5) * 5 % 360 : +w;
}
// Der Zeitregler endet mit dem Tageslicht des Monats (höchstens 19:30 Uhr), eine spätere Wahl rutscht mit
const letzteZeit = {};
function begrenzeZeit(monat) {
  letzteZeit[monat] ??= (() => { let h = 19.5; while (h > 12 && sonnenstand(gebiet.ursprung.lat, gebiet.ursprung.lon, JAHR, monat, 15, h).hoehe < -1) h -= 0.25; return h; })();
  if (+$("wZeit").max !== letzteZeit[monat]) $("wZeit").max = letzteZeit[monat];
}
// Runde mit Freunden (netz/runde.js): Uhrzeit und Wetter gelten für alle und kommen vom Rundendienst
let runde = null;
const WETTERFELDER = ["wArt", "wTag", "wMonat", "wZeit", "wRichtung", "wWind", "wThermik", "wLabil", "wPiloten"];
// Echtes Wetter eines Tages: gestern ist der letzte vollständige Tag
const tagText = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`, zerlege = (t) => { const [jahr, m, tag] = t.split("-").map(Number); return { jahr, monat: m - 1, tag }; };
// Heute und morgen: bis zur laufenden Stunde gemessen, danach die Vorhersage (kern/wetter/vorhersage.js)
const TAGE = { heute: 0, morgen: 1 }, inTagen = (n) => { const d = new Date(); return tagText(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12)); }, vorhersagetag = (e) => e.datum > gestern();
const gestern = () => inTagen(-1), ersterTag = tagText(new Date(ERSTER_TAG[0], ERSTER_TAG[1], ERSTER_TAG[2]));
$("wTag").min = ersterTag; $("wTag").max = gestern(); $("wTag").value = einst.datum >= ersterTag && einst.datum <= gestern() ? einst.datum : gestern(); if (!$("wArt").value) $("wArt").value = "selbst";
/** gewählter Tag „2026-06-20“, oder "" bei eingestelltem Wetter */
let letzterTag = $("wTag").value; const datumWahl = () => { const a = $("wArt").value; if (a in TAGE) return inTagen(TAGE[a]); if (a !== "echt") return ""; const t = $("wTag").value; if (t >= ersterTag && t <= gestern()) letzterTag = t; return letzterTag; };      // beim Tippen ist das Feld kurz leer: Dann gilt der vorige Tag
function zeigeWetterfelder() { const a = $("wArt").value, echt = a !== "selbst"; $("wTag").max = gestern(); $("wTag").parentElement.hidden = a !== "echt"; for (const id of ["wMonat", "wRichtung", "wWind", "wThermik", "wLabil"]) $(id).closest("label").hidden = echt; }
zeigeWetterfelder(); $("wArt").addEventListener("input", zeigeWetterfelder);
/** Tag des Flugs: der gewählte, sonst die Monatsmitte */
const tagVon = (e) => (e.datum ? zerlege(e.datum) : { jahr: JAHR, monat: e.monat, tag: 15 });
const tagWort = (e) => { const { jahr, monat, tag } = tagVon(e), n = Object.keys(TAGE).find((k) => e.datum === inTagen(TAGE[k])); return (n ? `${n}, ` : "") + new Date(jahr, monat, tag, 12).toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric" }); };
function leseMenue() {
  const datum = datumWahl(), mon = datum ? zerlege(datum).monat : +$("wMonat").value; begrenzeZeit(mon);
  const e = {
    start: +$("wStart").value, datum, monat: mon, zeit: +$("wZeit").value, richtung: windAus(+$("wStart").value), windaus: $("wRichtung").value,
    wind: +$("wWind").value, thermik: +$("wThermik").value, labil: +$("wLabil").value, sicht: $("wSicht").value, piloten: +$("wPiloten").value,
    schirm: $("wSchirm").value, gleiter: meinSchirm, gewicht: meinGewicht, strecke: $("wStrecke").value,
  };
  const alt = JSON.parse(localStorage.getItem("gleitschirm.einst") || "{}");
  if (runde?.drin) {                                                 // eigene Wettereinstellungen bleiben gemerkt, geflogen wird mit denen der Runde
    const W = runde.wetter; Object.assign(e, { runde: runde.fassung.id, datum: W.datum || "", monat: W.monat, zeit: runde.zeit(), richtung: W.windgrad, wind: W.wind, thermik: W.thermik, labil: W.labil || 0, bezug: W.hoehe, piloten: 0 }); const { sicht, schirm, gewicht, strecke } = e;
    localStorage.setItem("gleitschirm.einst", JSON.stringify({ ...alt, sicht, schirm, gewicht, strecke, startJe: { ...alt.startJe, [startGebiet]: e.start } })); return e;
  }
  localStorage.setItem("gleitschirm.einst", JSON.stringify({ ...e, monat: +$("wMonat").value, wetterart: $("wArt").value, datum: $("wTag").value, tonstand: tonregler.s, grafik: grafik.s, empfindlich: empfindlich.s, startJe: { ...alt.startJe, [startGebiet]: e.start } }));
  return e;
}
// Schneegrenze am Ort: Nach Süden liegt sie anders als am Nordalpenrand; auf langen Flügen wandert sie mit
function schneeBei(p, e) { const g = H.weltZuGeo(p.x, p.z), E = echtVon(e); return E ? E.schnee(g.lat, g.lon, e.monat) : schneeGrenze(e.monat, schneeVersatz(g.lat, g.lon, e.monat)); }
// Messwerte des gewählten Tages, einmal je Tag geholt; da: true = es gibt welche am Startplatz, false = kein Netz oder keine Daten
const echtes = { datum: "", key: "", E: null, da: null, lauf: null, seit: 0, grund: "", frisch: "" };
// Messung und Vorhersage von heute und morgen: jede Stunde neu
const frischeVon = (e) => (e.runde ? `Runde ${e.runde}` : vorhersagetag(e) ? String(Math.floor(Date.now() / 36e5)) : ""), echtKey = (e) => `${e.datum}|${startGebiet}/${e.start}|${e.runde ? 1 : 0}|${frischeVon(e)}`, echtVon = (e) => (e.datum && echtes.da && echtes.key === echtKey(e) ? echtes.E : e.E ?? null);
function holeEcht(e) {
  const key = echtKey(e), w = startplaetze[e.start].welt; if (echtes.key === key && (echtes.da !== false || performance.now() - echtes.seit < 15000)) { if (echtes.E) echtes.E.uhr = e.zeit; return echtes.lauf; }
  const E = echtes.E && echtes.datum === e.datum && echtes.frisch === frischeVon(e) && !echtes.E.halb && !flug ? echtes.E : new EchtesWetter({ ...tagVon(e), hoehen: H, ...(e.runde ? { holen: (url, o) => runde.wetterdateien.holeDatei(url, o), neben: (url, o) => runde.wetterdateien.holeDatei(url, o, undefined, true), holenEigen: (pfad) => runde.wetterdateien.holeDatei(pfad, {}, holeSonden, true), jetzt: runde.ab } : { holen: holeWetter, holenEigen: holeSonden }) }); if (e.runde && E !== echtes.E) runde.wetterdateien.fehlt.clear(); E.uhr = e.zeit; Object.assign(echtes, { datum: e.datum, frisch: frischeVon(e), key, E, da: null, seit: performance.now() });
  return echtes.lauf = E.bereite(w.x, w.z, !!e.runde).catch((x) => { console.warn("Echtes Wetter:", x?.message || x); return false; }).then((da) => { if (da && e.runde && runde.wetterdateien.fehlt.size) { E.halb = true; da = false; }      // in Runden ganz oder gar nicht: Mit einer Datei weniger wäre die Luft eine andere als bei den übrigen
    if (echtes.key === key) { echtes.da = da; echtes.seit = performance.now(); const f = E.M.fehler; echtes.grund = da || !f && !E.halb ? "" : f?.pause ? "pause" : f?.dienst ? "dienst" : "netz"; } return da; });
}
function wandereSchnee(p, e) { const s = schneeBei(p, e); himmel.licht.schneeGrenze.value.set(s.nord, s.sued); }
// Wetter aus den Einstellungen: die Luft selbst (Schichtung, Basis, Talwind, Thermik) rechnet kern/luft/ aus Datum, Uhrzeit und Gelände
function wetterAus(e) {
  const { jahr, tag } = tagVon(e), wo = startplaetze[e.start]?.welt ?? { x: 0, z: 0 }, sonne = sonneAn(wo, e, e.zeit), schnee = schneeBei(wo, e), echt = echtVon(e); if (echt) echt.uhr = e.zeit;
  const wahl = { jahr, monat: e.monat, tag, echt, thermik: e.thermik, labil: e.labil, wind: e.wind / 3.6, windRichtung: e.richtung, bezugHoehe: e.bezug ?? startplaetze[e.start].hoehe ?? 1500, turbulenz: 1 };
  return { sonne, schnee, wahl };
}
function setzeJahreszeit(e, schnee) {
  const monat = e.monat, g = vegetation(monat), E = echtVon(e), weiss = E?.sg ? Math.max(0.4 * baumSchnee(monat), Math.min(1, Math.max(0, (E.neuschnee - 0.02) / 0.08))) : baumSchnee(monat);      // echter Tag: Schnee auf den Bäumen, wenn es in den zwei Tagen davor geschneit hat
  himmel.licht.schneeGrenze.value.set(schnee.nord, schnee.sued); himmel.licht.jahr.value.set(g.wiese, g.laub, g.herbst, weiss); himmel.licht.eis.value = gelaende.eis = eisGrenze(monat);
}
const windWort = (w) => { const U = Math.hypot(w.x, w.z) * 3.6; return U < 2 ? "fast still" : `${Math.round(U)} km/h aus ${himmelsrichtung(Math.atan2(-w.x, w.z) * 180 / Math.PI)}`; };
// Vorschau: Das Strömungsfeld am Startplatz wird schon im Menü gerechnet (im Hintergrund) → Wind am Start und am Landeplatz im
// Wetterbericht, und „Losfliegen“ muss nicht darauf warten.
const vorschau = { key: "", atmo: null, fertig: null, uhr: 0 };
const vorschauKey = (e) => (e.runde ? [e.runde, startGebiet, e.start, Math.floor(runde.ms() / 6e5), echtVon(e) ? 1 : 0] : echtVon(e) ? [e.start, e.datum, e.zeit, echtes.frisch] : [e.start, e.monat, e.zeit, e.richtung, e.wind, e.thermik, e.labil]).join("|");
function planeVorschau(e) {
  const key = vorschauKey(e); if (key === vorschau.key || !bereit) return;
  clearTimeout(vorschau.uhr);
  vorschau.uhr = setTimeout(() => { if (!flug && !startet) holeAtmo(e); }, 450);
}
// ort: in einer Runde mitten in der Luft losfliegen (neben einem Freund)
function holeAtmo(e, ort = null) {
  const key = ort ? "" : vorschauKey(e); if (key && key === vorschau.key && vorschau.fertig && !(e.runde && performance.now() - vorschau.seit > 1e5)) return vorschau.fertig;
  vorschau.atmo?.ende();
  const atmo = baueAtmosphaere({ hoehen: H, daten: luftdaten, umfeld, wahl: wetterAus(e).wahl, uhr: e.zeit, seed: e.runde ? runde.fassung.seed : (Date.now() & 0xffff) + 1, gemeinsam: e.runde ? runde.luft() : null });
  vorschau.key = key; vorschau.seit = performance.now(); vorschau.atmo = atmo; vorschau.tafel = null;
  return vorschau.fertig = atmo.bereite(ort ?? startplaetze[e.start].welt).then(async () => {
    if (vorschau.atmo === atmo && !flug && !ort) { vorschau.tafel = await oertlicherWind(atmo, startplaetze[e.start]); briefing(); }
    return atmo;
  });
}
// nächster Landeplatz im Umkreis von 6 km
function naechsterLandeplatz(sp) {
  let lp = null, d0 = 6000; for (const l of verbund.landeplaetze) { const w = H.geoZuWelt(l.lat, l.lon), d = Math.hypot(w.x - sp.welt.x, w.z - sp.welt.z); if (d < d0) { d0 = d; lp = { name: l.name, x: w.x, z: w.z }; } }
  if (lp) lp.hoehe = H.hoehe(lp.x, lp.z);
  return lp;
}
async function oertlicherWind(atmo, sp) {
  const start = atmo.teile({ x: sp.welt.x, y: sp.hoehe + 25, z: sp.welt.z }, 0); let profil = null; try { profil = windprofil(atmo, H, sp, atmo.uhrBei(0)); start.wind = profil.start; } catch (e) { console.warn("Wind nach Höhe:", e.message); }
  let landen = null; const lp = naechsterLandeplatz(sp); if (lp) landen = { hoehe: lp.hoehe, wind: atmo.teile({ x: lp.x, y: lp.hoehe + 10, z: lp.z }, 0).wind };
  return { start, landen, profil };
}
let berichtTag = null, berichtKey = "";
function briefing() {
  const e = leseMenue(), { sonne, schnee, wahl } = wetterAus(e), sp = startplaetze[e.start];
  $("zeitText").textContent = uhr(e.zeit); $("windText").textContent = `${e.wind} km/h`;
  if (!flug) { himmel.setzeSonne(sonne.richtung, sonne.hoehe); setzeJahreszeit(e, schnee); }
  $("wRichtung").options[0].textContent = e.runde ? `${himmelsrichtung(e.richtung)} (gilt für die Runde)` : sp.richtung != null ? `${himmelsrichtung(sp.richtung)} (passend zum Start)` : "passend zum Start";
  if (!bereit) { $("briefing").innerHTML = "Wetterbericht kommt, sobald das Gelände geladen ist …"; return; }
  if (e.datum && (echtes.key !== echtKey(e) || echtes.da === null)) {      // Messwerte holen; beim Blättern durch die Tage nicht jeden
    berichtKey = ""; $("tagbild").hidden = $("windhoehe").hidden = true; $("briefing").innerHTML = `<b>${tagWort(e)}:</b> ${vorhersagetag(e) ? "Messwerte und Vorhersage" : "Die Messwerte dieses Tages"} werden geholt …`; clearTimeout(echtes.uhr);
    echtes.uhr = setTimeout(() => { if (!flug) holeEcht(e).then(() => { if (!flug) briefing(); }); }, echtes.datum === e.datum || !echtes.E ? 50 : 600); return;
  }
  planeVorschau(e);
  if (e.runde && e.datum && !echtVon(e)) { berichtKey = ""; $("tagbild").hidden = $("windhoehe").hidden = true; $("briefing").innerHTML = `<b>${tagWort(e)}:</b> Das Wetter dieser Runde ist gerade nicht zu bekommen. Es wird jede halbe Minute neu versucht, solange geht es nicht los.`; return; }      // nie mit dem Ersatzwetter vorrechnen: Die Ablösestellen daraus gälten für alle
  const echt = echtVon(e), key = (echt ? [startGebiet, e.start, e.datum, echtes.frisch] : [startGebiet, e.start, e.monat, e.richtung, e.wind, e.thermik, e.labil]).join("|");
  if (key !== berichtKey) {
    berichtKey = key; berichtTag = null;
    H.ladeUm(sp.welt.x, sp.welt.z, 8300, 12).then(() => { if (berichtKey === key) { berichtTag = tagUm(H, sp.welt.x, sp.welt.z, wahl); briefing(); } });
  }
  if (!berichtTag) return;
  const st = berichtTag.stand(e.zeit), luft = hangluft(st, sp.hoehe), art = wolkenArt(st, luft), k = kennzeiten(berichtTag, sp.hoehe), v = steigwert(st), T = vorschau.key === vorschauKey(e) ? vorschau.tafel : null, rund = (x) => Math.round(x / 50) * 50, drunter = art > 0 && luft.lcl < sp.hoehe - 50;      // drunter: Die Wolken hängen tiefer als der Startplatz
  $("tagbild").hidden = false; zeichneTag($("tagbild"), { tag: berichtTag, stunde: e.zeit, startHoehe: sp.hoehe });
  // Wind nach Höhe: solange neu gerechnet wird, bleibt das alte Bild blass stehen (sonst springt die Seite beim Schieben der Uhrzeit)
  $("windhoehe").style.opacity = T?.profil ? 1 : 0.35; if (T?.profil) { $("windhoehe").hidden = false; $("windhoeheOrt").textContent = `vor ${sp.name}, ${uhr(e.zeit)} Uhr`; zeichneProfil($("windbild"), T.profil); } else if (vorschau.ort !== `${startGebiet}|${e.start}`) $("windhoehe").hidden = true;
  if (T?.profil) vorschau.ort = `${startGebiet}|${e.start}`;
  let txt = (echt ? echtText(berichtTag, echt, sp, e.zeit, `${tagWort(e)}, ${uhr(e.zeit)} Uhr`, himmelsrichtung) : e.datum ? `<b>${tagWort(e)}:</b> ${echtes.grund === "pause" ? "Der Wetterdienst erlaubt je Stunde nur 240 Abrufe, die sind gerade verbraucht. Bis es weitergeht" : echtes.grund ? `${vorhersagetag(e) ? "Die Vorhersage ist" : "Die Messwerte dieses Tages sind"} gerade nicht zu bekommen (${echtes.grund === "dienst" ? "Störung beim Wetterdienst" : "kein Netz?"}). Bis dahin` : `Hier gibt es für diesen Tag keine ${vorhersagetag(e) ? "Vorhersage" : "Messwerte"}, darum`} gilt das eingestellte Wetter. ` : "") + `<b>${echt ? "Thermik" : `${uhr(e.zeit)} Uhr`}:</b> ${v < 0.3 ? "keine nutzbare Thermik" : `Steigen in guten Bärten etwa ${v.toFixed(1).replace(".", ",")} m/s, nutzbar bis rund ${rund(Math.min(luft.zi, luft.lcl))} m`}, `
    + `${["keine Quellwolken (Basis läge bei", "erste flache Quellwolken, Basis bei", "Quellwolken mit Basis bei"][art]} ${rund(luft.lcl)} m${drunter ? " (der Startplatz liegt darüber)" : art ? "" : ")"}, ${Math.round(echt?.amBoden(sp.welt.x, sp.welt.z, sp.hoehe, e.zeit) ?? st.temperatur(sp.hoehe))} °C am Start. `;
  if (k.ab != null) txt += `<b>Tag:</b> Thermik von etwa ${uhr(Math.round(k.ab * 2) / 2)} bis ${uhr(Math.round(k.bis * 2) / 2)} Uhr${k.wolke != null ? `, erste Quellwolken gegen ${uhr(Math.round(k.wolke * 2) / 2)}` : ", Blauthermik"}. `;
  if (T) {
    txt += `<b>Am Start</b> (${sp.hoehe.toFixed(0)} m, schaut nach ${himmelsrichtung(sp.richtung)}) ${windWort(T.start.wind)}${startUrteil(T.start.wind, sp.richtung)}${T.start.lee > 0.35 ? ", im Lee und verwirbelt" : ""}. `;
    if (T.landen) txt += `<b>Am Landeplatz</b> (${T.landen.hoehe.toFixed(0)} m) ${windWort(T.landen.wind)}. `;
    if (T.profil) { const S = scherung(T.profil); $("windbild").setAttribute("aria-label", profilText(T.profil, himmelsrichtung).replace(/<[^>]*>/g, "")); if (S.length) txt += `<b>Windscherung</b> ${S.slice(0, 2).map(([a, b]) => `zwischen ${rund(a)} und ${rund(b)} m`).join(" und ")}: Dort reiben zwei Luftschichten aneinander, es wird unruhig. `; }
  } else txt += `<b>Start</b> ${sp.hoehe.toFixed(0)} m, schaut nach ${himmelsrichtung(sp.richtung)}; örtlicher Wind wird gerechnet … `;
  { const g = H.weltZuGeo(sp.welt.x, sp.welt.z); txt += regionalText(berichtTag.region, berichtTag.pumpe, g.lat, g.lon, e.monat, uhr); }
  if (echt) txt += schauerEcht(echt, e, sp, st); else if (e.labil > 0) txt += schauerText(e, sp);
  if (e.monat < 6 || e.monat > 8 || echt && schnee.nord < 2300) txt += `<b>Schnee</b> ab etwa ${rund(schnee.nord)} m an Nordhängen, ${rund(schnee.sued)} m an Südhängen – darüber nur schwache Thermik. `;
  if ((echt ? berichtTag.hoehenwind(sp.hoehe + 500, st.zi, e.zeit).U * 3.6 : e.wind) > 22) txt += "Kräftiger Höhenwind: Lee hinter Graten meiden. ";
  if (echt?.vorhergesagt(e.zeit)) txt += vorhersageText(echt);
  $("briefing").innerHTML = txt;
}
// Überentwicklung im Bericht: wann und wie viele Schauer im Umkreis von 20 km zu erwarten sind (aus der Vorschau der Luft am Startplatz)
function schauerText(e, sp) {
  const S = vorschau.key === vorschauKey(e) && vorschau.tafel ? vorschau.atmo?.schauer : undefined; if (S === undefined) return "";
  const L = S ? S.alle.filter((c) => Math.hypot(c.x - sp.welt.x, c.z - sp.welt.z) < 20000) : []; if (!L.length) return "<b>Schauer:</b> kaum zu erwarten. ";
  const R = L.filter((c) => c.nass > 0.3), ab = Math.min(...(R.length ? R : L).map((c) => c.t0)) / 3600 + (R.length ? 0.35 : 0.1), um = uhr(Math.floor(ab * 2) / 2);
  if (!R.length) return `<b>Überentwicklung:</b> einzelne hohe Quelltürme ab etwa ${um} Uhr, Regen unwahrscheinlich. Unter dunklen Wolken Abstand zur Basis halten. `;
  return `<b>Überentwicklung:</b> ${R.length < 4 ? "einzelne Schauer" : R.length < 14 ? "Schauer" : "Schauer und Gewitter"} in der Umgebung ab etwa ${um} Uhr. Vor der Böenfront landen: Der Wind dreht in Sekunden und bläst vom Regen weg. `;
}
// Echter Tag: Schauer, die an diesem Tag wirklich gefallen sind
function schauerEcht(echt, e, sp, st) {
  const S = vorschau.key === vorschauKey(e) && vorschau.tafel ? vorschau.atmo?.schauer : null, L = (S?.alle ?? []).filter((c) => c.nass > 0.3 && Math.hypot(c.x - sp.welt.x, c.z - sp.welt.z) < 20000).map((c) => (c.t0 + 1950) / 3600).filter((h) => h > 7 && h < 21); let txt = "";
  if (echt.flaechenregen(sp.welt.x, sp.welt.z, e.zeit) > 0.1 && st.lcl + 150 < sp.hoehe) txt += `Der Startplatz steckt in den Wolken (Untergrenze etwa ${Math.round(st.lcl / 50) * 50} m). `;
  else if (st.zi > st.lcl && st.lcl + 60 < sp.hoehe) txt += "Die Quellwolken hängen tiefer als der Startplatz: Rechne am Hang mit Nebel und schlechter Sicht. ";
  if (!L.length) return txt; const ab = Math.floor(Math.min(...L)), bis = Math.ceil(Math.max(...L)), warm = st.temperatur(sp.hoehe) > 2;
  return `${txt}<b>${warm ? "Schauer" : "Schneeschauer"}</b> im Umkreis von 20 km: ${L.length === 1 ? "einer" : L.length} zwischen ${ab} und ${bis} Uhr. ${warm ? "Vor der Böenfront landen: Der Wind dreht in Sekunden und bläst vom Regen weg. " : ""}`;
}
function startUrteil(w, richtung) {
  const U = Math.hypot(w.x, w.z) * 3.6; if (U < 3) return "";
  const rel = Math.abs(((Math.atan2(-w.x, w.z) * 180 / Math.PI - richtung + 540 + 360) % 360) - 180);
  return `, ${rel < 35 ? "von vorn" : rel < 80 ? "schräg von vorn" : rel < 125 ? "seitlich – Vorsicht" : "von hinten – nicht starten"}${U > 28 ? " und stark" : ""}`;
}
for (const id of ["wArt", "wTag", "wStart", "wMonat", "wZeit", "wRichtung", "wWind", "wThermik", "wLabil", "wSicht", "wSchirm", "wGewicht"]) $(id).addEventListener("input", briefing);

// ------------------------------------------------------------------ Laden der Wurzelstufe (läuft, während das Menü offen ist)
let bereit = false;
let startLauf = 0; const ladeWurzeln = () => gelaende.ladeWurzeln((f) => { $("losfliegen").textContent = `Gelände lädt … ${Math.round(f * 100)} %`; }, startplaetze[+$("wStart").value || 0].welt);
/** Startplatz: Höhe und Startrichtung aus dem Gelände */
async function richtePlatz(sp) {
  await H.ladeUm(sp.welt.x, sp.welt.z, 600, H.feinsteStufe(sp.welt.x, sp.welt.z));
  sp.hoehe = H.hoehe(sp.welt.x, sp.welt.z);
  const g = H.gefaelle(sp.welt.x, sp.welt.z, 40);
  let ri = Math.atan2(-g.x, g.z) * 180 / Math.PI;
  if (sp.sektor != null) ri = sp.sektor + Math.max(-35, Math.min(35, ((ri - sp.sektor + 540) % 360) - 180));
  sp.richtung = (ri + 360) % 360;
  sp.bergab = { x: Math.sin(ri * Math.PI / 180), z: -Math.cos(ri * Math.PI / 180) };
}
async function ladeStartgebiet() {
  const lauf = ++startLauf; bereit = false; $("losfliegen").disabled = $("zuschauen").disabled = true; await ladeWurzeln(); if (lauf !== startLauf) return;
  const reihe = [...startplaetze]; await Promise.all(Array.from({ length: 5 }, async () => { while (reihe.length && lauf === startLauf) await richtePlatz(reihe.shift()); })); if (lauf !== startLauf) return;
  bereit = true;
  $("losfliegen").disabled = $("zuschauen").disabled = false; $("losfliegen").textContent = "Losfliegen"; zeigeSchirm();
  briefing();
}
/** In einer Runde gelten für alle Nullpunkt und Maßstab des Gebiets, in dem sie eröffnet wurde, denn daran hängt jeder Bart und jede Böe. Starten darf jeder, wo er mag: Nur die Liste der Startplätze wechselt, die Welt bleibt dieselbe */
async function nimmStartGebiet(g, nr = null) {
  if (flug || !platzListe(g).length) { $("wGebiet").value = startGebiet; return; }
  clearTimeout(vorschau.uhr); vorschau.atmo?.ende(); vorschau.atmo = vorschau.fertig = null; vorschau.key = berichtKey = ""; berichtTag = null;
  startGebiet = g; startplaetze.splice(0, Infinity, ...platzListe(g)); fuelleStart(nr ?? JSON.parse(localStorage.getItem("gleitschirm.einst") || "{}").startJe?.[g] ?? 0); $("wGebiet").value = g;
  if (runde?.drin) sessionStorage.setItem("gleitschirm.rundenstart", JSON.stringify({ id: runde.fassung.id, gebiet: g })); zeigeTitel(); zeigeVorschau(); ohneNetz.menue(); briefing(); await ladeStartgebiet();
}
ladeStartgebiet();
briefing();

// ------------------------------------------------------------------ Flug

// auto: der Autopilot fliegt, man schaut zu und kann jederzeit übernehmen
let startet = false;      // solange ein Flug lädt, darf keine Vorschau dazwischen: Sie beendet die vorige Luft, und das wäre die des Flugs (der rechnet dann im Vordergrund und stockt)
async function starteFlug(auto = false) { if (startet) return; startet = true; clearTimeout(vorschau.uhr); try { await ladeFlug(auto); } finally { startet = false; } }
async function ladeFlug(auto) {
  const e = leseMenue(), alsDrache = e.runde ? "" : DRACHEN[e.schirm]?.art || "";
  const sp = startplaetze[e.start]; if (!ohneNetz.darf(sp)) return notizMenue(`Ohne Netz geht es hier nicht los: Das Gelände um ${sp.name} ist noch nicht geladen.`, 7);
  if (e.datum) {
    $("laden").hidden = false; $("ladeText").textContent = `Hole das Wetter vom ${tagWort(e)} …`; const da = await holeEcht(e); $("laden").hidden = true;
    if (!da) { if (e.runde) return notizMenue("Das Wetter dieser Runde ließ sich nicht laden. Bitte gleich noch einmal versuchen.", 8); notizMenue(`Für ${vorhersagetag(e) ? "diesen Tag gibt es hier gerade keine Vorhersage" : "diesen Tag gibt es hier gerade keine Messwerte"}: Du fliegst im eingestellten Wetter.`, 8); }
    e.E = echtVon(e);
  }
  const { sonne, schnee } = wetterAus(e); himmel.setzeSonne(sonne.richtung, sonne.hoehe); setzeJahreszeit(e, schnee);
  beendeFlug(); karte.entferne();
  await figurBereit; nimmSchirm(e.schirm, e.gewicht); if (alsDrache) auto = false;
  if (alsDrache) { $("laden").hidden = false; $("ladeText").textContent = "Der Drache wacht auf …"; }
  const drachenTeile = alsDrache ? await ladeDrache().catch((x) => { console.warn("Drache", x); $("laden").hidden = true; notizMenue("Der Drache ließ sich nicht laden. Bitte noch einmal versuchen."); return null; }) : null; if (alsDrache && !drachenTeile) return;
  // Start: 40 m vor dem Startplatz (bergab) und 35 m über Grund, Blick bergab
  let sx = sp.welt.x + sp.bergab.x * 40, sz = sp.welt.z + sp.bergab.z * 40, kurs = sp.richtung, sy = null; const freund = e.runde ? runde.neben() : null;
  if (freund) { const f = freund, U = Math.hypot(f.v.x, f.v.z) || 1; sx = f.p.x - f.v.x / U * 150; sz = f.p.z - f.v.z / U * 150; sy = f.p.y + 30; kurs = Math.atan2(f.v.x, -f.v.z) * 180 / Math.PI; }      // 150 m hinter dem Freund, etwas höher
  $("laden").hidden = false; $("ladeText").textContent = "Rechne Wind und Thermik …";
  spiegel.aufwaermen(szene, kamera.kam); nachbild.aufwaermen(szene, kamera.kam);      // schon anstoßen: übersetzt wird nebenher, solange Luft und Gelände laden
  const atmo = await holeAtmo(e, freund && { x: sx, z: sz }); vorschau.key = ""; vorschau.atmo = vorschau.fertig = null;   // gehört jetzt dem Flug
  $("ladeText").textContent = "Lade Gelände am Startplatz …";
  const zf = H.feinsteStufe(sx, sz);
  await Promise.all([H.ladeUm(sx, sz, 1500, zf), H.ladeUm(sx, sz, 3000, Math.max(H.zMin, zf - 1)), leitungen.ladeUm(sx, sz, 4200)]);
  const hb = sy === null ? H.hoehe(sx, sz) : Math.max(sy - 35, H.hoehe(sx, sz) + 60);
  const z = startZustand(S, { x: sx, y: hb + 35, z: sz }, kurs, 10.5);
  // Einschwingen im Wind des Startplatzes (sonst pendelt der Schirm beim ersten Windstoß nach), dann zurück an den Startpunkt
  for (let t = 0; t < 4; t += DT) { schritt(S, z, {}, atmo.luft, DT); z.p.x = sx; z.p.z = sz; z.p.y = hb + 35; }
  z.t = 0;
  kamera.modus = e.sicht; kamera.erst = true;
  // warten, bis die feinen Kacheln am Start sichtbar sind (höchstens 6 s)
  const tEnde = performance.now() + 6000;
  while (performance.now() < tEnde) {
    gelaende.aktualisiere(new THREE.Vector3(sx, hb + 40, sz), performance.now());
    if (!gelaende.wunsch.size && !gelaende.laufend) break;
    $("ladeText").textContent = `Lade Gelände am Startplatz … ${gelaende.laufend + gelaende.wunsch.size} Kacheln`;
    await new Promise((r) => setTimeout(r, 120));
  }
  // Schatten der Berge am Startplatz fertig rechnen, dann erst zeigen
  bergschatten.aktualisiere(new THREE.Vector3(sx, hb + 40, sz), himmel.licht.sonneRichtung.value, 400);
  let drache = null;
  if (drachenTeile) { drache = new drachenTeile.Drachenflug({ art: alsDrache, szene, kam: kamera.kam, hoehe: (x, zz) => H.hoehe(x, zz), oben: (x, zz) => Math.max(steht(x, zz, 0.5), werke.obenBei(x, zz, 1)), stoesst: (p, punkt) => { const eins = (q) => q; return umfeld.beruehrt(p, eins, punkt) || werke.beruehrt(p, eins, punkt) || leitungen.naechstes(p, 25)?.d < 2.2; } }); drache.klang = new drachenTeile.Drachenklang(ton, alsDrache); drache.beginne(z.p, kurs); drache.lage(z); }
  schirm3d.gruppe.visible = !drache;
  spiegel.aufwaermen(szene, kamera.kam); nachbild.aufwaermen(szene, kamera.kam); $("ladeText").textContent = "Bereite das Bild vor …"; await nachbild.uebersetzt();
  $("laden").hidden = true;
  if (e.runde) { if (!runde?.drin) Object.assign(e, { runde: null }); else { e.zeit = runde.zeit(); atmo.stelleUhr(e.zeit); } }      // Laden hat gedauert: Flugzeit 0 ist jetzt
  flug = { z, atmo, e, drache, start: { x: sx, z: sz }, startText: freund ? `in der Luft neben ${freund.name}` : sp.name, startGebiet, hMax: z.p.y, vario: 0, akku: 0, nachladen: 0, seilNr: 0, gelandet: false, wind: { x: 0, z: 0 }, sonneZeit: 0, anzeigeNr: 0, landeplatz: naechsterLandeplatz(sp) };
  mitflieger3d.leeren();
  flug.raffer = 1; flug.plan = new Flugplan({ H, A: atmo, uhr0: e.zeit, start: { x: sp.welt.x, z: sp.welt.z, name: sp.name }, orte: ORTE_WELT() });
  flug.schrieb = new Flugschreiber({ pilot: "", schirm: S.d.name, ort: sp.name, tag: Date.UTC(...Object.values(tagVon(e))), sim: true, versatz: utcVersatz(...Object.values(tagVon(e)), e.zeit) }, e.zeit, (x, zz) => H.weltZuGeo(x, zz));
  flug.kurs = kurs; flug.landeplaetze = verbund.landeplaetze.map((l) => { const w = H.geoZuWelt(l.lat, l.lon); return { x: w.x, z: w.z, h: l.hoehe ?? null }; });      // Höhe liest der Lotse aus dem Gelände, sobald es dort geladen ist
  if (e.piloten || e.runde) {
    flug.schwarm = baueMitflieger({ H, A: atmo, hindernis, steht, start: { x: sp.welt.x, z: sp.welt.z, bergab: sp.bergab, kurs: sp.richtung }, anzahl: e.piloten, seed: 1 + Math.floor(Math.random() * 1e6),
      fremde: () => runde?.mit.alle ?? [], melde: zusammenstoss, landeplaetze: flug.landeplaetze, lade: (x, zz) => H.ladeUm(x, zz, 900, Math.min(14, H.feinsteStufe(x, zz))) });
    flug.schwarm.besetze(); const ich = flug.schwarm.spieler; ich.S = S; ich.z = z; ich.gelandet = drache ? 1 : 0;      /* mit dem Drachen verhängt sich niemand */ flug.luft = flug.schwarm.schleppen.fuehler(atmo.luft, ich);      // Luft samt Wirbelschleppen der anderen
  }
  bord.leeren();
  $("notiz").hidden = true; $("pBuch").disabled = false; steuerung.loslassen(); setzeAuto(auto);
  flug.freunde = runde?.mit.alle ?? []; if (e.runde) runde.beginne(flug, S, SCHIRME[e.schirm] ? e.schirm : STANDARD_SCHIRM);
  schirm3d.gruppe.visible = !drache; document.body.classList.toggle("drache", !!drache); drachenSteuerung?.schalte(!!drache); if (drache) $("dFeuer").textContent = drache.art === "wasser" ? "Wasser" : "Feuer"; document.body.classList.toggle("wasserdrache", drache?.art === "wasser");
  $("menue").hidden = true; $("pausemenue").hidden = true; $("anzeige").hidden = false;
  $("daumenHinweis").hidden = !istTouch || auto || !!drache;
  setTimeout(() => { $("daumenHinweis").hidden = true; }, 9000);
  ton.starte();
  laeuft = true; pausiert = false;
  fangeMaus();
}
// Start- und Landeplätze aller Gebiete in Weltmetern: mögliche Wendepunkte
const ORTE_WELT = () => verbund.gebiete.flatMap((g) => [...g.gebiet.startplaetze, ...(g.gebiet.landeplaetze || [])]).map((o) => ({ name: o.name, h: o.hoehe ?? null, ...H.geoZuWelt(o.lat, o.lon) }));
// Verschwindet die Seite mitten im Flug (weggewischt, Akku leer), wäre er verloren: Alle 15 s und beim Verdecken liegt der Stand roh im Gerät (beim Schließen selbst reicht die Zeit nicht immer), beim nächsten Öffnen kommt er ins Flugbuch
function merkeLaufend() { const f = flug; if (!f?.schrieb || f.drache || f.gesichert || f.gelandet || f.schrieb.n < 60) return; speicher.merkeLaufend(f.schrieb.alsFlug()).catch((e) => console.warn("Flugbuch", e)); }
setInterval(merkeLaufend, 15000); addEventListener("pagehide", merkeLaufend); document.addEventListener("visibilitychange", () => { if (document.hidden) merkeLaufend(); });
speicher.holeLiegengebliebene((g) => schreibeIGC(g)).then((n) => { if (!n) return; zaehleFluege(); if (!flug) notizMenue(n === 1 ? "Dein letzter Flug war beim Schließen noch in der Luft. Er liegt jetzt im Flugbuch." : `${n} Flüge waren beim Schließen noch in der Luft. Sie liegen jetzt im Flugbuch.`, 12); }).catch((e) => console.warn("Flugbuch", e));
// Flug ist vorbei (gelandet, neu gestartet, ins Menü): ab einer Minute kommt er ins Flugbuch auf diesem Gerät
function sichereFlug() {
  const f = flug; if (!f?.schrieb || f.drache || f.gesichert || f.schrieb.n < 60) return f?.gesichert;      /* Drachenflüge gehören nicht ins Flugbuch */ const g = f.schrieb.alsFlug();
  return f.gesichert = speicher.lege(g, schreibeIGC(g)).then((id) => { if (!flug || flug === f || flug.schrieb?.n < 60) speicher.vergissLaufend().catch(() => {}); return id; }).catch((e) => { console.warn("Flugbuch", e); if (istVoll(e)) platz.voll(() => speicher.lege(g, schreibeIGC(g)).then(zaehleFluege), () => ladeHerunter(dateiname(g), schreibeIGC(g))); return null; });
}
let letzteSicherung = null;
function beendeFlug() { if (!flug) return; letzteSicherung = sichereFlug(); runde?.beende(); flug.atmo.ende(); if (flug.drache) { flug.drache.klang.ruhe(); flug.drache.ende(); drachenSteuerung.schalte(false); document.body.classList.remove("drache"); } flug = null; }
// Als Drache fliegen: ein Spaß neben der Simulation. Modell, Steuerung und Feuer stammen aus der Drachenwacht (js/drache/) und werden erst geladen, wenn man ihn wählt
let drachenSteuerung = null, drachenLader = null;
function ladeDrache() {
  return drachenLader ??= Promise.all([import("./drache/drachenflug.js"), import("./drache/steuerung.js"), import("./drache/klang.js")]).then(([a, b, c]) => { drachenSteuerung ??= new b.Drachensteuerung(flaeche, $); return { ...a, ...c }; }).catch((x) => { drachenLader = null; throw x; });
}
const notizMenue = (text, dauer = 6) => { $("fehler").hidden = false; $("fehler").textContent = text; clearTimeout(notizMenue.uhr); notizMenue.uhr = setTimeout(() => { $("fehler").hidden = true; }, dauer * 1000); };
const DRACHE_NEIN = { ausdauer: "Der Drache muss erst Kraft sammeln", hoehe: "Zu tief für einen Salto" };
function fliegeDrache(dt) {
  const f = flug, z = f.z, D = f.drache, B = drachenSteuerung;
  // Karte offen: Der Drache fliegt ruhig geradeaus und steigt über das, was vor ihm liegt
  const ruhig = () => { const q = D.fz, sx = Math.sin(q.yaw), sz = Math.cos(q.yaw); let hoch = -1e9; for (const w of [0, 80, 180, 320, 500]) hoch = Math.max(hoch, D.boden(q.pos.x + sx * w, q.pos.z + sz * w) - w * 0.25); return { nicken: Math.max(-0.1, Math.min(1, (hoch + 90 - q.pos.y) / 60)), kurve: 0, rolle: 0, looping: false, spucken: false, schub: 0.8 }; };
  D.fliege(dt, () => (pausiert ? ruhig() : B.lies()), (q) => B.erledigt(q), f.luft || f.atmo.luft, z.t); const q = D.lage(z); z.t += dt; f.atmo.verwalten(z.p, z.t);
  if (f.schwarm) { f.schwarmZeit ??= z.t; if (z.t - f.schwarmZeit > 1e-6) f.schwarm.schritt(z, null, z.t - f.schwarmZeit); f.schwarmZeit = z.t; }
  const hb = H.hoehe(z.p.x, z.p.z), agl = hb > -400 ? Math.max(0, z.p.y - hb) : 9999, kurs = (540 - q.yaw * 180 / Math.PI) % 360, m = f.m = { vario: q.steigen, fahrt: q.tempo, grund: Math.hypot(q.vx, q.vz), kurs, spur: (Math.atan2(q.vx, -q.vz) * 180 / Math.PI + 360) % 360 }; f.hb = hb; f.vario += (m.vario - f.vario) * Math.min(1, dt / 0.4); f.hMax = Math.max(f.hMax, z.p.y);
  f.schrieb.nimm(z.t, z.p, { vario: m.vario, agl, fahrt: m.fahrt, grund: m.grund, spur: m.spur, kurs, wind: f.wind, bremseL: 0, bremseR: 0, gas: 0, klapp: 0, auto: false }, false);
  f.nachladen -= dt; if (f.nachladen < 0) {      // bis 96 m/s schnell: öfter und voraus laden
    f.nachladen = 1; const w = q.tempo * 8, x = z.p.x + Math.sin(q.yaw) * w, zz = z.p.z + Math.cos(q.yaw) * w, zf = H.feinsteStufe(x, zz); leitungen.ladeUm(z.p.x, z.p.z, 4200); H.ladeUm(x, zz, 1300, zf); H.ladeUm(x, zz, 3000, Math.max(H.zMin, zf - 1)); f.vergessen = (f.vergessen || 0) + 1; if (f.vergessen % 30 === 0) H.vergiss(z.p.x, z.p.z); }
  f.tonZeit = (f.tonZeit || 0) - dt; if (f.tonZeit < 0) { f.tonZeit = 0.25; warneRand(z); const tl = f.atmo.teile(z.p, z.t), k = z.t < 1 ? 1 : 0.12; f.sigma = 0; f.wind.x += (tl.wind.x - f.wind.x) * k; f.wind.z += (tl.wind.z - f.wind.z) * k; if (hb > -400) f.bodenwind = f.atmo.teile({ x: z.p.x, y: hb + 10, z: z.p.z }, z.t).wind; }
  if (z.t > f.sonneZeit + 0.5) { f.sonneZeit = z.t; const s = sonneAn(z.p, f.e, f.e.zeit + z.t / 3600); himmel.setzeSonne(s.richtung, s.hoehe); wandereSchnee(z.p, f.e); }
  const E = D.ereignis; if (E.knall) { E.knall = false; ton.stoss(12); } if (E.nein) { notiz(DRACHE_NEIN[E.nein], 2); E.nein = null; }
  hudZeit -= dt; if (hudZeit < 0) { hudZeit = 0.1; anzeige(m, hb); $("dKraft").style.width = `${q.boost * 100}%`; $("dKraft").classList.toggle("leer", q.boost < 0.35); }
}
const fangeMaus = () => { if (!istTouch && !TEST && !flug?.auto) flaeche.requestPointerLock?.()?.catch?.(() => {}); };

// Autopilot an oder aus: mitten im Flug, ohne Ruck (die Hände bewegen sich nur begrenzt schnell)
function setzeAuto(an) {
  if (!flug) return;
  flug.auto = an ? baueAutopilot({ S, H, A: flug.atmo, hindernis, steht, kurs: flug.kurs, landeplaetze: flug.landeplaetze, verkehr: () => [...(flug?.schwarm?.alle ?? []), ...(runde?.mit.alle ?? [])].filter((a) => !a.gelandet), strecke: flug.plan.strecke(flug.z.p.y) }) : null;
  steuerung.freigeben(); steuerung.zuschauen = !!an; steuerung.blickRuhe = 9;
  $("kSelbst").hidden = !an; $("kRaffer").hidden = !an || !!flug.e.runde; $("pAuto").textContent = an ? "Selbst fliegen" : "Autopilot"; stelleRaffer(1);
  if (an && !flug.plan.da && !flug.gelandet && flug.e.strecke !== "hausberg") planeFuerAuto(flug);
  if (an && document.pointerLockElement) document.exitPointerLock();
}
// Der Autopilot fliegt Strecke: Ist noch keine geplant, sucht er sich eine (große Runde bis zum Abend oder kleine). Bis sie steht, fliegt er am Startplatz los
async function planeFuerAuto(f) {
  notiz("Autopilot plant die Strecke …", 20); const ok = await f.plan.vorschlag(f.z, f.e.strecke).catch((e) => (console.warn("Strecke", e), false)); if (flug !== f) return;
  if (f.auto && ok) f.auto.lotse.setzeStrecke(f.plan.strecke(f.z.p.y));
  const r = f.plan.weg?.route; notiz(ok ? `${r.art}, ${Math.round(r.km)} km: ${r.wenden.map((w) => w.name).join(" → ")}` : "Heute lohnt sich keine Strecke – geflogen wird am Hausberg.", 12);
}
// Runde geschafft und es trägt noch: weiterfliegen statt landen
async function haengeRundeAn(f) {
  const ok = await f.plan.weiter(f.z).catch((e) => (console.warn("Strecke", e), false)); if (!ok || flug !== f || !f.auto) return;
  f.auto.lotse.setzeStrecke(f.plan.strecke(f.z.p.y)); const r = f.plan.weg.route; notiz(`Es trägt noch! Noch eine Runde, ${Math.round(r.km)} km: ${r.wenden.map((q) => q.name).join(" → ")}`, 12);
}
function planGewechselt() { flug?.auto?.lotse.setzeStrecke(flug.plan.strecke(flug.z.p.y)); }
function notiz(text, dauer = 6) { $("notiz").textContent = text; $("notiz").hidden = false; clearTimeout(notiz.uhr); notiz.uhr = setTimeout(() => { $("notiz").hidden = true; }, dauer * 1000); }
// Ein Zusammenstoß in der Luft (kern/zusammenstoss.js), eigener oder in Sichtweite
function zusammenstoss({ a, b, art, wucht }) {
  const f = flug; if (!f || f.gelandet) return; const ich = f.schwarm.spieler;
  if (a !== ich && b !== ich) {
    const d = Math.hypot(a.z.p.x - f.z.p.x, a.z.p.y - f.z.p.y, a.z.p.z - f.z.p.z); if (art === "verhaengt" && d < 2500) notiz(`Zwei Schirme sind ${d < 950 ? `${Math.round(d / 50) * 50} m` : `${(d / 1000).toFixed(1).replace(".", ",")} km`} ${himmelsrichtung(Math.atan2(a.z.p.x - f.z.p.x, f.z.p.z - a.z.p.z) * 180 / Math.PI)} zusammengestoßen`, 8); return;
  }
  const wer = a === ich ? b : a, mit = wer.name || "einem anderen Schirm"; stelleRaffer(1); if (art !== "los") ton.stoss(wucht);
  if (art === "verhaengt") { f.verhaengtMit = wer.name || ""; $("notiz").hidden = true; } else notiz(art === "beruehrt" ? `Berührung mit ${mit}!` : "Wieder frei – die Kappe öffnet sich nach und nach", 6);
}
// Rettungsschirm: in Not sofort, sonst erst beim zweiten Druck innerhalb von drei Sekunden
const inNot = () => { const z = flug.z; return !!z.verhaengt?.seil || flug.not > 1.2; };
function zieheRetter(sofort) {
  const f = flug; if (!f || f.gelandet || f.z.rettung || pausiert && !f.auto) return; const j = performance.now(); if (sofort !== true && !inNot() && !(j - (f.retterFrage ?? -1e9) < 3000)) { f.retterFrage = j; return notiz("Rettungsschirm wirklich ziehen? Dann noch einmal F drücken", 3); }
  wirfRetter(S, f.z); stelleRaffer(1); ton.stoss(4); $("notiz").hidden = true;
}
$("kRetter").addEventListener("click", zieheRetter);
// Ein Ohr hängt in den eigenen Leinen: einmal sagen, was hilft. Ist es frei, lässt die Hand die Stabiloleine los (sonst zöge sie gleich die Ohren)
function verhaenger(z) {
  const W = z.rettung ? null : z.krawatte, da = !!W && W.zeit > 0.7; if (da === !!flug.krawatte) return; flug.krawatte = da ? (W.seite < 0 ? "links" : "rechts") : null;
  if (da) stelleRaffer(1);
  else { if (steuerung.ein.ohren) steuerung.greife("ohren"); if (!z.rettung && !flug.auto) notiz("Verhänger gelöst", 3); }
}
// Zeitraffer beim Zuschauen
function stelleRaffer(n) { if (flug?.e.runde) n = 1; if (flug) flug.raffer = n; $("kRaffer").textContent = `${n}×`; $("kRaffer").classList.toggle("an", n > 1); }
// Beim Zuschauen wandert der Blick langsam, solange ihn niemand selbst führt
function rundblick(dt) {
  if (steuerung.blickRuhe < 9) return;
  const t = flug.z.t, B = steuerung.blick, ego = kamera.modus === "ego", k = Math.min(1, dt / 4), g = ego ? 0.55 * Math.sin(t / 9) * Math.sin(t / 23) : 0.5 + 1.0 * Math.sin(t / 26), n = ego ? 0.05 : 0.04 + 0.14 * Math.sin(t / 37);
  B.gier += (g - B.gier) * k; B.nick += (n - B.nick) * k;
}

// Das Menü im Flug (P, Esc oder ❚❚): Der Schirm fliegt weiter – Hände in Trimmstellung oder am Autopiloten. Zu sehen ist die 3D-Karte (bordkarte.js)
const bordkarte = new Bordkarte({ karte, H, tafel: $("pausemenue"), flug: () => flug, wechsle: planGewechselt, trimm: () => S.d.ziel.trimm / 3.6, gleiten: () => S.d.ziel.gleiten });
function pause(an, titel = "Im Flug", text = "") {
  if (!flug) return;
  const g = !!flug.gelandet; pausiert = an; steuerung.freigeben();
  $("pausemenue").hidden = !an; $("pausemenue").classList.toggle("gelandet", g);
  $("pMenue").textContent = g ? "Zum Hauptmenü" : "Flug beenden"; $("pauseTitel").textContent = titel; $("pauseText").innerHTML = text; $("pauseText").hidden = !text;
  if (g && an) ton.pause(true, true);
  if (an && document.pointerLockElement) document.exitPointerLock();
  if (an) { bordkarte.zeigeListe(); karte.oeffne(bordkarte); } else { karte.schliesse(); if (!g) fangeMaus(); }
}
async function holeFlugdatei() { const f = flug; if (!f?.schrieb || f.schrieb.n < 2) return; const g = f.schrieb.alsFlug(); ladeHerunter(dateiname(g), schreibeIGC(g)); }

$("losfliegen").addEventListener("click", () => { if (bereit) { ton.wecke(); starteFlug(); } });
$("zuschauen").addEventListener("click", () => { if (bereit) { ton.wecke(); starteFlug(true); } });
$("kSelbst").addEventListener("click", () => { setzeAuto(false); if (!pausiert) fangeMaus(); });
$("pAuto").addEventListener("click", () => { ton.wecke(); setzeAuto(!flug?.auto); if (!flug?.auto) pause(false); });      // Autopilot an: Karte bleibt offen, er fliegt ja
$("kPause").addEventListener("click", () => pause(true));
$("kKamera").addEventListener("click", () => kamera.wechsle());
$("pWeiter").addEventListener("click", () => { ton.wecke(); pause(false); });
$("pDatei").addEventListener("click", holeFlugdatei);
$("pBuch").addEventListener("click", async () => { const id = await sichereFlug(); $("pausemenue").hidden = true; karte.schliesse(); betrachter.oeffne(id); });
$("kRaffer").addEventListener("click", () => stelleRaffer({ 1: 2, 2: 4, 4: 8 }[flug?.raffer] ?? 1));
$("pNeu").addEventListener("click", () => { ton.wecke(); $("pausemenue").hidden = true; karte.schliesse(); starteFlug(!!flug?.auto); });
// Zurück ins Hauptmenü: Der eigene Schirm ist damit aus der Luft, auch bei den anderen einer Runde. ganz: gleich die Runde verlassen
function insMenue(ganz = false) {
  const inRunde = !!runde?.drin; laeuft = false; karte.schliesse(); pausiert = false; beendeFlug(); if (schirm3d) schirm3d.gruppe.visible = false; wolken.leeren(); wetterbild.leeren(); mitflieger3d.leeren();
  $("pausemenue").hidden = true; $("anzeige").hidden = true; $("menue").hidden = false; ton.pause(true); briefing(); zaehleFluege();
  aktuell.wieder(); platz.pruefe(); if (inRunde && ganz) runde.trenne(); else if (inRunde) notizMenue("Dein Schirm ist aus der Luft. Du bist noch in der Runde und kannst wieder losfliegen.", 7);
}
$("pMenue").addEventListener("click", () => insMenue()); $("pVerlassen").addEventListener("click", () => insMenue(true));
// Zurück-Taste (zurueck.js): schließt, was offen ist; im Flug öffnet und schließt sie das Flugmenü, nach der Landung geht es ins Hauptmenü, dort kommt die Rückfrage
const beendeFrage = (an) => { $("beenden").hidden = !an; if (!an) return; const h = heim(); $("bWohin").textContent = h ? `Du kommst zurück: ${h.name}.` : ""; $("bWohin").hidden = !h; $("bNein").focus(); };
const abschied = (an) => { $("abschied").hidden = !an; beendeFrage(false); if (!an) return; ton.pause(true); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); };      // im Hauptmenü ruht alles, gezeichnet wird dort nicht
const verlauf = installiereZurueck(() => {
  if (!$("abschied").hidden) return abschied(false); if (!$("beenden").hidden) return beendeFrage(false); if (!$("laden").hidden) return; if (betrachter.offen) return betrachter.schliesse();
  if (flug) return flug.gelandet ? insMenue() : pause(!pausiert);
  if (runde?.offenTafel) return runde.schliesse(); if (karte.offen) return karte.schliesse(); beendeFrage(true);
}, () => abschied(false));
$("mBeenden").addEventListener("click", () => beendeFrage(true)); $("aWieder").addEventListener("click", () => abschied(false));
$("bNein").addEventListener("click", () => beendeFrage(false)); $("beenden").addEventListener("click", (e) => { if (e.target === $("beenden")) beendeFrage(false); });
$("bJa").addEventListener("click", async () => { $("bJa").disabled = true; runde?.trenne(); if (bereit) leseMenue(); await Promise.race([letzteSicherung, new Promise((r) => setTimeout(r, 3000))]); $("bJa").disabled = false; verlauf.verlasse(() => abschied(true)); });
addEventListener("keydown", (e) => { if (e.code === "Escape" && !$("beenden").hidden) { e.stopPropagation(); beendeFrage(false); } }, true);
// Abstiegshilfen: Hände an die A- oder B-Gurte
function greife(was) {
  if (!flug || flug.auto || pausiert || flug.gelandet) return;
  if (was === "bstall" && S.d.leinen <= 2) return notiz(`${S.d.name}: Ein Zweileiner hat keine B-Ebene für den B-Stall. Ohren oder Steilspirale gehen.`, 6);
  steuerung.greife(was);
}
$("kOhren").addEventListener("click", () => greife("ohren"));
$("kBStall").addEventListener("click", () => greife("bstall"));
steuerung.beiTaste = (code) => {
  if (!flug || runde?.taste(code)) return;
  if (flug.drache) { if (code === "KeyV") kamera.wechsle(); if (code === "KeyP" || code === "KeyM" || code === "Escape") pause(!pausiert); return; }      // alles andere liest js/drache/steuerung.js
  if (code === "KeyC") kamera.wechsle();
  if (code === "KeyO") greife("ohren");
  if (code === "KeyX") greife("bstall");
  if (code === "KeyF") zieheRetter();
  if (code === "KeyP" || code === "Escape") { if (!flug.gelandet) pause(!pausiert); }
  if (code === "KeyM" && !flug.gelandet) pause(!pausiert);
  if (code === "KeyZ" && flug.auto && !flug.gelandet) $("kRaffer").click();
  if (code === "KeyR") { ton.wecke(); starteFlug(!!flug.auto); }
  if (code === "KeyT" && !flug.gelandet) { setzeAuto(!flug.auto); if (!pausiert) fangeMaus(); }
};
document.addEventListener("pointerlockchange", () => { if (!TEST && flug && laeuft && !pausiert && !flug.gelandet && !flug.auto && !document.pointerLockElement && !istTouch) pause(true); });
document.addEventListener("visibilitychange", () => { if (!TEST && document.hidden && flug && !pausiert) pause(true); });

// Ohne Netz: nur über geladenem Gelände (ohnenetz.js)
const ohneNetz = installiereOhneNetz({ H, gelaende, geladen, band: $("netzband"), start: $("wStart"), gebiet: $("wGebiet"), hinweis: (t) => notiz(t, 8), imFlug: () => !!flug && !flug.gelandet,
  plaetze: (id) => id ? verbund.gebiete.find((g) => g.ordner === `kacheln/${id}/`)?.gebiet.startplaetze ?? [] : startplaetze });

// Neue Fassung auf dem Server (aktuell.js): im Hauptmenü lädt sie sich nach kurzem Zähler selbst, nie während eines Flugs. Vorher sind Flug und Einstellungen gesichert
const aktuell = installiereAktuell({ ort: $("aktuell"),
  frei: () => flug ? "flug" : !$("laden").hidden || betrachter.offen || !$("beenden").hidden || !$("abschied").hidden || runde?.offenTafel || platz.wartet ? "warten" : karte.offen ? "karte" : runde?.drin ? "runde" : "ja",
  vorher: async () => { if (flug) return; if (bereit) leseMenue(); await letzteSicherung; },
  imFlug: () => notiz("Neue Fassung verfügbar. Sie lädt sich nach dem Flug im Hauptmenü.", 7) });

// Speicherplatz auf dem Gerät (platz.js): keine Begrenzung, aber ein Hinweis im Hauptmenü, wenn es eng wird
const platz = installierePlatz({ ort: $("platz"), feld: $("platzMenue"), liste: $("platzMenue").querySelector("ul"), zahl: $("gelaendeZahl"), flaechen: () => geladen.flaechen(), speicher,
  gebiete: () => Object.entries(GEBIETE).map(([id, n]) => ({ id, name: n.split(" (")[0], orte: verbund.gebiete.filter((g) => g.ordner === `kacheln/${id}/`).flatMap((g) => (g.gebiet.startplaetze || []).map((o) => o.name)) })), buch: () => $("buchAuf").click(), frei: () => !flug && $("laden").hidden && !betrachter.offen && !karte.offen && $("beenden").hidden && !runde?.offenTafel && $("aktuell").hidden });
setTimeout(() => platz.pruefe(), 6000);

richteStartOhneNetzEin();

const vollbild = installiereVollbild();

// ------------------------------------------------------------------ Hauptschleife
let tAlt = performance.now(), hudZeit = 0, fpsZaehler = 0, fpsZeit = 0, fps = 0;
const kamPos = new THREE.Vector3();
// Kein Stau vor der Grafikkarte: Braucht sie länger als einen Bildwechsel, sammeln sich sonst Bilder an und kommen schubweise (gemessen: alle
// 0,7 s ein Hänger von 250 ms). Ein neues Bild beginnt erst, wenn höchstens eines noch in Arbeit ist; das hält auch die Steuerung direkt.
const gl = renderer.getContext(), inArbeit = [];
function karteFrei() {
  if (gl.isContextLost()) { inArbeit.length = 0; return true; }
  while (inArbeit.length && gl.clientWaitSync(inArbeit[0], 0, 0) !== gl.TIMEOUT_EXPIRED) gl.deleteSync(inArbeit.shift());
  return inArbeit.length < 2;
}
// Was man hört: Vario, Fahrtwind, Schirm, Umgebung
function klinge(dt) {
  if (!laeuft || flug.gelandet || !flug.m) return; const DR = flug.drache; if (DR) DR.klang.schritt(DR.modell.schlag(), !!DR.ein.spucken, DR.fz);
  const z = flug.z, tw = flug.tonWerte || (flug.tonWerte = { ohr: new THREE.Vector3(), rechts: new THREE.Vector3() });
  /* Beim Drachen piept, was die Luft hergibt: so stiege er mit stillen Flügeln (eigenes Steigen piept nicht), der Sinkton kommt erst bei kräftigem Abwind */ tw.vario = DR ? (DR.fz.luft.y < -2.5 ? DR.fz.luft.y : Math.max(-1, DR.fz.schwebt || DR.fz.sturz ? -1 : DR.fz.netto)) : (flug.auto ? flug.raffer : 1) > 2 ? 0 : flug.m.vario; tw.fahrt = DR ? 7 + Math.min(9, flug.m.fahrt * 0.1) : flug.m.fahrt; tw.sigma = flug.sigma || 0;
  tw.bremse = Math.max(z.bL, z.bR); tw.abriss = z.abrissAnteil; tw.geklappt = z.geklappt - 0.75 * z.ohrFlaeche;
  tw.p = z.p; tw.agl = flug.hb > -100 ? z.p.y - flug.hb : 999;
  tw.ohr.copy(kamera.kam.position); tw.rechts.setFromMatrixColumn(kamera.kam.matrixWorld, 0);
  tw.regen = wetterbild.prasseln; const D = wetterbild.donner; if (D) { wetterbild.donner = null; ton.donner(D.d, ((D.x - tw.ohr.x) * tw.rechts.x + (D.z - tw.ohr.z) * tw.rechts.z) / (Math.hypot(D.x - tw.ohr.x, D.z - tw.ohr.z) || 1)); }
  tw.uhr = flug.e.zeit + z.t / 3600; tw.monat = flug.e.monat; tw.bodenwind = flug.bodenwind ? Math.hypot(flug.bodenwind.x, flug.bodenwind.z) : 0;
  ton.aktualisiere(dt, tw);
}
// Schauer in der Nähe: ein Hinweis je Zelle, sobald die Böenfront in gut fünf Minuten da ist oder die Wolke zu nah kommt (im echten Flug: Blick und Funk)
function warneSchauer(z) {
  const g = z.t > 20 && (flug.schauerNr = (flug.schauerNr || 0) + 1) % 16 === 0 ? flug.atmo.gefahr(z.p, z.t) : null; if (!g || (flug.gewarnt ||= new Set()).has(g.id) || !(g.front < 330 || g.d < 2500)) return;
  flug.gewarnt.add(g.id); const wo = himmelsrichtung(Math.atan2(g.x - z.p.x, -(g.z - z.p.z)) * 180 / Math.PI), km = Math.max(1, Math.round(Math.hypot(g.x - z.p.x, g.z - z.p.z) / 1000));
  notiz(g.front < 60 ? `Böenfront vom Schauer (${km} km ${wo}) ist da` : g.front < 330 ? `Schauer ${km} km ${wo}: Böenfront in etwa ${Math.round(g.front / 60)} min – jetzt landen` : `Überentwicklung ${km} km ${wo}: Abstand halten, rechtzeitig landen`);
}
// Kartenrand: bei 10, 5 und 2 km melden, jenseits davon den Weg zurück nennen
function warneRand(z) {
  if (netz.weg) { const g = H.weltZuGeo(z.p.x, z.p.z); ohneNetz.pruefe(g.lat, g.lon, flug); }
  const f = flug, R = H.rand(z.p.x, z.p.z), d = R ? R.abstand / 1000 : 99, wo = R ? `${himmelsrichtung(Math.atan2(R.x, -R.z) * 180 / Math.PI)}en` : ""; f.randStufe ??= 99;
  if (d < 0) { if (f.randStufe || z.t > f.randZeit + 45) { notiz(`${netz.weg ? "Hier endet das geladene Gelände." : "Hier endet die Karte."} Zurück geht es nach ${wo}.`, 10); f.randStufe = 0; f.randZeit = z.t; } return; }
  const stufe = [2, 5, 10].find((s) => d < s) ?? 99; if (stufe < f.randStufe) notiz(`${netz.weg ? "Das geladene Gelände" : "Die Karte"} endet in ${Math.max(1, Math.round(d))} km im ${wo}`, 8);
  if (stufe < f.randStufe || d > f.randStufe + 2) f.randStufe = stufe;
}
const HAENDE_HOCH = { bremseL: 0, bremseR: 0, gewicht: 0, beschleuniger: 0 };
// Ein Stück Flug rechnen: Luft, Schirm, Mitflieger, Boden, Aufzeichnung, Anzeige
function fliege(dt) {
  if (runde?.drin) { if (flug?.e.runde) gleicheUhr(dt); runde.takt(dt, bord.kreist); }
  if (flug?.drache) { if (laeuft) fliegeDrache(dt); return; }
  if (flug && laeuft && !flug.gelandet) {
    const ein = pausiert ? HAENDE_HOCH : steuerung.lies(dt);
    const z = flug.z, luft = flug.luft || flug.atmo.luft, schwarm = flug.schwarm, raffer = flug.auto ? flug.raffer : 1, dtFlug = dt * raffer, spaet = performance.now() + 25; let nr = 0;
    let seil = null; flug.akku += dtFlug; flug.schwarmZeit ??= z.t;
    flug.atmo.verwalten(z.p, z.t);
    while (flug.akku >= DT) {
      const st = flug.auto ? flug.auto.steuere(z, luft, DT) : ein; if (st.retter && !z.rettung) zieheRetter(true);
      schritt(S, z, st, luft, DT);
      flug.akku -= DT; if (++flug.seilNr % 8 === 0 && (seil = leitungen.beruehrt(z.p, (q) => drehZurueck(z.qq, q), S.mass) || werke.beruehrt(z.p, (q) => dreh(z.qq, q), S.punkte) || umfeld.beruehrt(z.p, (q) => dreh(z.qq, q), S.punkte))) { flug.akku = 0; break; }      // Seile, Masten, Schlösser, Häuser und Bäume, alle 5 Hundertstel
      if (schwarm && z.t - flug.schwarmZeit > 0.0395) { schwarm.schritt(z, flug.m, z.t - flug.schwarmZeit); flug.schwarmZeit = z.t; }      // abwechselnd, damit sich niemand durch den anderen hindurch bewegt
      if (raffer > 1 && ++nr % 50 === 0 && performance.now() > spaet) { flug.akku = 0; break; }      // Zeitraffer nur so schnell, wie das Gerät rechnen kann
    }
    if (flug.auto) rundblick(dt);
    if (schwarm && z.t - flug.schwarmZeit > 1e-6) schwarm.schritt(z, flug.m, z.t - flug.schwarmZeit); flug.schwarmZeit = z.t;
    const V = z.verhaengt; if (flug.auto && V?.seil?.zeit > 1.5 && !z.rettung) zieheRetter(true); verhaenger(z); if (z.rettung?.offen === 1 && !flug.retterOffen) { flug.retterOffen = true; ton.stoss(12); }
    // Boden: Füße des Piloten
    const fuss = dreh(z.qq, v(S.rPilot.x, S.rPilot.y - 0.35, S.rPilot.z));
    const hb = H.bodenUeberall(z.p.x + fuss.x, z.p.z + fuss.z);
    const m = messwerte(S, z, luft);
    flug.vario += (m.vario - flug.vario) * Math.min(1, dtFlug / 0.8);
    flug.hMax = Math.max(flug.hMax, z.p.y);
    const g = dreh(z.qq, z.vb), agl = hb > -100 ? Math.max(0, z.p.y + fuss.y - hb) : 9999, jetztGelandet = z.p.y + fuss.y < hb;
    flug.schrieb.nimm(z.t, z.p, { vario: flug.vario, agl: Math.min(agl, 9999), fahrt: m.fahrt, grund: m.grund, spur: (Math.atan2(g.x, -g.z) * 180 / Math.PI + 360) % 360, kurs: m.kurs, wind: flug.wind, bremseL: z.bL, bremseR: z.bR, gas: z.bar, klapp: z.geklappt - z.ohrFlaeche, auto: !!flug.auto }, jetztGelandet);
    if (raffer > 1 && agl < 200 && flug.auto.lotse.zustand.landen) stelleRaffer(1);          // die Landung in Ruhe
    if (jetztGelandet || seil) landung(m, jetztGelandet ? null : seil);
    // feine Höhen für die Physik in der Nähe halten
    flug.nachladen -= dt;
    if (flug.nachladen < 0) {
      const zf = H.feinsteStufe(z.p.x, z.p.z);
      flug.nachladen = 2; leitungen.ladeUm(z.p.x, z.p.z, 4200); H.ladeUm(z.p.x, z.p.z, 1200, zf); H.ladeUm(z.p.x, z.p.z, 2500, Math.max(H.zMin, zf - 1));
      flug.vergessen = (flug.vergessen || 0) + 1;
      if (flug.vergessen % 15 === 0) H.vergiss(z.p.x, z.p.z);   // alle 30 s: Höhen weit hinter dem Piloten freigeben
    }
    flug.m = m; flug.hb = hb; const schlimm = z.geklappt - z.ohrFlaeche > 0.4 || (z.abrissAnteil > 0.5 && z.bStall < 0.1 && Math.max(z.bL, z.bR) < 0.6 && !z.ohren) || (m.vario < -14 || z.krawatte && m.vario < -6) && !z.rettung; flug.not = schlimm ? (flug.not || 0) + dtFlug : Math.max(0, (flug.not || 0) - 2 * dtFlug);
    flug.tonZeit = (flug.tonZeit || 0) - dt;
    if (flug.tonZeit < 0) {                                   // viermal je Sekunde: örtlicher Wind für Anzeige, Ton und Wasser
      flug.tonZeit = 0.25; const tl = flug.atmo.teile(z.p, z.t), f = z.t < 1 ? 1 : 0.12;
      naesse(z, tl.regen, 0.25 * raffer); warneSchauer(z); warneRand(z);
      flug.sigma = tl.sigma; flug.wind.x += (tl.wind.x - flug.wind.x) * f; flug.wind.z += (tl.wind.z - flug.wind.z) * f;
      if (hb > -100) flug.bodenwind = flug.atmo.teile({ x: z.p.x, y: hb + 10, z: z.p.z }, z.t).wind;
    }
    if (z.t > flug.sonneZeit + 0.5) { flug.sonneZeit = z.t; const s = sonneAn(z.p, flug.e, flug.e.zeit + z.t / 3600); himmel.setzeSonne(s.richtung, s.hoehe); wandereSchnee(z.p, flug.e); }   // die Sonne wandert mit; in Stufen von 15 s rückten alle Wolkenschatten ein paar Meter auf einmal
    hudZeit -= dt;
    if (hudZeit < 0) { hudZeit = 0.1; anzeige(m, hb); }
  }
}
// Gemeinsame Runde: Bleibt dieser Rechner hinter der Rundenzeit zurück (verschluckte Bilder, Fenster im Hintergrund), rückt die Uhr der Luft nach
function gleicheUhr(dt) {
  const f = flug, ab = (runde.zeit() - f.e.zeit) * 3600 - f.z.t; if (f.gelandet || Math.abs(ab) < 0.05) return;
  f.e.zeit += (f.z.t < 5 || Math.abs(ab) > 1.5 ? ab : ab * Math.min(1, dt / 1.2)) / 3600; f.atmo.stelleUhr(f.e.zeit); f.plan.uhr0 = f.e.zeit;
}
// Fenster im Hintergrund: Der Browser zeichnet nicht mehr. In einer Runde fliegt der Schirm trotzdem weiter, sonst hinge er für die anderen in der Luft
// – aber nicht ewig: Nach zwei Minuten gilt der Flug als beendet, sonst flöge er ohne Piloten, bis er irgendwo einschlägt
let verdecktAb = 0;
setInterval(() => { if (!document.hidden) verdecktAb = 0; if (!document.hidden || !flug?.e.runde || !runde?.drin) return; const j = performance.now(); verdecktAb ||= j;
  if (j - verdecktAb > 120000 && !flug.auto) { insMenue(); notizMenue("Das Spiel lag länger im Hintergrund, deshalb ist dein Schirm aus der Luft. In der Runde bist du noch.", 12); return; }
  let dt = Math.min(2, (j - tAlt) / 1000); tAlt = j; for (; dt > 1e-3; dt -= 0.1) fliege(Math.min(0.1, dt)); }, 500);
function bild(jetzt) {
  requestAnimationFrame(bild);
  if (!karteFrei() && jetzt - tAlt < 1000) return;
  const dt = Math.min(0.1, (jetzt - tAlt) / 1000); tAlt = jetzt;
  fpsZaehler++; fpsZeit += dt; if (fpsZeit > 1) { fps = fpsZaehler / fpsZeit; fpsZaehler = 0; fpsZeit = 0; }
  const inKarte = karte.offen && (karte.bereit || !flug);                       // im Flug bleibt der Blick nach draußen, bis die Karte steht
  if (karteImFlug !== (inKarte && !!flug)) document.body.classList.toggle("karteImFlug", karteImFlug = inKarte && !!flug);
  if (!inKarte) grafik.schritt(dt, fps, !!flug && laeuft && !pausiert && !flug.gelandet);     // Stufe nur vor dem Zeichnen wechseln
  fliege(dt);
  betrachter.schritt(dt, jetzt);
  if (flug && pausiert) bordkarte.werte(jetzt, uhr(flug.e.zeit + flug.z.t / 3600));
  if (inKarte) {
    if (flug) { if (!flug.drache) kamera.aktualisiere(dt, flug.z, S, schirm3d, steuerung.blick, (x, z) => H.hoehe(x, z)); klinge(dt); }
    karte.zeichne(dt, jetzt); const zaun = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); if (zaun) inArbeit.push(zaun); return;
  }
  if (flug) {
    if (flug.drache) flug.drache.bild(dt, kamera.modus === "ego");
    else { kamera.aktualisiere(dt, flug.z, S, schirm3d, steuerung.blick, (x, z) => H.hoehe(x, z)); schirm3d.aktualisiere(flug.z, kamera.modus === "ego", kamera.kam, renderer.domElement.height); }
    mitflieger3d.aktualisiere([flug.schwarm, runde?.mit], kamera.kam, renderer.domElement.height, innerHeight);
    wolken.aktualisiere(flug.atmo, flug.z.t, kamera.kam.position); wetterbild.aktualisiere(dt, flug.atmo, flug.z.t, kamera.kam, flug.wind, { b: renderer.domElement.width, h: renderer.domElement.height });
    windsaecke.aktualisiere(dt, flug.atmo, flug.z.t, kamera.kam.position);
    klinge(dt);
  } else {
    // Menü: stehender Blick von der Talseite auf den gewählten Startplatz (bis 29.12.2026 kreiste die Kamera; das sah aus, als flöge der Schirm im Hintergrund weiter)
    const sp = startplaetze[+$("wStart").value || 0], q = sp.welt, t = sp.bergab ?? { x: 0, z: 1 }, h = sp.hoehe ?? 1600, x = q.x + t.x * 2300 - t.z * 700, z = q.z + t.z * 2300 + t.x * 700, hb = H.hoehe(x, z);
    kamera.kam.position.set(x, Math.max(h + 350, hb > -400 ? hb + 250 : 0), z);
    kamera.kam.up.set(0, 1, 0); kamera.kam.lookAt(q.x, h - 150, q.z); kamera.kam.updateProjectionMatrix();
    if (!himmel.sonneVektor) { const { sonne } = wetterAus(leseMenue()); himmel.setzeSonne(sonne.richtung, sonne.hoehe); }
  }
  if (runde?.drin && flug) { kamera.kam.updateMatrixWorld(); runde.hud(jetzt, kamera.kam, flug.z, flug.m?.kurs ?? flug.kurs, !flug.gelandet || !pausiert); }
  kamPos.copy(kamera.kam.position);
  gelaende.aktualisiere(kamPos, jetzt);
  wald.aktualisiere(kamPos, { kamera: kamera.kam, voraus: flug ? null : startplaetze[+$("wStart").value || 0].welt });   // im Menü schon den Wald am Startplatz bauen
  haeuser.aktualisiere(kamPos); bauwerke.aktualisiere(kamPos);
  leitungsbild.aktualisiere(kamPos, flug ? flug.z.t : jetzt / 1000, flug ? flug.e.zeit + flug.z.t / 3600 : +$("wZeit").value, { b: renderer.domElement.width, h: renderer.domElement.height });
  const sonne = himmel.licht.sonneRichtung.value;
  bergschatten.aktualisiere(kamPos, sonne, flug ? Math.max(1.5, dt * 80) : 4);       // höchstens 8 % der Bildzeit
  const frei = flug ? bergschatten.sonneBei(flug.z.p.x, flug.z.p.y, flug.z.p.z) : 1;
  himmel.aktualisiere(kamera.kam, flug ? 1 - (1 - wolken.deckungBei(flug.z.p)) * frei : 0, bergschatten.sonneBei(kamPos.x, kamPos.y, kamPos.z));
  if (flug) { const k = flug.drache ? flug.drache.schatten() : schirm3d.kappenlage(); flug.drache?.licht(sonne, himmel.sonne.color, Math.min(1, himmel.sonne.intensity / 2.6)); setzeSchirmSchatten(himmel.licht, sonne, k.ort, k.quer, k.lang, k.pilot); } else setzeSchirmSchatten(himmel.licht, sonne, null);
  // Wasser: Wellen laufen mit dem Wind (Bodenwind unter dem Piloten), dann das Spiegelbild
  gelaende.welle(dt, flug?.bodenwind);
  kamera.kam.updateMatrixWorld();
  spiegel.vorZeichnen(szene, kamera.kam, gelaende.spiegelHoehe(kamera.kam, kamPos));
  const hGrund = H.hoehe(kamPos.x, kamPos.z);
  schlag.vorZeichnen(kamera.kam, hGrund > -400 ? kamPos.y - hGrund : 500, sonne);
  nachbild.zeichne(szene, kamera.kam); flug?.drache?.nachZeichnen?.();
  const zaun = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); if (zaun) inArbeit.push(zaun);
}
requestAnimationFrame(bild);

// Boden berührt – oder seil: das Feld einer Leitung oder Seilbahn, in das der Schirm geflogen ist, oder ein Bauwerk
function landung(m, seil = null) {
  const z = flug.z;
  flug.gelandet = true; if (flug.e.runde) runde.gelandet();
  const retter = z.rettung?.offen > 0.8, hart = !!seil || m.vario < (retter ? -8 : -3.5) || m.grund > 11; if (flug.schwarm) flug.schwarm.spieler.gelandet = 1;
  ton.landung(hart);
  const w = werteAus(flug.schrieb.alsFlug()).wert, sek = Math.round(z.t), k = (x, n = 1) => x.toFixed(n).replace(".", ","), std = Math.floor(sek / 3600), W = w.wertung, f = flug;
  const zeilen = [["Flugzeit", `${std ? `${std}:${String(Math.floor(sek / 60) % 60).padStart(2, "0")} h` : `${Math.floor(sek / 60)}:${String(sek % 60).padStart(2, "0")} min`}`], ["größte Höhe", `${Math.round(flug.hMax)} m`], ["Höhengewinn", `${Math.round(w.gewinn)} m`], ["bestes Steigen", `${k(w.bestes)} m/s`], ["geflogen", `${k(w.weg / 1000)} km`],
    W.fai.km > 5 ? ["FAI-Dreieck", `${k(W.fai.km)} km`] : W.dreieck.km > 5 ? ["Dreieck", `${k(W.dreieck.km)} km`] : ["freie Strecke", `${k(W.frei.km)} km`], seil ? ["Hindernis", seil.name || ARTEN[seil.art].name] : ["Aufsetzen", `${k(Math.max(0, -m.vario))} m/s Sinken, ${(m.grund * 3.6).toFixed(0)} km/h`]];
  const text = `<dl>${zeilen.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join("")}</dl>`;
  f.tafel = [seil ? (seil.womit || ARTEN[seil.art].womit).replace(/^./, (c) => c.toUpperCase()) : retter ? "Am Rettungsschirm gelandet" : !H.drin(z.p.x, z.p.z) ? "Außerhalb der Karte gelandet" : z.verhaengt?.seil ? "Verhängt abgestürzt" : hart ? "Harte Landung" : "Gelandet", text]; $("kSelbst").hidden = $("kRaffer").hidden = $("kRetter").hidden = true; sichereFlug(); setTimeout(() => { if (flug === f) pause(true, ...f.tafel); }, 600);
}

const zahl = (x, n = 0) => x.toFixed(n).replace(".", ",").replace("-", "−");
/** Bremsbalken am Bildrand. Liegt ein Daumen auf, steht der Balken neben ihm: Anfang am Aufsetzpunkt, Füllung bis zum Finger, unteres Ende = 100 % */
function zeigeBremse(id, seite, wert) {
  const d = istTouch && !flug.auto ? steuerung.daumenZug(seite) : null, e = $(id), b = e.parentElement.style; e.style.height = `${(d ? d.weg / d.zug : wert) * 100}%`;
  if (d) { b.top = `${d.y0}px`; b.bottom = "auto"; b.height = `${d.zug}px`; } else if (b.top) b.top = b.bottom = b.height = "";
}
function anzeige(m, hb) {
  const z = flug.z;
  const vz = $("varioZeile");
  $("vario").textContent = (flug.vario >= 0 ? "+" : "") + zahl(flug.vario, 1);
  vz.className = flug.vario > 0.2 ? "steigen" : flug.vario < -1.8 ? "sinken" : "";
  $("hoehe").textContent = Math.round(z.p.y);
  $("agl").textContent = hb > -100 ? Math.round(z.p.y - hb) : "–";
  $("fahrt").textContent = Math.round(m.fahrt * 3.6);
  $("grund").textContent = Math.round(m.grund * 3.6);
  const sek = Math.floor(z.t); $("zeit").textContent = `${sek >= 3600 ? `${Math.floor(sek / 3600)}:${String(Math.floor(sek / 60) % 60).padStart(2, "0")}` : Math.floor(sek / 60)}:${String(sek % 60).padStart(2, "0")}`;
  $("kurs").textContent = `${himmelsrichtung(m.kurs).replace("Nordost", "NO").replace("Nordwest", "NW").replace("Südost", "SO").replace("Südwest", "SW")} ${Math.round(m.kurs)}°`;
  // Wind: Pfeil zeigt, wohin der Wind weht, relativ zur eigenen Flugrichtung (oben = vorn)
  const w = flug.wind, ws = Math.hypot(w.x, w.z);
  const wohin = Math.atan2(w.x, -w.z) * 180 / Math.PI;
  $("windpfeil").style.transform = `rotate(${wohin - m.kurs + 180}deg)`;
  const nordW = -m.kurs * Math.PI / 180, nord = $("windnord").style;   // Norden auf dem Rand der Rose, dreht mit dem Kurs mit
  nord.left = `${50 + 50 * Math.sin(nordW)}%`; nord.top = `${50 - 50 * Math.cos(nordW)}%`;
  $("windtext").textContent = ws > 0.3 ? `${Math.round(ws * 3.6)} km/h aus ${himmelsrichtung(wohin + 180)}` : "windstill";
  // Bordcomputer: Anzeige im Cockpit (nur wenn man sie sieht) und Thermikassistent unter der Windrose
  bord.nimm({ t: z.t, p: z.p, vario: flug.drache ? flug.drache.fz.netto : flug.vario, fahrt: m.fahrt, grund: m.grund, kurs: m.kurs, wind: w, agl: hb > -100 ? z.p.y - hb : 9999, uhrText: uhr(flug.e.zeit + z.t / 3600),
    landeplatz: flug.landeplatz, trimm: S.d.ziel.trimm / 3.6, besteGz: S.d.ziel.gleiten });
  if (++flug.anzeigeNr % 2 === 0) {
    if (kamera.modus === "ego" && !flug.drache) { bord.zeichne(schirm3d.varioBild); schirm3d.varioTex.needsUpdate = true; }
    $("thermikkreis").hidden = !bord.kreist; if (bord.kreist) bord.zeichneRund($("thermikkreis"));
  }
  const P = flug.plan; let n = null, wende = flug.auto?.lotse.zustand.wendeNeu ?? null;
  if (P.da || wende) {
    if (flug.auto) flug.auto.lotse.zustand.wendeNeu = null; else wende = P.weg.nimm(z.p);
    if (wende) notiz(wende === "Heimweg" ? "Es wird spät: Der Autopilot kürzt ab und fliegt heim." : wende === "Abend" ? "Die Thermik ist zu Ende, jetzt wird gelandet." : P.weg.fertig ? `${wende} erreicht – Strecke geschafft!` : `${wende} erreicht · noch ${zahl(P.weg.rest / 1000)} km`, 8);
    if (wende && wende !== "Heimweg" && wende !== "Abend" && P.weg.fertig && flug.auto && flug.e.strecke === "gross") haengeRundeAn(flug);
    n = P.naechste(z.p, flug.wind, S.d.ziel.trimm / 3.6, S.d.ziel.gleiten); if (n && flug.drache) n.ankunft = -999;      // er gleitet nicht, er fliegt
  }
  $("streckenzeile").hidden = !n; if (n) { $("zielpfeil").style.transform = `rotate(${n.kurs - m.kurs}deg)`; $("zieltext").textContent = `${n.name} · ${zielText(n)}`; }
  zeigeBremse("bremseL", -1, z.bL); zeigeBremse("bremseR", 1, z.bR);
  $("gasWert").style.width = `${z.bar * 100}%`;
  // Am Rechner mit Zahl und eingestelltem Wert (Strich): Der Schirm folgt dem Rad erst nach einem Augenblick
  if (!istTouch) { const g = flug.auto ? z.bar : steuerung.ein.beschleuniger; $("gasText").textContent = `Gas ${Math.round(g * 100)} %`; $("gasSoll").style.left = `${g * 100}%`; $("gas").classList.toggle("neu", performance.now() - (steuerung.gasNeu ?? -1e9) < 1300); }
  const not = !flug.gelandet && !z.rettung && !flug.auto && inNot(); $("kRetter").hidden = !not; if (not) $("kRetter").textContent = istTouch ? "Rettung ziehen" : "Rettung ziehen: Taste F";
  const klapp = klapperArt(S, z, flug.klapper ??= {});
  const meld = z.rettung ? (z.rettung.offen < 1 ? "Rettung öffnet" : "") : z.verhaengt?.seil ? `Verhängt${flug.verhaengtMit ? ` mit ${flug.verhaengtMit}` : ""}!` : flug.krawatte ? `Verhänger ${flug.krawatte}!${flug.auto ? "" : ` ${flug.krawatte === "links" ? "Rechts" : "Links"} gegenhalten, Stabilo${istTouch ? "" : " (O)"}`}` : klapp ? (klapp === "front" ? "Frontklapper!" : klapp === "beide" ? "Klapper beidseitig!" : `Klapper ${klapp}!`) : z.bStall > 0 || z.bNach > 0 ? "" : z.abrissAnteil > 0.3 ? (z.ohren > 0 ? "Sackflug! Ohren auf, Gas" : "Strömungsabriss!") : "";
  const hilfe = !flug.auto && !flug.gelandet && !z.rettung; $("kOhren").hidden = !hilfe || (!istTouch && !steuerung.ein.ohren && !flug.krawatte); $("kOhren").textContent = flug.krawatte ? "Stabilo" : "Ohren"; $("kBStall").hidden = !hilfe || S.d.leinen <= 2 || (!istTouch && !steuerung.ein.bStall);
  $("kOhren").classList.toggle("an", !!steuerung.ein.ohren); $("kBStall").classList.toggle("an", !!steuerung.ein.bStall);
  $("meldung").hidden = !meld; $("meldung").textContent = meld; $("meldung").classList.toggle("lang", meld.length > 26);
  $("bildrate").hidden = !grafikWahl.anzeige; if (grafikWahl.anzeige) $("bildrate").textContent = grafik.text(fps);
  if (parameter.has("fps")) $("zeit").textContent += ` · ${fps.toFixed(0)} fps · ${gelaende.zaehler.kacheln} K · ${((gelaende.zaehler.dreiecke + wald.zaehler.dreiecke + haeuser.zaehler.dreiecke) / 1000).toFixed(0)}k △ · ${(wald.zaehler.baeume / 1000).toFixed(1)}k 🌲 · ${haeuser.zaehler.haeuser} 🏠${spiegel.zaehler.hoehe != null ? " · 🪞" : ""} · ${grafik.stufe}`;
}

// ------------------------------------------------------------------ Mit Freunden fliegen
let eigeneFelder = null, orteWelt = null; const rundenkarte = new Rundenkarte({ H, runde: () => runde, touch: istTouch, wo: ortWort });
/** „4 km nordöstlich von Hochries“: Lage nach dem nächsten bekannten Start- oder Landeplatz */
function ortWort(p) {
  let n = null, d = Infinity; for (const o of orteWelt ??= ORTE_WELT()) { const w = Math.hypot(o.x - p.x, o.z - p.z); if (w < d) { d = w; n = o; } } if (!n) return ""; const name = n.name.replace(/ \(.*/, "");
  const wohin = ["nördlich", "nordöstlich", "östlich", "südöstlich", "südlich", "südwestlich", "westlich", "nordwestlich"][Math.round((Math.atan2(p.x - n.x, n.z - p.z) * 180 / Math.PI + 360) / 45) % 8];
  return d < 800 ? `bei ${name}` : `${d < 9500 ? (d / 1000).toFixed(1).replace(".", ",") : Math.round(d / 1000)} km ${wohin} von ${name}`;
}
/** Wetter für „Heute startbar“ auf der 3D-Karte: an(p) → Wind am Startplatz p (m/s, aus der vorgerechneten Tafel) und Höhenwind dort { grad, kmh }, von – bis = wann man dort starten kann.
 *  Es gilt das Wetter des Menüs oder der Runde zur eingestellten Uhrzeit. null = noch nicht bekannt (echtes Wetter lädt noch) */
let windtafel = null, windtafelDa = null;
const holeWindtafel = () => windtafelDa ??= Promise.all([abruf("kacheln/uebersicht/startwind.json", "json"), abruf("kacheln/uebersicht/startwind.bin", "arrayBuffer")]).then(([k, b]) => { if (k && b) { windtafel = new Startwindtafel(k, b); karte.windNeu(); } }).catch((e) => { console.warn("Windtafel:", e.message); setTimeout(() => { windtafelDa = null; }, 60000); });      // fehlt sie ganz, zählt nur der Höhenwind
function startwetter() {
  const e = leseMenue(), r = !!runde?.drin, E = e.datum ? (echtes.datum === e.datum ? echtes.E : null) : null; holeWindtafel(); if (e.datum && !E?.S.L.length) return null;
  const passend = !e.datum && !r && e.windaus === $("wRichtung").options[0].value, bezug = e.bezug ?? startplaetze[e.start].hoehe ?? 1500, mez = (h) => h - (e.monat > 2 && e.monat < 10 ? 1 : 0);
  const hoch = (p, h) => (E ? E.windAn(p.lat, p.lon, p.hoehe, h) : passend ? { grad: p.richtung, kmh: e.wind } : aufHoehe(e.richtung, e.wind, bezug, p.hoehe));
  const am = (p, h) => { const P = windtafel?.platz(p.gebiet, p.name), o = hoch(p, h); if (!o) return null; return { hoch: o, wind: P ? startwind(P, { monat: e.monat, mez: mez(h), grad: o.grad, kmh: o.kmh, waerme: E ? 1 : e.thermik }) : { x: -Math.sin(o.grad * Math.PI / 180) * o.kmh / 3.6, z: Math.cos(o.grad * Math.PI / 180) * o.kmh / 3.6 }, tafel: !!P }; };
  return { uhr: uhr(e.zeit), runde: r, echt: !!E, passend, grad: e.richtung, kmh: e.wind, key: [e.datum || `${e.monat}|${e.richtung}|${e.wind}|${e.thermik}|${bezug}|${passend}`, e.zeit, E?.S.L.length, !!windtafel].join("|"),
    // für die Windpfeile über der Insel: Wind in der Höhe y (freie Luft) und wie weit der Talwind gerade aufgewacht ist (Tagesgang am gewählten Start, gilt als Schätzung für alle Täler)
    hochAn: (lat, lon, y) => (E ? E.windAn(lat, lon, y, e.zeit, true) : aufHoehe(e.richtung, e.wind, bezug, y)), tal: berichtTag?.stand(e.zeit).talwind ?? 0.5,
    an(p) { const w = am(p, e.zeit); if (w) w.gut = startbar(w.wind, p.richtung); return w; },
    zeiten(p) { const L = []; for (let h = 8; h <= 19.5; h += 0.5) { const w = am(p, h); if (w && startbar(w.wind, p.richtung) === 2) { const l = L.at(-1); if (l && l[1] === h - 0.5) l[1] = h; else L.push([h, h]); } } return L.filter((l) => l[1] > l[0]).map((l) => l.map(uhr)); } };
}
runde = new Runde({ gebiet: GEBIET, gebiete: GEBIETE, H, touch: istTouch, notiz, klar: (o, x, y, z) => wolken.klarBis(o, x, y, z), ort: () => startplaetze[+$("wStart").value].name, wo: ortWort, zeigeKarte: () => karte.oeffne(),
  holeWetter, wetter: () => { const e = leseMenue(); return { vorhersage: !!e.datum && vorhersagetag(e), datum: e.datum, monat: e.monat, zeit: e.zeit, wind: e.wind, thermik: e.thermik, labil: e.labil, windaus: e.windaus === "auto" ? "auto" : +e.windaus, windgrad: e.richtung, hoehe: startplaetze[e.start].hoehe ?? 1500 }; },
  waehleGebiet: (g) => { $("wGebiet").value = g; $("wGebiet").dispatchEvent(new Event("change")); }, stellen: (L) => { flug?.e.runde && flug.atmo.nimmStellen(L); vorschau.atmo?.nimmStellen(L); },
  wechsle: (drin) => {                                              // Wetterfelder zeigen die Runde und sind so lange fest
    document.body.classList.toggle("runde", drin); if (drin && !eigeneFelder) eigeneFelder = WETTERFELDER.map((id) => $(id).value);
    if (drin) { const W = runde.wetter; $("wArt").value = W.datum ? Object.keys(TAGE).find((k) => W.datum === inTagen(TAGE[k])) ?? "echt" : "selbst"; if (W.datum && $("wArt").value === "echt") $("wTag").value = W.datum; $("wMonat").value = W.monat; begrenzeZeit(W.monat); $("wZeit").value = W.zeit; $("wRichtung").value = W.windaus === "auto" ? "auto" : W.windaus; $("wWind").value = W.wind; $("wThermik").value = W.thermik; $("wLabil").value = [0, 0.5, 1, 2].reduce((a, b) => (Math.abs(b - (W.labil || 0)) < Math.abs(a - (W.labil || 0)) ? b : a)); $("wPiloten").value = 0; }
    if (drin) { const g = JSON.parse(sessionStorage.getItem("gleitschirm.rundenstart") || "null"); if (g?.id === runde.fassung.id && g.gebiet !== startGebiet && g.gebiet in GEBIETE) nimmStartGebiet(g.gebiet); }      // Seite neu geladen: wieder das selbst gewählte Startgebiet
    else if (startGebiet !== GEBIET) { localStorage.setItem("gleitschirm.gebiet", startGebiet); const u = new URL(location.href); if (u.searchParams.has("gebiet")) { u.searchParams.set("gebiet", startGebiet); history.replaceState(history.state, "", u); } }
    if (!drin && eigeneFelder) { WETTERFELDER.forEach((id, i) => { $(id).value = eigeneFelder[i]; }); eigeneFelder = null; if (flug?.e.runde) { flug.e.runde = null; if (flug.schwarm) flug.schwarm.anzahl = Math.max(6, flug.schwarm.alle.length); if (flug.auto) $("kRaffer").hidden = false; } }
    for (const o of $("wSchirm").options) if (DRACHEN[o.value]) o.disabled = drin; if (drin && DRACHEN[$("wSchirm").value]) { $("wSchirm").value = meinSchirm; zeigeSchirm(); notizMenue(`In einer Runde fliegen alle mit dem Gleitschirm, du mit dem ${SCHIRME[meinSchirm].name}.`, 7); }
    zeigeWetterfelder(); for (const id of WETTERFELDER) $(id).disabled = drin; vorschau.key = ""; berichtKey = ""; if (!flug) briefing();
  } });
setInterval(() => { if (runde.drin && !flug && bereit) briefing(); }, 60000);
// Höhenprofile kamen nicht: im Hintergrund nachholen, erst dann den Bericht erneuern
setInterval(async () => { const E = echtes.E; if (flug || !bereit || !echtes.da || !E?.ohneHoehe || !E.start || navigator.onLine === false || !datumWahl()) return; await E.bereite(E.start.x, E.start.z, !!runde?.drin).catch(() => {}); if (!E.ohneHoehe && !flug && echtes.E === E) { vorschau.key = ""; berichtKey = ""; briefing(); } }, 30000);
setInterval(() => { if (!flug && bereit && echtes.da === false && echtes.grund && datumWahl()) { echtes.key = ""; briefing(); } }, 30000);      // Messwerte kamen nicht: im Menü von selbst noch einmal versuchen

// für Prüfskripte
window.__sim = { echtes, aktuell, platz, vollbild, vorrat, netz, geladen, ohneNetz, get drachenSteuerung() { return drachenSteuerung; }, wetterbild, himmel, runde, bauwerke, werke, umfeld, vorschauLuft: vorschau, get flug() { return flug; }, karte, bordkarte, betrachter, pause, speicher, stelleRaffer, grafik, bergschatten, schlag, nachbild, H, gelaende, wald, haeuser, leitungen, leitungsbild, spiegel, renderer, kamera, starteFlug, setzeAuto, steuerung, himmel, wolken, get schirm3d() { return schirm3d; }, ton, windsaecke, get S() { return S; }, luftdaten, vorschau, startplaetze, get fps() { return fps; } };
