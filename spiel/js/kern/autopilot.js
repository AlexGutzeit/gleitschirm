// autopilot.js – ein einfacher Pilot aus Regeln. Ohne three.js. Fliegt die Mitflieger (kern/mitflieger.js) und die Testflüge (test/luft.mjs).
//   bauePilot: die Hände – Kurs halten, Bärte zentrieren, abfangen. Er benutzt nur, was ein Pilot auch merkt: Vario, Kurs, Lage, Ort und den
//              Abstand zum Gelände, nicht das Windfeld selbst.
//   baueAutopilot: beides zusammen, samt Ausflaren vor dem Aufsetzen.
//   baueLotse: der Kopf – wohin als Nächstes (Wolken und Auslöser lesen), am Hang soaren, nicht ins Lee treiben, Abstand zum Hang, zur Basis und
//              zu anderen Schirmen, landen.
//
// Zentrieren: Er merkt sich die letzten 24 s (Ort und Steigen), verschiebt die Orte mit der eigenen Winddrift (aus den Kreisen
// geschätzt) und legt den Kreis um die Stelle, an der es am besten stieg. Wird es überall schlechter, sucht er weiter.
import { lageWinkel, klemme, dreh, v } from "./mathe.js";
import { messwerte } from "./flugmodell.js";

const FAHRT = 10.8;       // m/s, Trimmgeschwindigkeit eines üblichen Schirms, für Abschätzungen
const wink = (a) => ((a + 540) % 360 + 360) % 360 - 180, RAD = Math.PI / 180;

export function bauePilot(S, { einstieg = 0.4, radius = 36, hoehe = null, drehsinn = null } = {}) {
  let v = 0, vLang = 0, nickAlt = null, modus = "gleiten", seit = 0, richtung = 1, hAlt = null, i = 0, wx = 0, wz = 0, gx = 0, gz = 0, probe = 0; const spur = [];
  const M = { modus, steigen: 0, lang: 0, kurbeln: 0, mitte: null };
  /** zielKurs in Grad oder null; aufwind: false = nicht kreisen; ausweichen: −1 links, 1 rechts, 0 nein; eilig: enger drehen (Hang). Rückgabe: Steuerung für schritt() */
  function steuere(z, luft, dt, zielKurs, aufwind = true, ausweichen = 0, eilig = false) {
    const m = messwerte(S, z, luft), dreht = -m.drehrate /* rechtsherum positiv */, L = lageWinkel(z.qq), nick = L.nick ?? 0, dn = nickAlt === null ? 0 : (nick - nickAlt) / dt; nickAlt = nick;
    const vz = hAlt === null ? 0 : (z.p.y - hAlt) / dt; hAlt = z.p.y; const vg = dreh(z.qq, z.vb);
    v += (vz - v) * Math.min(1, dt / 0.9); vLang += (vz - vLang) * Math.min(1, dt / 16); seit += dt;
    // Winddrift: Geschwindigkeit über Grund minus Fahrt in Blickrichtung, langsam gemittelt
    const kr = m.kurs * RAD; wx += (vg.x - Math.sin(kr) * m.fahrt - wx) * Math.min(1, dt / 8); wz += (vg.z + Math.cos(kr) * m.fahrt - wz) * Math.min(1, dt / 8);
    probe -= dt; if (probe <= 0) { probe = 0.4; spur.push({ x: z.p.x, z: z.p.z, t: z.t, v }); while (spur.length && z.t - spur[0].t > 24) spur.shift(); }
    const bodenNah = hoehe ? z.p.y - hoehe(z.p.x, z.p.z) : 1e4;
    let soll = 0;                                                   // gewünschte Drehrate °/s
    if (modus === "gleiten") {
      if (aufwind && v > einstieg && seit > 2.5 && bodenNah > 50) {
        modus = "kurbeln"; seit = 0; vLang = Math.max(0, v); spur.length = 0;
        richtung = drehsinn?.(z) || (Math.abs(dreht) > 3 ? Math.sign(dreht) : (z.t * 10 | 0) % 2 ? 1 : -1);      // drehsinn: Kreist dort schon jemand, gilt seine Richtung
      } else if (zielKurs !== null) soll = klemme(wink(zielKurs - m.kurs) * (eilig ? 0.8 : 0.5), eilig ? -26 : -18, eilig ? 26 : 18);
    }
    if (modus === "kurbeln") {
      M.kurbeln += dt;
      let sx = 0, sz = 0, sw = 0; for (const p of spur) { const a = z.t - p.t, g = Math.exp(p.v / 0.7 - a / 30); sx += (p.x + wx * a) * g; sz += (p.z + wz * a) * g; sw += g; }
      const cx = sw ? sx / sw : z.p.x, cz = sw ? sz / sw : z.p.z, dx = z.p.x - cx, dz = z.p.z - cz, d = Math.hypot(dx, dz) || 1;
      // Kurs auf dem Kreis (rechtsherum: Tangente), nach innen gedreht, wenn er zu weit draußen ist
      const tangente = Math.atan2(-dz * richtung, -dx * richtung) / RAD, innen = Math.atan((d - radius) / radius * 1.1) / RAD * richtung;     // Kurs: 0 = Nord (−z), 90 = Ost (+x)
      const bahn = Math.atan2(vg.x - wx, -(vg.z - wz)) / RAD, fehler = wink(tangente + innen - bahn);
      soll = klemme(richtung * (m.fahrt / radius / RAD) + fehler * 0.35, -24, 24); if (seit < 5) soll = richtung * 17;
      M.mitte = { x: cx, z: cz };
      if (bodenNah < 25 || (seit > 24 && vLang < 0.15) || !aufwind) { modus = "gleiten"; seit = -10; }
    }
    if (ausweichen) soll = ausweichen * 24;
    M.modus = modus; M.dreht = dreht; M.steigen = v; M.lang = vLang; M.wind = { x: wx, z: wz };
    const f = klemme((soll - dreht) * 0.012 + soll * 0.009, -0.5, 0.5); i = klemme(i + (soll - dreht) * dt * 0.003, -0.15, 0.15);
    const b0 = (modus === "kurbeln" ? 0.12 : 0.04) + klemme(-dn * 0.010, -0.04, 0.35), r = f + i;      // schießt die Kappe vor, beidseits abfangen
    return { bremseL: klemme(b0 + Math.max(0, -r), 0, 0.75), bremseR: klemme(b0 + Math.max(0, r), 0, 0.75), gewicht: klemme(soll / 18, -1, 1), beschleuniger: 0 };
  }
  return { steuere, zustand: M };
}

