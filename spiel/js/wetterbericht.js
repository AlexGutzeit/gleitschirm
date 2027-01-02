// wetterbericht.js – Tagesverlauf und Höhenwind fürs Startmenü, aus derselben Rechnung wie die Luft im Flug (kern/luft/schichtung.js).
// Links: nutzbare Höhe je Uhrzeit, gefärbt nach dem erwarteten Steigen, Wolken auf der Basis. Rechts: Wind je Höhe zur gewählten Zeit.
import { steigwert, kennzeiten, wolkenArt, hangluft } from "./kern/luft/schichtung.js";

export { steigwert, kennzeiten, hangluft };
const farbe = (w) => { const s = [[0, [150, 165, 175]], [0.7, [120, 180, 150]], [1.6, [120, 200, 90]], [2.4, [245, 200, 60]], [3.4, [235, 100, 40]]]; let i = 0; while (i < s.length - 2 && w > s[i + 1][0]) i++; const t = Math.min(1, Math.max(0, (w - s[i][0]) / (s[i + 1][0] - s[i][0]))); return `rgb(${s[i][1].map((a, k) => Math.round(a + (s[i + 1][1][k] - a) * t)).join(",")})`; };

/** Kopf des Berichts an einem echten Tag: Himmel, Regen, Temperatur und Wind, wie sie gemessen oder (heute, morgen) vorhergesagt wurden. ort: Startplatz { welt, hoehe }, wort: Tag und Uhrzeit */
export function echtText(tag, echt, ort, h, wort, richtung) {
  const { x, z } = ort.welt, st = tag.stand(h), l = echt.sonnig(x, z, h), r = echt.regen(x, z, h), sonne = tag.sonne(h).hoehe, kmh = (y) => { const w = tag.hoehenwind(y, st.zi, h), U = Math.round(w.U * 3.6); return U < 3 ? "fast still" : `${U} km/h aus ${richtung(w.aus)}`; };
  const himmel = l > 0.92 ? "sonnig" : l > 0.75 ? "heiter" : l > 0.5 ? "wolkig" : l > 0.28 ? "stark bewölkt" : "bedeckt", kalt = (echt.amBoden(x, z, ort.hoehe, h) ?? st.temperatur(ort.hoehe)) < 1, menge = r < 0.05 ? "trocken" : `${r < 0.5 ? "leichter" : r < 3 ? "mäßiger" : "starker"} ${kalt ? "Schneefall" : "Regen"} (${r.toFixed(1).replace(".", ",")} mm je Stunde)`;
  const oben = Math.max(2000, Math.ceil((ort.hoehe + 700) / 500) * 500); const neu = echt.vorhergesagt?.(h); return `<b>${wort}, ${neu ? "Vorhersage" : "gemessen"}:</b> ${sonne > 3 ? `${himmel}, ` : ""}${menge}. Wind in ${Math.round(ort.hoehe / 50) * 50} m ${kmh(ort.hoehe)}, in ${oben} m ${kmh(oben)}, in ${oben + 1000} m ${kmh(oben + 1000)}. `;
}
/** Woher die Vorhersage kommt und was sie taugt: Sommer 2026, Vorhersage vom Vortag gegen die späteren Messwerte an 18 Orten (test/vorhersage.mjs) */
export function vorhersageText(echt) {
  const L = echt.lauf, am = L && `${L.toLocaleDateString("de-DE", { weekday: "long" })}, ${L.getHours()} Uhr`, a = (u, t) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`;
  const geo = a("https://data.hub.geosphere.at/dataset/nwp-v2-1h-1km", "GeoSphere Austria"), boden = echt.ersatz ? `${a("https://open-meteo.com/", "Open-Meteo.com")} (ICON des Deutschen Wetterdiensts), weil ${geo} gerade nicht ${L ? "überall " : ""}antwortet; einzelne Täler sind damit gröber` : `${geo}${am ? `, gerechnet ${am}` : ""}`;
  return `<span class="leise">Vorhersage: ${boden}; Höhenwind und Schichtung${echt.ohneHoehe ? " sind gerade nicht zu bekommen und darum geschätzt" : `: ${a("https://open-meteo.com/", "Open-Meteo.com")}`}. Temperatur meist auf 2 °C genau, Basis im Mittel auf 300 m; wo und wann ein Schauer fällt, bleibt unsicher. Nur fürs Spiel: Für echte Flüge gilt der Flugwetterbericht.</span>`;
}

export function zeichneTag(leinwand, { tag, stunde, startHoehe }) {
  const dpr = Math.min(2.5, devicePixelRatio || 1), B = leinwand.clientWidth || 560, Hh = leinwand.clientHeight || 170;
  if (leinwand.width !== Math.round(B * dpr)) { leinwand.width = Math.round(B * dpr); leinwand.height = Math.round(Hh * dpr); }
  const g = leinwand.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, B, Hh);
  const L = 40, R = 92, O = 10, U = 20, w = B - L - R, h = Hh - O - U, von = 8, bis = 20;
  let oben = 0; const reihe = []; for (let s = von; s <= bis + 0.01; s += 0.5) { const st = tag.stand(s); reihe.push(st); oben = Math.max(oben, st.zi, st.lcl < st.zi + 250 ? st.lcl + 350 : 0); }
  const h0 = Math.floor(tag.zb / 500) * 500, h1 = Math.max(startHoehe + 700, Math.ceil((oben + 100) / 500) * 500), X = (s) => L + (s - von) / (bis - von) * w, Y = (z) => O + h - (z - h0) / (h1 - h0) * h;
  g.font = "10px system-ui, sans-serif"; g.textBaseline = "middle";
  // Höhenlinien
  const schritt = h1 - h0 > 2600 ? 1000 : 500;
  for (let z = Math.ceil(h0 / schritt) * schritt; z <= h1; z += schritt) { g.fillStyle = "rgba(255,255,255,.12)"; g.fillRect(L, Y(z), w, 1); g.fillStyle = "rgba(255,255,255,.65)"; g.textAlign = "right"; if (Y(z) > 6) g.fillText(z, L - 5, Y(z)); }
  // Mischungsschicht je halbe Stunde
  for (let i = 0; i < reihe.length - 1; i++) { const st = reihe[i], v = steigwert(st), x = X(von + i * 0.5); if (v <= 0.05) continue; g.fillStyle = farbe(v); g.globalAlpha = 0.85; g.fillRect(x + 0.5, Y(st.zi), w / (2 * (bis - von)) - 1, Y(tag.zb) - Y(st.zi)); g.globalAlpha = 1; }
  // Wolken (vormittags erst über den Hängen, siehe hangluft)
  g.fillStyle = "#fff"; for (let i = 0; i < reihe.length - 1; i++) { const st = reihe[i], l = wolkenArt(st) ? st : hangluft(st, startHoehe); if (!wolkenArt(st, l)) continue; const x = X(von + i * 0.5 + 0.25), y = Y(l.lcl), d = Math.min(1, 0.55 + (l.zi - l.lcl) / 700); if (y < O) continue; g.beginPath(); g.arc(x - 3.4 * d, y - 2.5, 3 * d, Math.PI, 0); g.arc(x, y - 3.5 * d, 4 * d, Math.PI, 0); g.arc(x + 3.8 * d, y - 2.5, 2.8 * d, Math.PI, 0); g.lineTo(x - 6.4 * d, y); g.fill(); }
  // echter Tag: oben die gemessene Sonne je halbe Stunde (gelb = klar, grau = bedeckt), unten der Regen (1 mm je Stunde = 10 Bildpunkte)
  if (tag.echt) for (let i = 0; i < reihe.length - 1; i++) { const l = Math.min(1, Math.max(0, (reihe[i].licht - 0.2) / 0.7)), x = X(von + i * 0.5) + 0.5, b = w / (2 * (bis - von)) - 1, r = Math.min(h * 0.6, 10 * Math.max(0, reihe[i].regen)); if (tag.sonne(von + i * 0.5).hoehe > 0) { g.fillStyle = `rgb(${[120, 130, 142].map((a, k) => Math.round(a + ([255, 205, 70][k] - a) * l)).join()})`; g.fillRect(x, O - 7, b, 4); } if (r > 0.5) { g.fillStyle = "rgba(90,170,255,.9)"; g.fillRect(x, O + h - r, b, r); } }
  // heute: ab hier Vorhersage statt Messung
  if (tag.echt?.vorhergesagt) { let s = von; while (s < bis && !tag.echt.vorhergesagt(s)) s += 0.5; if (s > von && s < bis) { g.strokeStyle = "rgba(255,255,255,.45)"; g.lineWidth = 1; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(X(s), O); g.lineTo(X(s), O + h); g.stroke(); g.setLineDash([]); g.fillStyle = "rgba(255,255,255,.65)"; const links = s > 16; g.textAlign = links ? "right" : "left"; g.fillText("Vorhersage", X(s) + (links ? -4 : 4), O + 6); } }
  // Startplatz
  g.lineWidth = 1; g.strokeStyle = "rgba(255,255,255,.8)"; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(L, Y(startHoehe)); g.lineTo(L + w, Y(startHoehe)); g.stroke(); g.setLineDash([]); g.fillStyle = "#fff"; g.textAlign = "left"; g.fillText("Start", L + 3, Y(startHoehe) - 6);
  // Uhrzeiten und gewählte Zeit
  g.textAlign = "center"; for (let s = von; s <= bis; s += 2) { g.fillStyle = "rgba(255,255,255,.65)"; g.fillText(s, X(s), Hh - 8); }
  g.fillStyle = "#fff"; g.fillRect(X(stunde) - 1, O, 2, h);
  // Höhenwind zur gewählten Zeit
  const wx = L + w + 24; g.textAlign = "left"; g.strokeStyle = "#fff"; g.lineWidth = 1.5;
  const ziJetzt = tag.stand(stunde).zi;
  for (let z = Math.ceil((h0 + 300) / 500) * 500; z <= h1 - 50; z += h1 - h0 > 3200 ? 1000 : 500) {
    const v = tag.hoehenwind(z, ziJetzt, stunde), y = Y(z), a = Math.atan2(v.z, v.x), l = 8; if (y < O + 6) continue;
    if (v.U > 0.3) { const dx = Math.cos(a) * l, dy = Math.sin(a) * l; g.beginPath(); g.moveTo(wx - dx, y - dy); g.lineTo(wx + dx, y + dy); g.lineTo(wx + dx - 5 * Math.cos(a - 0.5), y + dy - 5 * Math.sin(a - 0.5)); g.moveTo(wx + dx, y + dy); g.lineTo(wx + dx - 5 * Math.cos(a + 0.5), y + dy - 5 * Math.sin(a + 0.5)); g.stroke(); }
    g.fillStyle = "rgba(255,255,255,.85)"; g.fillText(`${Math.round(v.U * 3.6)} km/h`, wx + 14, y);
  }
}

// 0 keine, 1 erste flache Quellwolken (nur die stärksten Bärte schießen bis zum Kondensationsniveau durch), 2 Quellwolken.
// Schwellen am Luftmodell ausgezählt (Kössen April/Juli/September): ab −260 m einzelne, ab −130 m über fast jedem Bart.
export { wolkenArt };

