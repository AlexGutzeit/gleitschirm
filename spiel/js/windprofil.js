// windprofil.js – „Wind nach Höhe“ fürs Startmenü: liest das fertig gerechnete Strömungsfeld senkrecht ab, vom Talboden vor dem Startplatz bis 4000 m.
// Unten weht der Hang- und Talwind, darüber der Höhenwind; wo beide aneinander reiben, schert es. Nichts wird zusammengezählt: Jede Zeile ist der
// Wind, der dort auch im Flug weht (ohne Böen und Bärte).
const OBEN = 4000, rad = Math.PI / 180;

/** mittlerer Wind (m/s) in y Metern Meereshöhe über einem Ort; über ein paar Punkte, damit ein einzelner Bart nicht alles verschiebt */
function mittel(atmo, H, x, z, y, weit) {
  let a = 0, b = 0, m = 0;
  for (const [i, j] of [[0, 0], [weit, 0], [-weit, 0], [0, weit], [0, -weit]]) { const h = H.hoehe(x + i, z + j); if (h > -400 && y < h + 8) continue; const w = atmo.teile({ x: x + i, y, z: z + j }, 0).wind; a += w.x; b += w.z; m++; }
  return m ? { x: a / m, z: b / m } : null;
}
/** Wind 25 m über dem Startplatz, dem Gelände folgend gemittelt (wie in werkzeug/startwind.mjs) */
export function windAmStart(atmo, H, sp) {
  let a = 0, b = 0, m = 0; for (const [i, j] of [[0, 0], [40, 0], [-40, 0], [0, 40], [0, -40]]) { const x = sp.welt.x + i, z = sp.welt.z + j, w = atmo.teile({ x, y: H.hoehe(x, z) + 25, z }, 0).wind; a += w.x; b += w.z; m++; }
  return { x: a / m, z: b / m };
}
/** { zeilen: [{ y, x, z }], tal: Höhe des Talbodens, weit: Entfernung dorthin, start, zi } */
export function windprofil(atmo, H, sp, stunde) {
  // der tiefste Punkt im Blickfeld des Startplatzes, höchstens 3,5 km entfernt (das Feld reicht 6 km weit)
  let tief = { h: sp.hoehe, x: sp.welt.x, z: sp.welt.z, d: 0 };
  for (let g = -50; g <= 50; g += 10) for (let d = 200; d <= 3500; d += 100) { const w = (sp.richtung + g) * rad, x = sp.welt.x + Math.sin(w) * d, z = sp.welt.z - Math.cos(w) * d, h = H.hoehe(x, z); if (h > -400 && h < tief.h - (d > tief.d ? (d - tief.d) * 0.02 : 0)) tief = { h, x, z, d }; }
  const zeilen = [], von = Math.ceil((tief.h + 20) / 50) * 50; zeilen.push({ y: tief.h + 20, ...mittel(atmo, H, tief.x, tief.z, tief.h + 20, 60) });
  for (let y = von; y <= OBEN; y += 50) { const w = mittel(atmo, H, tief.x, tief.z, y, 150); if (w && y > zeilen.at(-1).y + 15) zeilen.push({ y, ...w }); }
  return { zeilen, tal: tief.h, weit: tief.d, start: windAmStart(atmo, H, sp), hoehe: sp.hoehe, richtung: sp.richtung, zi: atmo.tag.stand(stunde).zi };
}
/** Schichten, in denen sich der Wind schnell ändert: mehr als 12 km/h (Vektor) auf 200 m. → [[von, bis], …] */
export function scherung(P) {
  const L = [], Z = P.zeilen; for (let i = 0; i < Z.length; i++) { const k = Z.findIndex((q) => q.y >= Z[i].y + 195); if (k < 0) break; if (Math.hypot(Z[k].x - Z[i].x, Z[k].z - Z[i].z) * 3.6 > 12) { const l = L.at(-1); if (l && Z[i].y <= l[1]) l[1] = Z[k].y; else L.push([Z[i].y, Z[k].y]); } }
  return L;
}
const RICHTUNG = ["N", "NO", "O", "SO", "S", "SW", "W", "NW"], wort = (w) => RICHTUNG[Math.round((((Math.atan2(-w.x, w.z) / rad) + 360) % 360) / 45) % 8];