/**
 * Hände und Kopf zusammen: steuere(z, luft, dt) → Steuerung für schritt(). S: Schirm, übrige Angaben wie bei baueLotse und bauePilot.
 * zustand.agl: Höhe der Füße über Grund (m), zustand.boden: Geländehöhe (m, unter −400: unbekannt)
 */
export function baueAutopilot({ S, H, hand = {}, ...rest }) {
  const pilot = bauePilot(S, { hoehe: (x, z) => H.hoehe(x, z), ...hand }), lotse = baueLotse({ H, P: pilot, gleiten: S.d.ziel.gleiten * 0.72, ...rest }), M = { agl: 999, boden: 0 };
  const fuss = v(S.rPilot.x, S.rPilot.y - 0.35, S.rPilot.z);
  return { pilot, lotse, zustand: M, steuere(z, luft, dt) {
    const L = lotse.denke(z, dt), ein = pilot.steuere(z, luft, dt, L.kurs, L.aufwind, L.ausweichen, L.eilig);
    M.boden = H.hoehe(z.p.x, z.p.z); M.agl = M.boden > -400 ? z.p.y + dreh(z.qq, fuss).y - M.boden : 999;
    if (L.bremse) { ein.bremseL = Math.min(0.7, ein.bremseL + L.bremse); ein.bremseR = Math.min(0.7, ein.bremseR + L.bremse); }
    if (M.agl < 3.5) ein.bremseL = ein.bremseR = klemme((3.5 - M.agl) / 3, 0.2, 1);       // ausflaren
    return ein;
  } };
}

/**
 * Der Kopf dazu. H: Höhen, A: Atmosphäre, P: Pilot (bauePilot), kurs: Startkurs (°)
 * verkehr(): andere Schirme { p, v: Geschwindigkeit in der Welt, kurbelt, steigen }; naeheZu(): Ort, in dessen Umkreis er bleiben möchte (oder null)
 * landeplaetze: [{ x, z, h }] in Weltachsen. Ohne Landeplatz in Reichweite geht es talwärts.
 */
