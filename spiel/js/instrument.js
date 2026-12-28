// instrument.js – Bordcomputer des Piloten: sammelt die Flugspur und zeichnet die Anzeige (Textur im Cockpit) sowie den runden
// Thermikassistenten der Bildschirmanzeige. Nur Werte, die ein echtes Gerät auch hätte (GPS, Druckhöhe, Wind aus der Versetzung).
const zahl = (x, n = 0, plus = false) => { const r = Math.abs(x) < 0.5 / 10 ** n ? 0 : x; return (r < 0 ? "−" : plus && r > 0 ? "+" : "") + Math.abs(r).toFixed(n).replace(".", ","); };
const zeitText = (s) => `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}`;

// Farbe eines Spurpunkts: Steigen gelb → rot, um null grau, Sinken blau
export function steigFarbe(v) {
  if (v > 0.2) { const t = Math.min(1, v / 4); return `rgb(${Math.round(228 - 30 * t)},${Math.round(165 - 135 * t)},${Math.round(30)})`; }
  if (v < -0.4) { const t = Math.min(1, -v / 4); return `rgb(${Math.round(110 - 80 * t)},${Math.round(150 - 80 * t)},${Math.round(200)})`; }
  return "rgb(130,132,128)";
}

export class Bordcomputer {
  constructor() { this.leeren(); }
  leeren() { this.spur = []; this.lang = []; this.naechste = 0; this.kreist = false; this.drehsumme = 0; this.werte = {}; }

