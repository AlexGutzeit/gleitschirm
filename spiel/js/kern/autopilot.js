// autopilot.js – ein einfacher Pilot aus Regeln. Ohne three.js. Fliegt die Mitflieger (kern/mitflieger.js) und die Testflüge (test/luft.mjs).
//   bauePilot: die Hände – Kurs halten, Bärte zentrieren, abfangen. Er benutzt nur, was ein Pilot auch merkt: Vario, Kurs, Lage, Ort und den
//              Abstand zum Gelände, nicht das Windfeld selbst.
//   baueAutopilot: beides zusammen, samt Ausflaren vor dem Aufsetzen.
//   baueLotse: der Kopf – wohin als Nächstes (Wolken und Auslöser lesen), Abstand zum Hang, zur Basis und zu anderen Schirmen, landen.
//
// Zentrieren: Er merkt sich die letzten 24 s (Ort und Steigen), verschiebt die Orte mit der eigenen Winddrift (aus den Kreisen
// geschätzt) und legt den Kreis um die Stelle, an der es am besten stieg. Wird es überall schlechter, sucht er weiter.
import { lageWinkel, klemme, dreh, v } from "./mathe.js";
import { messwerte } from "./flugmodell.js";

const wink = (a) => ((a + 540) % 360 + 360) % 360 - 180, RAD = Math.PI / 180;

