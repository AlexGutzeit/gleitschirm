// leitungen.js – Freileitungen, Seilbahnen und Zäune als Hindernisse (Kacheln leitung/13/x/y.json aus werkzeug/leitungen.mjs, © OpenStreetMap-
// Mitwirkende, ODbL). Ohne three.js: Der Autopilot fragt, wie hoch hier etwas aufragt, das Spiel prüft, ob Pilot, Leinen oder Kappe ein Seil berühren.
// Lage und Bauart stammen aus OpenStreetMap, Masthöhen und Durchhang sind geschätzt; was dort fehlt, fehlt auch hier (viele Materialseilbahnen!).
const Z = 13, TEIL = 16384, G = 128, klemme = (v, a, b) => Math.min(b, Math.max(a, v));

/** Bauarten: Seile als [seitlich, über Seilhöhe] in m bei Maßstab 1; spitze: Mast über der Seilhöhe; dick: Seil in m; womit man zusammenstößt */
export const ARTEN = [
  { name: "Hochspannungsleitung", womit: "in eine Hochspannungsleitung geflogen", seile: [[-7.5, 0], [-4, 0], [4, 0], [7.5, 0], [-5.5, 5.5], [5.5, 5.5], [0, 10.5]], spitze: 11, dick: 0.03 },
  { name: "Stromleitung", womit: "in eine Stromleitung geflogen", seile: [[-0.8, 0], [0, 0.35], [0.8, 0]], spitze: 0.6, dick: 0.012 },
  { name: "Sessellift", womit: "in einen Sessellift geflogen", seile: [[-2.9, 0], [2.9, 0]], spitze: 1.2, dick: 0.045 },
  { name: "Pendelbahn", womit: "in eine Seilbahn geflogen", seile: [[-3.8, 0], [-3.4, 0], [3.4, 0], [3.8, 0]], spitze: 2.5, dick: 0.05 },
  { name: "Materialseilbahn", womit: "in eine Materialseilbahn geflogen", seile: [[0, 0], [0.35, -0.7]], spitze: 0.8, dick: 0.022 },
  { name: "Schlepplift", womit: "in einen Schlepplift geflogen", seile: [[-1.2, 0], [1.2, 0]], spitze: 0.5, dick: 0.025 },
  { name: "Seilrutsche", womit: "in eine Seilrutsche geflogen", seile: [[0, 0]], spitze: 0.5, dick: 0.018 },
  { name: "Stromleitung", womit: "in eine Stromleitung geflogen", seile: [[-1.1, 0], [0, 0.9], [1.1, 0]], spitze: 1.3, dick: 0.014 },
  { name: "Gondelbahn", womit: "in eine Gondelbahn geflogen", seile: [[-3.3, 0], [3.3, 0]], spitze: 1.2, dick: 0.05 },
];
// Freigeschnittener Streifen neben dem äußersten Seil (m) und Platz unter dem Seil (Sessel, Kabinen, Überschlag) [A]
const SCHNEISE = [7, 1.5, 1.5, 1.5, 1, 1.5, 1, 2.5, 1.5], GEHAENGE = [6, 2, 5, 9, 4, 3, 3, 3, 6];
/** Hochspannungsmasten wachsen mit der Spannung */
export const massstab = (art, hoch) => (art === 0 ? klemme(hoch / 19, 0.75, 1.55) : 1);

/** Maße des Schirms im Körpersystem für beruehrt() (S aus baueSchirm) */
export function schirmMass(S) { let halb = 0, kappe = 0; for (const s of S.stuecke) { halb = Math.max(halb, Math.abs(s.r.x) + 0.3); kappe = Math.max(kappe, s.r.y); } return { unten: S.rPilot.y - 0.6, kappe, halb, tief: 1.1 }; }