  // alle 0,1 s: { t, p, vario (geglättet), fahrt, grund, kurs (°), wind {x,z}, agl, uhr, landeplatz: {x, z, hoehe, name} | null }
  nimm(d) {
    const s = this.spur, l = s[s.length - 1];
    if (!l || d.t - l.t >= 0.4) {
      s.push({ t: d.t, x: d.p.x, z: d.p.z, h: d.p.y, v: d.vario, kurs: d.kurs });
      while (s.length && d.t - s[0].t > 90) s.shift();
      if (d.t >= this.naechste) { this.naechste = d.t + 4; this.lang.push({ x: d.p.x, z: d.p.z, v: d.vario }); if (this.lang.length > 900) this.lang.shift(); }
      // Kreisen: in den letzten 25 s mehr als eine drei viertel Umdrehung in dieselbe Richtung
      let sum = 0; for (let i = s.length - 1; i > 0 && d.t - s[i].t < 25; i--) sum += ((s[i].kurs - s[i - 1].kurs + 540) % 360) - 180;
      this.drehsumme = sum; this.kreist = Math.abs(sum) > (this.kreist ? 150 : 270);
    }
    const vor = (sek) => { let k = s.length - 1; while (k > 0 && d.t - s[k].t < sek) k--; return s[k]; };
    const a = vor(20), dt = Math.max(1, d.t - a.t), b = vor(30);
    // Gleitzahl über Grund aus der Strecke der letzten 30 s
    const weg = Math.hypot(d.p.x - b.x, d.p.z - b.z), ab = b.h - d.p.y;
    const w = this.werte = { ...d, schnitt: (d.p.y - a.h) / dt, gleit: ab > 3 ? Math.min(99, weg / ab) : null, hMax: Math.max(this.werte.hMax ?? -1e9, d.p.y) };
    if (d.landeplatz) {
      const dx = d.landeplatz.x - d.p.x, dz = d.landeplatz.z - d.p.z, dist = Math.hypot(dx, dz);
      // Ankunftshöhe: beste Gleitzahl des Schirms (85 % davon, übliche Reserve), Wind längs der Strecke eingerechnet
      const lw = dist > 1 ? (d.wind.x * dx + d.wind.z * dz) / dist : 0, vg = Math.max(2, d.trimm + lw), gz = 0.85 * d.besteGz * vg / d.trimm;
      w.ziel = { dist, peil: (Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360, ueber: d.p.y - dist / gz - d.landeplatz.hoehe, name: d.landeplatz.name };
    }
  }

  // Karte mit Spur, Mitte = Pilot, Norden oben. halb = halbe Breite in Metern; mitWind = Spur mit der Luft mitversetzt (Kreisen)
  spurbild(g, cx, cy, r, halb, { hell = true, mitWind = false } = {}) {
    const w = this.werte, k = r / halb, s = mitWind ? this.spur : this.lang.concat(this.spur.slice(-10));
    if (!w.p) return;
    const pt = (q) => { const alt = mitWind ? w.t - q.t : 0; return [cx + (q.x + w.wind.x * alt - w.p.x) * k, cy + (q.z + w.wind.z * alt - w.p.z) * k]; };
    g.strokeStyle = hell ? "rgba(20,24,28,.22)" : "rgba(255,255,255,.28)"; g.lineWidth = Math.max(1, r / 90);
    g.beginPath(); g.arc(cx, cy, r * 0.5, 0, 7); g.stroke();
    if (mitWind) {
      for (const q of s) { const [x, y] = pt(q), rr = r * (0.022 + 0.014 * Math.min(4, Math.max(0, q.v))); g.globalAlpha = 0.25 + 0.75 * Math.max(0, 1 - (w.t - q.t) / 80); g.fillStyle = steigFarbe(q.v); g.beginPath(); g.arc(x, y, rr, 0, 7); g.fill(); }
      g.globalAlpha = 1;
      // Mitte des Steigens: Schwerpunkt der Punkte über dem Mittel (gewichtet mit dem Überschuss)
      let m = 0, n = 0; for (const q of s) if (w.t - q.t < 45) { m += q.v; n++; } m /= n || 1;
      let sx = 0, sy = 0, sw = 0; for (const q of s) if (w.t - q.t < 45 && q.v > m && q.v > 0.2) { const [x, y] = pt(q), ge = q.v - m; sx += x * ge; sy += y * ge; sw += ge; }
      if (sw > 2) { g.strokeStyle = hell ? "#b01818" : "#ffd27a"; g.lineWidth = r / 32; g.beginPath(); g.arc(sx / sw, sy / sw, r * 0.12, 0, 7); g.stroke(); }
    } else {
      g.lineWidth = r / 40; g.lineCap = "round";
      for (let i = 1; i < s.length; i++) { const [x0, y0] = pt(s[i - 1]), [x1, y1] = pt(s[i]); g.strokeStyle = steigFarbe(s[i].v); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }
      if (w.landeplatz) {
        let x = (w.landeplatz.x - w.p.x) * k, y = (w.landeplatz.z - w.p.z) * k; const l = Math.hypot(x, y), rand = r * 0.9; if (l > rand) { x *= rand / l; y *= rand / l; }
        g.fillStyle = hell ? "#1d6b2d" : "#9ef59a"; const q = r * 0.055; g.fillRect(cx + x - q, cy + y - q, 2 * q, 2 * q);
      }
    }
    // Pilot: Pfeil in Flugrichtung
    g.save(); g.translate(cx, cy); g.rotate(w.kurs * Math.PI / 180); g.fillStyle = hell ? "#111" : "#fff"; const q = r * 0.085;
    g.beginPath(); g.moveTo(0, -q * 1.4); g.lineTo(q, q); g.lineTo(0, q * 0.45); g.lineTo(-q, q); g.closePath(); g.fill(); g.restore();
  }

  // Anzeige im Cockpit: links Variobalken und Zahlen, rechts Karte bzw. Thermikassistent
  zeichne(c) {
    const g = c.getContext("2d"), B = c.width, H = c.height, w = this.werte, e = H / 100;      // e = 1 % der Höhe
    const tinte = "#15181a", grau = "#5b615f", schrift = "system-ui, 'Segoe UI', Roboto, sans-serif";
    g.fillStyle = "#d9ddd4"; g.fillRect(0, 0, B, H);
    if (!w.p) return;
    // Variobalken ±5 m/s
    const bx = 1.5 * e, bw = 9 * e, mitte = 50 * e, k = 46 * e / 5, v = Math.max(-5, Math.min(5, w.vario));
    g.fillStyle = "#c3c8bd"; g.fillRect(bx, 4 * e, bw, 92 * e);
    g.fillStyle = v >= 0 ? "#c22a17" : "#2a5fa8"; g.fillRect(bx, v >= 0 ? mitte - v * k : mitte, bw, Math.abs(v) * k);
    g.fillStyle = tinte; for (let i = -5; i <= 5; i++) g.fillRect(bx + bw, mitte - i * k - 0.3 * e, i ? 2 * e : 4 * e, 0.6 * e);
    const ms = Math.max(-5, Math.min(5, w.schnitt)); g.beginPath(); g.moveTo(bx + bw, mitte - ms * k); g.lineTo(bx + bw + 4.5 * e, mitte - ms * k - 2.4 * e); g.lineTo(bx + bw + 4.5 * e, mitte - ms * k + 2.4 * e); g.fill();
    const text = (s, x, y, gr, { fett = true, farbe = tinte, rechts = false } = {}) => { g.font = `${fett ? "700" : "500"} ${gr * e}px ${schrift}`; g.fillStyle = farbe; g.textAlign = rechts ? "right" : "left"; g.fillText(s, x, y); };
    g.textBaseline = "alphabetic";
    // große Zahl: Vario
    const L = 17 * e, M = B - H - 1 * e;            // Zahlenspalte von L bis M, rechts daneben das quadratische Feld
    text(zahl(w.vario, 1, true), M - 13 * e, 25 * e, 27, { rechts: true }); text("m/s", M - 11.5 * e, 25 * e, 6.5, { fett: false, farbe: grau });
    text("Ø 20 s", L, 34.5 * e, 6, { fett: false, farbe: grau }); text(zahl(w.schnitt, 1, true), M - 2 * e, 35 * e, 9, { rechts: true });
    g.fillStyle = "#a9afa5"; g.fillRect(L, 38 * e, M - L - 1 * e, 0.5 * e);
    const zeile = (y, name, wert, einh) => { text(name, L, y * e, 6, { fett: false, farbe: grau }); text(einh, M - 2 * e, y * e, 5.5, { fett: false, farbe: grau, rechts: true }); text(wert, M - 12.5 * e, y * e, 10.5, { rechts: true }); };
    zeile(49, "Höhe", zahl(w.p.y), "m"); zeile(60, "Grund", w.agl < 5000 ? zahl(Math.max(0, w.agl)) : "–", "m");
    zeile(71, "Tempo", zahl(w.grund * 3.6), "km/h"); zeile(82, "Gleiten", w.gleit == null ? "–" : zahl(w.gleit, 1), "");
    text(zeitText(w.t), L, 95 * e, 6.5); text(w.uhrText || "", M - 2 * e, 95 * e, 6.5, { rechts: true, farbe: grau });
    // Karte / Thermikassistent
    const x0 = B - H, r = H / 2; g.save(); g.beginPath(); g.rect(x0, 0, H, H); g.clip();
    g.fillStyle = "#e9ece4"; g.fillRect(x0, 0, H, H);
    const halb = this.kreist ? 130 : 1500; this.spurbild(g, x0 + r, r, r, halb, { mitWind: this.kreist });
    text(this.kreist ? "Thermik" : "Karte", x0 + 2.5 * e, 7 * e, 5.5, { farbe: grau }); text(this.kreist ? "65 m" : "750 m", x0 + r + 2 * e, r * 0.5 - 1.5 * e, 4.6, { fett: false, farbe: grau });
    text("N", x0 + r - 1.6 * e, 6 * e, 5, { farbe: "#b01818" });
    // Wind: Pfeil und Stärke oben rechts
    const ws = Math.hypot(w.wind.x, w.wind.z) * 3.6;
    g.save(); g.translate(B - 9 * e, 12 * e); if (ws > 1) { g.rotate(Math.atan2(w.wind.x, -w.wind.z)); g.fillStyle = tinte; g.beginPath(); g.moveTo(0, -7 * e); g.lineTo(3.6 * e, 0); g.lineTo(1 * e, 0); g.lineTo(1 * e, 7 * e); g.lineTo(-1 * e, 7 * e); g.lineTo(-1 * e, 0); g.lineTo(-3.6 * e, 0); g.fill(); } g.restore();
    text(`${Math.round(ws)}`, B - 2 * e, 28 * e, 8, { rechts: true });
    if (w.ziel) {
      g.fillStyle = "rgba(217,221,212,.92)"; g.fillRect(x0, 84 * e, H, 16 * e); g.fillStyle = "#1d6b2d"; g.fillRect(x0 + 2.5 * e, 90 * e, 4.5 * e, 4.5 * e);
      text(`${zahl(w.ziel.dist / 1000, 1)} km`, x0 + 9 * e, 95.5 * e, 8); text(`${zahl(w.ziel.ueber, 0, true)} m`, B - 2.5 * e, 95.5 * e, 9, { rechts: true, farbe: w.ziel.ueber < 60 ? "#b01818" : "#1d6b2d" });
    }
    g.restore(); g.fillStyle = "#8d948a"; g.fillRect(x0 - 0.4 * e, 0, 0.8 * e, H);
  }

  // Runde Bildschirmanzeige (nur beim Kreisen sichtbar)
  zeichneRund(c) {
    const g = c.getContext("2d"), r = c.width / 2; g.clearRect(0, 0, c.width, c.height);
    g.save(); g.beginPath(); g.arc(r, r, r - 2, 0, 7); g.fillStyle = "rgba(12,20,28,.42)"; g.fill(); g.clip();
    this.spurbild(g, r, r, r, 130, { hell: false, mitWind: true }); g.restore();
    g.strokeStyle = "rgba(255,255,255,.7)"; g.lineWidth = r / 28; g.beginPath(); g.arc(r, r, r - r / 40, 0, 7); g.stroke();
  }
}
