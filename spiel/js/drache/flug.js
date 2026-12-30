// flug.js – Flug des Drachen, aus der Drachenwacht übernommen (Tempo, Rolle, Salto, Sturzflug, Schubhebel unverändert). Angepasst an die Alpen: keine Höhengrenze bei
// 200 m, kein Weltrand, Boden und Hindernisse kommen vom Gelände des Gleitschirm-Spiels (drachenflug.js). Seit 30.12.2026 trägt ihn die Luft: Wind, Thermik, Abwind (siehe SEGEL).
// Arcadige Flugphysik des Wasserdrachen.
// Immer Vorwärtsfahrt; Nicken/Kurven mit Schräglage; Fassrolle als
// Ausweichmanöver; Boost mit Ausdauer; Kollisionen mit Boden, Wasser
// und Häusern prallen ab und lassen die Kamera wackeln.

import * as THREE from "../../vendor/three.module.js";
const WASSER_HOEHE = -1e5, STOSS_ZEIT = 1.0;      // Seen stecken hier schon im Gelände (hohen.hill)

const MIN_TEMPO = 15;
const NORMAL_TEMPO = 25;
const BOOST_TEMPO = 45;
const MAX_HOEHE = 7000;
const MAX_NICK = THREE.MathUtils.degToRad(38);
const KURV_RATE = 1.15;              // rad/s bei voller Kurve
const ROLLE_DAUER = 1.0;             // s für 360° (großer Drache, weicher Verlauf)
const ROLLE_SEITIG = 16;             // m Versetzung (Drache ~13 m lang)
const ROLLE_ABKLING = 1.1;           // s Abklingzeit
const ROLLE_KOSTEN = 0.15;           // Anteil Ausdauer pro Rolle
const LOOP_DAUER = 2.4;              // s für volle 360° über Kopf
const LOOP_RADIUS = 24;              // m Kreisradius (~Drachenhälfte)
// Damit der Kreis EXACT schließt, ist das Tempo im Looping konstant:
// v = ω·r. Aus Dauer + Radius folgt v ≈ 63 m/s – ein kräftiger Sturzflug
// ins Manöver; danach klingt das Tempo über die normale Ziellogik zurück.
const LOOP_WINKEL = (Math.PI * 2) / LOOP_DAUER;
const LOOP_TEMPO = LOOP_WINKEL * LOOP_RADIUS;
const LOOP_KOSTEN = 0.5;             // Anteil Ausdauer pro Looping
const LOOP_MIN_HOEHE = 35;           // m über Grund, sonst nicht auslösbar

// Überschall-Sturzflug (Claude 25.12.2026, Alex: „Überschallsturzflug finde ich geil, klasse, mach mal“): Boost und Nase ganz nach unten, hoch genug über dem Grund – der Drache legt
// die Flügel an und fällt fast senkrecht. Die Schwerkraft macht ihn schneller als jeden Boost, bei KNALL durchbricht er die Schallmauer (sturzbild.js). Wer selbst abfängt, nimmt den
// Schwung mit; wer die Nase unten lässt, den fängt der Drache im letzten Augenblick selbst ab – mit weniger Schwung. Gilt für beide Arten gleich, der Ei-Träger kann es nicht.
export const STURZ = { HOEHE: 60, WARTEN: 0.3, NICK: THREE.MathUtils.degToRad(74), ZIEHEN: 34, MAX: 96, KNALL: 77, NACH: 0.40, NACH_SELBST: 0.95, LUFT: 13 };

// Schubhebel-Steuerung (Testflug, Alex 08.12.): Hebel 0..1 bleibt stehen, wo man ihn loslässt.
//   0 … SCHUB_SCHWEBEN      = sehr langsam bis Stillstand (Schweben) – kostet Ausdauer
//   … SCHUB_BOOST           = normal, stufenlos bis Reisetempo – kostet nichts
//   SCHUB_BOOST … 1         = Boost – kostet Ausdauer
//   Ausdauer leer in einem der beiden Randbereiche → Hebel springt auf SCHUB_REISE (Rückgabe schubZurueck).
// Im Stand bewegt das Nicken nur Blick/Ziel (bis ~70° nach unten), Bewegung immer in Blickrichtung.
export const SCHUB_SCHWEBEN = 0.15, SCHUB_BOOST = 0.88, SCHUB_REISE = 0.8;
const SCHWEBE_TEMPO = 7;             // Tempo am oberen Ende des Schwebebereichs
const SCHWEBE_KOSTEN = 1 / 10;       // Ausdauer/s beim Schweben (volle Ausdauer reicht 10 s)
const NICK_UNTEN_STAND = THREE.MathUtils.degToRad(70);

