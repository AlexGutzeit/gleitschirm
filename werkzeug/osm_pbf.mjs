// osm_pbf.mjs – liest OSM-Auszüge im PBF-Format (Geofabrik; © OpenStreetMap-Mitwirkende, ODbL 1.0) ohne fremde Bibliothek.
// Für ganze Regionen (hunderttausende Gebäude) ist ein fertiger Tagesauszug schonender als Overpass-Abfragen und kennt keine Größengrenze.
// Format: https://wiki.openstreetmap.org/wiki/PBF_Format – Knoten, dann Wege, dann Relationen, je nach Kennung sortiert.
import { openSync, readSync, closeSync, fstatSync } from "node:fs";
import { inflateSync } from "node:zlib";

/** Lesezeiger auf Protobuf-Bytes; Zahlen bis 2^53 genau (OSM-Kennungen liegen bei 1,3 · 10^10) */
class Leser {
  constructor(b, p = 0, e = b.length) { this.b = b; this.p = p; this.e = e; }
  u() { const b = this.b; let c = b[this.p++], v = c & 127; if (c < 128) return v; c = b[this.p++]; v |= (c & 127) << 7; if (c < 128) return v; c = b[this.p++]; v |= (c & 127) << 14; if (c < 128) return v;
    c = b[this.p++]; v |= (c & 127) << 21; if (c < 128) return v; let f = 268435456; do { c = b[this.p++]; v += (c & 127) * f; f *= 128; } while (c >= 128); return v; }
  s() { const v = this.u(); return v % 2 ? -(v + 1) / 2 : v / 2; }
  teil() { const n = this.u(), l = new Leser(this.b, this.p, this.p + n); this.p += n; return l; }
  text() { const n = this.u(), t = this.b.toString("utf8", this.p, this.p + n); this.p += n; return t; }
  weg(art) { if (art === 0) this.u(); else if (art === 2) { const n = this.u(); this.p += n; } else if (art === 1) this.p += 8; else if (art === 5) this.p += 4; else throw new Error("PBF: Feldart " + art); }
  /** alle Felder: f(Nummer, Leser) gibt true zurück, wenn es das Feld gelesen hat */
  felder(f) { while (this.p < this.e) { const k = this.u(); if (!f(k >>> 3, this)) this.weg(k & 7); } }
}

/** Blöcke mit Daten: { ort, n } (Lage des Blob in der Datei) */
function bloecke(fd) {
  const gross = fstatSync(fd).size, aus = [], kopf = Buffer.alloc(4); let p = 0;
  while (p < gross) {
    readSync(fd, kopf, 0, 4, p); const n = kopf.readUInt32BE(0), h = Buffer.alloc(n); readSync(fd, h, 0, n, p + 4); let art = "", laenge = 0;
    new Leser(h).felder((k, l) => (k === 1 ? ((art = l.text()), true) : k === 3 ? ((laenge = l.u()), true) : false));
    p += 4 + n; if (art === "OSMData") aus.push({ ort: p, n: laenge }); p += laenge;
  }
  return aus;
}
function lade(fd, { ort, n }) {
  const b = Buffer.allocUnsafe(n); readSync(fd, b, 0, n, ort); let d = null;
  new Leser(b).felder((k, l) => { if (k === 1 || k === 3) { const t = l.teil(), s = b.subarray(t.p, t.e); d = k === 3 ? inflateSync(s) : s; return true; } return false; });
  if (!d) throw new Error("PBF: unbekannte Packung"); return d;
}
/** Block zerlegen: Texte (roh), Gruppen je Art, Maßstab */
function zerlege(d) {
  const texte = [], gruppen = []; let g = 100, la = 0, lo = 0;
  new Leser(d).felder((k, l) => {
    if (k === 1) { l.teil().felder((q, m) => { if (q !== 1) return false; const t = m.teil(); texte.push([t.p, t.e]); return true; }); return true; }
    if (k === 2) { gruppen.push(l.teil()); return true; }
    if (k === 17) { g = l.u(); return true; } if (k === 19) { la = l.u(); return true; } if (k === 20) { lo = l.u(); return true; }
    return false;
  });
  return { d, gruppen, g, la, lo, n: texte.length, text: (i) => d.toString("utf8", texte[i][0], texte[i][1]) };
}
const gepackt = (l, f) => { const t = l.teil(); while (t.p < t.e) f(t); };

