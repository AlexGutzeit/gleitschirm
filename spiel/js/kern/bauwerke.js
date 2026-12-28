// bauwerke.js – Schlösser und Brücken als Hindernisse (dieselbe bauwerke.json wie das Bild, © OpenStreetMap-Mitwirkende, ODbL), ohne three.js.
// Jedes Bauteil ist ein voller Körper vom Fuß bis zur Dachfläche: Der Autopilot fragt, wie hoch hier etwas aufragt, das Spiel prüft Punkte des Schirms.
import { innen, ebenen, hoch } from "./umriss.js";

const abstand = (P, x, z) => { let d = 1e9; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [ax, az] = P[j], dx = P[i][0] - ax, dz = P[i][1] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); d = Math.min(d, Math.hypot(x - ax - t * dx, z - az - t * dz)); } return d; };

function koerper(t) {
  const P = []; for (let i = 0; i < t.p.length; i += 2) P.push([t.p[i], t.p[i + 1]]);
  if (t.dach !== "kegel") { const E = ebenen(t, P); return { P, u: t.u, f: t.f, dach: (x, z) => hoch(E, x, z) }; }
  const cx = P.reduce((s, p) => s + p[0], 0) / P.length, cz = P.reduce((s, p) => s + p[1], 0) / P.length, r = Math.max(0.3, ...P.map((p) => Math.hypot(p[0] - cx, p[1] - cz)));
  return { P, u: t.u, f: t.f, dach: (x, z) => t.f - (t.f - t.o) * Math.min(1, Math.hypot(x - cx, z - cz) / r) };
}
function brueckenKoerper(w) {      // Deck samt Geländer als Balken, darunter die Fachwerkbögen (wie im Bild: Scheitel 0,9 m, Kämpfer 6,1 m unter dem Deck)
  const [a, b] = w.bruecke, [c, d] = w.deck, L = Math.hypot(d[0] - c[0], d[1] - c[1]), q = [-(d[1] - c[1]) / L * w.breite / 2, (d[0] - c[0]) / L * w.breite / 2], streifen = (p, r, u, f) => ({ P: [[p[0] + q[0], p[1] + q[1]], [r[0] + q[0], r[1] + q[1]], [r[0] - q[0], r[1] - q[1]], [p[0] - q[0], p[1] - q[1]]], u, f, dach: () => f });
  const l = [streifen(c, d, -0.4, 1.25)], n = 12, ort = (s) => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s]; for (let i = 0; i < n; i++) l.push(streifen(ort(i / n), ort((i + 1) / n), -1.1 - 5.2 * (2 * (i + 0.5) / n - 1) ** 2, 0)); return l;
}

/** Prüfpunkte am Schirm (Körpersystem): Füße, Pilot, Leinen und die Kappe Stück für Stück */
export function schirmPunkte(S) {
  const p = S.rPilot, l = [{ x: 0, y: p.y - 0.6, z: p.z }, p, { x: 0, y: p.y + 0.6, z: p.z }];
  for (const s of S.stuecke) { l.push(s.r); for (const t of [0.35, 0.7]) l.push({ x: s.r.x * t, y: p.y + 0.4 + (s.r.y - p.y - 0.4) * t, z: p.z + (s.r.z - p.z) * t }); } return l;
}

export class Werke {
  /** H: Höhen (rechnet Länge/Breite in Weltmeter um) */
  constructor(H) { this.H = H; this.alle = []; }
  /** daten: Inhalt einer bauwerke.json */
  dazu(daten) {
    for (const w of daten?.w || []) {
      const o = this.H.geoZuWelt(w.lat, w.lon), teile = w.bruecke ? brueckenKoerper(w) : w.teile.map(koerper); let r = 0, oben = -1e9; for (const t of teile) { oben = Math.max(oben, t.f); for (const [x, z] of t.P) r = Math.max(r, Math.hypot(x, z)); }
      this.alle.push({ name: w.name, womit: `gegen ${w.bruecke ? "die " : ""}${w.name} geflogen`, x: o.x, z: o.z, h0: w.h0, teile, r, oben });
    }
  }
  /** Höchster Punkt (m ü. M.) der Bauwerke im Umkreis r, oder −1e9 */
  obenBei(x, z, r = 25) {
    let o = -1e9; for (const w of this.alle) { const a = x - w.x, b = z - w.z; if (Math.hypot(a, b) > w.r + r) continue; for (const t of w.teile) if (w.h0 + t.f > o && (innen(t.P, a, b) || abstand(t.P, a, b) < r)) o = w.h0 + t.f; } return o;
  }
  /** Steckt einer der Punkte (Körpersystem) in einem Bauwerk? p: Schwerpunkt, D(v) dreht in die Welt. Rückgabe: { name, womit } oder null */
  beruehrt(p, D, punkte) {
    for (const w of this.alle) {
      if (Math.hypot(p.x - w.x, p.z - w.z) > w.r + 12 || p.y > w.h0 + w.oben + 12) continue;
      for (const k of punkte) { const v = D(k), x = p.x + v.x - w.x, y = p.y + v.y - w.h0, z = p.z + v.z - w.z; for (const t of w.teile) if (y > t.u && y < t.f && innen(t.P, x, z) && y < t.dach(x, z)) return w; }
    }
    return null;
  }
}
