// bart.js – ein einzelner Thermikschlauch als Auftriebsfahne: Stärke, Radius und Obergrenze aus Wärmestrom und Schichtung. Ohne three.js.
//
// Physik (Morton, Taylor & Turner 1956; Einmischung wie in den Massenfluss-Ansätzen der Wettermodelle, z. B. Siebesma u. a. 2007):
//   Volumen    d(b²w)/dz  = 2·α·b·w                 (die Fahne saugt auf ganzer Höhe Umgebungsluft an → sie wird breiter)
//   Impuls     d(b²w²)/dz = a·b²·g'  − c·b·w²        (Auftrieb gegen mitgerissene Luft und Formwiderstand)
//   Auftrieb   d(b²w·g')/dz = −N²·b²w                (stabile Schichtung zehrt ihn auf; Einmischen verdünnt nur)
// b, w sind Mittelwerte über den Querschnitt. Für den Flug wird daraus ein Glockenprofil mit gleichem Volumen- und Impulsstrom:
//   w_Kern = 2·w, R = b/√2.
// Über dem Kondensationsniveau gibt die Wolke Kondensationswärme frei: der Auftrieb wird nicht mehr so schnell aufgezehrt, bei labiler
// Luft wächst sie sogar von selbst (Quellwolke, „Wolkensog“).
// Am Boden ist die Fahne noch kein fertiger Schlauch: Viele kleine Ablösungen laufen erst zusammen. Darum kommt der Wärmestrom nicht auf
// einmal, sondern zu 30 % am Fuß und der Rest über die ersten H_SAMMELN Meter (unten eng und zerrissen, weiter oben rund und kräftig).
// ANNAHMEN: α = 0,14, a = 0,58 (Teil der Auftriebsarbeit geht in Wirbel und Druckwiderstand), c = 0,06, H_SAMMELN = 260 m; geeicht an
// typischen Steigwerten der Ostalpen (Kern 3–6 m/s an einem guten Tag, Radius 60–150 m).
import { G, CP, RHO } from "./schichtung.js";

const ALPHA = 0.14, A_AUFTRIEB = 0.58, C_WID = 0.06, H_SAMMELN = 260;
export const DZB = 25;

/**
 * Q: Wärmestrom des Schlauchs in der aktiven Phase (W), z0: Fußhöhe, b0: Anfangsradius (m), stand: aus schichtung.js,
 * scherung(z): Windunterschied, der am Schlauch zerrt (m/s) – er reißt am Rand Luft ab: Volumen und Auftrieb gehen verloren, der Bart wird
 *   mit dem Wind schwächer und niedriger, nicht breiter
 * grenze: ab diesem Kernsteigen (m/s) wird der Bart vor allem breiter statt schneller, bei gleichem Volumenstrom: Läuft die Wärme eines großen Hangs
 *   zusammen, steigt nicht eine immer dünnere, immer schnellere Fahne, sondern mehrere dicht beieinander, die sich gegenseitig bremsen. Die stärksten
 *   Kerne liegen im Mittel bei etwa 2½ · w* [A]; der Rest darüber zählt noch zu 30 %
 * Rückgabe: Tabellen je DZB Höhe über dem Fuß: V (m³/s), R (m), wk (m/s Kern), dazu top, basis (LCL) und Wolkenwerte
 */
