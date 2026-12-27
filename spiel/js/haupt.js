// haupt.js – Gleitschirm-Simulation: Laden, Startmenü, Hauptschleife (Physik mit festem Schritt, Zeichnen je Bild), Anzeige.
import * as THREE from "../vendor/three.module.js";
import { Hoehen } from "./kern/gelaende-daten.js";
import { sonnenstand } from "./kern/sonne.js";
import { schneeGrenze } from "./kern/jahreszeit.js";
import { baueAtmosphaere } from "./kern/atmosphaere.js";
import { SCHIRME, PILOT } from "./kern/schirm-daten.js";
import { baueSchirm, startZustand, schritt, messwerte } from "./kern/flugmodell.js";
import { lageWinkel, dreh, v } from "./kern/mathe.js";
import { Gelaende } from "./welt/gelaende.js";
import { Himmel } from "./welt/himmel.js";
import { Schirm3D } from "./welt/schirm3d.js";
import { Wald } from "./welt/wald.js";
import { vonVorn } from "./welt/tiefe.js";
import { Haeuser } from "./welt/haeuser.js";
import { Wolken } from "./welt/wolken.js";
import { Spiegel } from "./welt/spiegel.js";
import { Steuerung } from "./steuerung.js";
import { Kamera } from "./kamera.js";
import { Ton } from "./ton.js";
import { Tonregler, tonstand } from "./tonregler.js";
import { Klangorte } from "./welt/klangorte.js";
import { Windsaecke } from "./welt/windsack.js";

const $ = (id) => document.getElementById(id);
const DT = 1 / 150;
const parameter = new URLSearchParams(location.search);
// Gebiet: ?gebiet=… oder zuletzt gewählt (Menü lädt die Seite mit dem neuen Gebiet neu)
const GEBIETE = { koessen: "Kössen (Unterberghorn)", neunerkoepfle: "Tannheimer Tal (Neunerköpfle)",
  pustertal: "Dolomiten bis Drautal (Gröden, Sella, Kronplatz, Sillian, Lienz, Emberger Alm)" };
// frühere Einzelgebiete gehören jetzt zur durchfliegbaren Region: alte Links und die gemerkte Wahl führen dorthin, zum passenden Startplatz
const FRUEHER = { sillian: ["pustertal", "Thurntaler"], embergeralm: ["pustertal", "Emberger"] };
const GEBIET_ROH = [parameter.get("gebiet"), localStorage.getItem("gleitschirm.gebiet"), "koessen"].find((g) => g && (g in GEBIETE || g in FRUEHER));
const GEBIET = FRUEHER[GEBIET_ROH]?.[0] ?? GEBIET_ROH;
if (FRUEHER[GEBIET_ROH] && localStorage.getItem("gleitschirm.gebiet") === GEBIET_ROH) localStorage.setItem("gleitschirm.gebiet", GEBIET);
const BASIS = parameter.get("daten") || `kacheln/${GEBIET}/`;
const JAHR = 2026;
const TEST = parameter.has("test");        // Prüfskripte: kein Mausfang, keine Pause beim Verlust

addEventListener("error", (e) => { $("fehler").hidden = false; $("fehler").textContent = `Fehler: ${e.message}\n${e.filename}:${e.lineno}`; });
addEventListener("unhandledrejection", (e) => { $("fehler").hidden = false; $("fehler").textContent = `Fehler: ${e.reason?.message || e.reason}`; });

let flug = null;           // laufender Flug: { z, atmo, e, start, ... }
let laeuft = false, pausiert = false;

// ------------------------------------------------------------------ Grundgerüst
const flaeche = $("flaeche");
const istTouch = matchMedia("(pointer: coarse)").matches;
if (istTouch) document.body.classList.add("touch");
const renderer = new THREE.WebGLRenderer({ canvas: flaeche, antialias: !istTouch, logarithmicDepthBuffer: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio, istTouch ? 1.5 : 1.25));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setOpaqueSort(vonVorn);   // von vorn nach hinten: Verdecktes wird übersprungen
// Tonwert: Probe über ?ton=aces|agx|neutral und ?bel=<Belichtung> (zum Vergleichen)
{ const t = { aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping, neutral: THREE.NeutralToneMapping }[new URLSearchParams(location.search).get("ton")];
  if (t) { renderer.toneMapping = t; renderer.toneMappingExposure = +(new URLSearchParams(location.search).get("bel") || 1); } }
