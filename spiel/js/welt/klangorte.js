// klangorte.js – wo es am Boden klingt: Weide (Kuhglocken), Wald (Vögel, Blätter), fließendes Wasser, Kirchen (Glocken).
// Liest dieselben Kacheln der Stufe 15 wie Wald, Gelände und Häuser, jeweils in kleine Raster verdichtet:
//   Waldkarte wald/15/x/y.u8 (128², Waldanteil · 250), Wassermaske wasser/15/x/y.png (R = Wasseranteil, B = fließend),
//   Luftbild (grünlich und nicht dunkel = Wiese), Hausumrisse haus/15/x/y.json (Kirchen, Häuserdichte gegen „Dorf“).
// Was noch nicht geladen ist, zählt nicht (art() liefert dann null und stößt das Laden an).
import { luftbildPixel, PW } from "./luftbild-pixel.js";

const Z = 15, MW = 128, TEIL = 8192, R = 64;   // R: Raster für Wiese und Wasser je Kachel (≈ 13 m)

const flaeche = (P) => { let a = 0; for (let i = 0; i < P.length; i += 2) { const j = (i + 2) % P.length; a += P[i] * P[j + 1] - P[j] * P[i + 1]; } return Math.abs(a) / 2; };

export class Klangorte {
  constructor(H, basis) {
    this.H = H; this.basis = basis;
    this.kacheln = new Map();   // nah: Wald, Wasser, Wiese
    this.haus = new Map();      // auch fern: Kirchen, Häuserdichte (klein, bleibt)
    this.laedt = 0; this.laedtHaus = 0;
    this.wasserIndex = null;
    fetch(`${basis}wasser/index.json`).then((r) => (r.ok ? r.json() : { k: {} })).then((j) => { this.wasserIndex = j.k || {}; })
      .catch(() => { this.wasserIndex = {}; });
  }