/**
 * Wege und Multipolygone mit einem bestimmten Schlüssel (z. B. "building") im Kasten.
 * kasten: [süd, west, nord, ost]; schluessel: Hauptschlüssel; mit: weitere gewünschte Schlüssel; ruf(art, id, tags, ring) mit ring = [lon, lat, …] in Grad.
 * Von einem Multipolygon gilt der äußere Weg mit den meisten Punkten (wie in haeuser.mjs).
 */
export function flaechen(datei, kasten, schluessel, mit, ruf) {
  const fd = openSync(datei, "r"), B = bloecke(fd), will = new Set([schluessel, ...mit]), [S, W, N, O] = kasten;
  // 1) Relationen: welche Wege sind äußere Ringe?
  const rel = [], aussen = new Map();
  for (const b of B) {
    const z = zerlege(lade(fd, b)); b.art = 0; let namen = null;
    for (const g of z.gruppen) new Leser(g.b, g.p, g.e).felder((k, l) => {
      if (k === 1 || k === 2) b.art |= 1; else if (k === 3) b.art |= 2; else if (k === 4) {
        b.art |= 4; namen ??= Array.from({ length: z.n }, (_, i) => z.text(i)); const r = l.teil(), key = [], val = [], rolle = [], mem = [], typ = []; let id = 0, m = 0;
        r.felder((q, x) => { if (q === 1) { id = x.u(); return true; } if (q === 2) { gepackt(x, (t) => key.push(t.u())); return true; } if (q === 3) { gepackt(x, (t) => val.push(t.u())); return true; }
          if (q === 8) { gepackt(x, (t) => rolle.push(t.u())); return true; } if (q === 9) { gepackt(x, (t) => mem.push((m += t.s()))); return true; } if (q === 10) { gepackt(x, (t) => typ.push(t.u())); return true; } return false; });
        const tags = {}; key.forEach((q, i) => { const n = namen[q]; if (will.has(n) || n === "type") tags[n] = namen[val[i]]; });
        if (tags[schluessel] && tags.type === "multipolygon") { const w = mem.filter((_, i) => typ[i] === 1 && namen[rolle[i]] === "outer"); if (w.length) { rel.push({ id, tags, w }); for (const q of w) aussen.set(q, null); } }
        return true;
      }
      return false;
    });
  }
  // 2) Knoten im Kasten (nach Kennung sortiert), danach die Wege
  let id = new Float64Array(1 << 20), pos = new Int32Array(1 << 21), n = 0;
  const finde = (q) => { let a = 0, e = n - 1; while (a <= e) { const m = (a + e) >> 1, v = id[m]; if (v === q) return m; if (v < q) a = m + 1; else e = m - 1; } return -1; };
  const nimm = (i, la, lo) => {
    if (la < S || la > N || lo < W || lo > O) return;
    if (n === id.length) { const a = new Float64Array(n * 2); a.set(id); id = a; const p = new Int32Array(n * 4); p.set(pos); pos = p; }
    if (n && i <= id[n - 1]) throw new Error("PBF: Knoten nicht sortiert"); id[n] = i; pos[2 * n] = Math.round(la * 1e7); pos[2 * n + 1] = Math.round(lo * 1e7); n++;
  };
  let zahl = 0;
  for (const b of B) {
    if (!(b.art & 3)) continue; const z = zerlege(lade(fd, b)); let idx = null;
    for (const g of z.gruppen) new Leser(g.b, g.p, g.e).felder((k, l) => {
      if (k === 1) { const t = l.teil(); let i = 0, la = 0, lo = 0; t.felder((q, x) => (q === 1 ? ((i = x.s()), true) : q === 8 ? ((la = x.s()), true) : q === 9 ? ((lo = x.s()), true) : false)); nimm(i, (z.la + la * z.g) * 1e-9, (z.lo + lo * z.g) * 1e-9); return true; }
      if (k === 2) {
        const t = l.teil(); let I = null, A = null, L = null; t.felder((q, x) => { if (q === 1) I = x.teil(); else if (q === 8) A = x.teil(); else if (q === 9) L = x.teil(); else return false; return true; });
        let i = 0, la = 0, lo = 0; while (I.p < I.e) { i += I.s(); la += A.s(); lo += L.s(); nimm(i, (z.la + la * z.g) * 1e-9, (z.lo + lo * z.g) * 1e-9); } return true;
      }
      if (k === 3) {
        idx ??= Array.from({ length: z.n }, (_, i) => { const t = z.text(i); return will.has(t) ? t : null; });
        const w = l.teil(), key = [], val = []; let wid = 0, refs = null;
        w.felder((q, x) => { if (q === 1) { wid = x.u(); return true; } if (q === 2) { gepackt(x, (t) => key.push(t.u())); return true; } if (q === 3) { gepackt(x, (t) => val.push(t.u())); return true; } if (q === 8) { refs = x.teil(); return true; } return false; });
        const haupt = key.some((q) => idx[q] === schluessel), teil = aussen.has(wid); if (!refs || (!haupt && !teil)) return true;
        const ring = []; let r = 0; while (refs.p < refs.e) { r += refs.s(); const i = finde(r); if (i < 0) { ring.length = 0; break; } ring.push(pos[2 * i + 1] / 1e7, pos[2 * i] / 1e7); }
        if (ring.length < 8) return true; if (teil) aussen.set(wid, ring);
        if (haupt) { const tags = {}; key.forEach((q, i) => { if (idx[q]) tags[idx[q]] = z.text(val[i]); }); ruf("way", wid, tags, ring); zahl++; }
        return true;
      }
      return false;
    });
  }
  for (const { id: i, tags, w } of rel) { let best = null; for (const q of w) { const r = aussen.get(q); if (r && (!best || r.length > best.length)) best = r; } if (best) { ruf("relation", i, tags, best); zahl++; } }
  closeSync(fd); return { zahl, knoten: n };
}