// Die Luft trägt ihn (Alex 30.12.2026: „Der Wind hat scheinbar keine Auswirkung auf die Geschwindigkeit des Drachen“, „wie ein Adler in der Thermik drehen“). tempo ist sein Tempo
// gegenüber der Luft; die Luft selbst bewegt sich und nimmt ihn mit: Gegenwind bremst über Grund, Aufwind hebt, Abwind drückt.
// Waagrecht zu fliegen kostet ihn Kraft, weil er mit stillen Flügeln sinkt (SINKEN, [A] angelehnt an Adler: ≈ 0,4 m/s langsam, 0,6 m/s im Reiseflug, im Kreis bis zum 1,4fachen).
// Trägt die Luft, spart er sich diese Arbeit nach und nach; ab dem 1,6fachen seines Sinkens (GANZ) liegen die Flügel still, er steigt mit dem Rest und sammelt Ausdauer.
// Kreist er länger im Aufwind, wird er ruhiger: 40 % langsamer und ebenso viel weniger Drehung, der Radius bleibt also derselbe.
export const SEGEL = { SINKEN: (v, w) => (0.25 + 0.35 * (v / 25) ** 2) * Math.min(1.4, (1 + (v * w / 9.81) ** 2) ** 0.75), GANZ: 1.6, TRAEGE: 1.2, TRAEGE_HOCH: 0.35, RUHE: 0.4, HALTEN: 10, FLUEGEL: 6.5 };
function schubZuTempo(s) {
  if (s < SCHUB_SCHWEBEN) return SCHWEBE_TEMPO * (s / SCHUB_SCHWEBEN);
  if (s < SCHUB_BOOST) return SCHWEBE_TEMPO + (NORMAL_TEMPO - SCHWEBE_TEMPO) * Math.min(1, (s - SCHUB_SCHWEBEN) / (SCHUB_REISE - SCHUB_SCHWEBEN));
  return BOOST_TEMPO;
}

// Profil der Rollen-Seitbewegung: kräftiger Schub zu Beginn (Der Großteil
// des Versatzes liegt in der ersten Hälfte), nullend an beiden Enden.
// f(t) = sin(π·t^0.55): Peak bei t≈0,28. Normierung wird einmal numerisch
// bestimmt, damit das Integral exakt ROLLE_SEITIG ergibt.
function rollenProfil(t) { return Math.sin(Math.PI * Math.pow(t, 0.55)); }
const ROLLE_PROFIL_NORM = (() => {
  let s = 0; const n = 400;
  for (let i = 0; i < n; i++) s += rollenProfil((i + 0.5) / n);
  return s / n;                       // Mittelwert ≈ Integral über [0,1]
})();

