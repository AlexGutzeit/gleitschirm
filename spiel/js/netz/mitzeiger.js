// mitzeiger.js – wo sind die Freunde? Im Blickfeld ein Namensschild über ihrem Schirm, sonst ein Pfeil am Bildrand mit Name, Entfernung und Höhenunterschied (Alex, 30.12.2026).
// Hinter einem Berg, in oder hinter einer Wolke blasser und gestrichelt. Schilder und Pfeile, die sich decken würden, rücken auseinander.
import * as THREE from "../../vendor/three.module.js";
const klemme = (x, a, b) => Math.min(b, Math.max(a, x)), glatt = (a, b, x) => { const t = klemme((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const el = (art, klasse) => { const e = document.createElement(art); if (klasse) e.className = klasse; return e; };
const zahl = (x, n = 0) => x.toFixed(n).replace(".", ","), weit = (d) => (d < 995 ? `${Math.round(d / 10) * 10} m` : `${zahl(d / 1000, d < 9950 ? 1 : 0)} km`);
const FERN = 60000, SICHER = 10;      // m; Bildpunkte Luft zwischen zwei Schildern in der Höhe zählen über die Schildhöhe hinaus

/** Richtung im Bild (x rechts, y unten) zu einem Punkt außerhalb des Blickfelds. v: Ort in Kameraachsen (x rechts, y oben, z hinten). Nach hinten hin wandert sie zum unteren Rand,
 *  sonst spränge der Pfeil von links nach rechts, sobald der andere genau hinter einem fliegt */
export function randrichtung(v) {
  const w = Math.hypot(v.x, v.z) || 1, hinten = v.z / w, k = glatt(0, 0.55, hinten), x = v.x / w, y = -v.y / w * (1 - k) + Math.max(0, hinten) * k, l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l };
}
/** Schnittpunkt des Strahls aus der Bildmitte (mx, my) mit dem Rahmen { l, o, r, u } */
export function randpunkt(ri, mx, my, R) {
  const tx = ri.x > 1e-6 ? (R.r - mx) / ri.x : ri.x < -1e-6 ? (R.l - mx) / ri.x : 1e9, ty = ri.y > 1e-6 ? (R.u - my) / ri.y : ri.y < -1e-6 ? (R.o - my) / ri.y : 1e9, t = Math.min(tx, ty);
  return { x: klemme(mx + ri.x * t, R.l, R.r), y: klemme(my + ri.y * t, R.o, R.u), seite: tx <= ty ? (ri.x < 0 ? "l" : "r") : ri.y < 0 ? "o" : "u" };
}

export class MitZeiger {
  /** feld: Element über dem ganzen Bild; hoehe(x, z): Gelände (für „steht ein Berg davor?“); klar(o, x, y, z): wie viel man durch die Wolken dazwischen noch sieht (0…1) */
  constructor(feld, hoehe, klar) { this.feld = feld; this.hoehe = hoehe; this.klar = klar; this.nach = new Map(); this._v = new THREE.Vector3(); this.tText = 0; }
  leere() { for (const s of this.nach.values()) s.e.remove(); this.nach.clear(); }
  /** L: Mitspieler { name, kennfarbe, p, gelandet }, kam: Kamera, ich: eigener Ort, oben: { l, r } Höhe, bis zu der links und rechts Anzeigen stehen */
  zeige(L, kam, ich, jetzt, oben = { l: 0, r: 0 }) {
    const W = innerWidth, H = innerHeight, da = new Set(L), text = jetzt >= this.tText; if (text) this.tText = jetzt + 250;
    for (const [a, s] of this.nach) if (!da.has(a)) { s.e.remove(); this.nach.delete(a); }
    const plan = [];
    for (const a of L) {
      let s = this.nach.get(a); if (!s) { const e = el("div", "mz"), pf = el("i"), t = el("span"), b = el("b"), m = el("small"); b.textContent = a.name; t.append(b, m); e.append(pf, t); e.style.setProperty("--f", a.kennfarbe); this.feld.append(e); s = { e, pf, m, frei: true }; this.nach.set(a, s); }
      const y = a.p.y + (a.gelandet ? 2.5 : 9), d = Math.hypot(a.p.x - ich.x, a.p.y - ich.y, a.p.z - ich.z), v = this._v.set(a.p.x, y, a.p.z).applyMatrix4(kam.matrixWorldInverse), an = d < FERN; if (s.an !== an) { s.an = an; s.e.hidden = !an; } if (!an) continue;
      const vk = { x: v.x, y: v.y, z: v.z }, c = v.applyMatrix4(kam.projectionMatrix), px = (c.x + 1) / 2 * W, py = (1 - c.y) / 2 * H, drin = vk.z < -1 && px > 8 && px < W - 8 && py > 34 && py < H - 6;
      if (text || s.drin !== drin) {
        const h = a.p.y - ich.y, hoch = Math.abs(h) >= 15 ? ` ${h > 0 ? "↑" : "↓"}${Math.round(Math.abs(h) / 10) * 10} m` : "", neu = drin && d < 200 ? "" : `${weit(d)}${drin ? "" : hoch}`; if (s.m.textContent !== neu) { s.m.textContent = neu; s.b = 0; }
        s.frei = this.freieSicht(kam.position, a.p.x, y, a.p.z) && (this.klar?.(kam.position, a.p.x, y, a.p.z) ?? 1) > 0.2; s.e.classList.toggle("verdeckt", drin && !s.frei);
        if (s.drin !== drin) { s.drin = drin; s.e.classList.toggle("rand", !drin); s.b = 0; s.e.classList.add("wechsel"); clearTimeout(s.t); s.t = setTimeout(() => s.e.classList.remove("wechsel"), 260); }      // vom Schirm an den Rand gleiten statt springen
      }
      if (!s.b) { s.b = s.e.offsetWidth; s.h = s.e.offsetHeight; }
      if (drin) plan.push({ s, d, x: klemme(px - s.b / 2, 4, W - s.b - 4), y: Math.max(40, py - s.h - 7), drin, px, oben: 40, unten: H });      // die Kopfzeile mit dem Kompass bleibt frei
      else {
        const ri = randrichtung(vk), hoch = H > W, R = { l: 16, r: W - 16, o: 62, u: H - (hoch ? 96 : 66) }, q = randpunkt(ri, W / 2, H / 2, R), links = q.x < W / 2; let x = q.x, yy = q.y, ob = R.o - 11;
        if (q.seite === "l" || q.seite === "r") { ob = Math.min(R.u - 20, (links ? oben.l : oben.r) + 20) - s.h / 2; yy = klemme(yy, ob + s.h / 2, R.u); x = links ? 10 : W - 10 - s.b; } else x = klemme(q.x - s.b / 2, 10, W - 10 - s.b);
        s.pf.style.transform = `rotate(${(Math.atan2(ri.x, -ri.y) * 57.2958).toFixed(0)}deg)`; if (s.rechts !== !links) { s.rechts = !links; s.e.classList.toggle("rechts", !links); }
        plan.push({ s, d, x, y: yy - s.h / 2, drin, oben: ob, unten: R.u });
      }
    }
    // Der Nächste behält seinen Platz, die anderen weichen in der Höhe aus: im Blickfeld nach oben, am Rand dorthin, wo weniger Weg ist
    plan.sort((a, b) => a.d - b.d); const belegt = [];
    for (const q of plan) {
      const frei = (y) => !belegt.some((b) => q.x < b.x + b.b + 4 && q.x + q.s.b + 4 > b.x && y < b.y + b.h + 2 && y + q.s.h + 2 > b.y); let y = q.y;
      if (!frei(y)) for (let i = 1; i < 14; i++) { const w = i * 6; if (q.y - w >= q.oben - 1 && frei(q.y - w)) { y = q.y - w; break; } if ((!q.drin || q.y - w < q.oben) && frei(q.y + w) && q.y + w + q.s.h < q.unten + SICHER) { y = q.y + w; break; } }
      belegt.push({ x: q.x, y, b: q.s.b, h: q.s.h }); q.s.e.style.transform = `translate(${q.x.toFixed(1)}px, ${y.toFixed(1)}px)`; if (q.drin) q.s.e.style.setProperty("--p", `${klemme(q.px - q.x, 8, q.s.b - 8).toFixed(0)}px`);
    }
  }
  freieSicht(o, x, y, z) {
    if (!this.hoehe) return true; const d = Math.hypot(x - o.x, z - o.z), n = Math.min(48, Math.max(4, Math.round(d / 120)));
    for (let i = 1; i < n; i++) { const t = i / n, h = this.hoehe(o.x + (x - o.x) * t, o.z + (z - o.z) * t); if (h > o.y + (y - o.y) * t + 4) return false; } return true;
  }
}
