// umfeld.js – Bäume und Häuser als Hindernisse, ohne three.js. wald.js und haeuser.js melden hier jede Kachel, die sie bauen: Der Zusammenstoß gilt genau für
// den Baum und das Haus, die man sieht. Baumorte sind aus Waldkarte und Luftbild gestreut, nicht vermessen; Haushöhen geschätzt [A] → im Zweifel zugunsten des
// Piloten (Kronen etwas schlanker als im Bild). Latschen (1–3 m) sind keine Hindernisse, dort setzt man auf dem Boden auf.
// Bäume: je z15-Kachel ein Zahlenfeld, nach Fächern (≈ 13 m) sortiert (20 Byte je Baum). Häuser: Körper mit Dachfläche in einem Netz aus 32-m-Fächern.
import { innen } from "./umriss.js";
const Z = 15, N = 64, KMAX = 10, G = 32, FELD = 5;      // Fächer je Kachel, größter Kronenradius (m), Hausnetz (m), Zahlen je Baum (x, Fuß, z, Höhe, ±Kronenradius: − = Laubbaum)
const klemme = (v, a, b) => Math.min(b, Math.max(a, v));

/** Steckt der Punkt (dx, dy über dem Fuß, dz) in Stamm oder Krone? Nadelbaum: Kegel ab 11 % der Höhe, Laubbaum: Ellipsoid (wie die Formen in wald.js) */
export function inBaum(h, kr, dx, dy, dz) {
  const t = dy / h; if (t < 0 || t > 1) return false; const d = Math.hypot(dx, dz), stamm = Math.max(0.12, h * 0.011); if (d < stamm && t < 0.9) return true;
  if (kr > 0) return t > 0.11 && d < 0.8 * kr * (1 - 0.95 * (t - 0.11) / 0.89);
  return d ** 2 / (0.8 * kr) ** 2 + ((t - 0.6) / 0.36) ** 2 < 1;
}
/** Oberkante des Hauses an der Stelle (dx, dz) ab Hausmitte, oder −1e9 daneben; vor den Wänden zählt nur das überstehende Dach (unten: Unterkante) */
function dachBei(o, dx, dz) {
  if (o.P) return innen(o.P, o.cx + dx, o.cz + dz) ? { oben: o.e + 0.35, unten: o.u } : null;
  const s = Math.abs(dx * o.ax + dz * o.az), t = Math.abs(dz * o.ax - dx * o.az); if (s > o.a + o.ug || t > o.b + o.ut) return null;
  let y = o.e + 0.35; if (o.form === "sattel") y = o.e + 0.22 + (o.b - t) * o.tan; else if (o.form === "walm") y = o.e + 0.22 + o.tan * Math.min(o.b - t, o.a + o.ut - o.ug - s);
  else if (o.form === "zelt") { const yT = o.e - o.ut * o.tan; y = yT + (o.e + Math.max(o.a, o.b) * o.tan - yT) * Math.min(1 - s / (o.a + o.ug), 1 - t / (o.b + o.ut)); }
  return { oben: y, unten: s <= o.a && t <= o.b ? o.u : y - 0.5 };
}
const first = (o) => (o.form === "sattel" || o.form === "walm" ? o.e + 0.22 + o.b * o.tan : o.form === "zelt" ? o.e + Math.max(o.a, o.b) * o.tan : o.e + 0.35);