export function erzeugeFlug({ hohen, stadt, startPos, startYaw = 0 }) {
  const pos = startPos.clone();
  let yaw = startYaw;                    // Richtungsinkel (0 = +Z)
  let pitch = 0.08;                  // Nickinkel (+ hoch)
  let tempo = NORMAL_TEMPO;
  let rollwinkel = 0;                // Schräglage (nur Darstellung)
  let schräglage = 0;                // Kurvenlage OHNE Fassrolle (für die Kamera)
  let boost = 1;                     // Ausdauer 0..1
  let boostGedraengt = false;
  let boostWunsch = false;

  // Fassrolle
  let rolleAktiv = false;
  let rolleZeit = 0;
  let rolleRichtung = 0;             // -1 oder +1
  let rolleAbkling = 0;

  // Rückwärts-Looping (senkrechter Kreis über Kopf)
  let loopAktiv = false;
  let loopZeit = 0;
  let loopPitch0 = 0;                // Nickwinkel beim Start (für weiches Ende)
  let loopWunsch = false;            // letzter looping-Wunsch (Flanke-Erkennung)
  let loopVerweigert = null;         // "ausdauer" | "hoehe" (dieser Schritt)
  let rolleVerweigert = false;       // Rolle ohne Ausdauer gewünscht (dieser Schritt)

  // Luft um ihn herum (geglättet: ein großer Körper folgt einer Böe nicht sofort)
  const wind = new THREE.Vector3(), traegt = new THREE.Vector3(); let windDa = false, hubLang = 0, segelt = false, segelnd = 1, kreis = 0, luftRoll = 0, luftNick = 0;

  let erschuetterung = 0;            // Kamerawackeln 0..1
  let letzteKollision = -10;
  let letzterStreifer = -10;          // Flügel streift (kleiner Ruck statt Abprallen)

  // Druckwelle (druckwelle.js): zusätzliche Geschwindigkeit nach außen, klingt ab; der Körper kippt mit
  const stoss = new THREE.Vector3();
  let kippRoll = 0, kippNick = 0;
  /** Stoß in m/s (Weltrichtung). Alex 25.12.: von der Seite weggedrückt, von vorn angehoben (der Druck greift unter die Flügel und staut sich), von hinten vorangeschoben. */
  function stosse(x, y, z) {
    const sx = Math.sin(yaw), sz = Math.cos(yaw), gegen = Math.max(0, -(x * sx + z * sz));      // Anteil, der ihm entgegenkommt
    x += sx * gegen * 0.4; z += sz * gegen * 0.4; y += gegen * 0.65;
    stoss.x += x; stoss.y += y; stoss.z += z; erschuetterung = Math.min(1, erschuetterung + Math.hypot(x, y, z) / 55);
  }

  // Surfen auf der Druckwelle (Alex 25.12.): Solange er ungefähr mit ihr fliegt (anfangs bis 40° schräg, unterwegs bis 53°), trägt sie ihn; sonst fällt er herunter und der Rest des Schwungs klingt ab.
  let surf = 0, surfSperre = 0, lenkt = 0;
  /** ux/uz = Laufrichtung der Welle, soll = Tempo, mit dem er auf ihr bleibt; muss jeden Schritt kommen. false = trägt nicht */
  function surfe(ux, uz, soll) {
    const q = Math.sin(yaw) * ux + Math.cos(yaw) * uz;
    if (surfSperre > 0 || loopAktiv || tempo < 12 || q < (surf > 0 ? (lenkt > 0.5 ? 0.7 : 0.6) : 0.77)) return false;
    // Über Hänge und Bäume hebt ihn die Welle mit hinweg (sie läuft selbst den Hang hinauf)
    const vor = Math.max(hohen.hill(pos.x + ux * 45, pos.z + uz * 45), hohen.hill(pos.x + ux * 20, pos.z + uz * 20), WASSER_HOEHE) + 14, hub = THREE.MathUtils.clamp((vor - pos.y) * 2.2, 2, 60);
    const mehr = Math.max(0, soll - tempo * Math.cos(pitch) * q); if (surf <= 0) erschuetterung = Math.min(1, erschuetterung + 0.5);
    stoss.set(ux * mehr, hub, uz * mehr); surf = 0.05; return true;
  }

  // Sturzflug
  let sturzAn = false, sturzSeit = 0, sturzFang = 0, schwung = 0, geknallt = false;
  function endeSturz(rest) { sturzAn = false; sturzSeit = 0; schwung = rest; }
  /** Wie tief kommt er noch, wenn er jetzt hochzieht? */
  function fangTiefe() { let p = pitch, y = 0; const r = fangRate(); for (let i = 0; i < 24 && p < 0; i++) { p += (0.5 - p) * r * 0.05; y += Math.sin(p) * tempo * 0.05; } return y; }
  const fangRate = () => 3.2 - 1.2 * THREE.MathUtils.clamp((tempo - 45) / 50, 0, 1);      // schnell = schwerer herumzureißen
  function grundVoraus() { let g = WASSER_HOEHE; const cx = Math.sin(yaw), cz = Math.cos(yaw); for (const w of [0, 15, 30, 50, 70]) g = Math.max(g, hohen.hill(pos.x + cx * w, pos.z + cz * w)); return g; }

  // Flügelpunkte für die Gebäudekollision: kommen vom Modell (aktuelle Schlagstellung, Weltversatz zur Position)
  let fluegelQuelle = null;
  const _fp = new THREE.Vector3();

  function RichtungVec(out) {
    const cp = Math.cos(pitch);
    return out.set(Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp);
  }

  let schubModus = false;
  let tempoFaktor = 1, ohneBoost = false;   // Ei-Träger (setzeTraeger)             // Eingabe bringt einen Hebelwert mit (Schubhebel-Steuerung)
  function prallAb(staerke, nachOben = true) {
    sturzAn = false; sturzFang = schwung = sturzSeit = 0;
    tempo *= (1 - staerke);
    if (tempo < MIN_TEMPO && !schubModus) tempo = MIN_TEMPO;
    if (nachOben && pitch < 0.12) pitch = 0.25;
    erschuetterung = Math.min(1, erschuetterung + staerke + 0.3);
  }

  /**
   * @param {number} dt fester Zeitschritt
   * @param {object} eingabe {nicken, kurve, rolle, boost, spucken}
   * @param {object} luft {x, y, z, links, rechts}: Bewegung der Luft am Körper (m/s), dazu ihr Steigen an den beiden Flügeln; fehlt sie, steht die Luft still
   */
  function aktualisiere(dt, eingabe, luft = null) {
    if (luft && Number.isFinite(luft.x + luft.y + luft.z)) {
      const kf = windDa ? 1 - Math.exp(-dt / SEGEL.TRAEGE) : 1, kh = windDa ? 1 - Math.exp(-dt / SEGEL.TRAEGE_HOCH) : 1; windDa = true;
      wind.x += (luft.x - wind.x) * kf; wind.z += (luft.z - wind.z) * kf; wind.y += (luft.y - wind.y) * kh; hubLang += (luft.y - hubLang) * Math.min(1, dt / 0.9);
    }
    // ---- Schubhebel (falls die Eingabe einen Hebelwert bringt)
    schubModus = typeof eingabe.schub === "number";
    const schub = schubModus ? THREE.MathUtils.clamp(eingabe.schub, 0, 1) : null;
    let schubZurueck;                 // gesetzt, wenn der Hebel wegen leerer Ausdauer aufs Reisetempo springt
    const schwebeBereich = schubModus && schub < SCHUB_SCHWEBEN;
    // ---- Boost / Ausdauer
    boostWunsch = (schubModus ? schub >= SCHUB_BOOST : !!eingabe.boost) && !ohneBoost;
    if (schwebeBereich && boost > 0) {
      boost = Math.max(0, boost - dt * SCHWEBE_KOSTEN);
      if (boost <= 0) { boostGedraengt = true; schubZurueck = SCHUB_REISE; }
    } else if (boostWunsch && schubModus && boost <= 0.02) {
      // Hebel im Boost, Ausdauer (fast) leer → zurück aufs Reisetempo (sonst boostete er mit jedem Rest wieder an)
      boostGedraengt = true; schubZurueck = SCHUB_REISE;
    } else if (boostWunsch && boost > 0.02 && !boostGedraengt) {      // nach völliger Entleerung bis 35 % gesperrt: Drücken kostete trotzdem Ausdauer, ohne zu wirken (26.12.)
      boost = Math.max(0, boost - dt / 3.2);       // ~3,2 s Vollboost
      if (boost <= 0.02) { boostGedraengt = true; if (schubModus) schubZurueck = SCHUB_REISE; }
    } else {
      const holung = (boostGedraengt ? 0.16 : 0.28) * (segelt ? 1.5 : 1); // langsamerholung nach Entleerung; mit stillen Flügeln im Aufwind schneller
      boost = Math.min(1, boost + dt * holung);
      if (boost > 0.35) boostGedraengt = false;
    }
    const boostAktiv = boostWunsch && boost > 0.02 && !boostGedraengt;

    // ---- Nicken (im Looping gesperrt – dort fährt der Kreis den Nickwinkel)
    //      Schubhebel: je langsamer, desto weiter darf man nach unten zielen (im Stand ~70°)
    const langsam = schubModus ? THREE.MathUtils.clamp(1 - tempo / 15, 0, 1) : 0;
    // Sturzflug: beginnt mit Boost und voll gedrückter Nase, endet beim Hochziehen (oder von selbst dicht über dem Grund)
    let knall = false; const nickE = eingabe.nicken || 0;
    if (!sturzAn && sturzFang <= 0) {
      const will = boostAktiv && nickE <= -0.9 && !loopAktiv && !eingabe.sturz && eingabe.sturzflug !== false && surf <= 0 && tempo > 30 && pos.y - Math.max(hohen.hill(pos.x, pos.z), WASSER_HOEHE) > STURZ.HOEHE;
      sturzSeit = will ? sturzSeit + dt : 0; if (sturzSeit >= STURZ.WARTEN) { sturzAn = true; geknallt = false; schwung = 0; }
    } else if (sturzAn) {
      if (nickE > -0.4 || loopAktiv || ohneBoost || eingabe.sturz) endeSturz(STURZ.NACH);
      else if (pos.y + fangTiefe() + Math.min(0, wind.y) * 1.2 < grundVoraus() + STURZ.LUFT) { endeSturz(STURZ.NACH_SELBST); sturzFang = 2; }
    }
    if (sturzFang > 0) { sturzFang -= dt; if (nickE > -0.4 && pitch > -0.05 || loopAktiv) sturzFang = 0; }      // bis er den Hebel loslässt (höchstens 2 s) bleibt er oben, statt gleich wieder in den Boden zu drücken
    const schnellNick = sturzAn || schwung > 0;
    const nickUnten = eingabe.sturz ? 1.1 : MAX_NICK + (NICK_UNTEN_STAND - MAX_NICK) * langsam;      // sturz: mit Beute in den Krallen (griff.js)
    if (!loopAktiv) {
      const n = sturzFang > 0 ? (pitch < 0.02 ? 0.75 : 0.05) : eingabe.nicken || 0;
      const nickZiel = n * (n < 0 ? (sturzAn ? STURZ.NICK : nickUnten) : MAX_NICK);
      pitch += (nickZiel - pitch) * Math.min(1, dt * (schnellNick ? fangRate() : 3.2));
    }

    // ---- Kurve: kurve=+1 (A/←) = Linkskurve (Schnauze zum eigenen linken Flügel)
    //      Im Looping gesperrt.
    const kurve = loopAktiv ? 0 : (eingabe.kurve || 0);
    kreis = THREE.MathUtils.clamp(kreis + (segelt && Math.abs(kurve) > 0.15 && !boostAktiv ? dt / 2.5 : -dt / 0.6), 0, 1); const ruhe = 1 - SEGEL.RUHE * kreis * kreis * (3 - 2 * kreis), drehung = kurve * KURV_RATE * ruhe;
    if (!loopAktiv) {
      yaw += drehung * dt;
      yaw = (yaw + Math.PI * 4) % (Math.PI * 2);
    }

    // ---- Ziel-Tempo: Boost > Normal; Steigen kostet, Sinken gibt Tempo
    let ziel;
    if (schubModus) {
      // Hebel bestimmt das Tempo; Steigen/Sinken wirkt nur im schnellen Flug (im Stand schwebt er auf der Stelle)
      // Ausdauer leer: Schwebe- und Boostbereich gelten nicht mehr → Reisetempo (auch ohne Hebel-Rücksprung, z. B. KI)
      const hebel = schub >= SCHUB_BOOST || (schwebeBereich && boostGedraengt) ? SCHUB_REISE : schub;
      ziel = boostAktiv ? BOOST_TEMPO : schubZuTempo(hebel);
      const anteil = THREE.MathUtils.clamp((ziel - 10) / 15, 0, 1);
      ziel -= Math.sin(pitch) * (boostAktiv ? 14 : 22) * anteil;
      ziel = THREE.MathUtils.clamp(ziel, 0, BOOST_TEMPO);
    } else {
      ziel = boostAktiv ? BOOST_TEMPO : NORMAL_TEMPO;
      ziel -= Math.sin(pitch) * (boostAktiv ? 14 : 22); // Steigen kostet, Sinken gibt
      ziel = THREE.MathUtils.clamp(ziel, MIN_TEMPO * 0.8, BOOST_TEMPO);
    }
    ziel *= tempoFaktor * ruhe;              // z. B. Ei-Träger 0,85 (setzeTraeger)
    if (sturzAn) {      // im freien Fall: je steiler, desto schneller
      const vor = tempo; tempo = Math.min(STURZ.MAX, tempo + Math.max(0, -Math.sin(pitch)) * STURZ.ZIEHEN * dt);
      if (vor < STURZ.KNALL && tempo >= STURZ.KNALL && !geknallt) { knall = geknallt = true; erschuetterung = Math.min(1, erschuetterung + 0.6); }
    } else if (schwung > 0 && tempo > ziel + 1) tempo += (ziel - tempo) * Math.min(1, dt * schwung) - Math.max(0, Math.sin(pitch)) * 20 * dt;      // der Schwung trägt ihn weiter, im Steigen verbraucht er sich
    else { schwung = 0; tempo += (ziel - tempo) * Math.min(1, dt * 1.6); }
    if (sturzAn || schwung > 0) erschuetterung = Math.max(erschuetterung, THREE.MathUtils.clamp((tempo - 58) / 38, 0, 1) * 0.16);

    // ---- Fassrolle auslösen / weiterrechnen
    //      Kostet ROLLE_KOSTEN Ausdauer; ohne genug Ausdauer keine Rolle
    //      (rolleVerweigert -> kurzer Hinweis im Balken).
    let rolleGeloest = false;
    rolleVerweigert = false;
    const rolleGewuenscht = !loopAktiv && (eingabe.rolle === -1 || eingabe.rolle === 1);
    if (rolleGewuenscht && !rolleAktiv && rolleAbkling <= 0) {
      if (boost >= ROLLE_KOSTEN) {
        rolleAktiv = true; rolleZeit = 0; rolleRichtung = eingabe.rolle; rolleGeloest = true;
        boost = Math.max(0, boost - ROLLE_KOSTEN);
      } else {
        rolleVerweigert = true;
      }
    }
    if (rolleAbkling > 0) rolleAbkling -= dt;

    let rollDreh = 0;                               // Fassroll-Anteil (0 bei normalerlage)
    if (rolleAktiv) {
      rolleZeit += dt;
      const t = Math.min(1, rolleZeit / ROLLE_DAUER);
      // Ease-in-out: Drehung beschleunigt sanft, läuft sichtbar volle 360°
      // und geht mit nullendrate nahtlos in die normale Fluglage über.
      const s = t * t * (3 - 2 * t);
      // Rolle links (−1): linker Flügel zuerst nach unten; Versatz in dieselbe Richtung.
      rollDreh = rolleRichtung * s * Math.PI * 2;
      if (t >= 1) {
        rolleAktiv = false; rolleAbkling = ROLLE_ABKLING;
        rollDreh = 0;   // 2π ≡ 0: dasselbe Orientierung, kein Sprung
      }
      // Seitlicher Schub: Profil mit numerisch normiertem Integral =
      // ROLLE_SEITIG. Nur der INKREMENT wird auf die Position angewendet
      // (nicht der ganze bisherige Versatz – das würde ihn pro Frame neu
      // aufsummieren!).
      const amp = (ROLLE_SEITIG * ROLLE_DAUER) / ROLLE_PROFIL_NORM;
      // Vorzeichen korrigiert (Alex 07.12.: „rechte Rolle dreht nach rechts, versetzt aber nach links“)
      const v = -amp * rollenProfil(t) * rolleRichtung;
      const seitlich = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
      pos.addScaledVector(seitlich, v * dt);
    }

    // ---- Looping auslösen / weiterrechnen
    //      Flankenerkennung: nur beim Drücken (true nach false) ausgelöst.
    //      Voraussetzung: Ausdauer >= LOOP_KOSTEN und >= LOOP_MIN_HOEHE über Grund.
    loopVerweigert = null;
    const loopWunschNeu = !!eingabe.looping;
    const loopFlanke = loopWunschNeu && !loopWunsch;
    loopWunsch = loopWunschNeu;
    let loopGeloest = false;
    if (loopFlanke && !loopAktiv) {
      const bodenAbstand = pos.y - Math.max(hohen.hill(pos.x, pos.z), WASSER_HOEHE);
      if (boost < LOOP_KOSTEN) loopVerweigert = "ausdauer";
      else if (bodenAbstand < LOOP_MIN_HOEHE) loopVerweigert = "hoehe";
      else {
        loopAktiv = true; loopZeit = 0; loopGeloest = true;
        loopPitch0 = pitch;
        boost = Math.max(0, boost - LOOP_KOSTEN);
      }
    }
    if (loopAktiv) {
      loopZeit += dt;
      const t = Math.min(1, loopZeit / LOOP_DAUER);
      // Nickwinkel läuft über volle 360°: hoch, über Kopf (umgekehrt),
      // runter, wieder geradeaus – in DIESELBE Richtung heraus.
      pitch = loopPitch0 + t * Math.PI * 2;
      // Tempo-Schub ins Manöver: schnell auf die Kreisgeschwindigkeit ω·r,
      // damit der Kreis exakt schließt (Endpunkt = Startpunkt). Danach
      // klingt das Tempo über die normale Ziellogic zurück.
      tempo += (LOOP_TEMPO - tempo) * Math.min(1, dt * 8);
      if (t >= 1) {
        loopAktiv = false;
        pitch = loopPitch0;               // 2π ≡ 0: gleiche Orientierung
      }
    }

    // ---- Schräglage: in die Kurve legen (links lenken -> linker Flügel tiefer)
    //      + Fassrolle als separater Anteil (die Kamera nimmt nur die Schräglage).
    const bankZiel = -kurve * 0.55 * (1 - langsam);   // im Stand dreht er sich ohne Schräglage
    schräglage += (bankZiel - schräglage) * Math.min(1, dt * 5);
    rollwinkel = schräglage + rollDreh;

    // ---- Flughöhengrenze: hart bei MAX_HOEHE geklemmt (im Looping ausgesetzt,
    //      sonst würde der Kreis am Deckel flach abgeschnitten)
    if (!loopAktiv) {
      if (pos.y > MAX_HOEHE) pitch -= dt * 0.6;
      pitch = THREE.MathUtils.clamp(pitch, schnellNick ? -STURZ.NICK : -nickUnten, MAX_NICK);
    }

    // ---- Bewegung: im Looping dreht sich der Richtungsvektor mit konstanter
    //      Winkelgeschwindigkeit um die Querachse – nach vollen 360° zeigen
    //      Richtung UND Position wieder auf den Start (geschlossener Kreis).
    if (loopAktiv) {
      const th = pitch;
      const dirLoop = new THREE.Vector3(
        Math.sin(yaw) * Math.cos(th), Math.sin(th), Math.cos(yaw) * Math.cos(th));
      pos.addScaledVector(dirLoop, tempo * dt);
    } else {
      const dir = RichtungVec(new THREE.Vector3());
      pos.addScaledVector(dir, tempo * dt);
    }

    // ---- Luft: nimmt ihn mit. Wer steigt, boostet, schwebt oder Kunstflug macht, schlägt mit den Flügeln (segelnd → 0) und bekommt den Aufwind ganz dazu
    const schwebt = schubModus && tempo < 6; traegt.set(0, 0, 0);
    if (windDa) {
      const flach = !boostAktiv && !schwebt && !sturzAn && !loopAktiv && !rolleAktiv && surf <= 0 && tempo > 6; segelnd += ((flach ? 1 - THREE.MathUtils.smoothstep(pitch, 0.02, 0.10) : 0) - segelnd) * Math.min(1, dt * 2.5);
      const sinken = SEGEL.SINKEN(tempo, drehung); segelt = segelnd > 0.5 && hubLang > sinken * (segelt ? 0.6 : 1.3) + (segelt ? 0 : 0.2);
      const spart = Math.max(0, sinken + Math.min(0, tempo * Math.sin(pitch))) * THREE.MathUtils.clamp(wind.y / (SEGEL.GANZ * sinken), 0, 1) * segelnd;      // Nase unten: das Sinken steckt schon in der Bahn
      // Im Schweben hält er seinen Platz über dem Boden wie ein rüttelnder Falke, bis der Wind stärker ist als er
      const w = Math.hypot(wind.x, wind.z), haelt = schubModus && !loopAktiv && !sturzAn ? 1 - THREE.MathUtils.smoothstep(tempo, 3.5, 7) : 0, rest = w > 0.01 ? 1 - haelt * Math.min(1, SEGEL.HALTEN / w) : 1;
      traegt.set(wind.x * rest, wind.y - spart, wind.z * rest); pos.addScaledVector(traegt, dt);
      // Der Flügel im stärkeren Aufwind geht hoch, die Nase bei einer Böe von unten auch: So spürt man, wo der Bart steht
      const quer = Number.isFinite(luft?.links + luft?.rechts) ? luft.rechts - luft.links : 0;
      luftRoll += (THREE.MathUtils.clamp(-quer * 0.07, -0.16, 0.16) * (loopAktiv ? 0 : 1) - luftRoll) * Math.min(1, dt * 2.5); luftNick += (THREE.MathUtils.clamp(((luft?.y ?? wind.y) - wind.y) * 0.04, -0.07, 0.07) * (loopAktiv ? 0 : 1) - luftNick) * Math.min(1, dt * 3);
      rollwinkel += luftRoll;
    }

    // ---- Druckwelle: trägt den Drachen nach außen und wirft ihn auf die Seite bzw. den Kopf hoch, je nachdem, von wo sie kommt
    const stossStark = stoss.lengthSq() > 0.04, surft = surf > 0; surf -= dt; surfSperre -= dt; if (surft) erschuetterung = Math.max(erschuetterung, 0.14);
    lenkt = Math.abs(eingabe.kurve || 0);
    // Gegenarbeiten (Alex 25.12.): Wer die Nase gegen den Druck dreht oder dagegen anfliegt (mit Boost stärker), fängt ihn bis zu gut doppelt so schnell ab
    let abfangen = 1; const flachS = Math.hypot(stoss.x, stoss.z);
    if (stossStark && !surft && flachS > 1) { const q = (stoss.x * Math.sin(yaw) + stoss.z * Math.cos(yaw)) / flachS, l = (stoss.x * Math.cos(yaw) - stoss.z * Math.sin(yaw)) / flachS;      // l > 0: der Druck geht nach links
      abfangen += Math.max(0, -l * (eingabe.kurve || 0)) * 1.3 + (boostAktiv ? Math.max(0, -q) * 1.1 : 0); }
    if (stossStark) { pos.addScaledVector(stoss, dt); if (surf <= 0) stoss.multiplyScalar(Math.exp(-dt * abfangen / STOSS_ZEIT)); } else if (stoss.x || stoss.y || stoss.z) stoss.set(0, 0, 0);
    if (stossStark || Math.abs(kippRoll) + Math.abs(kippNick) > 1e-4) {
      const links = stoss.x * Math.cos(yaw) - stoss.z * Math.sin(yaw), voraus = stoss.x * Math.sin(yaw) + stoss.z * Math.cos(yaw);
      kippRoll += (THREE.MathUtils.clamp(-links / 55, -1, 1) * (surft ? 0.45 : 1.05) - kippRoll) * Math.min(1, dt * 7); kippNick += (THREE.MathUtils.clamp(voraus < 0 ? -voraus / 33 : -voraus / 55, -1, 1) * (voraus < 0 ? 0.8 : 0.28) - kippNick) * Math.min(1, dt * 7);
      if (!stossStark && Math.abs(kippRoll) + Math.abs(kippNick) < 0.002) kippRoll = kippNick = 0;
      rollwinkel += kippRoll;
    }

    // ---- Kollisionen (im Looping aktiv: Abbruch mit Abprallen)
    const gh = hohen.hill(pos.x, pos.z);
    const bodenMin = Math.max(gh, WASSER_HOEHE) + 1.6;
    if (pos.y < bodenMin) {
      pos.y = bodenMin; if (stoss.y < 0) stoss.y = 0;
      if (loopAktiv) { loopAktiv = false; pitch = loopPitch0; }
      if (performanceNow() - letzteKollision > 0.5) { prallAb(0.55); letzteKollision = performanceNow(); }
    }
    if (!loopAktiv) pos.y = Math.min(pos.y, MAX_HOEHE);

    const hindernis = q => stadt.kollidiert(q) || (hohen.hindernis ? hohen.hindernis(q) : null);   // Häuser, Bäume, Felsen
    let gebaeude = hindernis(pos);
    // Flügel: Knochenpunkte in der aktuellen Schlagstellung (drache.js → fluegelPunkte). Ein Flügel, der nur streift,
    // bremst nicht wie ein Aufprall: kleiner Ruck, der Drache wird vom Hindernis weg- (und über Dächer hoch-)gedrückt.
    if (!gebaeude && fluegelQuelle) {
      for (const v of fluegelQuelle()) {
        const streif = hindernis(_fp.copy(v).add(pos));
        if (!streif) continue;
        const wx = _fp.x - streif.position.x, wz = _fp.z - streif.position.z, wl = Math.hypot(wx, wz) || 1;
        pos.x += wx / wl * 0.9; pos.z += wz / wl * 0.9;
        if (v.y < 0) pos.y += 0.6;                       // Flügel unten am Dach/Baum → etwas anheben
        if (performanceNow() - letzterStreifer > 0.3) {
          tempo = Math.max(schubModus ? 0 : MIN_TEMPO, tempo * 0.97);
          erschuetterung = Math.min(1, erschuetterung + 0.12);
          letzterStreifer = performanceNow();
        }
        break;
      }
    }
    if (gebaeude) {
      // weg vom Häusermittelpunkt drücken
      const weg = new THREE.Vector3(pos.x - gebaeude.position.x, 0, pos.z - gebaeude.position.z);
      const len = weg.length() || 1;
      weg.multiplyScalar(1 / len);
      pos.addScaledVector(weg, 3.5); stoss.multiplyScalar(0.25); surf = 0; surfSperre = 2;      // die Wand hält ihn auf, vom Kamm ist er damit herunter
      if (performanceNow() - letzteKollision > 0.5) { prallAb(0.6); letzteKollision = performanceNow(); }
    }

    erschuetterung = Math.max(0, erschuetterung - dt * 1.4);

    // Darstellung beim langsamen Fliegen: Körper neigt sich nur halb, den Rest des Zielens übernimmt der Kopf
    const pitchKoerper = (loopAktiv ? pitch : pitch * (1 - 0.5 * langsam)) + kippNick + luftNick, vor = tempo * Math.cos(pitch);
    return {
      pitchKoerper, kopfExtra: pitch + kippNick - pitchKoerper,
      wind: traegt, luft: wind, segelt, steigen: tempo * Math.sin(pitch) + traegt.y, vx: Math.sin(yaw) * vor + traegt.x, vz: Math.cos(yaw) * vor + traegt.z, netto: windDa ? hubLang - SEGEL.SINKEN(tempo, drehung) : -1,      // Tempo über Grund; netto: so stiege er mit stillen Flügeln
      stoss: stossStark ? stoss.length() : 0, stossV: stossStark ? stoss : null, surft, schwebt, schubZurueck,
      pos, yaw, pitch, tempo, rollwinkel, schräglage, boost,
      erschuetterung,
      steigt: pitch > 0.08 && !loopAktiv && !schwebt,
      boostAktiv, rolleGeloest, sturz: sturzAn, schwung: schwung > 0, knall,
      rolleRichtung: rolleAktiv ? rolleRichtung : 0,
      loopGeloest,
      loopVerweigert, rolleVerweigert,
      looping: loopAktiv ? Math.min(1, loopZeit / LOOP_DAUER) : 0,
    };
  }

  let tBasis = 0;
  function performanceNow() { tBasis += 0; return simZeit; } // wird von main gesetzt
  let simZeit = 0;

  function info() {
    const grad = 180 / Math.PI;
    let kurs = (-yaw * grad) % 360; if (kurs < 0) kurs += 360;
    let roll = (rollwinkel * grad) % 360; if (roll > 180) roll -= 360; if (roll < -180) roll += 360;
    return {
      pos: [pos.x, pos.y, pos.z],
      tempo,
      nicken: pitch * grad,
      kurs,
      rollwinkel: roll,
      boost,
      bodenAbstand: pos.y - Math.max(hohen.hill(pos.x, pos.z), WASSER_HOEHE),
      rolleRichtung: rolleAktiv ? rolleRichtung : 0,
      looping: loopAktiv ? Math.min(1, loopZeit / LOOP_DAUER) : 0,
    };
  }

  function setzeSimZeit(t) { simZeit = t; }

  // Spieler direct setzen (für Tests): Position + Kurs (Grad, wie info()),
  // Tempo normal, Nickwinkel neutral, Rolle beendet.
  function setze({ pos: p, kurs, tempo: t, pitch: n } = {}) {
    if (p) pos.set(p[0], p[1], p[2]);
    if (kurs !== undefined) {
      // kurs = Grad wie info(): kurs = (-yaw*180/PI) mod 360
      let y = -kurs * Math.PI / 180;
      yaw = (y + Math.PI * 4) % (Math.PI * 2);
    }
    pitch = n !== undefined ? n : 0.05;
    tempo = t !== undefined ? t : NORMAL_TEMPO;   // z. B. kräftiger Start aus dem Nest
    rollwinkel = 0; schräglage = 0; stoss.set(0, 0, 0); kippRoll = kippNick = surf = surfSperre = 0; windDa = segelt = false; wind.set(0, 0, 0); hubLang = kreis = luftRoll = luftNick = 0;
    rolleAktiv = false; rolleAbkling = 0;
    loopAktiv = false; loopWunsch = false; sturzAn = false; sturzFang = schwung = sturzSeit = 0;
  }

  // Ausdauer direkt setzen (Testhilfe: Gating-Prüfungen)
  function setzeAusdauer(v) { boost = THREE.MathUtils.clamp(v, 0, 1); boostGedraengt = false; }

  // Ei-Träger (Modus Goldenes Ei): langsamer, kein Boost. setzeTraeger(false) hebt es auf.
  function setzeTraeger(an, faktor = 0.85) { tempoFaktor = an ? faktor : 1; ohneBoost = !!an; }

  return { aktualisiere, info, ausdauer: () => boost, setzeSimZeit, setze, stosse, surfe, surft: () => surf > 0, stuerzt: () => sturzAn, stoss: () => stoss, setzeAusdauer, gruppePos: pos, setzeTraeger,
    setzeFluegelQuelle: (fn) => { fluegelQuelle = fn; } };
}