export function bauePilot(S, { einstieg = 0.4, radius = 36, hoehe = null, drehsinn = null } = {}) {
  let v = 0, vLang = 0, nickAlt = null, modus = "gleiten", seit = 0, richtung = 1, hAlt = null, i = 0, wx = 0, wz = 0, gx = 0, gz = 0, probe = 0; const spur = [];
  const M = { modus, steigen: 0, lang: 0, kurbeln: 0, mitte: null };
  /** zielKurs in Grad oder null; aufwind: false = nicht kreisen; ausweichen: −1 links, 1 rechts, 0 nein. Rückgabe: Steuerung für schritt() */
  function steuere(z, luft, dt, zielKurs, aufwind = true, ausweichen = 0) {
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
      } else if (zielKurs !== null) soll = klemme(wink(zielKurs - m.kurs) * 0.5, -18, 18);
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
      if (bodenNah < 40 || (seit > 24 && vLang < 0.15) || !aufwind) { modus = "gleiten"; seit = -10; }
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
    const L = lotse.denke(z, dt), ein = pilot.steuere(z, luft, dt, L.kurs, L.aufwind, L.ausweichen);
    M.boden = H.hoehe(z.p.x, z.p.z); M.agl = M.boden > -400 ? z.p.y + dreh(z.qq, fuss).y - M.boden : 999;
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
  const L = { kurs, aufwind: false, ausweichen: 0, landen: null, ziel: null }, meiden = new Map(); let nZiel = 0, nAbstand = 0, ausAb = -9;
  const grund = (x, z) => H.hoehe(x, z);
  // freie Sicht: bleibt der Gleitpfad mit 40 m Luft über dem Gelände?
  const frei = (p, x, z, d) => { for (let s = 0.2; s < 1; s += 0.2) if (grund(p.x + (x - p.x) * s, p.z + (z - p.z) * s) > p.y - d * s / gleiten - 40) return false; return true; };
  function waehle(z) {
    const p = z.p, um = naeheZu(), andere = verkehr(); let best = null, wert = 0;
    for (const b of A.baerte) {
      if ((meiden.get(b.id) || 0) > z.t || b.umkehr) continue;
      const k = Math.min(b.n - 2, Math.max(0, Math.round((p.y - b.h) / 25)));
      // knapp unter der Basis erst einmal weg vom alten Bart
      if (p.y < b.h + 40 || b.top < p.y + 150 || (p.y > A.stand.lcl - 250 && Math.hypot(b.x - p.x, b.z - p.z) < 1500)) continue;
      const d = Math.hypot(b.cx[k] - p.x, b.cz[k] - p.z); if (d > 4500 || p.y - d / gleiten < b.h + 60) continue;
      let v = b.wk[k] * (0.4 + 0.6 * A.puls(b, z.t + d / 10, k)) / (400 + d);
      if (um) v /= 1 + (Math.hypot(b.cx[k] - um.x, b.cz[k] - um.z) / 2200) ** 2;
      for (const a of andere) if (a.kurbelt && a.steigen > 0.6 && Math.hypot(a.p.x - b.cx[k], a.p.z - b.cz[k]) < 120) { v *= 1.6; break; }     // dort steigt schon einer
      if (v > wert && frei(p, b.cx[k], b.cz[k], d)) { wert = v; best = { b, k }; }
    }
    return best;
  }
  function lande(z) {
    const p = z.p; let best = null, d0 = 1e9;
    for (const l of landeplaetze) { const d = Math.hypot(l.x - p.x, l.z - p.z); if (d < d0 && p.y - d / (gleiten * 0.9) > l.h + 20 && frei(p, l.x, l.z, d)) { d0 = d; best = l; } }
    return best;
  }
  /** vor jedem Rechenschritt; dt in s */
  function denke(z, dt) {
    const p = z.p, wink = (x, zz) => Math.atan2(x - p.x, -(zz - p.z)) / RAD;
    nZiel -= dt; nAbstand -= dt;
    if (nZiel <= 0) {                                         // jede Sekunde: Ziel wählen wie ein Pilot, der Wolken und Auslöser liest
      nZiel = 1; const hg = grund(p.x, p.z), agl = p.y - hg;
      if (P.zustand.modus === "gleiten") {
        const b = L.landen && agl < 90 ? null : waehle(z); L.ziel = b;
        if (b) { L.landen = null; const x = b.b.cx[b.k], zz = b.b.cz[b.k]; L.kurs = wink(x, zz); if (Math.hypot(x - p.x, zz - p.z) < 60) meiden.set(b.b.id, z.t + 240); }
        else if (z.t > 60) {                                  // nichts mehr in Reichweite: Landeplatz, sonst talwärts
          L.landen = lande(z) || L.landen;
          if (L.landen) { const d = Math.hypot(L.landen.x - p.x, L.landen.z - p.z), zuHoch = p.y - L.landen.h - d / gleiten;
            // über dem Platz Höhe abkreisen, das letzte Stück gegen den Wind
            const w = P.zustand.wind; L.kurs = d < 160 && p.y - L.landen.h < 45 && w ? Math.atan2(-w.x, w.z) / RAD : zuHoch > 60 && d < 220 ? wink(L.landen.x, L.landen.z) + 80 : wink(L.landen.x, L.landen.z); }
          else if (agl < 400) { const g = H.gefaelle(p.x, p.z, 200); if (Math.hypot(g.x, g.z) > 0.03) L.kurs = Math.atan2(-g.x, g.z) / RAD; }
        }
      } else if (L.ziel) meiden.set(L.ziel.b.id, z.t + 150);
    }
    if (nAbstand <= 0) {
      nAbstand = 0.2;
      // Hang voraus: zur freieren Seite wegdrehen; die erste halbe Minute nur hinausfliegen
      const vor = (w, d) => p.y - grund(p.x + Math.sin(w * RAD) * d, p.z - Math.cos(w * RAD) * d);
      if (z.t < 35) L.kurs = kurs;
      else if (!(L.landen && p.y - L.landen.h < 90)) { const k = L.kurs; if (Math.min(vor(k, 80), vor(k, 180) + 15) < 45) L.kurs = Math.min(vor(k + 70, 120), vor(k + 70, 220)) > Math.min(vor(k - 70, 120), vor(k - 70, 220)) ? k + 70 : k - 70; }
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
    L.aufwind = z.t > 35 && !(L.landen && p.y - L.landen.h < 90) && p.y < A.stand.lcl - 120 - 25 * Math.max(0, P.zustand.lang);
    return L;
  }
  return { denke, zustand: L };
}