/** Punkte im Kasten, die mindestens einen der Schlüssel tragen (z. B. ["free_flying:site"]): ruf(id, tags mit allen Angaben, lat, lon) */
export function punkte(datei, kasten, schluessel, ruf) {
  const fd = openSync(datei, "r"), will = new Set(schluessel), [S, W, N, O] = kasten; let zahl = 0;
  const drin = (la, lo) => la >= S && la <= N && lo >= W && lo <= O;
  for (const b of bloecke(fd)) {
    const z = zerlege(lade(fd, b)); let haupt = null; const istHaupt = (i) => { haupt ??= new Set(Array.from({ length: z.n }, (_, q) => q).filter((q) => will.has(z.text(q)))); return haupt.has(i); };
    for (const g of z.gruppen) new Leser(g.b, g.p, g.e).felder((k, l) => {
      if (k === 1) {
        const t = l.teil(), key = [], val = []; let i = 0, la = 0, lo = 0;
        t.felder((q, x) => { if (q === 1) i = x.s(); else if (q === 8) la = x.s(); else if (q === 9) lo = x.s(); else if (q === 2) gepackt(x, (m) => key.push(m.u())); else if (q === 3) gepackt(x, (m) => val.push(m.u())); else return false; return true; });
        const A = (z.la + la * z.g) * 1e-9, B = (z.lo + lo * z.g) * 1e-9; if (key.some(istHaupt) && drin(A, B)) { ruf(i, Object.fromEntries(key.map((q, j) => [z.text(q), z.text(val[j])])), A, B); zahl++; } return true;
      }
      if (k === 2) {
        const t = l.teil(); let I = null, A = null, L = null, T = null; t.felder((q, x) => { if (q === 1) I = x.teil(); else if (q === 8) A = x.teil(); else if (q === 9) L = x.teil(); else if (q === 10) T = x.teil(); else return false; return true; });
        if (!T || T.p >= T.e) return true; let i = 0, la = 0, lo = 0;
        while (I.p < I.e) {
          i += I.s(); la += A.s(); lo += L.s(); const key = [], val = []; for (let q; T.p < T.e && (q = T.u()); ) { key.push(q); val.push(T.u()); }
          if (!key.length) continue; const a = (z.la + la * z.g) * 1e-9, o = (z.lo + lo * z.g) * 1e-9; if (drin(a, o) && key.some(istHaupt)) { ruf(i, Object.fromEntries(key.map((q, j) => [z.text(q), z.text(val[j])])), a, o); zahl++; }
        }
        return true;
      }
      return false;
    });
  }
  closeSync(fd); return { zahl };
}