export function baueLotse({ H, A, P, kurs, verkehr = () => [], naeheZu = () => null, landeplaetze = [], gleiten = 7 }) {
  const L = { kurs, wunsch: kurs, eilig: false, aufwind: false, ausweichen: 0, landen: null, ziel: null, soart: 0, bremse: 0 }, meiden = new Map(); let nZiel = 0, nAbstand = 0, ausAb = -9, hangBis = -9, soartAb = 0, wendeAb = -99, vorBis = -9, talBis = -9, leeNah = false, an = null;
  const grund = (x, z) => H.hoehe(x, z), wind = () => P.zustand.wind || { x: 0, z: 0 };
  // Gleitzahl über Grund in Richtung (ex, ez): gegen den Wind schrumpft sie, mit ihm wächst sie
  function gleitGrund(ex, ez) { const w = wind(), l = w.x * ex + w.z * ez, q = w.z * ex - w.x * ez; return gleiten * klemme((l + Math.sqrt(Math.max(0, FAHRT * FAHRT - q * q))) / FAHRT, 0.15, 1.8); }
  const gleitZu = (p, x, z, d) => gleitGrund((x - p.x) / (d || 1), (z - p.z) / (d || 1));
  // freie Sicht: bleibt der Gleitpfad mit 40 m Luft über dem Gelände?
  const frei = (p, x, z, d, gz) => { for (let s = 0.2; s < 1; s += 0.2) if (grund(p.x + (x - p.x) * s, p.z + (z - p.z) * s) > p.y - d * s / gz - 40) return false; return true; };
  // Steuerkurs, mit dem er bei diesem Wind über Grund Richtung (ex, ez) fliegt
  function vorhalten(ex, ez) { const w = wind(), l = w.x * ex + w.z * ez, qx = w.x - l * ex, qz = w.z - l * ez, r = Math.sqrt(Math.max(4, FAHRT * FAHRT - qx * qx - qz * qz)); return Math.atan2(r * ex - qx, -(r * ez - qz)) / RAD; }
  // Hangaufwind an einem Ort, geschätzt wie draußen: Wind mal Steigung, mit der Höhe über dem Hang weniger
  function hangaufwind(x, z, y) { const w = wind(), g = H.gefaelle(x, z, 120); return { g, auf: (w.x * g.x + w.z * g.z) * Math.exp(-Math.max(0, y - grund(x, z)) / 350) }; }
  /** Soaren: Kurs im Aufwindband vor dem Hang, quer zum Hang hin und her, gewendet wird immer vom Hang weg. null: hier trägt kein Hang */
  function soaren(z, jetzt) {
    const p = z.p, w = wind(), ww = Math.hypot(w.x, w.z); if (ww < 1.8) return null;
    const ux = w.x / ww, uz = w.z / ww; let b = null, wert = L.soart ? 0.55 : 0.9;
    for (const o of [-150, -75, 0, 75, 150, 250, 350]) {            // Band quer zum Hang suchen, > 0 = weiter vorn
      const x = p.x - ux * o, zz = p.z - uz * o; if (p.y - grund(x, zz) < 50) continue;
      const h = hangaufwind(x, zz, p.y), v = h.auf - Math.abs(o) * 0.0012; if (v > wert) { wert = v; b = { x, z: zz, g: h.g }; }
    }
    if (!b) return null;
    // Wie weit trägt der Hang nach links und rechts? Der Höhenlinie 500 m folgen
    const bahn = (seite) => { let x = b.x, zz = b.z, g = b.g, s = 0, erst = null; for (let k = 0; k < 4; k++) { const l = Math.hypot(g.x, g.z) || 1; x += -g.z / l * seite * 125; zz += g.x / l * seite * 125; erst ??= { x, z: zz }; const h = hangaufwind(x, zz, p.y); g = h.g; if (p.y - grund(x, zz) < 35) break; s += Math.max(0, h.auf) * (k < 2 ? 1.5 : 1); } return { s, erst }; };
    const li = bahn(-1), re = bahn(1);
    if (!L.soart) { L.soart = re.s > li.s ? 1 : -1; soartAb = z.t; wendeAb = z.t; }
    else { const jetztS = L.soart > 0 ? re.s : li.s, andersS = L.soart > 0 ? li.s : re.s; if (z.t - wendeAb > 14 && (jetztS < 0.45 * andersS || jetztS < wert * 1.4 && andersS > jetztS)) { L.soart = -L.soart; wendeAb = z.t; } }
    const zu = (L.soart > 0 ? re : li).erst, dx = zu.x - p.x, dz = zu.z - p.z, d = Math.hypot(dx, dz) || 1, k = vorhalten(dx / d, dz / d);
    return Math.abs(wink(k - jetzt)) > 100 ? Math.atan2(-b.g.x, b.g.z) / RAD : k;
  }
  /** Rückweg nach Luv: Mit wie viel Luft käme er im Gleitflug gegen den Wind über den Grat bzw. über das Plateau bis zur Hangkante? (weder Grat noch Kante: sehr viel) */
  function rueckweg(x, y, z) {
    const w = wind(), ww = Math.hypot(w.x, w.z); if (ww < 2.5) return 1e9;
    const ex = -w.x / ww, ez = -w.z / ww, gz = gleitGrund(ex, ez), h0 = grund(x, z); let grat = 1e9, alles = 1e9;
    for (let s = 100; s <= 1500; s += 100) {
      const h = grund(x + ex * s, z + ez * s); if (h < h0 - 80) return Math.min(alles, grat);      // Hangkante: dahinter geht es hinunter
      const l = y - s / gz - h; alles = Math.min(alles, l); if (h > h0 + 30) grat = Math.min(grat, l);
    }
    return grat;
  }
  /** Zwei Kreise weiter gedacht: Trägt ihn die Drift hinter den Grat, sodass er nicht mehr nach vorn käme? */
  function treibtInsLee(p) { const w = wind(), t = 45; return rueckweg(p.x + w.x * t, p.y + klemme(P.zustand.lang, -1, 2) * 0.6 * t, p.z + w.z * t) < 60 && rueckweg(p.x, p.y, p.z) > 0; }
  /** Ein Ziel jenseits eines Grats mit dem Wind: nur mit reichlich Höhe darüber hinweg */
  function leeHinter(p, x, z, d) {
    const w = wind(), ww = Math.hypot(w.x, w.z); if (ww < 2.5 || (w.x * (x - p.x) + w.z * (z - p.z)) < 0.3 * d * ww) return false;
    const hz = grund(x, z), gz = gleitZu(p, x, z, d); for (let s = 0.1; s < 1; s += 0.1) { const h = grund(p.x + (x - p.x) * s, p.z + (z - p.z) * s); if (h > hz + 60 && p.y - d * s / gz < h + 100 + 25 * ww) return true; }
    return false;
  }
  // Die nächsten 10 s im Voraus: kleinster Abstand zum Gelände, wenn er auf kursSoll eindreht (oder mit kreisen weiter so kreist). Der Wind trägt
  // ihn dabei mit – am Hang mit Wind von hinten wird es sonst zu spät bemerkt.
  function voraus(z, kursJetzt, kursSoll, kreisen = null) {
    const w = wind(); let x = z.p.x, y = z.p.y, zz = z.p.z, k = kursJetzt, min = 1e9;
    for (let t = 1; t <= 10; t++) {
      k += kreisen ?? klemme(wink(kursSoll - k), -18, 18); x += Math.sin(k * RAD) * FAHRT + w.x; zz += -Math.cos(k * RAD) * FAHRT + w.z; y -= kreisen === null ? 1.3 : 0.5;
      const c = y - grund(x, zz); if (c < min) min = c;
    }
    return min;
  }
  // Kurs mit genug Luft, der dem Wunsch am nächsten kommt; gibt es keinen, der mit der meisten
  function freierKurs(z, kursJetzt, wunsch, soll) {
    let best = wunsch, viel = -1e9, eigen = null;
    for (const ab of [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180]) { const c = voraus(z, kursJetzt, wunsch + ab); if (c >= soll) return [wunsch + ab, c]; eigen ??= c; if (c > viel) { viel = c; best = wunsch + ab; } }
    return eigen > viel - 8 ? [wunsch, eigen] : [best, viel];      // über ebenem Boden ist ein Kurs so gut wie der andere
  }
  function waehle(z) {
    const p = z.p, um = naeheZu(), andere = verkehr(); let best = null, wert = 0;
    for (const b of A.baerte) {
      if ((meiden.get(b.id) || 0) > z.t || b.umkehr) continue;
      const k = Math.min(b.n - 2, Math.max(0, Math.round((p.y - b.h) / 25)));
      // knapp unter der Basis erst einmal weg vom alten Bart
      if (p.y < b.h + 40 || b.top < p.y + 150 || (p.y > A.stand.lcl - 250 && Math.hypot(b.x - p.x, b.z - p.z) < 1500)) continue;
      const d = Math.hypot(b.cx[k] - p.x, b.cz[k] - p.z), gz = gleitZu(p, b.cx[k], b.cz[k], d); if (d > 4500 || p.y - d / gz < b.h + 60) continue;
      let v = b.wk[k] * (0.4 + 0.6 * A.puls(b, z.t + d / 10, k)) / (400 + d);
      const g = H.gefaelle(b.x, b.z, 200), w = wind(); if (w.x * g.x + w.z * g.z < -0.5) v *= 0.4;      // Auslöser im Lee: zerrissen, ungern
      if (um) v /= 1 + (Math.hypot(b.cx[k] - um.x, b.cz[k] - um.z) / 2200) ** 2;
      for (const a of andere) if (a.kurbelt && a.steigen > 0.6 && Math.hypot(a.p.x - b.cx[k], a.p.z - b.cz[k]) < 120) { v *= 1.6; break; }     // dort steigt schon einer
      if (v > wert && frei(p, b.cx[k], b.cz[k], d, gz) && !leeHinter(p, b.cx[k], b.cz[k], d)) { wert = v; best = { b, k }; }
    }
    return best;
  }
  const platzHoehe = (l) => { const h = grund(l.x, l.z); return h > -400 ? h : l.h ?? 1e9; };      // Gelände dort evtl. erst später geladen
  const nahPlatz = (p) => L.landen && Math.hypot(L.landen.x - p.x, L.landen.z - p.z) < 600;
  function lande(z) {
    const p = z.p; let best = null, d0 = 1e9;
    for (const l of landeplaetze) { const d = Math.hypot(l.x - p.x, l.z - p.z), gz = gleitZu(p, l.x, l.z, d); if (d < d0 && p.y - d / (gz * 0.9) > platzHoehe(l) + 20 && frei(p, l.x, l.z, d, gz)) { d0 = d; best = l; } }
    return best;
  }
  /**
   * Außenlandung: die ebenste offene Fläche in Reichweite. Die Bodenkarte (104-m-Felder: Wald- und Wärmeanteil) trennt Wiese und Acker von Wald,
   * Fels, Ort und Wasser; Leitungen und Zäune kennt sie nicht. Ohne Karte zählt nur die Neigung.
   */
  function wiese(z, agl) {
    const p = z.p, alt = L.landen, offen = (x, zz) => { const b = A.bodenBei?.(x, zz) ?? 0x60, warm = b >> 4; return 1 - Math.min(1, (b & 15) / 6) - (warm < 5 || warm > 8 ? 0.6 : 0); };
    let wert = -1e9, best = null;
    for (const d of agl > 130 ? [240, 400, 600, 900, 1200, 1600, 2000, 2500] : [90, 160, 240, 340, 460, 600, 800, 1000]) for (let k = 0; k < 16; k++) {
      const x = p.x + Math.sin(k * 22.5 * RAD) * d, zz = p.z - Math.cos(k * 22.5 * RAD) * d, h = grund(x, zz), gz = gleitZu(p, x, zz, d); if (!(h > -400) || p.y - d / (gz * 0.9) < h + 25) continue;
      let knapp = false; for (let s = 0.2; s < 0.9 && !knapp; s += 0.2) knapp = p.y - d * s / gz - grund(p.x + (x - p.x) * s, p.z + (zz - p.z) * s) < 12; if (knapp) continue;
      const g = H.gefaelle(x, zz, 90), n = Math.hypot(g.x, g.z); let o = offen(x, zz); for (const [a, b] of [[60, 0], [-60, 0], [0, 60], [0, -60]]) o = Math.min(o, offen(x + a, zz + b) + 0.2);
      let wand = 0; for (let q = 0; q < 8; q++) wand = Math.max(wand, grund(x + Math.sin(q * 45 * RAD) * 170, zz + Math.cos(q * 45 * RAD) * 170) - h - 20);      // Platz zum Höhe abbauen?
      const v = o * 60 - Math.max(0, n - 0.04) * 260 - wand * 0.9 - d * 0.02; if (v > wert) { wert = v; best = { x, z: zz, h, wiese: true, wert: v + d * 0.02 }; }
    }
    // von weiter oben nur echte Wiesen (sonst weiter talwärts); eine Notlösung (Wald, Hang) darf er jederzeit gegen etwas Besseres tauschen
    return best && best.wert > (alt ? alt.wert + 10 : agl > 130 ? 35 : agl > 60 ? -15 : -1e9) ? best : alt;
  }
  /**
   * Landeanflug: Kurs in der Nähe des Platzes. Endteilrichtung möglichst gegen den Wind und mit freiem Anflug; vor dem Platz (leeseitig) Höhe in
   * Achten abbauen, dann auf dem Gleitpfad hinein, zuletzt geradeaus in Endteilrichtung ausflaren.
   */
  function anflug(z, jetzt) {
    const p = z.p, l = L.landen, hl = platzHoehe(l), h = p.y - hl, w = wind();
    if (!an || an.l !== l || h > 110 && z.t - an.t > 12) {
      let wert = -1e9, neu = null;
      for (let k = 0; k < 16; k++) {
        const fx = Math.sin(k * 22.5 * RAD), fz = -Math.cos(k * 22.5 * RAD), gz = gleitGrund(fx, fz) * 1.15; let luft = 1e9;
        for (const [s, q] of [[60, 0], [120, 0], [180, 0], [240, 0], [150, 60], [150, -60]]) luft = Math.min(luft, hl + s / gz + (q ? 12 : 0) - grund(l.x - fx * s - fz * q, l.z - fz * s + fx * q));
        const steigt = (grund(l.x + fx * 60, l.z + fz * 60) - grund(l.x - fx * 80, l.z - fz * 80)) / 1.4;      // %, am Hang wird bergauf gelandet
        const v = -(w.x * fx + w.z * fz) * 6 + (Math.min(luft, 6) - 6) * 5 + klemme(steigt, -20, 8) * 2.5 + (an?.k === k ? 4 : 0);     // lieber Seitenwind als über Hindernisse
        if (v > wert) { wert = v; neu = { l, k, fx, fz, seite: an?.l === l ? an.seite : grund(l.x - fx * 150 + fz * 70, l.z - fz * 150 - fx * 70) > grund(l.x - fx * 150 - fz * 70, l.z - fz * 150 + fx * 70) ? 1 : -1, ende: an?.l === l && an.ende, t: z.t }; }
      }
      an = neu;
    }
    const { fx, fz } = an, kf = Math.atan2(fx, -fz) / RAD, dx = l.x - p.x, dz = l.z - p.z, d = Math.hypot(dx, dz) || 1, a = dx * fx + dz * fz, q = -dx * -fz - dz * fx, agl = p.y - grund(p.x, p.z);
    const rest = h * gleitGrund(dx / d, dz / d) * 1.15 - d - 0.25 * Math.abs(wink(Math.atan2(dx, -dz) / RAD - jetzt));      // so weit käme er über den Platz hinaus; das Eindrehen kostet Höhe
    // zu hoch im Endteil: anbremsen, dann sinkt er steiler. Ab 18 m langsam lösen und Fahrt holen, sonst fehlt sie beim Ausflaren
    L.bremse += klemme((an.ende && agl > 18 ? klemme((a < 30 ? h * 6 - 20 : rest) / 60, 0, 0.4) : 0) - L.bremse, -0.02, 0.04);
    if (an.ende && a < -50 && agl > 25) { an.ende = false; if (l.wiese) l.wert = -1e9; }      // darüber hinausgeschwebt: neu ansetzen bzw. eine andere Wiese
    if (agl < 12 || an.ende && a < 20) return kf;
    if (an.ende ? rest < 110 : a > 0.6 * d && rest < 60 || rest < 20) { an.ende = a > 20; return vorhalten(dx / d, dz / d); }
    an.ende = false; const vw = dreh(z.qq, z.vb); if ((q + 3 * (vw.z * fx - vw.x * fz)) * an.seite > 45) an.seite = -an.seite;      // vorausschauend wenden
    const vor = klemme(0.6 * h * gleitGrund(fx, fz), 60, 210), tx = l.x - fx * vor - fz * 60 * an.seite - p.x, tz = l.z - fz * vor + fx * 60 * an.seite - p.z, td = Math.hypot(tx, tz) || 1, k = vorhalten(tx / td, tz / td);
    return td < 150 && Math.abs(wink(k - jetzt)) > 100 ? kf : k;                 // gewendet wird gegen den Wind
  }
  /** vor jedem Rechenschritt; dt in s */
  function denke(z, dt) {
    const p = z.p, zu = (x, zz) => Math.atan2(x - p.x, -(zz - p.z)) / RAD;
    nZiel -= dt; nAbstand -= dt;
    if (nZiel <= 0) {                                         // jede Sekunde: Ziel wählen wie ein Pilot, der Wolken und Auslöser liest
      nZiel = 1; const hg = grund(p.x, p.z), agl = p.y - hg;
      if (P.zustand.modus === "gleiten") {
        const blick = dreh(z.qq, v(0, 0, -1)), jetzt = Math.atan2(blick.x, -blick.z) / RAD; let am = z.t > Math.max(25, talBis) && agl < 500 && !(L.landen && agl < 60) ? soaren(z, jetzt) : null;
        if (am === null) L.soart = 0;
        else if (P.zustand.lang < -0.5 && z.t - soartAb > 20 && agl < 150) { talBis = z.t + 50; L.soart = 0; am = null; }      // trägt nicht: raus ins Tal, solange noch Luft ist
        // Erst am Hang Höhe machen, solange es steigt, dann zum nächsten Bart
        const steigtNoch = am !== null && (z.t - soartAb < 40 || P.zustand.lang > 0.25), b = L.landen && agl < 90 || steigtNoch ? null : waehle(z); L.ziel = b;
        if (z.t < vorBis) L.wunsch = Math.atan2(-wind().x, wind().z) / RAD;
        else if (b) { L.soart = 0; L.landen = null; const x = b.b.cx[b.k], zz = b.b.cz[b.k]; L.wunsch = zu(x, zz); if (Math.hypot(x - p.x, zz - p.z) < 60) meiden.set(b.b.id, z.t + 240); }
        else if (am !== null) { L.landen = null; L.wunsch = am; }
        else if (z.t > 60) {                                  // nichts mehr in Reichweite: Landeplatz, sonst talwärts
          if (!nahPlatz(p)) L.landen = lande(z) || L.landen;       // hat er sich entschieden, bleibt er dabei
          if (!L.landen && agl < 350 || L.landen?.wiese && L.landen.wert < 35 && !an?.ende) L.landen = wiese(z, agl);
          if (L.landen) L.wunsch = zu(L.landen.x, L.landen.z);
          else if (agl < 400) { const g = H.gefaelle(p.x, p.z, 200); if (Math.hypot(g.x, g.z) > 0.03) L.wunsch = Math.atan2(-g.x, g.z) / RAD; }
          // Aufgesetzt wird immer gegen den Wind, auch bei einer Außenlandung: in den letzten 45 m über flachem Boden eindrehen
          const w = wind(), g = H.gefaelle(p.x, p.z, 80); if (!nahPlatz(p) && agl < 45 && Math.hypot(w.x, w.z) > 1.2 && Math.hypot(g.x, g.z) < 0.18) L.wunsch = Math.atan2(-w.x, w.z) / RAD;
        }
      } else if (L.ziel) meiden.set(L.ziel.b.id, z.t + 150);
    }
    if (nAbstand <= 0) {
      nAbstand = 0.2;
      // Gelände voraus: den Kurs nehmen, auf dem genug Luft bleibt. Beim Start (35 m über Grund) genügt weniger als später
      const blick = dreh(z.qq, v(0, 0, -1)), jetzt = Math.atan2(blick.x, -blick.z) / RAD, agl = p.y - grund(p.x, p.z), soll = z.t < 35 ? klemme(0.7 * agl, 12, 45) : klemme(0.8 * agl, 28, 45), platz = P.zustand.modus === "gleiten" && nahPlatz(p);
      if (z.t < (L.soart ? 25 : 35)) L.wunsch = kurs;
// gerade noch über den Grat zurück, oder der Kreis treibt dahinter: jetzt nach vorn fliegen
      if (agl < 700 && z.t > 25 && z.t > vorBis) { const r = rueckweg(p.x, p.y, p.z); if (r < 90 && r > 0 || P.zustand.modus === "kurbeln" && treibtInsLee(p)) { vorBis = z.t + 12; hangBis = z.t + 12; L.wunsch = Math.atan2(-wind().x, wind().z) / RAD; if (L.ziel) meiden.set(L.ziel.b.id, z.t + 60); } }
      leeNah = agl < 700 && treibtInsLee(p);
      if (P.zustand.modus === "kurbeln" && agl < 110 && P.zustand.lang < -0.3) { hangBis = z.t + 10; if (L.ziel) meiden.set(L.ziel.b.id, z.t + 60); }      // tief über dem Hang im Sinken weiterkreisen: nein
      if (P.zustand.modus === "kurbeln" && agl < 400 && voraus(z, jetzt, 0, P.zustand.dreht) < 25) { hangBis = z.t + 6; if (L.ziel) meiden.set(L.ziel.b.id, z.t + 45); }      // der nächste Kreis ginge in den Hang
      if (platz) L.wunsch = anflug(z, jetzt); else { L.bremse = 0; if (!L.landen) an = null; }
      if (platz && (agl < 35 && p.y - platzHoehe(L.landen) < agl + 6 || an?.ende) || agl > 900) { L.kurs = L.wunsch; L.eilig = false; }
      else { const [k, luft] = freierKurs(z, jetzt, L.wunsch, platz ? klemme(0.5 * agl, 16, 40) : soll); L.kurs = k; L.eilig = k !== L.wunsch && Math.min(luft, agl) < 60; }
      const vor = (w, d) => p.y - grund(p.x + Math.sin(w * RAD) * d, p.z - Math.cos(w * RAD) * d);
      // Andere Schirme: Kommt einer in den nächsten 6 s näher als 28 m, wegdrehen – von ihm weg, bei Gegenverkehr nach rechts
      if (z.t - ausAb > 1.6) L.ausweichen = 0;
      const vw = dreh(z.qq, z.vb); let eng = 28;
      for (const a of verkehr()) {
        const rx = a.p.x - p.x, ry = (a.p.y - p.y) * 1.6, rz = a.p.z - p.z; if (rx * rx + ry * ry + rz * rz > 200 * 200) continue;
        const ux = a.v.x - vw.x, uy = (a.v.y - vw.y) * 1.6, uz = a.v.z - vw.z, u2 = ux * ux + uy * uy + uz * uz + 1e-6, t = klemme(-(rx * ux + ry * uy + rz * uz) / u2, 0, 6), nah = Math.hypot(rx + ux * t, ry + uy * t, rz + uz * t);
        if (nah >= eng) continue; eng = nah;
        const seite = (vw.x * rz - vw.z * rx) / (Math.hypot(vw.x, vw.z) * Math.hypot(rx, rz) + 1e-6);      // > 0: der andere ist rechts
        const neu = Math.abs(seite) < 0.17 && vw.x * a.v.x + vw.z * a.v.z < 0 ? 1 : seite > 0 ? -1 : 1;
        const w = Math.atan2(vw.x, -vw.z) / RAD; if (vor(w + neu * 60, 70) > 30) { L.ausweichen = neu; ausAb = z.t; }      // nicht in den Hang ausweichen
      }
    }
    // Im Hangwind nicht kreisen – das trägt ihn über den Grat ins Lee. Erst mit Luft und wenn es deutlich besser steigt, ist es ein Bart
    const amHang = L.soart && P.zustand.modus === "gleiten" && (p.y - grund(p.x, p.z) < 100 || P.zustand.steigen < 1.5);
    L.aufwind = z.t > 35 && z.t > hangBis && !amHang && !leeNah && !(L.landen && p.y - platzHoehe(L.landen) < 90) && p.y < A.stand.lcl - 120 - 25 * Math.max(0, P.zustand.lang);
    return L;
  }
  return { denke, zustand: L };
}
