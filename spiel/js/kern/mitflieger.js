// mitflieger.js – andere Piloten in der Luft. Ohne three.js (läuft auch in Node, Prüfung: test/mitflieger.mjs).
//
// Jeder Mitflieger fliegt mit demselben Flugmodell in derselben Luft wie der Spieler, nur gröber gerechnet: 10 statt 24 Flügelstücke und
// 50 statt 150 Schritte je Sekunde (Fahrt weicht ≤ 0,1 km/h ab, Sinken ≤ 0,03 m/s; gemessen mit Moxie, Codex L und Boomerang 12). Steigt also
// einer, dann steigt es dort wirklich – man kann sich an ihnen orientieren wie draußen. Es sind Regeln am Steuer (autopilot.js), kein Drehbuch:
// Sie suchen Bärte, kreisen in der Richtung dessen, der schon drin ist, halten Abstand, saufen ab und landen.
//
// Das Strömungsfeld reicht rund 6 km um den Spieler. Wer weiter als 4,8 km weg ist oder länger am Boden steht, taucht woanders neu auf: am
// Startplatz oder in einem Bart, nie in der Nähe des Spielers. Damit man auch jemanden sieht (Alex, 29.12.2026: „noch keinen einzigen gesehen“ – alle
// kreisten hinter ihm über dem Hang), sind beim Losfliegen einige gerade erst vor einem gestartet, und fliegt im Blickfeld länger keiner mehr, geht der
// fernste und taucht gut 1 km voraus wieder auf.
//
// Alle zusammen – Mitflieger, Spieler (spieler.S gesetzt), Schirme anderer Rechner – können sich berühren und verhängen (zusammenstoss.js) und spüren die
// Wirbelschleppen der anderen (wirbel.js). Wer verhängt ist, wirft nach kurzer Zeit den Rettungsschirm.
import { baueSchirm, startZustand, schritt } from "./flugmodell.js";
import { SCHIRME, pilotFuer } from "./schirm-daten.js";
import { baueAutopilot } from "./autopilot.js";
import { baueZusammenstoesse } from "./zusammenstoss.js";
import { baueSchleppen } from "./wirbel.js";
import { wirfRetter } from "./rettung.js";
import { dreh, v, zufall, klemme } from "./mathe.js";

const DT = 1 / 50, STUECKE = 10, WEIT = 4800, RAD = Math.PI / 180;
// Schirme, wie sie an einem Flugtag etwa verteilt sind: viel A und B, wenige Hochleister [A]
const MISCHUNG = ["moxie", "magic2", "koyot6", "epsilon", "epsilon", "buzz7", "evora", "rush6", "iota", "ikuma3", "base2", "sigma", "artik7", "lynx2", "photon", "bonanza3", "zeno2", "enzo3"];
// Farbsätze (eigene Wahl): damit zwei gleiche Schirme nicht gleich aussehen
const FARBEN = [[0xe5382e, 0x2b2d33, 0xf4f4f2], [0xf6d33c, 0x33363c, 0xe07a1f], [0x3aa0d8, 0x1c3f66, 0xf0f4f7], [0x7ac142, 0x2c4f2f, 0xf1f3ee], [0xf28c28, 0x5b2a1d, 0xf7e6c8], [0xef6b9a, 0x5a2350, 0xf7c948], [0xf3f1ec, 0xd8482c, 0xf08a2c],
  [0x8b3fa8, 0x2f1940, 0xf0e7f5], [0x2f6fd0, 0x14264a, 0xf2c62e], [0xf2efe6, 0x2f8f8a, 0x57b8a6], [0xa7d129, 0x3c4a1f, 0xeef3e2], [0xf5f6f7, 0xc62828, 0x23262c]];

const SCHIRM_LAGER = new Map();        // gerechnete Schirme (Geometrie, Massen) mehrfach verwenden
export function schirmFuer(id) { if (!SCHIRM_LAGER.has(id)) { const d = SCHIRME[id], [u, o] = d.startgewicht; SCHIRM_LAGER.set(id, baueSchirm(d, pilotFuer(d, u + 0.6 * (o - u)), { stuecke: STUECKE })); } return SCHIRM_LAGER.get(id); }

