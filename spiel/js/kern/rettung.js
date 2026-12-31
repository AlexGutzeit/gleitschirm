// rettung.js – Rettungsschirm: werfen, strecken, füllen, am Schirm sinken. Ohne Zeichnung, läuft auch in Node (Prüfung: test/zusammenstoss.mjs).
//
// Die Kappe des Rettungsschirms ist ein eigener Massenpunkt mit Widerstand in der Luft, der Pilot hängt an einem Seil daran (Schultern).
//   Wurf: Der Pilot wirft den Innencontainer mit ≈ 8 m/s seitlich nach hinten; nach ≈ 1 s sind Verbindungsleine und Fangleinen gestreckt.
//   Füllen: braucht einen Weg durch die Luft von rund drei Durchmessern (Füllzeit n·D/V; n = 3 an gemessene Öffnungszeiten angepasst) – aus der Spirale geht er schneller auf als aus dem Trimmflug.
//   Sinken: Größe wie im Handel zum Startgewicht gewählt, 5,3 m/s auf 1000 m (Norm EN 12491: höchstens 5,5 m/s) [A].
//   Danach holt der Pilot den Gleitschirm ein (B-Leinen), sonst zieht er gegen den Retter („Scherenstellung"): Die Kappe verliert ihre Füllung und hängt als
//   Bündel neben ihm. Der Rettungsschirm selbst ist nicht steuerbar.
import { v, add, sub, mul, addS, dot, cross, len, klemme, glatt, dreh, drehZurueck, invertiere6 } from "./mathe.js";

const G = 9.81, RHO = 1.10, SINKEN = 5.3, LEINE = 7.0, PACK = 2.2, FUELLWEG = 3, HOLEN = 3.5;      // m/s, m (Schulter bis Mitte der Kappe), kg, Durchmesser, s
/** halbe Weite der offenen Kappe (m): 2,75 m bei 100 kg */
export const retterRadius = (S) => 2.75 * Math.sqrt(S.masse / 100);
const schulter = (S) => (S._schulter ??= v(S.rPilot.x, S.rPilot.y + 0.5, S.rPilot.z + 0.12));

// ------------------------------------------------------------------ Kraftstöße auf den starren Körper Schirm + Pilot
const minv = (S, z) => z.Minv || S.Minv;
/** Nachgiebigkeit (1/kg) des Punkts r (Körperachsen) in Richtung n (Körperachsen) */
export function nachgeben(S, z, r, n) {
  const c = cross(r, n), J = [n.x, n.y, n.z, c.x, c.y, c.z], M = minv(S, z); let s = 0;
  for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) s += J[a] * M[a][b] * J[b];
  return Math.max(1e-4, s);
}
/** Kraftstoß j (Ns, Körperachsen) am Punkt r */
export function stosse(S, z, r, j) {
  const c = cross(r, j), J = [j.x, j.y, j.z, c.x, c.y, c.z], M = minv(S, z), d = [0, 0, 0, 0, 0, 0];
  for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) d[a] += M[a][b] * J[b];
  z.vb = v(z.vb.x + d[0], z.vb.y + d[1], z.vb.z + d[2]); z.om = v(z.om.x + d[3], z.om.y + d[4], z.om.z + d[5]);
}
/** Geschwindigkeit des Punkts r in der Welt */
export const punktFahrt = (z, r) => dreh(z.qq, add(z.vb, cross(z.om, r)));

// ------------------------------------------------------------------ Werfen
/** Rettungsschirm ziehen. Zur freien Seite: weg von der Drehung, sonst rechts (Griff rechts am Gurtzeug) */
export function wirfRetter(S, z) {
  if (z.rettung) return false;
  const r = schulter(S), seite = z.om.y > 0.5 ? 1 : z.om.y < -0.5 ? -1 : 1, w = dreh(z.qq, v(7 * seite, 1, 4));
  z.rettung = { t: 0, p: add(z.p, dreh(z.qq, r)), v: add(punktFahrt(z, r), w), offen: 0, gestreckt: 0, kraft: 0, spitze: 0, cda: 2 * S.masse * G / (RHO * SINKEN * SINKEN), radius: retterRadius(S), geholt: 0 };
  return true;
}

