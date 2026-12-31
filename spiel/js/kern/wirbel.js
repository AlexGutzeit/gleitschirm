// wirbel.js – Wirbelschleppe hinter jedem fliegenden Schirm. Ohne Zeichnung, läuft auch in Node (Prüfung: test/zusammenstoss.mjs).
//
// Wer Auftrieb macht, lässt hinter sich zwei gegenläufige Wirbelschläuche zurück (tragende Linie, Prandtl): Abstand b' = π/4 · Spannweite ≈ 8 m, Zirkulation
// Γ = Last/(ρ·V·b') ≈ 11 m²/s. Zwischen ihnen strömt die Luft mit rund 1 m/s abwärts, außen daneben aufwärts, dicht am Kern dreht sie mit 2–3 m/s (Lamb-Oseen-Wirbel).
// Das Paar sinkt mit Γ/(2π·b') ≈ 0,2 m/s, treibt mit dem Wind und zerfällt in bewegter Luft in rund einer viertel Minute [A]. Wer dicht hinter oder etwas
// unter einem anderen fliegt, spürt es als Sacken und kurzes Rollen; nach gut hundert Metern ist es kaum noch da.
import { dreh, v } from "./mathe.js";

const RHO = 1.10, ABSTAND = 0.4, ALTER = 40, ZERFALL = 14, KERN = 0.4, REICHT = 14, EIGEN = 5;      // s zwischen zwei Punkten, s, s, m, m, s: der eigene Nachlauf zählt erst danach (nur wer hineinkreist)

export function baueSchleppen() {
  const spuren = new Map();                                                       // Schirm → { L: Punkte, naechste }
  /** Punkte ablegen; alle: [{ S, z, v, gelandet }], t: gemeinsame Zeit (s), wind(p, t) → örtlicher Wind */
  function lege(alle, t, wind) {
    for (const a of alle) {
      if (a.gelandet || !a.S) continue; let s = spuren.get(a); if (!s) spuren.set(a, s = { L: [], naechste: t }); s.t = t; if (t < s.naechste && s.naechste - t < 1) continue; s.naechste = t + ABSTAND;
      const z = a.z, S = a.S, o = dreh(z.qq, v(0, 0.92 * S.stuecke[S.N >> 1].r.y, 0.6 * S.cRoot)), q = dreh(z.qq, v(1, 0, 0)), p = { x: z.p.x + o.x, y: z.p.y + o.y, z: z.p.z + o.z }, w = wind(p, t), V = Math.max(6, Math.hypot(a.v.x - w.x, a.v.y - w.y, a.v.z - w.z));
      const b = Math.PI / 4 * S.spannweiteProj, g = Math.min(2.5, Math.max(0, z.kraftG ?? 1)) * S.masse * 9.81 / (RHO * V * b) * (1 - Math.min(1, z.geklappt || 0)) * (1 - 0.8 * (z.abrissAnteil || 0));
      s.L.push({ t, x: p.x, y: p.y, z: p.z, wx: w.x, wy: w.y, wz: w.z, qx: q.x, qy: q.y, qz: q.z, h: b / 2, g }); while (s.L.length && s.L[0].t < t - ALTER) s.L.shift();
    }
    for (const [a, s] of spuren) if (s.t < t - ALTER || s.t > t + 5) spuren.delete(a);      // weg oder gelandet, neuer Flug
  }
  /** Luft samt Nachlauf der Schirme für den Schirm a. Nur Stücke in der Nähe werden mitgeführt, sonst kostet es nichts */
  function fuehler(luft, a) {
    let nah = [], bis = -1e9, t0 = 0;
    // Alles, was sich in 0,3 s nicht merklich ändert, einmal ausrechnen: Anfang, Richtung und Länge des Stücks, Querschnitt (q nach rechts, n nach oben), Stärke, Kern
    function suche(p, t) {
      nah = []; t0 = t; bis = t + 0.3;
      for (const [b, s] of spuren) {
        const L = s.L; for (let k = L.length - 1; k > 0; k--) {
          const P = L[k - 1], Q = L[k], d = t - P.t; if (b === a && d < EIGEN) continue; const sink = P.g / (4 * Math.PI * P.h) * ZERFALL * (1 - Math.exp(-d / ZERFALL)), e = t - Q.t;
          const x = P.x + P.wx * d, y = P.y + P.wy * d - sink, z = P.z + P.wz * d, rx = x - p.x, ry = y - p.y - 4, rz = z - p.z; if (rx * rx + ry * ry + rz * rz > 700) continue;
          let lx = Q.x + Q.wx * e - x, ly = Q.y + Q.wy * e - sink - y, lz = Q.z + Q.wz * e - z; const l = Math.hypot(lx, ly, lz); if (l < 0.7 || l > 20) continue; lx /= l; ly /= l; lz /= l;
          nah.push({ x, y, z, wx: P.wx, wy: P.wy, wz: P.wz, lx, ly, lz, l, qx: P.qx, qy: P.qy, qz: P.qz, nx: P.qy * lz - P.qz * ly, ny: P.qz * lx - P.qx * lz, nz: P.qx * ly - P.qy * lx, h: P.h, G: P.g * Math.exp(-d / ZERFALL) * Math.min(1, d / 0.4) / (2 * Math.PI), kern: KERN * KERN + 0.08 * d });
        }
      }
    }
    return function (p, t) {
      const w = luft(p, t); if (t > bis || t < t0) suche(p, t); if (!nah.length) return w; const dt = t - t0; let ux = 0, uy = 0, uz = 0;
      for (const s of nah) {
        const rx = p.x - s.x - s.wx * dt, ry = p.y - s.y - s.wy * dt, rz = p.z - s.z - s.wz * dt, u = rx * s.lx + ry * s.ly + rz * s.lz; if (u < 0 || u >= s.l) continue;
        const y = rx * s.qx + ry * s.qy + rz * s.qz, n = rx * s.nx + ry * s.ny + rz * s.nz; if (y * y + n * n > REICHT * REICHT) continue;
        const a1 = y + s.h, a2 = y - s.h, r1 = a1 * a1 + n * n + 1e-6, r2 = a2 * a2 + n * n + 1e-6, f1 = s.G / r1 * (1 - Math.exp(-r1 / s.kern)), f2 = s.G / r2 * (1 - Math.exp(-r2 / s.kern)), vq = (f1 - f2) * n, vn = f2 * a2 - f1 * a1;
        ux += vq * s.qx + vn * s.nx; uy += vq * s.qy + vn * s.ny; uz += vq * s.qz + vn * s.nz;
      }
      w.x += ux; w.y += uy; w.z += uz; return w;
    };
  }
  return { lege, fuehler, spuren, leeren: () => spuren.clear() };
}