export class Umfeld {
  constructor(H) { this.H = H; this.wald = new Map(); this.haeuser = new Map(); this.netz = new Map(); this.stand = 0; this.zahl = { baeume: 0, haeuser: 0 }; }
  /** Bäume einer Kachel: nadel und laub als Zahlenreihen [x, Fuß, z, Höhe, Kronenradius, …] mit `schritt` Zahlen je Baum, x und z ab der Kachelecke */
  setzeBaeume(key, ecke, g, nadel, laub, schritt = 10) {
    this.vergissBaeume(key); const n = (nadel.length + laub.length) / schritt; if (!n) return; this.stand++; const c = g / N, fach = new Uint16Array(n), start = new Uint32Array(N * N + 1), d = new Float32Array(n * FELD);
    let m = 0; for (const l of [nadel, laub]) for (let o = 0; o < l.length; o += schritt) { const f = klemme(Math.floor(l[o + 2] / c), 0, N - 1) * N + klemme(Math.floor(l[o] / c), 0, N - 1); fach[m++] = f; start[f + 1]++; }
    for (let f = 0; f < N * N; f++) start[f + 1] += start[f]; const frei = start.slice(); m = 0;
    for (const l of [nadel, laub]) for (let o = 0; o < l.length; o += schritt) { const q = frei[fach[m++]]++ * FELD; d[q] = ecke.x + l[o]; d[q + 1] = l[o + 1]; d[q + 2] = ecke.z + l[o + 2]; d[q + 3] = l[o + 3]; d[q + 4] = l === laub ? -l[o + 4] : l[o + 4]; }
    this.wald.set(key, { x: ecke.x, z: ecke.z, c, start, d, n }); this.zahl.baeume += n;
  }
  vergissBaeume(key) { const k = this.wald.get(key); if (k) { this.stand++; this.zahl.baeume -= k.n; this.wald.delete(key); } }
  /** Häuser einer Kachel: { cx, cz (Welt), ax, az Firstrichtung, a, b halbe Maße, u Unterkante, e Traufe, tan, ut, ug Dachüberstand, form } oder { P Umriss (Welt), u, e } */
  setzeHaeuser(key, liste) {
    this.vergissHaeuser(key); if (!liste?.length) return; const faecher = [];
    for (const o of liste) {
      let x0, x1, z0, z1; if (o.P) { x0 = z0 = 1e9; x1 = z1 = -1e9; for (const [x, z] of o.P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } o.cx = (x0 + x1) / 2; o.cz = (z0 + z1) / 2; }
      else { const a = o.a + o.ug, b = o.b + o.ut, ex = Math.abs(o.ax) * a + Math.abs(o.az) * b, ez = Math.abs(o.az) * a + Math.abs(o.ax) * b; x0 = o.cx - ex; x1 = o.cx + ex; z0 = o.cz - ez; z1 = o.cz + ez; }
      o.kasten = [x0, z0, x1, z1]; o.first = first(o); o.key = key;
      for (let i = Math.floor(x0 / G); i <= Math.floor(x1 / G); i++) for (let j = Math.floor(z0 / G); j <= Math.floor(z1 / G); j++) { const s = i * 100003 + j; let f = this.netz.get(s); if (!f) this.netz.set(s, f = []); f.push(o); faecher.push(s); }
    }
    this.stand++; this.haeuser.set(key, { faecher, n: liste.length }); this.zahl.haeuser += liste.length;
  }
  vergissHaeuser(key) {
    const k = this.haeuser.get(key); if (!k) return; for (const s of k.faecher) { const f = this.netz.get(s)?.filter((o) => o.key !== key); if (f?.length) this.netz.set(s, f); else this.netz.delete(s); }
    this.stand++; this.zahl.haeuser -= k.n; this.haeuser.delete(key);
  }
  /** alle Bäume, deren Stamm höchstens r entfernt ist: tu(Zahlenfeld, Anfang) → true bricht ab */
  jederBaum(x, z, r, tu) {
    if (!this.wald.size) return false; const a = this.H.weltZuKachel(x - r, z - r, Z), b = this.H.weltZuKachel(x + r, z + r, Z);
    for (let ty = Math.floor(a.fy); ty <= Math.floor(b.fy); ty++) for (let tx = Math.floor(a.fx); tx <= Math.floor(b.fx); tx++) {
      const k = this.wald.get(tx * 100000 + ty); if (!k) continue; const i0 = klemme(Math.floor((x - r - k.x) / k.c), 0, N - 1), i1 = klemme(Math.floor((x + r - k.x) / k.c), 0, N - 1), j0 = klemme(Math.floor((z - r - k.z) / k.c), 0, N - 1), j1 = klemme(Math.floor((z + r - k.z) / k.c), 0, N - 1);
      for (let j = j0; j <= j1; j++) for (let q = k.start[j * N + i0] * FELD, e = k.start[j * N + i1 + 1] * FELD; q < e; q += FELD) if (tu(k.d, q)) return true;
    }
    return false;
  }
  /** Mittlere Höhe über Grund (m), die Bäume und Häuser im Feld [x, x+g] × [z, z+g] dem Wind entgegenstellen: Kronendach mal Deckung (für hindernis.js) */
  hoeheUeber(x, z, g) {
    let dach = 0, vol = 0, haus = 0; this.jederBaum(x + g / 2, z + g / 2, g / 2, (d, q) => { if (d[q] >= x && d[q] < x + g && d[q + 2] >= z && d[q + 2] < z + g) { const a = Math.PI * d[q + 4] ** 2; dach += a; vol += a * d[q + 3]; } return false; });
    if (this.netz.size) { const da = new Set(); for (let i = Math.floor(x / G); i <= Math.floor((x + g) / G); i++) for (let j = Math.floor(z / G); j <= Math.floor((z + g) / G); j++) for (const h of this.netz.get(i * 100003 + j) || []) { if (da.has(h)) continue; da.add(h); const [x0, z0, x1, z1] = h.kasten, f = Math.max(0, Math.min(x1, x + g) - Math.max(x0, x)) * Math.max(0, Math.min(z1, z + g) - Math.max(z0, z)); haus += f * Math.max(0, h.first - h.u); } }
    return Math.max(dach > 0 ? vol / dach * Math.min(1, 1.4 * dach / (g * g)) : 0, haus / (g * g));      // 1,4: Kronen im Bild sind schlanker als ein geschlossenes Dach
  }
  /** Höchster Punkt (m ü. M.) von Bäumen und Häusern im Umkreis r, oder −1e9 */
  obenBei(x, z, r = 6) {
    let o = -1e9; this.jederBaum(x, z, r + KMAX, (d, q) => { const y = d[q + 1] + d[q + 3]; if (y > o && Math.hypot(d[q] - x, d[q + 2] - z) < r + Math.abs(d[q + 4])) o = y; return false; });
    if (this.netz.size) for (let i = Math.floor((x - r) / G); i <= Math.floor((x + r) / G); i++) for (let j = Math.floor((z - r) / G); j <= Math.floor((z + r) / G); j++) for (const h of this.netz.get(i * 100003 + j) || []) { const [x0, z0, x1, z1] = h.kasten; if (h.first > o && Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)) < r) o = h.first; }
    return o;
  }
  /** Steckt ein Punkt des Schirms (schirmPunkte aus bauwerke.js: die ersten drei sind der Pilot) in Baum oder Haus? D(v) dreht in die Welt. Rückgabe: { name, womit } oder null */
  beruehrt(p, D, punkte) {
    const baeume = [], unten = p.y - 3; this.jederBaum(p.x, p.z, 9 + KMAX, (d, q) => { if (d[q + 1] + d[q + 3] > unten) baeume.push(d[q], d[q + 1], d[q + 2], d[q + 3], d[q + 4]); return false; });
    let haeuser = null; if (this.netz.size) for (let i = Math.floor((p.x - 9) / G); i <= Math.floor((p.x + 9) / G); i++) for (let j = Math.floor((p.z - 9) / G); j <= Math.floor((p.z + 9) / G); j++) for (const h of this.netz.get(i * 100003 + j) || []) if (h.first > unten && !haeuser?.includes(h)) (haeuser ||= []).push(h);
    if (!baeume.length && !haeuser) return null;
    for (let n = 0; n < punkte.length; n++) {
      const v = D(punkte[n]), x = p.x + v.x, y = p.y + v.y, z = p.z + v.z, pilot = n < 3;
      for (let q = 0; q < baeume.length; q += FELD) if (inBaum(baeume[q + 3], baeume[q + 4], x - baeume[q], y - baeume[q + 1], z - baeume[q + 2])) return { art: "baum", name: baeume[q + 4] < 0 ? "Laubbaum" : "Nadelbaum", womit: pilot ? "im Baum gelandet" : "mit dem Schirm in einen Baum geraten" };
      if (haeuser) for (const h of haeuser) { const d = dachBei(h, x - h.cx, z - h.cz); if (d && y < d.oben && y > d.unten) return { art: "haus", name: "Haus", womit: !pilot ? "mit dem Schirm an ein Haus geraten" : d.oben - y < 1 ? "auf einem Dach gelandet" : "gegen ein Haus geflogen" }; }
    }
    return null;
  }
}

