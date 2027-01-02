// schirmmarken.js – die Schirme der anderen auf der 3D-Karte: Zeichen mit Flugrichtung und Namen, dazu die Flugspuren der Freunde. Für die Karte im Flug (bordkarte.js) und im Menü
// einer Runde (netz/rundenkarte.js).
const SCHIRM = '<svg viewBox="-16 -16 32 32"><path d="M-14 3 Q-9 -8 0 -9 Q9 -8 14 3 Q7 -2 0 -2.5 Q-7 -2 -14 3Z" fill="currentColor" stroke="#000" stroke-width="1.6"/><path d="M0 -15 L3.4 -9.6 L-3.4 -9.6Z" fill="currentColor" stroke="#000" stroke-width="1.2"/></svg>';
/** Zeichen eines Schirms; art: Klassen dazu, name: Schild daneben */
export function schirmzeichen(art, name = null, farbe = null) { const e = document.createElement("div"); e.className = `marke ${art}`; e.innerHTML = SCHIRM; if (name) { const s = document.createElement("span"); s.textContent = name; e.append(s); } if (farbe) e.style.color = farbe; return e; }

export class Schirmmarken {
  /** H: Höhen (Weltmeter → Länge und Breite); gelandete: auch Gelandete zeigen */
  constructor(H, { gelandete = false } = {}) { this.H = H; this.gelandete = gelandete; this.neu(); }
  neu() { this.tSpur = 0; }
  ort(K, p) { const g = this.H.weltZuGeo(p.x, p.z), o = K.insel.geoZuOrt(g.lat, g.lon); return { x: o.x, z: o.z, y: p.y }; }
  zeige(K, freunde, andere, jetzt) {
    const da = new Set(); for (const a of [...freunde, ...andere]) {
      if (a.gelandet && !(a.name && this.gelandete)) continue; const id = a.name ? `f${a.id}` : `m${a.nr}`; da.add(id);
      const m = K.marken.get(id)?.e ?? schirmzeichen(a.name ? "freund" : "bot", a.name, a.name ? a.kennfarbe : null); if (this.gelandete) m.classList.toggle("unten", !!a.gelandet);
      const o = this.ort(K, a.p); K.setzeMarke(id, m, o.x, o.z, o.y, { kurs: Math.atan2(a.v.x, -a.v.z) * 180 / Math.PI });
    }
    for (const id of [...K.marken.keys()]) if (/^[fm]\d/.test(id) && !da.has(id)) K.nimmMarke(id);
    // Flugspuren der Freunde, alle 4 s; auch die eines schon Gelandeten bleibt stehen
    if (jetzt < this.tSpur) return; this.tSpur = jetzt + 4000; const spuren = new Set();
    for (const a of freunde) { if (!a.spur?.length) continue; const id = `freund${a.id}`; spuren.add(id); K.linien.setze(id, [...a.spur, a.p].map((p) => this.ort(K, p)), { farbe: a.kennfarbe, breite: K.w.touch ? 4 : 3, deck: 0.85 }); }
    for (const id of [...K.linien.linien.keys()]) if (id.startsWith("freund") && !spuren.has(id)) K.linien.weg(id);
  }
}