const szene = new THREE.Scene();
const kamera = new Kamera(innerWidth / innerHeight);
function groesse() { renderer.setSize(innerWidth, innerHeight, false); kamera.kam.aspect = innerWidth / innerHeight; kamera.kam.updateProjectionMatrix(); }
addEventListener("resize", groesse); groesse();

const himmel = new Himmel(szene);
const gebiet = await fetch(BASIS + "gebiet.json").then((r) => r.json());
const H = new Hoehen(gebiet, (pfad) => fetch(BASIS + pfad).then((r) => { if (!r.ok) throw new Error(`${pfad}: ${r.status}`); return r.arrayBuffer(); }));
const gelaende = new Gelaende(szene, H, renderer, himmel.licht, { basis: BASIS, faktor: istTouch ? 1.2 : 1.4 });
const haeuser = new Haeuser(szene, H, himmel.licht, { basis: BASIS, radius: istTouch ? 2100 : 2600 });
const wald = new Wald(szene, H, himmel.licht, { basis: BASIS, radius: istTouch ? 1400 : 1700, voll: istTouch ? 750 : 1000, mittel: istTouch ? 300 : 420, haeuser, wasserU: gelaende.wasserU });
const steuerung = new Steuerung(flaeche);
const ton = new Ton(new Klangorte(H, BASIS), H);
const S = baueSchirm(SCHIRME.codexL, PILOT);
const schirm3d = new Schirm3D(szene, S, himmel.licht);
const wolken = new Wolken(szene, himmel.licht);
const windsaecke = new Windsaecke(szene, H, gebiet.landeplaetze || []);
// Spiegelbild für Seen und Flüsse (zweiter Durchgang; Handy kleiner und nur jedes zweite Bild)
const spiegel = new Spiegel(renderer, gelaende.wasserU, { anteil: parameter.has("ohneSpiegel") ? 0 : istTouch ? 0.35 : 0.5, jedesZweite: true });
spiegel.vorher = (h) => gelaende.unterWasser(h);
spiegel.ausblenden = [wald.fern];   // Bäume in der Fernform fehlen im Spiegelbild (das Luftbild zeigt den Wald dort ohnehin dunkel)
schirm3d.gruppe.visible = false;

// Startplätze mit Höhe und Startrichtung (bergab)
const startplaetze = gebiet.startplaetze.map((s) => ({ ...s, welt: H.geoZuWelt(s.lat, s.lon) }));

// ------------------------------------------------------------------ Menü
const einst = JSON.parse(localStorage.getItem("gleitschirm.einst") || "{}");
for (const [id, k] of [["wMonat", "monat"], ["wZeit", "zeit"], ["wRichtung", "windaus"], ["wWind", "wind"], ["wThermik", "thermik"], ["wSicht", "sicht"]])
  if (einst[k] != null) $(id).value = einst[k];
