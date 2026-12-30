// gelaende-daten.js – Höhenkacheln laden und abfragen. Ohne three.js (läuft auch in Node).
//
// Kacheln: Web-Mercator (XYZ), je 65×65 Höhen als Uint16 (h = v/10 − 500), Zeile 0 = Nordrand, Spalte 0 = Westrand.
// Weltmeter: u, v = Mercator-Lage auf Stufe 0 (0…1, v nach Süden wachsend);
//   X = (u − u0)·C·cos(lat0),  Z = (v − v0)·C·cos(lat0)   (x = Ost, z = Süd, wie three.js mit Blick nach Norden)
// Der Maßstabsfehler wächst mit dem Abstand vom Ursprung (Mercator): 0,9 % je 50 km Nord-Süd. Für ein Fluggebiet genügt das;
// für den Alpen-Streckenflug wird später der Ursprung mitgeführt.

export const UMFANG = 40075016.686;
const RAD = Math.PI / 180;
export const NK = 65;

export const lonZuU = (lon) => (lon + 180) / 360;
export const latZuV = (lat) => { const r = lat * RAD; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2; };
export const uZuLon = (u) => u * 360 - 180;
export const vZuLat = (v) => Math.atan(Math.sinh(Math.PI * (1 - 2 * v))) / RAD;

export class Hoehen {
  // gebiet: { ursprung:{lat,lon}, stufen:[{z,x:[x0,x1],y:[y0,y1]}] }; holen(pfad) → Promise<ArrayBuffer>
  // Eine Stufe darf mehrere Rechtecke haben (zusammenhängende Region: fein an den Startplätzen, mittel entlang der Täler);
  // stufe(z) liefert dann die Hülle aller Rechtecke, gibt(z, x, y) prüft jedes einzeln.
  constructor(gebiet, holen) {
    this.gebiet = gebiet;
    this.holen = holen;
    this.u0 = lonZuU(gebiet.ursprung.lon); this.v0 = latZuV(gebiet.ursprung.lat);
    this.k = Math.cos(gebiet.ursprung.lat * RAD);
    this.m = UMFANG * this.k;                    // Weltmeter je Mercator-Einheit
    this.stufen = gebiet.stufen;
    this.rechtecke = new Map(); this.huelle = new Map();
    for (const s of this.stufen) {
      if (!this.rechtecke.has(s.z)) this.rechtecke.set(s.z, []);
      this.rechtecke.get(s.z).push(s);
      const h = this.huelle.get(s.z);
      this.huelle.set(s.z, h ? { z: s.z, x: [Math.min(h.x[0], s.x[0]), Math.max(h.x[1], s.x[1])], y: [Math.min(h.y[0], s.y[0]), Math.max(h.y[1], s.y[1])] } : { z: s.z, x: [...s.x], y: [...s.y] });
    }
    this.zMin = Math.min(...this.stufen.map((s) => s.z));
    this.zMax = Math.max(...this.stufen.map((s) => s.z));
    this.daten = new Map();                      // Schlüssel → Uint16Array
    this.laeuft = new Map();                     // Schlüssel → Promise
  }
  static schluessel(z, x, y) { return (z * 32768 + x) * 32768 + y; }
  stufe(z) { return this.huelle.get(z); }
  /** ohne Netz: fehlt(z, x, y) → true für Kacheln, die nicht auf dem Gerät liegen (js/ohnenetz.js); sonst null */
  fehlt = null;
  gibt(z, x, y) { return this.vorhanden(z, x, y) && !(this.fehlt && this.fehlt(z, x, y)); }
  vorhanden(z, x, y) { const r = this.rechtecke.get(z); return !!r && r.some((s) => x >= s.x[0] && x <= s.x[1] && y >= s.y[0] && y <= s.y[1]); }

  // Umrechnungen
  weltZuGeo(X, Z) { return { lat: vZuLat(this.v0 + Z / this.m), lon: uZuLon(this.u0 + X / this.m) }; }
  geoZuWelt(lat, lon) { return { x: (lonZuU(lon) - this.u0) * this.m, z: (latZuV(lat) - this.v0) * this.m }; }
  kachelGroesse(z) { return this.m / 2 ** z; }
  kachelEcke(z, x, y) { return { x: (x / 2 ** z - this.u0) * this.m, z: (y / 2 ** z - this.v0) * this.m }; }   // Nordwestecke