  // ---------------------------------------------------------------- Laden
  kachel(x, y) {
    const key = x * 100000 + y;
    let k = this.kacheln.get(key);
    if (k) { this.kacheln.delete(key); this.kacheln.set(key, k); return k.fertig ? k : null; }
    if (this.laedt >= 3 || !this.wasserIndex || !this.H.gibt(Z, x, y)) return null;
    k = { fertig: false };
    this.kacheln.set(key, k);
    while (this.kacheln.size > 36) this.kacheln.delete(this.kacheln.keys().next().value);
    this.laedt++;
    const wk = `${Z}/${x}/${y}`;
    Promise.all([
      fetch(`${this.basis}wald/${wk}.u8`).then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => (b ? new Uint8Array(b) : null)).catch(() => null),
      wk in this.wasserIndex ? bildpunkte(`${this.basis}wasser/${wk}.png`) : null,
      luftbildPixel(this.basis, Z, x, y),
    ]).then(([wald, wasser, pix]) => {
      k.wald = wald;
      // Wasser und Wiese auf 64² verdichten
      if (wasser) {
        k.wasser = new Uint8Array(R * R); k.fluss = new Uint8Array(R * R);
        const s = PW / R;
        for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) {
          let a = 0, f = 0;
          for (let v = 0; v < s; v += 2) for (let u = 0; u < s; u += 2) { const q = ((j * s + v) * PW + i * s + u) * 4; a += wasser[q]; f += wasser[q + 2]; }
          const n = (s / 2) ** 2; k.wasser[j * R + i] = a / n; k.fluss[j * R + i] = f / n;
        }
      }
      if (pix) {
        k.wiese = new Uint8Array(R * R);
        const s = PW / R;
        for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) {
          let r = 0, g = 0, b = 0, n = 0;
          for (let v = 0; v < s; v++) for (let u = 0; u < s; u++) { const q = ((j * s + v) * PW + i * s + u) * 4; r += pix[q]; g += pix[q + 1]; b += pix[q + 2]; n++; }
          r /= n; g /= n; b /= n;
          const L = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
          k.wiese[j * R + i] = g > r * 1.03 && g > b * 1.03 && L > 0.16 && L < 0.62 ? 1 : 0;   // [A] grün und nicht so dunkel wie Wald
        }
      }
      k.fertig = true;
    }).finally(() => { this.laedt--; });
    return null;
  }

  hausKachel(x, y) {
    const key = x * 100000 + y;
    let k = this.haus.get(key);
    if (k) return k.fertig ? k : null;
    if (this.laedtHaus >= 3 || !this.H.gibt(Z, x, y)) return null;
    k = { fertig: false, kirchen: [], dichte: new Uint8Array(64) };
    this.haus.set(key, k);
    this.laedtHaus++;
    const g = this.H.kachelGroesse(Z), ecke = this.H.kachelEcke(Z, x, y), f = g / TEIL;
    fetch(`${this.basis}haus/${Z}/${x}/${y}.json`).then((r) => (r.ok ? r.json() : { g: [] })).catch(() => ({ g: [] })).then((j) => {
      for (const [typ, , , , , fl] of j.g || []) {
        if (!fl || fl.length < 6) continue;
        let cx = 0, cz = 0;
        for (let i = 0; i < fl.length; i += 2) { cx += fl[i]; cz += fl[i + 1]; }
        cx = cx / (fl.length / 2) * f; cz = cz / (fl.length / 2) * f;
        const zi = Math.min(7, Math.floor(cz / g * 8)), xi = Math.min(7, Math.floor(cx / g * 8));
        k.dichte[zi * 8 + xi] = Math.min(255, k.dichte[zi * 8 + xi] + 1);
        if (typ === "church" || typ === "chapel") {
          const A = flaeche(fl) * f * f;
          if (A < 25) continue;
          const X = ecke.x + cx, Zw = ecke.z + cz;
          const art = typ === "church" && A > 150 ? "kirche" : "kapelle";
          k.kirchen.push({ id: Math.round(X) * 7919 + Math.round(Zw), x: X, z: Zw, y: 0, art, flaeche: A });
        }
      }
      k.fertig = true;
    }).finally(() => { this.laedtHaus--; });
    return null;
  }

  // ---------------------------------------------------------------- Abfragen
  // Bodenart am Weltpunkt: { wald 0…1, wasser 0…1, fluss 0…1, wiese 0|1, haeuser je ≈ 100 m } oder null
  art(X, Zw) {
    const { fx, fy } = this.H.weltZuKachel(X, Zw, Z), x = Math.floor(fx), y = Math.floor(fy);
    const k = this.kachel(x, y), h = this.hausKachel(x, y);
    if (!k || !h) return null;
    const u = fx - x, v = fy - y;
    const i = Math.min(R - 1, Math.floor(u * R)), j = Math.min(R - 1, Math.floor(v * R));
    const wald = k.wald ? k.wald[Math.min(MW - 1, Math.floor(v * MW)) * MW + Math.min(MW - 1, Math.floor(u * MW))] / 250 : 0;
    return {
      wald, wasser: k.wasser ? k.wasser[j * R + i] / 255 : 0, fluss: k.fluss ? k.fluss[j * R + i] / 255 : 0,
      wiese: k.wiese ? k.wiese[j * R + i] : 0, haeuser: h.dichte[Math.min(7, Math.floor(v * 8)) * 8 + Math.min(7, Math.floor(u * 8))],
    };
  }

  // Kirchen und Kapellen im Umkreis (lädt fehlende Kacheln nach und nach)
  kirchen(X, Zw, r, aus = []) {
    aus.length = 0;
    const g = this.H.kachelGroesse(Z), { fx, fy } = this.H.weltZuKachel(X, Zw, Z), n = Math.ceil(r / g);
    for (let y = Math.floor(fy) - n; y <= Math.floor(fy) + n; y++) for (let x = Math.floor(fx) - n; x <= Math.floor(fx) + n; x++) {
      const k = this.hausKachel(x, y);
      if (!k) continue;
      for (const c of k.kirchen) {
        if (Math.hypot(c.x - X, c.z - Zw) > r) continue;
        if (!c.y) { const hb = this.H.hoehe(c.x, c.z); if (Number.isFinite(hb) && hb > -100) c.y = hb + (c.art === "kirche" ? 28 : 8); else continue; }
        aus.push(c);
      }
    }
    return aus;
  }
}

function bildpunkte(url) {
  return fetch(url).then((r) => (r.ok ? r.blob() : null)).then((b) => (b ? createImageBitmap(b) : null)).then((bmp) => {
    if (!bmp) return null;
    const c = new OffscreenCanvas(PW, PW), g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(bmp, 0, 0, PW, PW); bmp.close?.();
    return g.getImageData(0, 0, PW, PW).data;
  }).catch(() => null);
}