/**
 * Eine Relation mit ihren Wegen (z. B. eine Landesgrenze): { tags, wege: [{ rolle, punkte: [[lon, lat], …] | null }] }.
 * Drei Durchgänge (Relation, Wege, Knoten), weil die Datei Knoten vor Wegen und Wege vor Relationen führt. null = Weg nicht im Auszug.
 */
export function relation(datei, kennung) {
  const fd = openSync(datei, "r"), B = bloecke(fd); let fund = null;
  for (const b of B) {
    const z = zerlege(lade(fd, b)); b.art = 0;
    for (const g of z.gruppen) new Leser(g.b, g.p, g.e).felder((k, l) => {
      if (k === 1 || k === 2) b.art |= 1; else if (k === 3) b.art |= 2; else if (k === 4) {
        b.art |= 4; const r = l.teil(), key = [], val = [], rolle = [], mem = [], typ = []; let id = 0, m = 0;
        r.felder((q, x) => { if (q === 1) id = x.u(); else if (q === 2) gepackt(x, (t) => key.push(t.u())); else if (q === 3) gepackt(x, (t) => val.push(t.u()));
          else if (q === 8) gepackt(x, (t) => rolle.push(t.u())); else if (q === 9) gepackt(x, (t) => mem.push((m += t.s()))); else if (q === 10) gepackt(x, (t) => typ.push(t.u())); else return false; return true; });
        if (id === kennung) fund = { tags: Object.fromEntries(key.map((q, i) => [z.text(q), z.text(val[i])])), w: mem.map((w, i) => ({ id: w, rolle: z.text(rolle[i]), typ: typ[i] })).filter((w) => w.typ === 1) };
        return true;
      }
      return false;
    });
  }
  if (!fund) { closeSync(fd); return null; }
  const weg = new Map(fund.w.map((w) => [w.id, null])), ort = new Map();
  for (const b of B) if (b.art & 2) for (const g of zerlege(lade(fd, b)).gruppen) new Leser(g.b, g.p, g.e).felder((k, l) => {
    if (k !== 3) return false; const w = l.teil(); let id = 0, refs = null; w.felder((q, x) => { if (q === 1) id = x.u(); else if (q === 8) refs = x.teil(); else return false; return true; });
    if (refs && weg.has(id)) { const n = []; let r = 0; while (refs.p < refs.e) { r += refs.s(); n.push(r); ort.set(r, null); } weg.set(id, n); } return true;
  });
  for (const b of B) if (b.art & 1) { const z = zerlege(lade(fd, b)); for (const g of z.gruppen) new Leser(g.b, g.p, g.e).felder((k, l) => {
    if (k === 1) { let i = 0, la = 0, lo = 0; l.teil().felder((q, x) => { if (q === 1) i = x.s(); else if (q === 8) la = x.s(); else if (q === 9) lo = x.s(); else return false; return true; }); if (ort.has(i)) ort.set(i, [(z.lo + lo * z.g) * 1e-9, (z.la + la * z.g) * 1e-9]); return true; }
    if (k !== 2) return false; const t = l.teil(); let I = null, A = null, L = null; t.felder((q, x) => { if (q === 1) I = x.teil(); else if (q === 8) A = x.teil(); else if (q === 9) L = x.teil(); else return false; return true; });
    let i = 0, la = 0, lo = 0; while (I.p < I.e) { i += I.s(); la += A.s(); lo += L.s(); if (ort.has(i)) ort.set(i, [(z.lo + lo * z.g) * 1e-9, (z.la + la * z.g) * 1e-9]); } return true;
  }); }
  closeSync(fd);
  return { tags: fund.tags, wege: fund.w.map((w) => { const n = weg.get(w.id), p = n?.map((q) => ort.get(q)); return { rolle: w.rolle, punkte: p && p.every(Boolean) ? p : null }; }) };
}