startplaetze.forEach((s, i) => { const o = document.createElement("option"); o.value = i; o.textContent = s.name; $("wStart").append(o); });
const startFrueher = FRUEHER[GEBIET_ROH] ? startplaetze.findIndex((s) => s.name.includes(FRUEHER[GEBIET_ROH][1])) : -1;
const startGemerkt = startFrueher >= 0 ? startFrueher : einst.startJe?.[GEBIET] ?? (GEBIET === "koessen" ? einst.start : null);
if (startGemerkt != null && startGemerkt < startplaetze.length) $("wStart").value = startGemerkt;
// Gebietswahl und Überschrift
for (const [k, n] of Object.entries(GEBIETE)) { const o = document.createElement("option"); o.value = k; o.textContent = n; $("wGebiet").append(o); }
$("wGebiet").value = GEBIET;
$("wGebiet").addEventListener("change", () => {
  localStorage.setItem("gleitschirm.gebiet", $("wGebiet").value);
  const u = new URL(location.href); if (u.searchParams.has("gebiet")) u.searchParams.set("gebiet", $("wGebiet").value);
  $("losfliegen").disabled = true; $("losfliegen").textContent = "Gebiet wird geladen …";
  location.href = u.href;
});
$("gebietTitel").textContent = `${gebiet.name} · ${gebiet.untertitel || gebiet.startplaetze[0]?.name || ""}`;
document.title = `Gleitschirm – ${gebiet.name}`;
const uhr = (h) => `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;
const RICHTUNG = ["Nord", "Nordost", "Ost", "Südost", "Süd", "Südwest", "West", "Nordwest"];
const himmelsrichtung = (g) => RICHTUNG[Math.round(((g % 360) + 360) % 360 / 45) % 8];

// Lautstärken (Vario, Umgebung): Regler im Startmenü und in der Pause
const tonregler = new Tonregler(ton, tonstand(einst.tonstand, einst.ton), { orte: [$("tonMenue"), $("tonPause")],
  merke: (s) => { const e = JSON.parse(localStorage.getItem("gleitschirm.einst") || "{}"); delete e.ton; e.tonstand = s; localStorage.setItem("gleitschirm.einst", JSON.stringify(e)); } });

// Windrichtung (woher): „passend zum Startplatz“ = genau von vorn auf den Starthang (Startrichtung aus dem Gelände), sonst die gewählte
function windAus(start) {
  const w = $("wRichtung").value;
  return w === "auto" ? Math.round((startplaetze[start]?.richtung ?? 315) / 5) * 5 % 360 : +w;
}
function leseMenue() {
  const e = {
    start: +$("wStart").value, monat: +$("wMonat").value, zeit: +$("wZeit").value, richtung: windAus(+$("wStart").value), windaus: $("wRichtung").value,
    wind: +$("wWind").value, thermik: +$("wThermik").value, sicht: $("wSicht").value,
  };
  const alt = JSON.parse(localStorage.getItem("gleitschirm.einst") || "{}");
  localStorage.setItem("gleitschirm.einst", JSON.stringify({ ...e, tonstand: tonregler.s, startJe: { ...alt.startJe, [GEBIET]: e.start } }));
  return e;
}
// Wetter aus den Einstellungen. Wolkenbasis nach Jahreszeit (ANNAHME, typische Werte für die Kitzbüheler/Chiemgauer Alpen; je Gebiet
// verschoben um gebiet.wolkenbasisPlus, z. B. höherer Talboden)
function wetterAus(e) {
  const basisMonat = { 3: 2000, 4: 2300, 5: 2600, 6: 2800, 7: 2700, 8: 2400, 9: 2000 }[e.monat] ?? 2400;
  const tag = 15, sonne = sonnenstand(gebiet.ursprung.lat, gebiet.ursprung.lon, JAHR, e.monat, tag, e.zeit);
  // Tagesgang: die Konvektion braucht Vorlauf, Basis steigt bis zum Nachmittag
  const tagesgang = Math.max(0.25, Math.min(1, (e.zeit - 9.5) / 4)) * (1 - Math.max(0, (e.zeit - 17) / 3));
  const basis = (gebiet.wolkenbasisPlus || 0) + 900 + (basisMonat - 900) * (0.55 + 0.45 * tagesgang) + (e.thermik - 1) * 600;
  const schnee = schneeGrenze(e.monat, gebiet.schneegrenzePlus || 0);
  return { sonne, tag, wetter: { windRichtung: e.richtung, wind: e.wind / 3.6, basis, thermik: e.thermik * tagesgang, turbulenz: 0.8 + 0.4 * e.thermik, schnee } };
}
function briefing() {
  const e = leseMenue(), { sonne, wetter } = wetterAus(e);
  $("zeitText").textContent = uhr(e.zeit); $("windText").textContent = `${e.wind} km/h`;
  if (!flug) { himmel.setzeSonne(sonne.richtung, sonne.hoehe); himmel.licht.schneeGrenze.value.set(wetter.schnee.nord, wetter.schnee.sued); }
  const sp = startplaetze[e.start];
  $("wRichtung").options[0].textContent = sp.richtung != null ? `${himmelsrichtung(sp.richtung)} (passend zum Start)` : "passend zum Start";
  let txt = `<b>Sonne</b> ${sonne.hoehe.toFixed(0)}° hoch aus ${himmelsrichtung(sonne.azimut)}. <b>Wolkenbasis</b> etwa ${Math.round(wetter.basis / 50) * 50} m. `;
  if (wetter.schnee.nord < 2600 + (gebiet.schneegrenzePlus || 0)) txt += `<b>Schnee</b> ab etwa ${Math.round(wetter.schnee.nord / 50) * 50} m an Nordhängen, ${Math.round(wetter.schnee.sued / 50) * 50} m an Südhängen – darüber kaum Thermik. `;
  if (sp.richtung != null) {
    const rel = ((e.richtung - sp.richtung + 540) % 360) - 180;
    const art = Math.abs(rel) < 35 ? "von vorn – gut" : Math.abs(rel) < 80 ? "schräg von vorn" : Math.abs(rel) < 125 ? "seitlich – Vorsicht" : "von hinten – Lee am Start!";
    txt += `<b>Start</b> ${sp.hoehe.toFixed(0)} m, schaut nach ${himmelsrichtung(sp.richtung)}; Wind ${e.wind ? art : "still"}. `;
  }
  const st = wetter.thermik < 0.35 ? "kaum Thermik" : wetter.thermik < 0.75 ? "schwache Thermik (≈ 0,5–1,5 m/s)" : wetter.thermik < 1.1 ? "gute Thermik (≈ 1–3 m/s)" : "kräftige Thermik (≈ 2–4 m/s), ruppig";
  txt += `<b>Erwartung</b> ${st}. ${e.wind > 22 ? "Starker Wind: Lee hinter Graten meiden." : ""}`;
  $("briefing").innerHTML = txt;
}
for (const id of ["wStart", "wMonat", "wZeit", "wRichtung", "wWind", "wThermik", "wSicht"]) $(id).addEventListener("input", briefing);

// ------------------------------------------------------------------ Laden der Wurzelstufe (läuft, während das Menü offen ist)
let bereit = false;
gelaende.ladeWurzeln((f) => { $("losfliegen").textContent = `Gelände lädt … ${Math.round(f * 100)} %`; }, startplaetze[+$("wStart").value || 0].welt).then(async () => {
  // Startplätze: Höhe und Startrichtung aus dem Gelände
  for (const sp of startplaetze) {
    await H.ladeUm(sp.welt.x, sp.welt.z, 600, H.feinsteStufe(sp.welt.x, sp.welt.z));
    sp.hoehe = H.hoehe(sp.welt.x, sp.welt.z);
    const g = H.gefaelle(sp.welt.x, sp.welt.z, 40);
    sp.bergab = { x: -g.x, z: -g.z };
    const l = Math.hypot(sp.bergab.x, sp.bergab.z) || 1; sp.bergab.x /= l; sp.bergab.z /= l;
    sp.richtung = (Math.atan2(sp.bergab.x, -sp.bergab.z) * 180 / Math.PI + 360) % 360;
  }
  bereit = true;
  $("losfliegen").disabled = false; $("losfliegen").textContent = "Losfliegen";
  briefing();
});
briefing();

// ------------------------------------------------------------------ Flug

async function starteFlug() {
  const e = leseMenue();
  const { sonne, wetter } = wetterAus(e);
  himmel.setzeSonne(sonne.richtung, sonne.hoehe);
  himmel.licht.schneeGrenze.value.set(wetter.schnee.nord, wetter.schnee.sued);
  const sp = startplaetze[e.start];
  const atmo = baueAtmosphaere({ hoehen: H, wetter, sonne, seed: (Date.now() & 0xffff) + 1 });
  // Start: 40 m vor dem Startplatz (bergab) und 35 m über Grund, Blick bergab
  const sx = sp.welt.x + sp.bergab.x * 40, sz = sp.welt.z + sp.bergab.z * 40;
  $("laden").hidden = false; $("ladeText").textContent = "Lade Gelände am Startplatz …";
  const zf = H.feinsteStufe(sx, sz);
  await Promise.all([H.ladeUm(sx, sz, 1500, zf), H.ladeUm(sx, sz, 3000, Math.max(H.zMin, zf - 1))]);
  const hb = H.hoehe(sx, sz);
  const z = startZustand(S, { x: sx, y: hb + 35, z: sz }, sp.richtung, 10.5);
  // Einschwingen im Wind des Startplatzes (sonst pendelt der Schirm beim ersten Windstoß nach), dann zurück an den Startpunkt
  for (let t = 0; t < 4; t += DT) { schritt(S, z, {}, atmo.luft, DT); z.p.x = sx; z.p.z = sz; z.p.y = hb + 35; }
  z.t = 0;
  atmo.verwalten(z.p, 0);
  kamera.modus = e.sicht; kamera.erst = true;
  // warten, bis die feinen Kacheln am Start sichtbar sind (höchstens 6 s)
  const tEnde = performance.now() + 6000;
  while (performance.now() < tEnde) {
    gelaende.aktualisiere(new THREE.Vector3(sx, hb + 40, sz), performance.now());
    if (!gelaende.wunsch.size && !gelaende.laufend) break;
    $("ladeText").textContent = `Lade Gelände am Startplatz … ${gelaende.laufend + gelaende.wunsch.size} Kacheln`;
    await new Promise((r) => setTimeout(r, 120));
  }
  spiegel.aufwaermen(szene, kamera.kam);
  $("laden").hidden = true;
  flug = { z, atmo, e, start: { x: sx, z: sz }, hMax: z.p.y, vario: 0, akku: 0, nachladen: 0, gelandet: false };
  steuerung.loslassen();
  schirm3d.gruppe.visible = true;
  $("menue").hidden = true; $("pausemenue").hidden = true; $("anzeige").hidden = false;
  $("daumenHinweis").hidden = !istTouch;
  setTimeout(() => { $("daumenHinweis").hidden = true; }, 9000);
  ton.starte();
  laeuft = true; pausiert = false;
  if (!istTouch && !TEST) flaeche.requestPointerLock?.();
}

function pause(an, titel = "Pause", text = "") {
  if (!flug) return;
  pausiert = an;
  $("pausemenue").hidden = !an;
  $("pauseTitel").textContent = titel; $("pauseText").innerHTML = text;
  $("pWeiter").hidden = !!flug.gelandet;
  ton.pause(an, !!flug.gelandet);
  if (an && document.pointerLockElement) document.exitPointerLock();
  if (!an && !istTouch && !TEST) flaeche.requestPointerLock?.();
}

$("losfliegen").addEventListener("click", () => { if (bereit) { ton.wecke(); starteFlug(); } });
$("kPause").addEventListener("click", () => pause(true));
$("kKamera").addEventListener("click", () => kamera.wechsle());
$("pWeiter").addEventListener("click", () => { ton.wecke(); pause(false); });
$("pNeu").addEventListener("click", () => { ton.wecke(); $("pausemenue").hidden = true; starteFlug(); });
$("pMenue").addEventListener("click", () => {
  laeuft = false; flug = null; schirm3d.gruppe.visible = false; wolken.leeren();
  $("pausemenue").hidden = true; $("anzeige").hidden = true; $("menue").hidden = false; ton.pause(true);
});
steuerung.beiTaste = (code) => {
  if (!flug) return;
  if (code === "KeyC") kamera.wechsle();
  if (code === "KeyP" || code === "Escape") pause(!pausiert);
  if (code === "KeyR") { ton.wecke(); starteFlug(); }
};
document.addEventListener("pointerlockchange", () => { if (!TEST && flug && laeuft && !pausiert && !flug.gelandet && !document.pointerLockElement && !istTouch) pause(true); });
document.addEventListener("visibilitychange", () => { if (!TEST && document.hidden && flug && !pausiert) pause(true); });

// ------------------------------------------------------------------ Qualität: bei Ruckeln stufenweise zurücknehmen
const qualitaet = { stufe: 0, basisDpr: renderer.getPixelRatio(), basisFaktor: gelaende.faktor, langsam: 0 };
function pruefeQualitaet(dt) {
  if (!flug || pausiert || qualitaet.stufe >= 3 || parameter.has("festQ")) return;   // festQ: für Messungen
  qualitaet.langsam = fps > 0 && fps < 40 ? qualitaet.langsam + dt : Math.max(0, qualitaet.langsam - dt * 0.5);
  if (qualitaet.langsam < 4) return;
  qualitaet.langsam = 0; qualitaet.stufe++;
  const q = qualitaet.stufe;
  renderer.setPixelRatio(Math.max(0.75, qualitaet.basisDpr * (q >= 1 ? 0.75 : 1) * (q >= 3 ? 0.8 : 1)));
  gelaende.faktor = qualitaet.basisFaktor - (q >= 2 ? 0.25 : 0) - (q >= 3 ? 0.15 : 0);
  wald.setzeQualitaet(q); spiegel.anteil = q >= 3 ? 0 : q >= 2 ? Math.min(spiegel.anteil, 0.3) : spiegel.anteil; if (q >= 3) { haeuser.radius = Math.round(haeuser.radius * 0.7); }
  groesse();
  console.info("Qualität zurückgenommen auf Stufe", q);
}

// ------------------------------------------------------------------ Hauptschleife
let tAlt = performance.now(), hudZeit = 0, fpsZaehler = 0, fpsZeit = 0, fps = 0;
const kamPos = new THREE.Vector3();
function bild(jetzt) {
  requestAnimationFrame(bild);
  const dt = Math.min(0.1, (jetzt - tAlt) / 1000); tAlt = jetzt;
  fpsZaehler++; fpsZeit += dt; if (fpsZeit > 1) { fps = fpsZaehler / fpsZeit; fpsZaehler = 0; fpsZeit = 0; }
  pruefeQualitaet(dt);
  if (flug && laeuft && !pausiert && !flug.gelandet) {
    const ein = steuerung.lies(dt);
    const z = flug.z, luft = flug.atmo.luft;
    flug.akku += dt;
    while (flug.akku >= DT) {
      flug.atmo.verwalten(z.p, z.t);
      schritt(S, z, ein, luft, DT);
      flug.akku -= DT;
    }
    // Boden: Füße des Piloten
    const fuss = dreh(z.qq, v(S.rPilot.x, S.rPilot.y - 0.35, S.rPilot.z));
    const hb = H.hoehe(z.p.x + fuss.x, z.p.z + fuss.z);
    const m = messwerte(S, z, luft);
    flug.vario += (m.vario - flug.vario) * Math.min(1, dt / 0.8);
    flug.hMax = Math.max(flug.hMax, z.p.y);
    if (z.p.y + fuss.y < hb) landung(m);
    // feine Höhen für die Physik in der Nähe halten
    flug.nachladen -= dt;
    if (flug.nachladen < 0) {
      const zf = H.feinsteStufe(z.p.x, z.p.z);
      flug.nachladen = 2; H.ladeUm(z.p.x, z.p.z, 1200, zf); H.ladeUm(z.p.x, z.p.z, 2500, Math.max(H.zMin, zf - 1));
      flug.vergessen = (flug.vergessen || 0) + 1;
      if (flug.vergessen % 15 === 0) H.vergiss(z.p.x, z.p.z);   // alle 30 s: Höhen weit hinter dem Piloten freigeben
    }
    flug.m = m; flug.hb = hb;
    flug.tonZeit = (flug.tonZeit || 0) - dt;
    if (flug.tonZeit < 0) { flug.tonZeit = 0.25; const tl = flug.atmo.teile(z.p, z.t); flug.sigma = tl.sigma + 0.12 * flug.atmo.wetter.turbulenz * tl.rand; }
    hudZeit -= dt;
    if (hudZeit < 0) { hudZeit = 0.1; anzeige(m, hb); }
  }
  if (flug) {
    kamera.aktualisiere(dt, flug.z, S, schirm3d, steuerung.blick, (x, z) => H.hoehe(x, z));
    schirm3d.aktualisiere(flug.z, kamera.modus === "ego", kamera.kam, renderer.domElement.height);
    wolken.aktualisiere(flug.atmo, flug.z.t, kamera.kam.position);
    windsaecke.aktualisiere(dt, flug.atmo, flug.z.t, kamera.kam.position);
    if (laeuft && !pausiert && !flug.gelandet && flug.m) {
      const z = flug.z, tw = flug.tonWerte || (flug.tonWerte = { ohr: new THREE.Vector3(), rechts: new THREE.Vector3() });
      tw.vario = flug.m.vario; tw.fahrt = flug.m.fahrt; tw.sigma = flug.sigma || 0;
      tw.bremse = Math.max(z.bL, z.bR); tw.abriss = z.abrissAnteil; tw.geklappt = z.geklappt;
      tw.p = z.p; tw.agl = flug.hb > -100 ? z.p.y - flug.hb : 999;
      tw.ohr.copy(kamera.kam.position); tw.rechts.setFromMatrixColumn(kamera.kam.matrixWorld, 0);
      tw.uhr = flug.e.zeit + z.t / 3600; tw.monat = flug.e.monat; tw.bodenwind = flug.atmo.wetter.wind;
      ton.aktualisiere(dt, tw);
    }
  } else {
    // Menü: langsamer Rundblick über dem Startgebiet
    const a = jetzt / 1000 * 0.03, sp = startplaetze[+$("wStart").value || 0].welt;
    kamera.kam.position.set(sp.x + Math.cos(a) * 2500, 2300, sp.z + Math.sin(a) * 2500);
    kamera.kam.up.set(0, 1, 0); kamera.kam.lookAt(sp.x, 1300, sp.z); kamera.kam.updateProjectionMatrix();
    if (!himmel.sonneVektor) { const { sonne } = wetterAus(leseMenue()); himmel.setzeSonne(sonne.richtung, sonne.hoehe); }
  }
  kamPos.copy(kamera.kam.position);
  gelaende.aktualisiere(kamPos, jetzt);
  wald.aktualisiere(kamPos, { kamera: kamera.kam, voraus: flug ? null : startplaetze[+$("wStart").value || 0].welt });   // im Menü schon den Wald am Startplatz bauen
  haeuser.aktualisiere(kamPos);
  himmel.aktualisiere(kamera.kam, flug ? wolken.deckungBei(flug.z.p) : 0);
  // Wasser: Wellen laufen mit dem Wind (am Boden etwa halb so stark wie in der Höhe), dann das Spiegelbild
  gelaende.wasserU.zeit.value = jetzt / 1000;
  if (flug) gelaende.wasserU.wind.value.set(flug.atmo.windDir.x, flug.atmo.windDir.z).multiplyScalar(flug.atmo.wetter.wind * 0.5);
  kamera.kam.updateMatrixWorld();
  spiegel.vorZeichnen(szene, kamera.kam, gelaende.spiegelHoehe(kamera.kam, kamPos));
  renderer.render(szene, kamera.kam);
}
requestAnimationFrame(bild);

function landung(m) {
  const z = flug.z;
  flug.gelandet = true;
  const hart = m.vario < -3.5 || m.grund > 11;
  ton.landung(hart);
  const sek = Math.round(z.t), weg = Math.hypot(z.p.x - flug.start.x, z.p.z - flug.start.z) / 1000;
  const text = `Flugzeit ${Math.floor(sek / 60)}:${String(sek % 60).padStart(2, "0")} · größte Höhe ${Math.round(flug.hMax)} m · ${weg.toFixed(1).replace(".", ",")} km vom Start<br>` +
    `Aufsetzen mit ${(-m.vario).toFixed(1).replace(".", ",")} m/s Sinken und ${(m.grund * 3.6).toFixed(0)} km/h über Grund.`;
  setTimeout(() => pause(true, hart ? "Harte Landung" : "Gelandet", text), 600);
}

const zahl = (x, n = 0) => x.toFixed(n).replace(".", ",").replace("-", "−");
function anzeige(m, hb) {
  const z = flug.z;
  const vz = $("varioZeile");
  $("vario").textContent = (flug.vario >= 0 ? "+" : "") + zahl(flug.vario, 1);
  vz.className = flug.vario > 0.2 ? "steigen" : flug.vario < -1.8 ? "sinken" : "";
  $("hoehe").textContent = Math.round(z.p.y);
  $("agl").textContent = hb > -100 ? Math.round(z.p.y - hb) : "–";
  $("fahrt").textContent = Math.round(m.fahrt * 3.6);
  $("grund").textContent = Math.round(m.grund * 3.6);
  const sek = Math.floor(z.t); $("zeit").textContent = `${Math.floor(sek / 60)}:${String(sek % 60).padStart(2, "0")}`;
  $("kurs").textContent = `${himmelsrichtung(m.kurs).replace("Nordost", "NO").replace("Nordwest", "NW").replace("Südost", "SO").replace("Südwest", "SW")} ${Math.round(m.kurs)}°`;
  // Wind: Pfeil zeigt, wohin der Wind weht, relativ zur eigenen Flugrichtung (oben = vorn)
  const w = flug.atmo.windDir, ws = flug.atmo.wetter.wind;
  const wohin = Math.atan2(w.x, -w.z) * 180 / Math.PI;
  $("windpfeil").style.transform = `rotate(${wohin - m.kurs + 180}deg)`;
  const nordW = -m.kurs * Math.PI / 180, nord = $("windnord").style;   // Norden auf dem Rand der Rose, dreht mit dem Kurs mit
  nord.left = `${50 + 50 * Math.sin(nordW)}%`; nord.top = `${50 - 50 * Math.cos(nordW)}%`;
  $("windtext").textContent = ws > 0.3 ? `${Math.round(ws * 3.6)} km/h aus ${himmelsrichtung(flug.atmo.wetter.windRichtung)}` : "windstill";
  // Vario auf dem Cockpit: Mittel über die letzten 20 s aus den Höhen (10 Werte je Sekunde)
  const hv = flug.hoehen || (flug.hoehen = []); hv.push(z.p.y); if (hv.length > 201) hv.shift();
  schirm3d.zeigeVario({ vario: flug.vario, schnitt: hv.length > 10 ? Math.max(-9.9, Math.min(9.9, (z.p.y - hv[0]) / ((hv.length - 1) * 0.1))) : 0, hoehe: z.p.y, grund: m.grund });
  $("bremseL").style.height = `${z.bL * 100}%`; $("bremseR").style.height = `${z.bR * 100}%`;
  $("gasWert").style.width = `${z.bar * 100}%`;
  const meld = z.geklappt > 0.15 ? "Klapper!" : z.abrissAnteil > 0.3 ? "Strömungsabriss!" : "";
  $("meldung").hidden = !meld; $("meldung").textContent = meld;
  if (parameter.has("fps")) $("zeit").textContent += ` · ${fps.toFixed(0)} fps · ${gelaende.zaehler.kacheln} K · ${((gelaende.zaehler.dreiecke + wald.zaehler.dreiecke + haeuser.zaehler.dreiecke) / 1000).toFixed(0)}k △ · ${(wald.zaehler.baeume / 1000).toFixed(1)}k 🌲 · ${haeuser.zaehler.haeuser} 🏠${spiegel.zaehler.hoehe != null ? " · 🪞" : ""} · Q${qualitaet.stufe}`;
}

// für Prüfskripte
window.__sim = { get flug() { return flug; }, H, gelaende, wald, haeuser, spiegel, renderer, kamera, starteFlug, steuerung, himmel, wolken, schirm3d, ton, windsaecke, S, get fps() { return fps; } };
