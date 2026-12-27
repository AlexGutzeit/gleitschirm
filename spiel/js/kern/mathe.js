// mathe.js – kleine Vektor- und Quaternionen-Rechnung für den Physik-Kern (ohne three.js, läuft auch in Node).
// Vektoren sind {x,y,z}, Quaternionen {w,x,y,z}. Die Funktionen legen neue Objekte an (übersichtlich; die Menge
// je Schritt ist klein).
//
// Achsen der Welt: x = Ost, y = oben, z = Süd (rechtshändig, wie three.js; die Kamera blickt ohne Drehung nach Norden).
// Achsen des Schirms („Körper“): x = rechts, y = oben (vom Piloten zur Kappe), z = hinten. Vorwärts ist −z.

export const v = (x = 0, y = 0, z = 0) => ({ x, y, z });
export const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const mul = (a, s) => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const addS = (a, b, s) => ({ x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s });
export const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
export const len = (a) => Math.hypot(a.x, a.y, a.z);
export function norm(a) { const l = len(a) || 1; return { x: a.x / l, y: a.y / l, z: a.z / l }; }

export const klemme = (x, a, b) => (x < a ? a : x > b ? b : x);
export const mix = (a, b, t) => a + (b - a) * t;
export function glatt(a, b, x) { const t = klemme((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

// --- Quaternionen
export const q = (w = 1, x = 0, y = 0, z = 0) => ({ w, x, y, z });
export function qMul(a, b) {
  return {
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  };
}
export function qNorm(a) { const l = Math.hypot(a.w, a.x, a.y, a.z) || 1; return { w: a.w / l, x: a.x / l, y: a.y / l, z: a.z / l }; }
export function qAchse(achse, winkel) {
  const s = Math.sin(winkel / 2), n = norm(achse);
  return { w: Math.cos(winkel / 2), x: n.x * s, y: n.y * s, z: n.z * s };
}
// Vektor mit q drehen (Körper → Welt)
export function dreh(qq, a) {
  const { w, x, y, z } = qq;
  const tx = 2 * (y * a.z - z * a.y), ty = 2 * (z * a.x - x * a.z), tz = 2 * (x * a.y - y * a.x);
  return { x: a.x + w * tx + (y * tz - z * ty), y: a.y + w * ty + (z * tx - x * tz), z: a.z + w * tz + (x * ty - y * tx) };
}
// Vektor rückwärts drehen (Welt → Körper)
export function drehZurueck(qq, a) { return dreh({ w: qq.w, x: -qq.x, y: -qq.y, z: -qq.z }, a); }
// Drehung um die Körper-Winkelgeschwindigkeit om (rad/s) über dt
export function qSchritt(qq, om, dt) {
  const wl = len(om);
  if (wl < 1e-12) return qq;
  return qNorm(qMul(qq, qAchse(om, wl * dt)));
}
// Lage-Winkel aus q: Kurs (0 = Nord, im Uhrzeigersinn), Nick (Kappe vor = negativ), Roll (rechts runter = positiv)
export function lageWinkel(qq) {
  const vor = dreh(qq, v(0, 0, -1)), oben = dreh(qq, v(0, 1, 0)), rechts = dreh(qq, v(1, 0, 0));
  const kurs = (Math.atan2(vor.x, -vor.z) * 180 / Math.PI + 360) % 360;
  const nick = Math.asin(klemme(vor.y, -1, 1)) * 180 / Math.PI;
  const roll = Math.atan2(-rechts.y, oben.y) * 180 / Math.PI;
  return { kurs, nick, roll };
}

// --- 6×6-Matrix invertieren (Gauß-Jordan), für Masse + Scheinmasse
export function invertiere6(m) {
  const n = 6, a = m.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    const d = a[c][c]; if (Math.abs(d) < 1e-12) throw new Error("Matrix nicht invertierbar");
    for (let j = 0; j < 2 * n; j++) a[c][j] /= d;
    for (let r = 0; r < n; r++) if (r !== c) { const f = a[r][c]; if (f) for (let j = 0; j < 2 * n; j++) a[r][j] -= f * a[c][j]; }
  }
  return a.map((r) => r.slice(n));
}
export function matVec6(m, x) { return m.map((r) => r.reduce((s, mij, j) => s + mij * x[j], 0)); }

// --- reproduzierbarer Zufall (Mulberry32)
export function zufall(seed = 1) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