/** Freigehaltene Flächen für den Wald: 30 m um jeden Landeplatz, 15 m um jeden Startplatz und davor eine Schneise, damit man über die Wipfel hinauskommt (die Waldkarte
 *  kennt sie nicht, sie misst 10-m-Felder). Rückgabe: (x, z, Fuß, Spitze) → true, wenn dort kein Baum stehen darf. um(x0, z0, g): dasselbe nur für eine Kachel, null: nichts in der Nähe.
 *  Alle Plätze aller Gebiete bei jedem Baum zu prüfen kostete ein Fünftel der Ladezeit */
export function freihalten(H, startplaetze, landeplaetze) {
  const S = startplaetze.map((q) => H.geoZuWelt(q.lat, q.lon)), L = landeplaetze.map((q) => H.geoZuWelt(q.lat, q.lon));
  const pruefe = (S, L) => (x, z, fuss, spitze) => {
    for (const l of L) if (Math.hypot(x - l.x, z - l.z) < 30) return true;
    for (const s of S) {
      const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz); if (d > 180) continue; if (d < 15) return true;
      const g = H.gefaelle(s.x, s.z, 40), n = Math.hypot(g.x, g.z), h = H.hoehe(s.x, s.z, Z); if (!(fuss < h && -(dx * g.x + dz * g.z) > 0.7 * n * d)) continue;
      // Der Flug beginnt 40 m vor dem Platz, 35 m über dem Boden dort. An einer Kuppe liegt der tiefer, als es das Gefälle am Platz verspricht; der Kurs weicht bis 35° von der Falllinie ab
      const ex = -g.x / n * 35, ez = -g.z / n * 35, boden = Math.min(h - 40 * n, H.hoehe(s.x + ex * 1.15, s.z + ez * 1.15, Z), H.hoehe(s.x + ex + ez * 0.55, s.z + ez - ex * 0.55, Z), H.hoehe(s.x + ex - ez * 0.55, s.z + ez + ex * 0.55, Z));
      if (spitze > boden + 35 - 12 - Math.max(0, d - 40) / 8) return true;
    }
    return false;
  };
  const nah = (P, x0, z0, g, r) => P.filter((q) => q.x > x0 - r && q.x < x0 + g + r && q.z > z0 - r && q.z < z0 + g + r);
  return Object.assign(pruefe(S, L), { um(x0, z0, g) { const s = nah(S, x0, z0, g, 181), l = nah(L, x0, z0, g, 31); return s.length || l.length ? pruefe(s, l) : null; } });
}

/** Kronenhöhe über dem Boden (m), geschätzt aus dem Waldanteil der Bodenkarte (104-m-Felder, 0…15) und der Meereshöhe, für Orte, deren Bäume nicht geladen sind.
 *  Höhen wie in wald.js: bis 1200 m ≈ 28 m, Latschen ab ≈ 1640 m [A] */
export function kronenhoehe(boden, h) {
  const f = klemme(((boden & 15) - 4) / 3, 0, 1); if (!f || !(h > -400)) return 0;      // unter einem Drittel Wald: einzelne Bäume, man fliegt daneben
  return (h < 1200 ? 28 : h < 1640 ? 28 - 16 * (h - 1200) / 440 : h < 1800 ? 12 - 9 * (h - 1640) / 160 : 3) * f;
}