/**
 * Seltene Dinge im Kasten, ob als Punkt oder als Weg/Fläche eingetragen (z. B. Startplätze): ruf(art, id, tags mit allen Angaben, lat, lon) mit der Mitte der Punkte.
 * schluessel: mindestens einer davon muss vorkommen; passt(tags) entscheidet. Merkt sich nur die Knoten der gefundenen Wege und braucht deshalb auch für ganze Länder wenig Speicher.
 */
export function seltene(datei, kasten, schluessel, passt, ruf) {
  const fd = openSync(datei, "r"), B = bloecke(fd), will = new Set(schluessel), [S, W, N, O] = kasten, wege = [], ort = new Map(), knoten = []; let zahl = 0;
  const drin = (la, lo) => la >= S && la <= N && lo >= W && lo <= O;
  for (const b of B) {
    const z = zerlege(lade(fd, b)); b.art = 0; let haupt = null; const istHaupt = (i) => { haupt ??= new Set(Array.from({ length: z.n }, (_, q) => q).filter((q) => will.has(z.text(q)))); return haupt.has(i); };
    for (const g of z.gruppen) new Leser(g.b, g.p, g.e).felder((k, l) => {
      if (k === 1 || k === 2) b.art |= 1; if (k !== 3) return false;
      const w = l.teil(), key = [], val = []; let id = 0, refs = null;
      w.felder((q, x) => { if (q === 1) id = x.u(); else if (q === 2) gepackt(x, (t) => key.push(t.u())); else if (q === 3) gepackt(x, (t) => val.push(t.u())); else if (q === 8) refs = x.teil(); else return false; return true; });
      if (!refs || !key.some(istHaupt)) return true; const tags = Object.fromEntries(key.map((q, i) => [z.text(q), z.text(val[i])])); if (!passt(tags)) return true;
      const n = []; let r = 0; while (refs.p < refs.e) { r += refs.s(); n.push(r); ort.set(r, null); } wege.push({ id, tags, n }); return true;
    });
  }
  punkte(datei, kasten, schluessel, (id, tags, la, lo) => { if (passt(tags)) knoten.push([id, tags, la, lo]); });
  for (const b of B) if (wege.length && b.art & 1) { const z = zerlege(lade(fd, b)); for (const g of z.gruppen) new Leser(g.b, g.p, g.e).felder((k, l) => {
    if (k === 1) { let i = 0, la = 0, lo = 0; l.teil().felder((q, x) => { if (q === 1) i = x.s(); else if (q === 8) la = x.s(); else if (q === 9) lo = x.s(); else return false; return true; }); if (ort.has(i)) ort.set(i, [(z.la + la * z.g) * 1e-9, (z.lo + lo * z.g) * 1e-9]); return true; }
    if (k !== 2) return false; let I = null, A = null, L = null; l.teil().felder((q, x) => { if (q === 1) I = x.teil(); else if (q === 8) A = x.teil(); else if (q === 9) L = x.teil(); else return false; return true; });
    let i = 0, la = 0, lo = 0; while (I.p < I.e) { i += I.s(); la += A.s(); lo += L.s(); if (ort.has(i)) ort.set(i, [(z.la + la * z.g) * 1e-9, (z.lo + lo * z.g) * 1e-9]); } return true;
  }); }
  closeSync(fd);
  for (const [id, tags, la, lo] of knoten) { ruf("node", id, tags, la, lo); zahl++; }
  for (const { id, tags, n } of wege) { const p = (n[0] === n.at(-1) && n.length > 2 ? n.slice(1) : n).map((q) => ort.get(q)).filter(Boolean); if (!p.length) continue; const la = p.reduce((a, q) => a + q[0], 0) / p.length, lo = p.reduce((a, q) => a + q[1], 0) / p.length; if (drin(la, lo)) { ruf("way", id, tags, la, lo); zahl++; } }
  return { zahl };
}
