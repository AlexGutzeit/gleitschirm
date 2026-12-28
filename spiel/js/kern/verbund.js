// verbund.js – mehrere Gebiete zu einer durchfliegbaren Welt. Ohne three.js (läuft auch in Node).
//
// Jedes Gebiet hat einen eigenen Ordner mit Kacheln im selben weltweiten Netz (Web-Mercator, z/x/y). Der Verbund legt die Rechtecke des
// Startgebiets und seiner Nachbarn zusammen und sagt für jede Kachel, aus welchem Ordner sie kommt. Weltursprung bleibt der des Startgebiets.
// Wo sich Gebiete überlappen, liefert das mit den feineren Kacheln darunter (sonst zeigte z. B. die Fernsicht des einen Gebiets grobe
// Höhen, wo das andere genaue hat); bei Gleichstand das zuerst genannte.
const inRechteck = (s, x, y) => x >= s.x[0] && x <= s.x[1] && y >= s.y[0] && y <= s.y[1];

export class Verbund {
  /** gebiete: [{ ordner: "kacheln/koessen/", gebiet: Inhalt von gebiet.json }, …], das Startgebiet zuerst */
  constructor(gebiete) {
    this.gebiete = gebiete; this.gemerkt = new Map();
    this.stufen = gebiete.flatMap((g) => g.gebiet.stufen);
    this.landeplaetze = gebiete.flatMap((g) => g.gebiet.landeplaetze || []);
    this.muster = /(?:^|\/)(?:h|bild|wald|haus|wasser|luft\/boden)\/(\d+)\/(\d+)\/(\d+)\.\w+$/;
  }
  /** feinste Stufe, die ein Gebiet unter der Kachel (z, x, y) hat; −1, wenn es die Kachel selbst nicht hat */
  static tiefe(g, z, x, y) {
    let t = -1;
    for (const s of g.gebiet.stufen) {
      if (s.z < z) continue;
      const k = s.z - z, a = x << k, b = y << k, n = (1 << k) - 1;
      if (s.z === z ? inRechteck(s, x, y) : a <= s.x[1] && a + n >= s.x[0] && b <= s.y[1] && b + n >= s.y[0]) t = Math.max(t, s.z);
    }
    return t >= 0 && g.gebiet.stufen.some((s) => s.z === z && inRechteck(s, x, y)) ? t : -1;
  }
  /** Ordner der Kachel, oder null */
  ordner(z, x, y) {
    if (this.gebiete.length === 1) return this.gebiete[0].ordner;
    const key = (z * 32768 + x) * 32768 + y; let o = this.gemerkt.get(key);
    if (o === undefined) {
      let best = -1; o = null;
      for (const g of this.gebiete) { const t = Verbund.tiefe(g, z, x, y); if (t > best) { best = t; o = g.ordner; } }
      this.gemerkt.set(key, o);
    }
    return o;
  }
  /** Adresse umlenken: Kacheln des Startgebiets-Ordners in den Ordner, der sie wirklich hat; alles andere bleibt */
  weiche(url) {
    const start = this.gebiete[0].ordner; if (this.gebiete.length === 1 || !url.startsWith(start)) return url;
    const m = this.muster.exec(url); if (!m) return url;
    const o = this.ordner(+m[1], +m[2], +m[3]);
    return o && o !== start ? o + url.slice(start.length) : url;
  }
  /** Wasserverzeichnisse aller Gebiete in einem Objekt; das des Startgebiets steht, wenn das Versprechen erfüllt ist, die anderen folgen */
  wasserIndex(hole) {
    const index = {};
    const einer = (g) => hole(`${g.ordner}wasser/index.json`).then((j) => {
      for (const [k, w] of Object.entries(j?.k || {})) { const [z, x, y] = k.split("/").map(Number); if (this.ordner(z, x, y) === g.ordner) index[k] = w; }
    }).catch((e) => console.warn("Wasser", g.ordner, e));
    const alle = this.gebiete.map(einer);
    return { index, bereit: alle[0], alle: Promise.all(alle) };
  }
}