// Eingeholter Schirm: Fast die ganze Masse sitzt jetzt beim Piloten, die Scheinmasse der Kappe ist weg
function massen(S, z, e) {
  if (!S._eng) {
    const M = Array.from({ length: 6 }, () => new Array(6).fill(0)), r = S.rPilot, rx = [[0, -r.z, r.y], [r.z, 0, -r.x], [-r.y, r.x, 0]], m = S.masse;
    for (let a = 0; a < 3; a++) { M[a][a] = m; for (let b = 0; b < 3; b++) { M[a][3 + b] = -m * rx[a][b]; M[3 + a][b] = m * rx[a][b]; let s = 0; for (let c = 0; c < 3; c++) s += rx[a][c] * rx[c][b]; M[3 + a][3 + b] = -m * s; } M[3 + a][3 + a] += 22; }
    S._eng = M; S._ges = S.Mrb.map((R, i) => R.map((x, j) => x + S.Ma[i][j]));
  }
  z.Mrb = S.Mrb.map((R, i) => R.map((x, j) => x + (S._eng[i][j] - x) * e)); z.Minv = invertiere6(S._ges.map((R, i) => R.map((x, j) => x + (S._eng[i][j] - x) * e)));
}

/** ein Rechenschritt, nach dem Schritt des Flugmodells */
export function retterSchritt(S, z, luft, dt) {
  const R = z.rettung, rS = schulter(S), oben = add(z.p, dreh(z.qq, rS)); R.t += dt;
  const w = luft(R.p, z.t), rel = sub(R.v, w), V = len(rel);
  // Masse: Paket, dazu die mitgerissene Luft in und um die offene Kappe (träge, ohne Gewicht)
  const m = PACK + 45 * (R.radius / 2.75) ** 3 * R.offen, cda = 0.12 + R.cda * R.offen ** 1.5, k = 0.5 * RHO * V * cda / m;
  R.v = addS(w, rel, 1 / (1 + k * dt)); R.v.y -= G * PACK / m * dt;                    // Widerstand unbedingt stabil gerechnet
  R.p = addS(R.p, R.v, dt);
  // Seil zu den Schultern: zieht nur
  const d = sub(R.p, oben), L = len(d) || 1, n = mul(d, 1 / L); let zug = 0;
  if (L > LEINE - 0.05) {
    if (R.gestreckt < 1) R.gestreckt = Math.min(1, R.gestreckt + dt / 0.25);
    const nB = drehZurueck(z.qq, n), auf = dot(sub(R.v, punktFahrt(z, rS)), n) + 0.12 * Math.max(0, L - LEINE) / dt;
    if (auf > 0) { const j = Math.min(auf / (1 / m + nachgeben(S, z, rS, nB)), 12000 * dt); R.v = addS(R.v, n, -j / m); stosse(S, z, rS, mul(nB, j)); zug = j / dt; }
  }
  R.kraft += (zug - R.kraft) * Math.min(1, dt / 0.08); R.spitze = Math.max(R.spitze, R.kraft);
  if (R.gestreckt >= 1 && R.offen < 1) R.offen = Math.min(1, R.offen + dt * Math.max(1.5, V) / (FUELLWEG * 2 * R.radius));
  // Gleitschirm einholen, sobald der Retter trägt
  if (R.offen > 0.95 && R.geholt < 1) { R.warte = (R.warte || 0) + dt; if (R.warte > 0.8) { R.geholt = Math.min(1, R.geholt + dt / HOLEN); if ((R.nr = (R.nr || 0) + 1) % 5 === 0 || R.geholt === 1) massen(S, z, glatt(0, 1, R.geholt)); } }
  z.geholt = glatt(0, 1, R.geholt);
}

/** Was der eingeholte Schirm noch an Füllung haben darf */
export const fuellgrenze = (z) => (z.geholt ? 1 - 0.97 * klemme(1.6 * z.geholt, 0, 1) : 1);
