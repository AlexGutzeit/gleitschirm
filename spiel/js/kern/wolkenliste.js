// wolkenliste.js – die Wolken einer Kachel (4 km) zu einer Zeitstufe als Bytes, zum Weiterreichen in Runden. Wer eine Kachel gerechnet hat, schickt ihre Wolken den anderen: Die sehen dann auch in
// der Ferne die echten Wolken über dem Freund, und langsame Geräte sparen sich das Rechnen. Die Luft selbst rechnet jeder weiter für sich. Ohne Netz, läuft auch in Node.
// Aufbau: 3, Art (0 genau, 1 Vorlauf eines Zehn-Minuten-Blocks), Stufe (u16), i, j (i16), Basis (f32), Zahl der Bärte (u16), 2 frei; je Bart LAENGE Byte: Kennung (u32), Takt (f64), Ort des Fußes und neun Zahlen (f32), Zahl der Anker (u8), 3 frei, zwei Anker zu 48 Byte.
export const KOPF = 16, LAENGE = 156, HOECHSTENS = 150;      // mehr passt nicht in eine Nachricht (der Dienst trennt ab 24 KB)
const WERTE = 11;

/** baerte: nur die mit Wolke, deren Fuß in der Kachel oder knapp daneben steht; stelle(b) → Höhenstufe der Wolkenbasis. null, wenn es zu viele sind: Eine gekürzte Liste ließe beim anderen Wolken fehlen, dann rechnet er lieber selbst */
export function packe(i, j, stufe, basis, baerte, stelle, vorlauf = false) {
  const L = baerte; if (L.length > HOECHSTENS) return null; const d = new DataView(new ArrayBuffer(KOPF + L.length * LAENGE)); d.setUint8(0, 3); d.setUint8(1, vorlauf ? 1 : 0); d.setUint16(2, stufe, true); d.setInt16(4, i, true); d.setInt16(6, j, true); d.setFloat32(8, basis, true); d.setUint16(12, L.length, true);
  L.forEach((b, n) => {
    let o = KOPF + n * LAENGE; const k = stelle(b), A = b.anker.slice(-2), f = (L) => { for (const x of L) { d.setFloat32(o, x, true); o += 4; } }, w = b.wolke;
    d.setUint32(o, b.id, true); d.setFloat64(o + 4, b.takt, true); o += 12; f([b.x, b.z, b.anteil, b.lauf[k], b.cx[k], b.cz[k], b.R[k], w.basis, w.top, w.w, w.R]); d.setUint8(o, A.length); o += 4;
    for (const a of A) { d.setInt32(o, a.block, true); o += 4; f([a.teil, a.lauf, a.x, a.z, a.R, a.wo.x, a.wo.z, a.wolke.basis, a.wolke.top, a.wolke.w, a.wolke.R]); }
  });
  return d.buffer;
}

/** → { i, j, stufe, stand: { lcl }, baerte } wie ein Feld, aus dem nur Wolken gezeigt werden; null, wenn etwas nicht stimmt. phase(b) → Phase des Barts */
export function lies(d, phase) {
  if (d.byteLength < KOPF || d.getUint8(0) !== 3 || d.getUint8(1) > 1) return null; const zahl = d.getUint16(12, true); if (zahl > HOECHSTENS || d.byteLength !== KOPF + zahl * LAENGE) return null;
  const i = d.getInt16(4, true), j = d.getInt16(6, true), f = { i, j, vorlauf: d.getUint8(1) === 1, stufe: d.getUint16(2, true), stand: { lcl: d.getFloat32(8, true) }, baerte: [] }; if (!(Math.abs(f.stand.lcl) < 9000)) return null; let heil = true;
  for (let n = 0; n < zahl; n++) {
    let o = KOPF + n * LAENGE; const g = (m) => { const L = []; for (let q = 0; q < m; q++) { const x = d.getFloat32(o, true); if (!(Math.abs(x) < 4e6)) heil = false; L.push(x); o += 4; } return L; }, paar = (x) => [x, x];
    const b = { id: d.getUint32(o, true), takt: d.getFloat64(o + 4, true), n: 2, umkehr: false, anker: [] }; o += 12; const [x, z, anteil, lauf, cx, cz, R, basis, top, w, wR] = g(WERTE), m = d.getUint8(o); o += 4;
    if (!(b.takt >= 100 && b.takt < 1e5) || m < 1 || m > 2) return null; Object.assign(b, { x, z, anteil, h: basis - 100, lauf: paar(lauf), cx: paar(cx), cz: paar(cz), R: paar(R), wolke: { basis, top, w, R: wR } });
    for (let q = 0; q < m; q++) { const block = d.getInt32(o, true); o += 4; const [teil, lf, x, z, r, wx, wz, ab, at, aw, aR] = g(11); b.anker.push({ block, teil, lauf: lf, x, z, R: r, wo: { x: wx, z: wz }, wolke: { basis: ab, top: at, w: aw, R: aR } }); }
    b.phase = phase(b); f.baerte.push(b);
  }
  return heil ? f : null;
}
