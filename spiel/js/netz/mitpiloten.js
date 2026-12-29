// mitpiloten.js – die Schirme der anderen Rechner einer Runde: Lagen packen und auspacken, dazwischen weich nachführen. Ohne DOM und three.js.
//
// Ein Schirm sind 40 Byte (Weltmeter in cm, Fahrt in cm/s, Lage als Quaternion, Bremsen, Gas, Füllung links und rechts, Pendeln des Piloten). Nahe Schirme kommen
// zehnmal je Sekunde, ferne ein- bis dreimal. Gezeigt wird eine kurze Zeit in der Vergangenheit, sodass fast immer eine Lage davor und eine danach
// bekannt ist; dazwischen läuft der Weg als Hermite-Bogen durch Ort und Fahrt. Bleibt etwas aus, fliegt der Schirm bis zu 1,5 s geradeaus weiter.
import { startZustand } from "../kern/flugmodell.js";
import { schirmFuer } from "../kern/mitflieger.js";
import { SCHIRME, STANDARD_SCHIRM } from "../kern/schirm-daten.js";
import { retterRadius } from "../kern/rettung.js";
import { glatt, klemme } from "../kern/mathe.js";

// Kennfarben der Freunde auf Karte, Liste und Namensschild (Gelb ist der eigene Schirm, Rosa die geplante Strecke)
const KENNFARBEN = ["#57d1ff", "#ffb066", "#c9a2ff", "#8ff0d0", "#ff9fb5", "#d6e86b", "#9fb8ff", "#f0e0c0"];
const OHR = SCHIRME[STANDARD_SCHIRM].ohrAnteil;
export const EINTRAG = 40; const STUMM = 7000;      // ms ohne Nachricht, dann verschwindet er
const byte = (x) => Math.round(klemme(x, 0, 1) * 255), i8 = (x) => Math.round(klemme(x, -1, 1) * 127), i16 = (x) => Math.round(klemme(x, -32767, 32767));
/** Füllung einer Flügelhälfte: seite −1 links, 1 rechts */
const fuellung = (S, z, seite) => { let s = 0, n = 0; for (let i = 0; i < S.N; i++) if (S.stuecke[i].u * seite > 0) { s += z.f[i]; n++; } return n ? s / n : 1; };