  laden(z, x, y) {
    const key = Hoehen.schluessel(z, x, y);
    if (this.daten.has(key)) return Promise.resolve(this.daten.get(key));
    if (this.laeuft.has(key)) return this.laeuft.get(key);
    const p = this.holen(`h/${z}/${x}/${y}.u16`).then((buf) => {
      const d = new Uint16Array(buf);
      this.daten.set(key, d); this.laeuft.delete(key);
      return d;
    }).catch((e) => { this.laeuft.delete(key); throw e; });
    this.laeuft.set(key, p);
    return p;
  }
  // alle Kacheln einer Stufe in einem Rechteck um einen Weltpunkt laden (für Physik und Start)
  async ladeUm(X, Z, radius, z) {
    const s = this.stufe(z); if (!s) return;
    const n = 2 ** z, a = this.weltZuKachel(X - radius, Z - radius, z), b = this.weltZuKachel(X + radius, Z + radius, z);
    const auftraege = [];
    for (let y = Math.max(s.y[0], Math.floor(a.fy)); y <= Math.min(s.y[1], Math.floor(b.fy)); y++)
      for (let x = Math.max(s.x[0], Math.floor(a.fx)); x <= Math.min(s.x[1], Math.floor(b.fx)); x++) if (this.gibt(z, x, y)) auftraege.push(this.laden(z, x, y));
    await Promise.allSettled(auftraege);
    return n;
  }
  // feinste Stufe mit Kacheln am Weltpunkt (in einer Region gibt es z15 nur an den Fluggebieten, dazwischen z14 oder z13)
  feinsteStufe(X, Z) {
    for (let z = this.zMax; z > this.zMin; z--) { const a = this.weltZuKachel(X, Z, z); if (this.gibt(z, Math.floor(a.fx), Math.floor(a.fy))) return z; }
    return this.zMin;
  }
  // Höhenkacheln weit weg vom Punkt vergessen (feine Stufen ab weite, die gröbste ab weiteWurzel); laufende Abrufe bleiben
  vergiss(X, Z, weite = 30000, weiteWurzel = 115000) {
    let n = 0;
    for (const key of this.daten.keys()) {
      const y = key % 32768, r = (key - y) / 32768, x = r % 32768, z = (r - x) / 32768;
      const g = this.kachelGroesse(z), e = this.kachelEcke(z, x, y);
      const d = Math.hypot(Math.max(e.x - X, 0, X - (e.x + g)), Math.max(e.z - Z, 0, Z - (e.z + g)));
      if (d > (z === this.zMin ? weiteWurzel : weite)) { this.daten.delete(key); n++; }
    }
    return n;
  }
  weltZuKachel(X, Z, z) { const n = 2 ** z; return { fx: (this.u0 + X / this.m) * n, fy: (this.v0 + Z / this.m) * n }; }

  // Höhe aus der feinsten geladenen Stufe; Dreieck so geteilt wie das Netz (Diagonale von Nordwest nach Südost),
  // damit Boden der Physik und gezeichneter Boden übereinstimmen. NaN, wenn nichts geladen ist.
  hoehe(X, Z, zBis = this.zMax) {
    const u = this.u0 + X / this.m, v = this.v0 + Z / this.m;
    for (let z = zBis; z >= this.zMin; z--) {
      const n = 2 ** z, fx = u * n, fy = v * n, kx = Math.floor(fx), ky = Math.floor(fy);
      const d = this.daten.get(Hoehen.schluessel(z, kx, ky));
      if (!d) continue;
      const gx = (fx - kx) * (NK - 1), gy = (fy - ky) * (NK - 1);
      const i = Math.min(NK - 2, Math.floor(gx)), j = Math.min(NK - 2, Math.floor(gy)), a = gx - i, b = gy - j;
      const h00 = d[j * NK + i], h10 = d[j * NK + i + 1], h01 = d[(j + 1) * NK + i], h11 = d[(j + 1) * NK + i + 1];
      // Dreiecke (00,01,11) und (00,11,10)
      const w = a > b ? h00 + (h10 - h00) * a + (h11 - h10) * b : h00 + (h11 - h01) * a + (h01 - h00) * b;
      return w / 10 - 500;
    }
    return NaN;
  }
  // ---- Kartenrand: Wo auch die gröbste Stufe aufhört, gibt es kein Gelände mehr
  drin(X, Z) { const a = this.weltZuKachel(X, Z, this.zMin); return this.gibt(this.zMin, Math.floor(a.fx), Math.floor(a.fy)); }
  /** Abstand (m) zum nächsten Punkt ohne Gelände und die Richtung dorthin; jenseits des Rands negativ, mit der Richtung zurück zur Karte.
   *  null, wenn der Rand weiter weg ist als zwei Kacheln (≈ 27 km) */
  rand(X, Z) {
    const z = this.zMin, { fx, fy } = this.weltZuKachel(X, Z, z), kx = Math.floor(fx), ky = Math.floor(fy), innen = this.gibt(z, kx, ky); let d = Infinity, dx = 0, dy = 0;
    const nimm = (x0, x1, y0, y1) => { const a = Math.max(x0, Math.min(x1, fx)) - fx, b = Math.max(y0, Math.min(y1, fy)) - fy, w = Math.hypot(a, b); if (w < d) { d = w; dx = a; dy = b; } };
    if (innen) { for (let y = ky - 2; y <= ky + 2; y++) for (let x = kx - 2; x <= kx + 2; x++) if (!this.gibt(z, x, y)) nimm(x, x + 1, y, y + 1); if (d === Infinity) return null; }
    else for (const s of this.rechtecke.get(z)) nimm(s.x[0], s.x[1] + 1, s.y[0], s.y[1] + 1);
    const l = d || 1; return { abstand: d * this.kachelGroesse(z) * (innen ? 1 : -1), x: dx / l, z: dy / l };
  }
  /** Boden auch jenseits des Rands: Dort gilt die Höhe am nächsten Randpunkt (sonst sänke man endlos) */
  bodenUeberall(X, Z) {
    const h = this.hoehe(X, Z); if (h === h || this.drin(X, Z)) return h;
    const r = this.rand(X, Z), w = 5 - r.abstand; return this.hoehe(X + r.x * w, Z + r.z * w);
  }
  // geglättetes Gefälle (Mittelwert über ±r Meter), für Hangaufwind und Ausrichtung
  gefaelle(X, Z, r = 100, zBis = this.zMax) {
    const hx = (this.hoehe(X + r, Z, zBis) - this.hoehe(X - r, Z, zBis)) / (2 * r);
    const hz = (this.hoehe(X, Z + r, zBis) - this.hoehe(X, Z - r, zBis)) / (2 * r);
    return { x: hx || 0, z: hz || 0 };
  }
}