/** Zeichnung: Höhe nach oben, Windstärke nach rechts, Pfeil = wohin der Wind weht (oben = Norden) */
export function zeichneProfil(leinwand, P) {
  const dpr = Math.min(2.5, devicePixelRatio || 1), B = leinwand.clientWidth || 560, Hh = leinwand.clientHeight || 230; leinwand.width = Math.round(B * dpr); leinwand.height = Math.round(Hh * dpr);
  const g = leinwand.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, B, Hh); g.font = "10px system-ui, sans-serif"; g.textBaseline = "middle";
  const L = 46, R = 78, O = 12, U = 22, w = B - L - R, h = Hh - O - U, h0 = Math.floor(P.tal / 250) * 250, U0 = P.zeilen.map((q) => Math.hypot(q.x, q.z) * 3.6), vMax = Math.max(20, Math.ceil(Math.max(...U0, Math.hypot(P.start.x, P.start.z) * 3.6) / 10) * 10);
  const X = (v) => L + v / vMax * w, Y = (y) => O + h - (y - h0) / (OBEN - h0) * h;
  // Talboden, Thermikschicht, Scherung
  g.fillStyle = "rgba(255,255,255,.10)"; g.fillRect(L, Y(P.tal), w, O + h - Y(P.tal));
  const zi = Math.min(OBEN, P.zi); if (zi > P.tal + 150) { g.fillStyle = "rgba(120,200,90,.10)"; g.fillRect(L, Y(zi), w, Y(P.tal) - Y(zi)); }
  const S = scherung(P); for (const [a, b] of S) { g.fillStyle = "rgba(245,200,60,.16)"; g.fillRect(L, Y(Math.min(OBEN, b)), w, Y(a) - Y(Math.min(OBEN, b))); }
  // Raster
  g.textAlign = "right"; for (let y = Math.ceil(h0 / 500) * 500; y <= OBEN; y += 500) { g.fillStyle = "rgba(255,255,255,.12)"; g.fillRect(L, Y(y), w, 1); if (Math.abs(Y(y) - Y(P.hoehe)) > 9) { g.fillStyle = "rgba(255,255,255,.65)"; g.fillText(`${y} m`, L - 5, Y(y)); } }
  g.textAlign = "center"; for (let v = 0; v <= vMax; v += vMax > 40 ? 20 : 10) { g.fillStyle = "rgba(255,255,255,.12)"; g.fillRect(X(v), O, 1, h); g.fillStyle = "rgba(255,255,255,.65)"; g.fillText(v === 0 ? "0" : `${v} km/h`, X(v), Hh - 10); }
  // Startplatz
  g.strokeStyle = "rgba(255,255,255,.8)"; g.lineWidth = 1; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(L, Y(P.hoehe)); g.lineTo(L + w, Y(P.hoehe)); g.stroke(); g.setLineDash([]); g.fillStyle = "#fff"; g.textAlign = "right"; g.fillText("Start", L - 5, Y(P.hoehe));
  // Verlauf der Stärke
  g.strokeStyle = "rgba(140,200,255,.9)"; g.lineWidth = 2; g.lineJoin = "round"; g.beginPath(); P.zeilen.forEach((q, i) => (i ? g.lineTo(X(U0[i]), Y(q.y)) : g.moveTo(X(U0[i]), Y(q.y)))); g.stroke();
  // Pfeile rechts in festen Abständen: Richtung und Zahl
  const px = L + w + 16, pfeil = (x, y, v, farbe, l = 8) => { const a = Math.atan2(v.z, v.x), c = Math.cos(a), s = Math.sin(a); g.strokeStyle = farbe; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x - c * l, y - s * l); g.lineTo(x + c * l, y + s * l); g.lineTo(x + c * l - 5 * Math.cos(a - 0.5), y + s * l - 5 * Math.sin(a - 0.5)); g.moveTo(x + c * l, y + s * l); g.lineTo(x + c * l - 5 * Math.cos(a + 0.5), y + s * l - 5 * Math.sin(a + 0.5)); g.stroke(); };
  const ab = Math.max(20, h / 9); let letzte = 1e9; g.textAlign = "left";
  for (let i = 0; i < P.zeilen.length; i++) { const q = P.zeilen[i], y = Y(q.y); if (i && (letzte - y < ab || y < O + 4)) continue; letzte = y; if (U0[i] >= 2) { pfeil(px, y, q, "#fff"); g.fillStyle = "#fff"; g.fillText(`${Math.round(U0[i])} ${wort(q)}`, px + 14, y); } else { g.fillStyle = "rgba(255,255,255,.65)"; g.fillText("still", px + 14, y); } }
  // Wind direkt am Startplatz (der Hang lenkt ihn ab, darum eigens)
  const us = Math.hypot(P.start.x, P.start.z) * 3.6, xs = X(Math.min(vMax, us)), ys = Y(P.hoehe); g.fillStyle = "#ffb454"; g.strokeStyle = "#16212c"; g.lineWidth = 2; g.beginPath(); g.arc(xs, ys, 5, 0, 7); g.fill(); g.stroke();
  const t = us < 2 ? "am Start still" : `am Start ${Math.round(us)} km/h aus ${wort(P.start)}`, rechts = xs + 12 + g.measureText(t).width < L + w; g.fillStyle = "#ffcf8f"; g.textAlign = rechts ? "left" : "right"; g.strokeStyle = "#1c2a37"; g.lineWidth = 4; g.strokeText(t, xs + (rechts ? 10 : -10), ys - 9); g.fillText(t, xs + (rechts ? 10 : -10), ys - 9);
  if (S.length) { const [a, b] = S.reduce((m, q) => (q[1] - q[0] > m[1] - m[0] ? q : m)), y = Y((a + Math.min(OBEN, b)) / 2); if (Math.abs(y - ys) > 16) { g.fillStyle = "rgba(255,225,140,.95)"; g.textAlign = "right"; g.fillText("Scherung", L + w - 4, y); } }
}
/** dasselbe in Worten, für den Wetterbericht (und für alle, die das Bild nicht sehen) */
export function profilText(P, name) {
  const bei = (y) => P.zeilen.reduce((m, q) => (Math.abs(q.y - y) < Math.abs(m.y - y) ? q : m)), sag = (q) => { const U = Math.hypot(q.x, q.z) * 3.6; return U < 2 ? "fast still" : `${Math.round(U)} km/h aus ${name(Math.atan2(-q.x, q.z) / rad)}`; }, S = scherung(P), r = (y) => Math.round(y / 50) * 50;
  return `<b>Wind nach Höhe</b> über dem Tal vor dem Start: unten (${r(P.tal)} m) ${sag(P.zeilen[0])}, auf Starthöhe ${sag(bei(P.hoehe))}, in ${OBEN - 1000} m ${sag(bei(OBEN - 1000))}${S.length ? `; <b>Scherung</b> ${S.map(([a, b]) => `zwischen ${r(a)} und ${r(b)} m`).slice(0, 2).join(" und ")}` : ""}. `;
}