export class Leitungen {
  /** H: Höhen (kennt das Kachelnetz), hole(pfad) → JSON oder null */
  constructor(H, hole) { this.H = H; this.hole = hole; this.kacheln = new Map(); this.netz = new Map(); this.g = H.kachelGroesse(Z); }
  /** Kacheln im Umkreis r laden und weit entfernte vergessen; das Versprechen ist erfüllt, wenn alle da sind */
  ladeUm(x, z, r) {
    const a = this.H.weltZuKachel(x - r, z - r, Z), b = this.H.weltZuKachel(x + r, z + r, Z), l = [];
    for (let j = Math.floor(a.fy); j <= Math.floor(b.fy); j++) for (let i = Math.floor(a.fx); i <= Math.floor(b.fx); i++) if (this.H.gibt(Z, i, j)) l.push(this.kachel(i, j));
    for (const k of this.kacheln.values()) if (k.fertig && Math.hypot(k.x + this.g / 2 - x, k.z + this.g / 2 - z) > r + 4 * this.g) this.vergiss(k);
    return Promise.all(l);
  }
  kachel(i, j) {
    const s = `${i}/${j}`; let k = this.kacheln.get(s); if (k) return k.da; const e = this.H.kachelEcke(Z, i, j); k = { s, i, j, x: e.x, z: e.z, felder: [], masten: [], straenge: [], zaeune: [], fertig: false }; this.kacheln.set(s, k);
    return k.da = Promise.resolve(this.hole(`leitung/${Z}/${i}/${j}.json`)).catch((e) => { this.kacheln.delete(s); throw e; }).then((d) => { if (this.kacheln.get(s) === k) { if (d) this.lies(k, d); k.fertig = true; } return k; }).catch(() => k);
  }
  lies(k, d) {
    const f = this.g / TEIL; for (const [art, haenge, q, name] of d.l) {
      const P = []; for (let i = 0; i < q.length; i += 4) P.push({ x: k.x + q[i] * f, z: k.z + q[i + 1] * f, b: q[i + 2] / 10, h: q[i + 3] / 10 }); const strang = { art, name: name || "", P, felder: [] }; k.straenge.push(strang);
      for (let i = 1; i < P.length; i++) {
        const a = P[i - 1], b = P[i], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, A = ARTEN[art], F = { art, name: strang.name, ax: a.x, ay: a.b + a.h, az: a.z, bx: b.x, by: b.b + b.h, bz: b.z, l, qx: -(b.z - a.z) / l, qz: (b.x - a.x) / l, sack: haenge / 1000 * l, m: (massstab(art, a.h) + massstab(art, b.h)) / 2, breit: 0, oben: 0, k }; F.breit = Math.max(...A.seile.map((s) => Math.abs(s[0]))) * F.m; F.oben = A.spitze * F.m;
        strang.felder.push(F); k.felder.push(F); const n = Math.ceil(l / 40); let alt = ""; for (let j = 0; j <= n; j++) { const t = j / n, s = this.fach(F.ax + (F.bx - F.ax) * t, F.az + (F.bz - F.az) * t); if (s === alt) continue; alt = s; let fach = this.netz.get(s); if (!fach) this.netz.set(s, fach = []); if (!fach.includes(F)) fach.push(F); }
      }
      // Masten mit Blickrichtung (Winkelhalbierende); der letzte Punkt gehört der Nachbarkachel, wenn der Strang dort weitergeht
      P.forEach((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, innen = p.x >= k.x && p.x < k.x + this.g && p.z >= k.z && p.z < k.z + this.g; if (innen || i === P.length - 1 && !this.H.gibt(Z, Math.floor(this.H.weltZuKachel(p.x, p.z, Z).fx), Math.floor(this.H.weltZuKachel(p.x, p.z, Z).fy))) k.masten.push({ art, x: p.x, z: p.z, b: p.b, h: p.h, dx: (b.x - a.x) / l, dz: (b.z - a.z) / l, ende: i === 0 || i === P.length - 1 }); });
    }
    for (const [holz, q] of d.z || []) { const P = []; for (let i = 0; i < q.length; i += 2) P.push({ x: k.x + q[i] * f, z: k.z + q[i + 1] * f }); k.zaeune.push({ holz: !!holz, P }); }
  }
  vergiss(k) { this.kacheln.delete(k.s); for (const [s, l] of this.netz) { const n = l.filter((F) => F.k !== k); if (!n.length) this.netz.delete(s); else if (n.length < l.length) this.netz.set(s, n); } }
  fach(x, z) { return Math.floor(x / G) * 100003 + Math.floor(z / G); }
  /** Felder in der Nähe (Umkreis bis G); null, wenn dort nichts ist */
  um(x, z, r) {
    let l = null; const i0 = Math.floor((x - r) / G), i1 = Math.floor((x + r) / G), j0 = Math.floor((z - r) / G), j1 = Math.floor((z + r) / G); if (!this.netz.size) return null;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const f = this.netz.get(i * 100003 + j); if (f) l = l ? l.concat(f.filter((F) => !l.includes(F))) : f; } return l;
  }
  /** Steht ein Baum mit Spitze oben (m ü. M.) und Kronenradius kr in der Trasse? Unter hohen Seilfeldern (Schluchten) bleibt der Wald stehen */
  schneise(x, z, oben, kr = 3) {
    const l = this.um(x, z, 22); if (!l) return false;
    for (const F of l) { const t = klemme(((x - F.ax) * (F.bx - F.ax) + (z - F.az) * (F.bz - F.az)) / (F.l * F.l), 0, 1), d = Math.hypot(F.ax + (F.bx - F.ax) * t - x, F.az + (F.bz - F.az) * t - z); if (d < F.breit + kr + SCHNEISE[F.art] && oben > F.ay + (F.by - F.ay) * t - 4 * F.sack * t * (1 - t) - GEHAENGE[F.art]) return true; }
    return false;
  }
  /** Höchster Punkt (m ü. M.) von Seilen und Masten im Umkreis r, oder −1e9 */
  obenBei(x, z, r = 25) {
    const l = this.um(x, z, Math.max(r, 21)); if (!l) return -1e9; let o = -1e9;      // ≥ 20 m: Felder sind alle 40 m in die Fächer eingetragen, eine geschnittene Ecke fehlt dort
    for (const F of l) { const t = klemme(((x - F.ax) * (F.bx - F.ax) + (z - F.az) * (F.bz - F.az)) / (F.l * F.l), 0, 1), d = Math.hypot(F.ax + (F.bx - F.ax) * t - x, F.az + (F.bz - F.az) * t - z); if (d > r + F.breit) continue; o = Math.max(o, F.ay + (F.by - F.ay) * t - 4 * F.sack * t * (1 - t) + F.oben); }
    return o;
  }
  /** Abstand (m) zum nächsten Seil, höchstens r; dazu welches: { d, F } */
  naechstes(p, r = 60) {
    const l = this.um(p.x, p.z, r); let d0 = r, F0 = null; if (l) for (const F of l) { const t = klemme(((p.x - F.ax) * (F.bx - F.ax) + (p.z - F.az) * (F.bz - F.az)) / (F.l * F.l), 0, 1), dx = p.x - F.ax - (F.bx - F.ax) * t, dz = p.z - F.az - (F.bz - F.az) * t, dy = p.y - (F.ay + (F.by - F.ay) * t - 4 * F.sack * t * (1 - t)), h = Math.max(0, Math.hypot(dx, dz) - F.breit), v = dy > F.oben ? dy - F.oben : Math.min(0, dy), d = Math.hypot(h, v); if (d < d0) { d0 = d; F0 = F; } } return { d: d0, F: F0 };
  }
  /**
   * Berührt der Schirm ein Seil oder einen Mast? p: Schwerpunkt, R(v) dreht einen Weltvektor ins Körpersystem (x rechts, y oben, z hinten), mass: { unten: y der
   * Füße, kappe: y der Kappe, halb: halbe Spannweite, tief: halbe Tiefe }. Rückgabe: das Feld oder null
   */
  beruehrt(p, R, mass) {
    const l = this.um(p.x, p.z, 25); if (!l) return null; const q = { x: 0, y: 0, z: 0 };
    const drin = (x, y, z) => { if (Math.abs(z) > mass.tief || y < mass.unten || y > mass.kappe + 0.4) return false; return Math.abs(x) < 0.45 + (mass.halb - 0.45) * klemme((y - 0.5) / (mass.kappe - 0.5), 0, 1); };
    for (const F of l) {
      const A = ARTEN[F.art], ux = (F.bx - F.ax) / F.l, uz = (F.bz - F.az) / F.l, s = (p.x - F.ax) * ux + (p.z - F.az) * uz, quer = (p.x - F.ax) * F.qx + (p.z - F.az) * F.qz; if (Math.abs(quer) > F.breit + 14 || s < -14 || s > F.l + 14) continue;
      for (const [seit, ueber] of A.seile) {                                    // 28 m Seil um die nächste Stelle, alle 0,5 m ein Punkt
        const y0 = (t) => F.ay + (F.by - F.ay) * t - 4 * F.sack * t * (1 - t) + ueber * F.m, m = klemme(s, 0, F.l); if (Math.abs(y0(m / F.l) - p.y) > 24) continue;
        for (let d = Math.max(0, m - 14); d <= Math.min(F.l, m + 14); d += 0.5) { q.x = F.ax + ux * d + F.qx * seit * F.m - p.x; q.z = F.az + uz * d + F.qz * seit * F.m - p.z; q.y = y0(d / F.l) - p.y; const k = R(q); if (drin(k.x, k.y, k.z)) return F; }
      }
      for (const e of [0, 1]) {                                                 // Mast: senkrechter Stab mit halber Breite
        const x = e ? F.bx : F.ax, z = e ? F.bz : F.az, y = (e ? F.by : F.ay) + F.oben, halb = [1.4 * F.m, 0.15, 0.5, 1.8, 0.2, 0.25, 0.2, 0.2, 0.5][F.art]; if (Math.hypot(x - p.x, z - p.z) > 14 || p.y > y + 8) continue;
        for (let h = Math.min(y, p.y + mass.kappe + 1); h > p.y + mass.unten - 1 && h > y - 80; h -= 0.7) for (const v of [-halb, 0, halb]) { q.x = x + F.qx * v - p.x; q.z = z + F.qz * v - p.z; q.y = h - p.y; const k = R(q); if (drin(k.x, k.y, k.z)) return F; }
      }
    }
    return null;
  }
}