export function steige(Q, z0, b0, stand, scherung = null, w0 = 0.8, grenze = 0) {
  const N = 220, V = [], R = [], wk = [];
  const T = 288, F = G * Q / (RHO * CP * T) / Math.PI;             // b²·w·g' am Fuß
  let b = b0, w = w0, B = 0.3 * F, z = z0, k = 0, wolkeAb = -1, wMaxWolke = 0;
  const lcl = stand.lcl, feucht = 0.0043;                           // K/m Wärmegewinn in der Wolke ohne Mischung
  for (; k < N; k++) {
    V.push(Math.PI * b * b * w); R.push(b / Math.SQRT2); wk.push(2 * w);
    if (z > lcl && wolkeAb < 0) wolkeAb = k;
    if (wolkeAb >= 0) wMaxWolke = Math.max(wMaxWolke, w);
    // vier Zwischenschritte (b²w fällt nahe der Obergrenze steil)
    let ende = false;
    for (let s = 0; s < 4; s++) {
      const dz = DZB / 4, th1 = stand.theta(z), th2 = stand.theta(z + dz);
      let N2 = G / T * (th2 - th1) / dz; // Eingemischte trockene Luft verdunstet Tröpfchen und zehrt den Wärmegewinn auf: schmale Wolken vertrocknen nach einigen
      // hundert Metern, nur breite wachsen bis zur Absinkinversion (Anteil 0,85·exp(−Höhe über Basis / 4b) [A])
      if (z > lcl) N2 -= G / T * feucht * 0.85 * Math.exp(-(z - lcl) / (4 * b));
      const ab = scherung ? Math.min(0.9, 0.35 * ALPHA * Math.min(4, scherung(z) / Math.max(1, w)) / b * dz) : 0;      // Anteil, der auf dz abreißt [A]
      const v = b * b * w, m = v * w, gs = B / Math.max(1e-6, v);
      const v2 = v * (1 - ab) + 2 * ALPHA * b * w * dz, m2 = m * (1 - ab) + (A_AUFTRIEB * b * b * gs - C_WID * b * w * w) * dz;
      B = B * (1 - ab) + 0.7 * F * Math.exp(-(z - z0) / H_SAMMELN) * dz / H_SAMMELN - N2 * v * dz; z += dz;
      if (m2 <= 0) { ende = true; break; }
      w = m2 / v2; b = Math.sqrt(v2 / Math.max(0.05, w));
      if (w < 0.25 || b > 900) { ende = true; break; }
    }
    if (ende) { k++; break; }
  }
  if (grenze > 0) for (let i = 0; i < wk.length; i++) if (wk[i] > grenze) { const w1 = grenze + 0.3 * (wk[i] - grenze); R[i] *= Math.sqrt(wk[i] / w1); wk[i] = w1; }
  // Weiter oben laufen benachbarte Schübe zusammen: erflogene Aufwinde messen im Mittel ≈ 500 m, oben bis 800 m (Childress 2010, Lindemann). Die Fahne allein bliebe zu schmal:
  // ab dem unteren Drittel bis 20 % breiter, der Kern dafür 9 % schwächer, dazwischen wird mitgerissen [A]
  for (let i = 0; i < wk.length; i++) { const t = Math.min(1, Math.max(0, (i / wk.length - 0.2) / 0.3)), f = 1 + 0.2 * t * t * (3 - 2 * t); R[i] *= f; V[i] *= f ** 1.5; wk[i] /= Math.sqrt(f); }
  // Wolkensog: Unter einer mächtigen Wolke zieht es auf den letzten 400 m kräftiger (Kondensationswärme saugt von oben; bis +35 % [A])
  const satt = wolkeAb >= 0 ? 0.35 * Math.min(1, Math.max(0, (V.length - 1 - wolkeAb) * DZB - 400) / 1100) : 0;
  if (satt > 0) for (let i = 0; i < V.length; i++) { const t = Math.min(1, Math.max(0, (z0 + i * DZB - lcl + 400) / 350)), f = 1 + satt * t * t * (3 - 2 * t); V[i] *= f; wk[i] *= f; }
  // oben fließt die Luft seitlich aus: über die letzten 20 % der Höhe das Volumen weich auf null (die Fahne breitet sich aus, statt zu enden)
  const n = V.length; let vm = 0; for (let i = 0; i < n; i++) if (V[i] > V[vm]) vm = i;
  const ab = Math.max(1, Math.floor(n * 0.80));
  for (let i = 0; i < n; i++) { const t = Math.max(0, (i - ab) / (n - 1 - ab || 1)), f = 1 - t * t * (3 - 2 * t); V[i] *= f; wk[i] *= f; }
  return { n, V, R, wk, z0, top: z0 + (n - 1) * DZB, wolke: wolkeAb >= 0 ? { basis: lcl, top: z0 + (n - 1) * DZB, w: 2 * wMaxWolke, R: R[Math.min(n - 1, wolkeAb)] } : null };
}

/**
 * Umkehrthermik: Abends fließt Kaltluft von beiden Hängen ins Tal und hebt dort die noch warme Talluft an – breit, ruhig, schwach.
 * Keine Fahne vom Boden (die Bodeninversion würde sie ersticken), sondern ein fester Aufbau: hoch in m, 130–180 m Radius, kern (Steigen der Luft) in m/s [A].
 * Mit diesem Radius passt der Volumenstrom zur Kaltluft der Hänge: 1,5 m/s · π · (150 m)² ≈ 105.000 m³/s, bei 2 km Abstand gut 25 m²/s je Talseite (Hangabwind 1 m/s, 25–50 m dick).
 */
export function umkehr(z0, kern, hoch) {
  const n = Math.round(hoch / DZB) + 1, V = [], R = [], wk = [];
  for (let i = 0; i < n; i++) { const x = i / (n - 1), w = kern * Math.sqrt(Math.sin(Math.PI * Math.min(0.999, Math.max(0.001, x)))), r = 130 + 50 * x; wk.push(w); R.push(r); V.push(Math.PI * r * r * w); }
  V[n - 1] = wk[n - 1] = 0;
  return { n, V, R, wk, z0, top: z0 + (n - 1) * DZB, wolke: null };
}