/**
 * H: Höhen, A: Atmosphäre, start: { x, z, bergab: {x, z}, kurs } Startplatz in Weltachsen, landeplaetze: [{ x, z, h }], anzahl, seed
 * lade(x, z): sorgt für feinere Höhen an diesem Ort (darf fehlen); fremde(): Schirme, die andere Rechner einer Runde fliegen – ihnen wird ausgewichen, und sie zeigen Bärte an
 */
export function baueMitflieger({ H, A, start, landeplaetze = [], anzahl = 6, seed = 1, lade = null, hindernis = null, steht = null, fremde = null, melde = null }) {
  const zz = zufall(seed), zs = zufall(seed + 77), alle = [], kap = { p: { x: 0, y: 0, z: 0 }, v: { x: 0, y: 0, z: 0 }, kurbelt: false, steigen: 0, da: false, fahrt: { x: 0, z: 0 } };
  const stoesse = baueZusammenstoesse({ melde: (e) => melde?.(e), zufall: zs }), schleppen = baueSchleppen(), wind = (p, t) => { const l = A.teile(p, t); return { x: l.wind.x, y: l.hang + l.thermik + l.umgebung, z: l.wind.z }; };
  let akku = 0, naechsterStart = 45 + 50 * zz(), naechsterBlick = 25, zeit = 0, nr = 0, drehSpieler = 0;
  const fuss = (m) => dreh(m.z.qq, v(m.S.rPilot.x, m.S.rPilot.y - 0.35, m.S.rPilot.z));

  // sofort: vor dem Losfliegen. Im Flug schwingt der Neue über mehrere Bilder verteilt ein (200 Rechenschritte am Stück sähe man als Ruckler)
  let werdend = null; const EIN = 4 / DT;
  const schwinge = (m, ort, n) => { const { S, z } = m; for (let k = 0; k < n; k++) { schritt(S, z, {}, m.einLuft, DT); z.p.x = ort.x; z.p.y = ort.y; z.p.z = ort.z; } };
  // Welche Schirme heute fliegen, steht vor dem Start fest: Ein neuer Typ rechnet 20–40 ms, das gäbe mitten im Flug einen Ruckler
  const typen = Array.from({ length: Math.max(6, anzahl) + 2 }, () => MISCHUNG[Math.floor(zz() * MISCHUNG.length)]);
  function neu(ort, sofort = true) {
    const id = typen[nr % typen.length], S = schirmFuer(id), f = FARBEN[Math.floor(zz() * FARBEN.length)], luft = A.fuehler();
    const z = startZustand(S, { x: ort.x, y: ort.y, z: ort.z }, ort.kurs, 10.5); z.t = zeit;
    const m = { nr: nr++, id, S, z, luft, farben: { a: f[0], b: f[1], c: f[2], muster: Math.floor(zz() * 4) }, helm: zz(), v: { x: 0, y: 0, z: 0 }, p: z.p, kurbelt: false, steigen: 0, gelandet: 0, vomStart: !ort.imFlug, seit: zeit, klapper: 0, zoegern: 1.2 + 1.8 * zs() };
    const drehsinn = () => { let best = 0, d0 = 170; for (const a of andere(m)) { if (!a.kurbelt || Math.abs(a.p.y - z.p.y) > 220) continue; const d = Math.hypot(a.p.x - z.p.x, a.p.z - z.p.z); if (d < d0) { d0 = d; best = Math.sign(a.dreht); } } return best; };
    m.auto = baueAutopilot({ S, H, hindernis, steht, hand: { radius: 32 + 14 * zz(), einstieg: 0.3 + 0.4 * zz(), drehsinn }, A: { teile: A.teile, get baerte() { return A.baerte; }, get stand() { return A.stand; }, bodenBei: (x, z) => A.bodenBei?.(x, z), puls: (b, t, k) => A.puls(b, t - z.t + zeit, k), gefahr: (p, t) => A.gefahr?.(p, t - z.t + zeit) ?? null }, kurs: ort.kurs, landeplaetze, verkehr: () => andere(m), naeheZu: () => (kap.da ? kap.p : null) });
    lade?.(ort.x, ort.z); m.luft = schleppen.fuehler(luft, m); m.luftEigen = (p, t) => m.luft(p, t + m.versatz);      // der Pilot zählt seine eigene Flugzeit, die Luft gilt zur gemeinsamen
    m.einLuft = luft; if (sofort) { schwinge(m, ort, EIN); beginne(m, ort); } return m;
  }
  const beginne = (m, ort) => { m.seit = zeit; m.z.t = ort.imFlug ? 100 : 0; };      // Flugzeit dieses Piloten: Der Lotse fliegt die erste halbe Minute nur hinaus
  const kommt = (ort) => { werdend = { m: neu(ort, false), ort, rest: EIN }; };
  const liste = []; const andere = (m) => { liste.length = 0; for (const a of alle) if (a !== m && !a.gelandet) liste.push(a); for (const a of fremde?.() ?? []) if (!a.gelandet) liste.push(a); if (kap.da) liste.push(kap); return liste; };
  const abstandZum = (x, z) => (kap.da ? Math.hypot(x - kap.p.x, z - kap.p.z) : 1e9);
  const stoert = (x, y, z) => alle.some((a) => Math.hypot(a.p.x - x, a.p.y - y, a.p.z - z) < 120) || (fremde?.() ?? []).some((a) => Math.hypot(a.p.x - x, a.p.y - y, a.p.z - z) < (a.bot ? 120 : 400));      // niemandem vor die Nase

  // am Startplatz: wie der Spieler 40 m vor dem Hang in der Luft
  function amStart() { const s = 40, x = start.x + start.bergab.x * s, z = start.z + start.bergab.z * s, h = H.hoehe(x, z); return h > -400 && !stoert(x, h + 35, z) ? { x, y: h + 35, z, kurs: start.kurs } : null; }
  // schon unterwegs: in einem der besseren Bärte rund um den Spieler. r: Richtung, in der er liegen soll (±53°); sonst überall. Meist etwa in der eigenen
  // Höhe (dort sucht man), sonst irgendwo zwischen Hang und Obergrenze
  function imBart(ab, bis, r = null, gleichHoch = 0.6) {
    const m = kap.da ? kap.p : mitte, B = A.baerte.filter((b) => { const d = Math.hypot(b.x - m.x, b.z - m.z); return !b.umkehr && d > ab && d < bis && b.top > b.h + 350 && b.wMax > 1.2 && !(r && (b.x - m.x) * r.x + (b.z - m.z) * r.z < 0.6 * d); }).sort((a, b) => b.wMax - a.wMax);
    for (let v1 = 0; v1 < 12 && B.length; v1++) {
      const b = B[Math.floor(zz() ** 1.5 * B.length)], unten = b.h + 150, oben = Math.max(unten, Math.min(b.top - 100, A.stand.lcl - 150));
      const y = zz() < gleichHoch ? klemme(m.y - 120 + 400 * zz(), unten, oben) : unten + (oben - unten) * zz(), k = klemme(Math.round((y - b.h) / 25), 0, b.n - 1), w = 2 * Math.PI * zz(), x = b.cx[k] + 45 * Math.cos(w), z = b.cz[k] + 45 * Math.sin(w), h = H.hoehe(x, z);
      if (h > -400 && y > h + 120 && Math.hypot(x - m.x, z - m.z) > ab * 0.7 && !stoert(x, y, z)) return { x, y, z, kurs: 360 * zz(), imFlug: true };
    }
    return null;
  }
  // im Gleitflug voraus, etwa auf der Gleitbahn des Spielers (Gleitzahl 8 bis 9): kurz vorher gestartet oder gerade unterwegs
  function voraus(ab, bis, r, frei) {
    const m = kap.da ? kap.p : mitte, k0 = Math.atan2(r.x, -r.z);
    for (let v1 = 0; v1 < 16; v1++) {
      const d = ab + (bis - ab) * zz(), w = k0 + (zz() - 0.5) * 1.1, x = m.x + Math.sin(w) * d, z = m.z - Math.cos(w) * d, y = m.y - d / 8.5 * zz() + 70 * zz(), h = H.hoehe(x, z);
      if (h > -400 && y > h + frei && !stoert(x, y, z)) return { x, y, z, kurs: k0 / RAD + 100 * (zz() - 0.5), imFlug: true };
    }
    return null;
  }

  /** Vor dem Losfliegen: Ein Teil ist schon in der Luft. Jeder zweite davon ist gerade erst gestartet und fliegt voraus, die anderen kreisen in den Bärten der Nähe; die übrigen starten nach und nach */
  const mitte = { x: start.x + start.bergab.x * 40, z: start.z + start.bergab.z * 40, y: 0 };
  function besetze() {
    mitte.y = H.hoehe(mitte.x, mitte.z) + 35; if (anzahl) typen.forEach(schirmFuer);
    for (let k = 0; k < Math.ceil(anzahl * 0.65); k++) { const o = k % 2 === 0 ? voraus(170, 480 + 60 * k, start.bergab, 60) || imBart(200, 1200) : imBart(250, 1100, start.bergab) || imBart(250, k < 4 ? 1500 : 2600) || imBart(250, 3200); if (o) alle.push(neu(o)); }
  }

  // Fliegt im Umkreis, nach vorn gesehen, noch jemand? Wer kreist, sieht rundum
  function imBlick() {
    const U = Math.hypot(kap.fahrt.x, kap.fahrt.z); let n = 0;
    for (const L of [alle, fremde?.() ?? []]) for (const a of L) { if (a.gelandet) continue; const dx = a.p.x - kap.p.x, dz = a.p.z - kap.p.z, d = Math.hypot(dx, dz); if (d < 1900 && (d < 300 || U < 4 || (dx * kap.fahrt.x + dz * kap.fahrt.z) / U > 0.35 * d)) n++; }
    return n;
  }
  function nachschub() {
    if (werdend || imBlick() >= Math.min(4, Math.ceil(anzahl / 3))) return;
    const menschen = (fremde?.() ?? []).filter((f) => !f.bot), allein = (a) => Math.min(abstandZum(a.p.x, a.p.z), ...menschen.map((f) => Math.hypot(a.p.x - f.p.x, a.p.z - f.p.z)));
    let k = -1; if (alle.length >= anzahl) { let d0 = 2300; alle.forEach((a, i) => { const d = allein(a); if (d > d0) { d0 = d; k = i; } }); if (k < 0) return; }
    const U = Math.hypot(kap.fahrt.x, kap.fahrt.z), r = U < 4 ? null : { x: kap.fahrt.x / U, z: kap.fahrt.z / U }, w = 2 * Math.PI * zz(), o = imBart(1000, 1700, r, 0.85) || voraus(1000, 1600, r ?? { x: Math.sin(w), z: Math.cos(w) }, 120);
    if (!o) return; if (k >= 0) alle.splice(k, 1); kommt(o);
  }

  /** z: Zustand des Spielers, m: seine Messwerte, dt: vergangene Flugzeit (s) */
  function schrittAlle(z, m, dt) {
    zeit = z.t;
    kap.da = true; kap.p = z.p; const vw = dreh(z.qq, z.vb); kap.v = vw; drehSpieler += ((m ? -m.drehrate : 0) - drehSpieler) * Math.min(1, dt / 4);
    kap.steigen += (vw.y - kap.steigen) * Math.min(1, dt / 12); kap.dreht = drehSpieler; kap.kurbelt = Math.abs(drehSpieler) > 7;
    const q = Math.min(1, dt / 20); kap.fahrt.x += (vw.x - kap.fahrt.x) * q; kap.fahrt.z += (vw.z - kap.fahrt.z) * q;
    naechsterBlick -= dt; if (naechsterBlick <= 0) { naechsterBlick = 15; if (anzahl) nachschub(); }
    naechsterStart -= dt;
    if (naechsterStart <= 0) {
      naechsterStart = 45 + 75 * zz();
      if (alle.length < anzahl && !werdend) { const o = abstandZum(start.x, start.z) > 300 && abstandZum(start.x, start.z) < 3800 ? amStart() : imBart(1500, 3600); if (o) kommt(o); }
    }
    if (werdend) { const w = werdend; schwinge(w.m, w.ort, Math.min(8, w.rest)); w.rest -= 8; if (w.rest <= 0) { beginne(w.m, w.ort); alle.push(w.m); werdend = null; } }
    if (alle.length > anzahl) { let k = -1, d0 = 0; alle.forEach((a, i) => { const d = Math.min(abstandZum(a.p.x, a.p.z), ...(fremde?.() ?? []).filter((f) => !f.bot).map((f) => Math.hypot(a.p.x - f.p.x, a.p.z - f.p.z))); if (d > d0) { d0 = d; k = i; } }); if (d0 > 1500 || alle.length > anzahl + 6) alle.splice(k, 1); }      // andere Rechner übernehmen: der fernste geht
    akku += dt; let n = Math.floor(akku / DT); akku -= n * DT; n = Math.min(n, 12);
    for (let i = alle.length - 1; i >= 0; i--) {
      const a = alle[i];
      if (a.gelandet) { a.gelandet += dt; if (a.gelandet > 240 || abstandZum(a.p.x, a.p.z) > 1500 && a.gelandet > 20) alle.splice(i, 1); continue; }
      const t0 = zeit - n * DT;
      for (let k = 0; k < n; k++) {
        const tEigen = a.z.t; a.versatz = t0 + k * DT - tEigen; const ein = a.auto.steuere(a.z, a.luftEigen, DT), { agl, boden } = a.auto.zustand;
        // die Luft gilt für die gemeinsame Zeit, der Pilot zählt seine eigene Flugzeit
        if (ein.retter && !a.z.rettung) wirfRetter(a.S, a.z);
        a.z.t = t0 + k * DT; schritt(a.S, a.z, ein, a.luft, DT); a.z.t = tEigen + DT;
        a.p = a.z.p;
        if (agl < 0.3) { a.gelandet = 0.001; a.boden = boden; a.p.y = boden - fuss(a).y; a.v = { x: 0, y: 0, z: 0 }; break; }
      }
      if (a.gelandet) continue;
      const V = a.z.verhaengt; if (V?.seil && !a.z.rettung && V.seil.zeit > (a.auto.zustand.agl < 120 ? 0.6 : a.zoegern)) wirfRetter(a.S, a.z);
      a.v = dreh(a.z.qq, a.z.vb); const P = a.auto.pilot.zustand; a.kurbelt = P.modus === "kurbeln" && !a.z.rettung; a.steigen = P.lang; a.dreht = P.dreht || 0;
      if (a.z.geklappt > 0.15) { if (!a.zu) a.klapper++; a.zu = true; } else if (a.z.geklappt < 0.05) a.zu = false;
      a.laden = (a.laden ?? 2 * zz()) - dt; if (a.laden < 0) { a.laden = 4; lade?.(a.p.x, a.p.z); }
      if (abstandZum(a.p.x, a.p.z) > WEIT) alle.splice(i, 1);
    }
    const F = fremde?.() ?? []; for (const f of F) f.fest = true; const L = kap.S ? [...alle, ...F, kap] : [...alle, ...F];
    schleppen.lege(L, zeit, wind); for (let t = dt; t > 1e-6; t -= 0.05) stoesse.schritt(L, Math.min(t, 0.05));
  }
  /** spieler.S, spieler.z setzen, damit auch er andere berühren kann; schleppen.fuehler(luft, spieler) ist seine Luft samt Wirbelschleppen */
  return { alle, besetze, schritt: schrittAlle, spieler: kap, stoesse, schleppen, get anzahl() { return anzahl; }, set anzahl(n) { anzahl = n; }, get rest() { return akku; } };      // rest: Zeit seit dem letzten Rechenschritt (fürs Bild)
}