/** Einen Schirm ab Byte o schreiben; e: { v (Weltachsen), steigen, kurbelt, gelandet, auto } */
export function schreibe(d, o, nr, ms, S, z, e) {
  d.setUint16(o, nr, true); d.setUint16(o + 2, Math.floor(ms / 10) & 65535, true); d.setInt32(o + 4, Math.round(z.p.x * 100), true); d.setInt32(o + 8, Math.round(z.p.y * 100), true); d.setInt32(o + 12, Math.round(z.p.z * 100), true);
  d.setInt16(o + 16, i16(e.v.x * 100), true); d.setInt16(o + 18, i16(e.v.y * 100), true); d.setInt16(o + 20, i16(e.v.z * 100), true); const q = z.qq, s = 32767 / Math.max(1e-6, Math.hypot(q.x, q.y, q.z, q.w));
  d.setInt16(o + 22, i16(q.x * s), true); d.setInt16(o + 24, i16(q.y * s), true); d.setInt16(o + 26, i16(q.z * s), true); d.setInt16(o + 28, i16(q.w * s), true);
  d.setUint8(o + 30, byte(z.bL)); d.setUint8(o + 31, byte(z.bR)); d.setUint8(o + 32, byte(z.bar || 0)); d.setInt8(o + 33, i8(z.ws || 0)); d.setUint8(o + 34, byte(fuellung(S, z, -1))); d.setUint8(o + 35, byte(fuellung(S, z, 1)));
  d.setInt8(o + 36, i8((z.pilot?.nick || 0) / Math.PI)); const g = (z.pilot?.gier || 0) / Math.PI; d.setInt8(o + 37, i8(g - 2 * Math.round(g / 2))); d.setUint8(o + 38, (e.kurbelt ? 1 : 0) | (e.gelandet ? 2 : 0) | (e.auto ? 4 : 0) | (z.ohrNach ? 8 : 0) | (z.bStall > 0.5 ? 16 : 0) | (z.verhaengt ? 32 : 0) | (z.rettung?.offen > 0.15 ? 64 : 0)); d.setInt8(o + 39, Math.round(klemme(e.steigen || 0, -12.7, 12.7) * 10));
}
/** jetzt: Rundenzeit (ms), aus ihr folgt, in welcher der 655-s-Runden des Zeitstempels die Lage liegt */
export function lies(d, o, jetzt) {
  let dt = (Math.floor(jetzt / 10) & 65535) - d.getUint16(o + 2, true); if (dt > 32768) dt -= 65536; if (dt < -32768) dt += 65536; const k = d.getUint8(o + 38), i = (n) => d.getInt16(o + n, true);
  return { nr: d.getUint16(o, true), t: jetzt - dt * 10, x: d.getInt32(o + 4, true) / 100, y: d.getInt32(o + 8, true) / 100, z: d.getInt32(o + 12, true) / 100, vx: i(16) / 100, vy: i(18) / 100, vz: i(20) / 100, q: [i(22) / 32767, i(24) / 32767, i(26) / 32767, i(28) / 32767],
    bL: d.getUint8(o + 30) / 255, bR: d.getUint8(o + 31) / 255, bar: d.getUint8(o + 32) / 255, ws: d.getInt8(o + 33) / 127, fL: d.getUint8(o + 34) / 255, fR: d.getUint8(o + 35) / 255, nick: d.getInt8(o + 36) / 127 * Math.PI, gier: d.getInt8(o + 37) / 127 * Math.PI, ohren: k & 8 ? 1 : 0, bStall: k & 16 ? 1 : 0, verhaengt: !!(k & 32), rettung: !!(k & 64), kurbelt: !!(k & 1), gelandet: !!(k & 2), auto: !!(k & 4), steigen: d.getInt8(o + 39) / 10 };
}

export class Mitpiloten {
  /** alle: Einträge wie bei kern/mitflieger.js (für Bild, Karte und Autopilot), aber nur Schirme, von denen eine Lage da ist */
  constructor() { this.alle = []; this.rest = 0; this.nach = new Map(); }
  /** f: { nr, schirm, bot, name, farben, helm, jacke, spur: [[x, y, z], …] bisheriger Weg in m } */
  melde(f) {
    const id = SCHIRME[f.schirm] ? f.schirm : STANDARD_SCHIRM, S = schirmFuer(id), z = startZustand(S, { x: 0, y: -1e4, z: 0 }, 0), alt = this.nach.get(f.nr); if (alt) this.fort(f.nr);
    this.nach.set(f.nr, { nr: 10000 + f.nr + 1024 * (this.zahl = (this.zahl || 0) + 1), id: f.nr, art: id, bot: f.bot, name: f.bot ? "" : f.name, kennfarbe: KENNFARBEN[(f.nr >> 5) % KENNFARBEN.length], spur: f.bot ? null : (f.spur || []).map(([x, y, z]) => ({ x, y, z })), S, z, p: z.p, v: { x: 0, y: 0, z: 0 }, farben: f.farben, helm: Math.min(0.999, f.helm), jacke: f.jacke, kurbelt: false, steigen: 0, dreht: 0, gelandet: 0, lagen: [], abstand: 100, verzug: 250, zuletzt: 0, da: false });
  }
  fort(nr) { const a = this.nach.get(nr); if (!a) return; this.nach.delete(nr); const i = this.alle.indexOf(a); if (i >= 0) this.alle.splice(i, 1); }
  leeren() { this.nach.clear(); this.alle.length = 0; }
  piloten() { return this.alle.filter((a) => !a.bot); }

