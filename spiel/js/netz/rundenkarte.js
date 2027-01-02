// rundenkarte.js – die 3D-Karte im Menü, solange man in einer Runde ist: Wo fliegen die anderen gerade, wo sind sie gestartet? Wer dazukommt, sucht sich so einen Startplatz in ihrer Nähe
// (Alex, 02.01.2027). Hängt sich als „Begleiter“ an karte3d.js: bild() je Bild, tippe() vor den Fähnchen.
import { Schirmmarken } from "../schirmmarken.js";
const el = (art, klasse, text) => { const e = document.createElement(art); if (klasse) e.className = klasse; if (text != null) e.textContent = text; return e; };
const zahl = (x, n = 0) => x.toFixed(n).replace(".", ",").replace("-", "−"), hoch = (a) => `${Math.round(a.p.y / 10) * 10} m`;
/** „1850 m, steigt +1,2 m/s“ */
export const flugWort = (a) => (a.gelandet ? "gelandet" : `${hoch(a)}${a.kurbelt ? ", kreist" : ""} ${a.steigen >= 0.05 ? "+" : ""}${zahl(a.steigen, 1)} m/s`);

export class Rundenkarte {
  /** w: { H, runde(): Runde, touch, wo(p): Lage in Worten } */
  constructor(w) { this.w = w; this.schirme = new Schirmmarken(w.H, { gelandete: true }); this.tListe = 0; }
  beiOeffnen() { this.schirme.neu(); this.tListe = 0; }
  bild(K, jetzt) {
    const R = this.w.runde(), L = R.mit.piloten(); this.schirme.zeige(K, L, [], jetzt); if (jetzt < this.tListe) return; this.tListe = jetzt + 500;
    const F = K.q("#kMit"), P = R.piloten.filter((p) => p.nr !== R.du && p.da); F.hidden = !P.length; while (F.children.length > P.length) F.lastChild.remove(); while (F.children.length < P.length) { const b = el("button"); b.type = "button"; b.append(el("b"), el("span")); F.append(b); }
    P.forEach((p, i) => { const b = F.children[i], a = L.find((q) => q.id >> 5 === p.nr), [n, t] = b.children, text = a ? flugWort(a) : p.start ? "fliegt" : "noch im Menü"; if (n.textContent !== p.name) n.textContent = p.name; if (t.textContent !== text) t.textContent = text; b.style.setProperty("--farbe", a?.kennfarbe ?? "#9aa7b3"); b.disabled = !a; b.onclick = () => a && this.zeige(K, a, p); });
  }
  /** hinschwenken; unten steht, wo er fliegt, wo er gestartet ist und welcher Startplatz am nächsten liegt */
  zeige(K, a, p = this.w.runde().piloten.find((q) => q.nr === a.id >> 5)) {
    const o = this.schirme.ort(K, a.p), s = p?.start; K.fliegeZu(o.x, o.z, Math.min(K.soll.a, 62000 / K.schmal), 0.75);
    K.zeigeFund(a.name, `${flugWort(a)} · ${this.w.wo(a.p)}${s ? ` · gestartet: ${this.w.runde().startWort(s)}` : ""}`, o.x, o.z);
  }
  /** Schirm eines Freundes angetippt? */
  tippe(K, px, py) {
    const rand = this.w.touch ? 24 : 16; let wer = null, d = rand; for (const a of this.w.runde().mit.piloten()) { const m = K.marken.get(`f${a.id}`); if (!m?.da) continue; const b = Math.hypot(px - m.sx, py - m.sy); if (b < d) { d = b; wer = a; } }
    if (!wer) return false; this.zeige(K, wer); return true;
  }
}