  /** Paket vom Dienst: 1, Anzahl, Einträge */
  nimm(d, jetzt) {
    if (d.byteLength < 2 || d.getUint8(0) !== 1 || d.byteLength !== 2 + d.getUint8(1) * EINTRAG) return;
    for (let o = 2; o < d.byteLength; o += EINTRAG) {
      const l = lies(d, o, jetzt), a = this.nach.get(l.nr); if (!a) continue; const L = a.lagen, vor = L.at(-1); if (vor && l.t <= vor.t) continue; a.zuletzt = jetzt;
      if (vor) {
        const dt = l.t - vor.t; if (dt > 4000 || Math.hypot(l.x - vor.x, l.y - vor.y, l.z - vor.z) > 60 + 0.045 * dt) { L.length = 0; a.riet = false; a.ab0 = a.zeit = undefined; }      // Neustart oder lange Lücke: springen statt ziehen
        else { a.abstand += (dt - a.abstand) * 0.15; const w = Math.atan2(vor.vx * l.vz - vor.vz * l.vx, vor.vx * l.vx + vor.vz * l.vz) * 57.2958 / (dt / 1000); if (Math.hypot(l.vx, l.vz) > 2) a.dreht += (w - a.dreht) * Math.min(1, dt / 3000); }
      }
      // Wie alt kommt eine Lage an? Der Verzug deckt die Laufzeit und den Abstand der Meldungen, er wächst schnell und schrumpft langsam
      const soll = klemme(jetzt - l.t + 1.15 * a.abstand + 30, 120, 2500); a.verzug += (soll - a.verzug) * (soll > a.verzug ? 0.3 : 0.03);
      L.push(l); if (L.length > 24) L.shift(); if (!a.da) { a.da = true; this.alle.push(a); }
    }
  }
  /** je Bild: alle Schirme auf ihre Lage zur Rundenzeit jetzt (ms); boden(a) → Höhe unter den Füßen eines Gelandeten */
  stelle(jetzt, dt, boden = null) {
    for (let k = this.alle.length - 1; k >= 0; k--) {
      const a = this.alle[k], L = a.lagen; if (jetzt - a.zuletzt > STUMM) { a.da = false; L.length = 0; this.alle.splice(k, 1); continue; }
      const ziel = jetzt - a.verzug, ab = ziel - (a.zeit ?? -1e9); a.zeit = Math.abs(ab) > 3000 ? ziel : a.zeit + dt * 1000 * klemme(1 + ab / 2500, 0.85, 1.15); while (L.length > 2 && L[1].t <= a.zeit) L.shift();      // die Zeit läuft fast gleichmäßig, sonst ruckt das Tempo
      const u = L[0], w = L[1], z = a.z, wo = a.wo ??= { x: 0, y: 0, z: 0 }, ab0 = a.ab0 ??= { x: 0, y: 0, z: 0 }; let geraten = false;
      if (w && a.zeit > u.t) {
        const T = w.t - u.t, s = Math.min(1 + 1500 / T, (a.zeit - u.t) / T), h = T / 1000;
        if (s <= 1) { const s2 = s * s, s3 = s2 * s, A = 2 * s3 - 3 * s2 + 1, B = s3 - 2 * s2 + s, C = -2 * s3 + 3 * s2, D = s3 - s2; for (const c of ["x", "y", "z"]) { z.p[c] = A * u[c] + B * h * u[`v${c}`] + C * w[c] + D * h * w[`v${c}`]; a.v[c] = u[`v${c}`] + (w[`v${c}`] - u[`v${c}`]) * s; } this.lage(z, u, w, s); }
        else {                                                             // nichts Neueres da: in der letzten Kurve weiter
          const r = (s - 1) * h, g = klemme(a.dreht, -60, 60) / 57.2958 * r, si = Math.abs(g) < 0.01 ? 1 : Math.sin(g) / g, co = Math.abs(g) < 0.01 ? g / 2 : (1 - Math.cos(g)) / g;
          z.p.x = w.x + (w.vx * si - w.vz * co) * r; z.p.z = w.z + (w.vz * si + w.vx * co) * r; z.p.y = w.y + w.vy * r; a.v.x = w.vx * Math.cos(g) - w.vz * Math.sin(g); a.v.z = w.vz * Math.cos(g) + w.vx * Math.sin(g); a.v.y = w.vy; this.lage(z, u, w, 1); geraten = true;
        }
      } else { for (const c of ["x", "y", "z"]) { z.p[c] = u[c]; a.v[c] = u[`v${c}`]; } this.lage(z, u, u, 0); }
      // Kam nach einer Lücke wieder eine Lage, wird die Abweichung in einer halben Sekunde aufgeholt statt gesprungen
      const sanft = Math.exp(-dt / 0.4); for (const c of ["x", "y", "z"]) { if (a.riet && !geraten) ab0[c] = klemme(wo[c] + a.v[c] * dt - z.p[c], -40, 40); else ab0[c] *= sanft; z.p[c] += ab0[c]; wo[c] = z.p[c]; } a.riet = geraten;
      const n = w && a.zeit >= w.t ? w : u; a.kurbelt = n.kurbelt; a.steigen = n.steigen; a.auto = n.auto; a.p = z.p; z.verhaengt = n.verhaengt; this.retter(a, n.rettung, dt);
      if (a.spur && !n.gelandet && jetzt - (a.tSpur ?? -1e9) > (a.spur.length > 1500 ? 30000 : 10000)) { a.tSpur = jetzt; a.spur.push({ x: z.p.x, y: z.p.y, z: z.p.z }); }
      if (n.gelandet) { a.gelandet = (a.gelandet || 0) + Math.max(1e-3, dt); a.boden = boden?.(a) ?? z.p.y - 7; a.v.x = a.v.y = a.v.z = 0; } else a.gelandet = 0;
    }
  }
  /** Rettungsschirm eines anderen: Übertragen wird nur, dass er offen ist; hier steht er sieben Meter über den Schultern */
  retter(a, an, dt) {
    const z = a.z; if (!an) { if (z.rettung) { z.rettung = null; z.geholt = 0; } return; } const R = z.rettung ??= { p: { x: 0, y: 0, z: 0 }, offen: 0.2, geholt: 0, radius: retterRadius(a.S) };
    R.offen = Math.min(1, R.offen + dt / 1.5); R.geholt = Math.min(1, R.geholt + dt / 5); z.geholt = glatt(0, 1, R.geholt); R.p.x = z.p.x; R.p.y = z.p.y + 7.1; R.p.z = z.p.z;
  }
  lage(z, u, w, s) {
    let [x, y, q, c] = u.q; const e = w.q, m = x * e[0] + y * e[1] + q * e[2] + c * e[3] < 0 ? -s : s; x = x * (1 - s) + e[0] * m; y = y * (1 - s) + e[1] * m; q = q * (1 - s) + e[2] * m; c = c * (1 - s) + e[3] * m; const l = Math.hypot(x, y, q, c) || 1;
    z.qq.x = x / l; z.qq.y = y / l; z.qq.z = q / l; z.qq.w = c / l; const f = (k) => u[k] + (w[k] - u[k]) * s; z.bL = f("bL"); z.bR = f("bR"); z.bar = f("bar"); z.ws = f("ws"); z.pilot.nick = f("nick"); let g = w.gier - u.gier; g -= 2 * Math.PI * Math.round(g / (2 * Math.PI)); z.pilot.gier = u.gier + g * s;
    const fL = f("fL"), fR = f("fR"), S = z.f.length; z.geklappt = 1 - (fL + fR) / 2; z.ohrNach = w.ohren; z.bStall = f("bStall");
    // Mit Ohren ist die Füllung außen weg, sonst gleichmäßig (übertragen wird nur das Mittel je Hälfte)
    for (let i = 0; i < S; i++) { const m = i < S / 2 ? fL : fR, u = Math.abs((2 * i + 1) / S - 1); z.f[i] = !w.ohren ? m : u > 1 - OHR ? klemme(1 - (1 - m) / OHR, 0.03, 1) : 1; }
  }
}
