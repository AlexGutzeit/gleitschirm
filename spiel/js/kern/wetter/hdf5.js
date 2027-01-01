// hdf5.js – liest die netCDF-4-Dateien (= HDF5) der GeoSphere Austria, so viel davon, wie dafür nötig ist. Ohne three.js, ohne Fremdpaket (Browser und Node).
//
// Unterstützt: Superblock 2/3, Objektköpfe Version 2 samt Fortsetzungen, Verknüpfungen direkt im Gruppenkopf, Ganz- und Kommazahlen (little endian),
// Ablage am Stück, im Kopf oder in Blöcken (B-Baum Version 1), Filter „shuffle“, „deflate“ und Prüfsumme. Alles andere: Fehler mit Klartext.
// Aufbau nach der HDF5 File Format Specification 3.0 (The HDF Group, support.hdfgroup.org).

const UNBEKANNT = 0xffffffffffffffffn;

async function entpacke(b) {
  const s = new Blob([b]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
/** „shuffle“ rückgängig: erst alle ersten Bytes, dann alle zweiten … */
function entmische(b, g) { const n = Math.floor(b.length / g), a = new Uint8Array(b.length); for (let k = 0; k < g; k++) for (let i = 0, o = k * n; i < n; i++) a[i * g + k] = b[o + i]; a.set(b.subarray(n * g), n * g); return a; }

export class Hdf5 {
  constructor(puffer) {
    this.b = new Uint8Array(puffer); this.v = new DataView(this.b.buffer, this.b.byteOffset, this.b.byteLength); const b = this.b;
    if (b.length < 48 || b[0] !== 0x89 || b[1] !== 0x48 || b[2] !== 0x44 || b[3] !== 0x46) throw new Error("keine HDF5-Datei");
    if (b[8] < 2 || b[9] !== 8 || b[10] !== 8) throw new Error(`HDF5: Superblock ${b[8]} nicht unterstützt`);
    this.felder = new Map(); const nimm = (o) => { const l = this.verknuepfung(o); if (l?.adr >= 0) this.felder.set(l.name, l.adr); return l; };
    for (const m of this.kopf(this.adr(36))) {
      if (m.typ === 6) nimm(m.o);
      // ab neun Einträgen liegen die Verknüpfungen hintereinander in einem Halden-Speicher
      else if (m.typ === 2) for (const [a, n, vor] of this.halde(this.adr(m.o + 2 + (b[m.o + 1] & 1 ? 8 : 0)))) { let q = a + vor, null_ = 0; while (q < a + n && null_ < 8) { if (b[q] !== 1) { q++; null_++; continue; } const l = nimm(q); if (!l) break; q = l.ende; null_ = 0; } }      // kurze Einträge sind mit Nullen aufgefüllt
    }
  }
  adr(o) { const a = this.v.getBigUint64(o, true); return a === UNBEKANNT ? -1 : Number(a); }
  zahl(o, n) { let w = 0; for (let k = n - 1; k >= 0; k--) w = w * 256 + this.b[o + k]; return w; }

  /** alle Nachrichten eines Objektkopfs (Version 2): { typ, o (Anfang), n (Länge) } */
  kopf(o) {
    const { b, v } = this; if (v.getUint32(o, false) !== 0x4f484452) throw new Error("HDF5: Objektkopf Version 1 nicht unterstützt");      // „OHDR“
    const flagge = b[o + 5]; let q = o + 6; if (flagge & 32) q += 16; if (flagge & 16) q += 4;
    const g = 1 << (flagge & 3), n = this.zahl(q, g); q += g; const L = [], stuecke = [[q, q + n]], mitNr = flagge & 4 ? 2 : 0;
    while (stuecke.length) { const [a, e] = stuecke.shift(); let p = a;
      while (p + 4 + mitNr <= e) { const typ = b[p], laenge = v.getUint16(p + 1, true), d = p + 4 + mitNr; if (d + laenge > e) break;
        if (typ === 16) { const wo = this.adr(d), wie = this.zahl(d + 8, 8); stuecke.push([wo + 4, wo + wie - 4]); }      // Fortsetzung „OCHK“ … Prüfsumme
        else if (typ) L.push({ typ, o: d, n: laenge }); p = d + laenge; } }
    return L;
  }
  verknuepfung(o) {
    const b = this.b, f = b[o + 1]; let q = o + 2, art = 0; if (f & 8) art = b[q++]; if (f & 4) q += 8; if (f & 16) q += 1;
    const g = 1 << (f & 3), n = this.zahl(q, g); q += g; const name = new TextDecoder().decode(b.subarray(q, q + n)); return art === 0 ? { name, adr: this.adr(q + n), ende: q + n + 8 } : null;
  }
  typ(o) {
    const b = this.b, klasse = b[o] & 15, g = this.v.getUint32(o + 4, true), vz = !!(b[o + 1] & 8);
    if (b[o + 1] & 1) throw new Error("HDF5: big endian nicht unterstützt");
    const T = klasse === 1 ? { 4: Float32Array, 8: Float64Array }[g] : klasse === 0 ? (vz ? { 1: Int8Array, 2: Int16Array, 4: Int32Array, 8: BigInt64Array } : { 1: Uint8Array, 2: Uint16Array, 4: Uint32Array, 8: BigUint64Array })[g] : null;
    return { klasse, g, T };
  }
  raum(o) { const b = this.b, r = b[o + 1], a = o + (b[o] === 1 ? 8 : 4), D = []; for (let k = 0; k < r; k++) D.push(this.zahl(a + 8 * k, 8)); return D; }
  /** Zahlen- oder Textattribut */
  attribut(o) {
    const b = this.b, v = b[o], nN = this.v.getUint16(o + 2, true), nT = this.v.getUint16(o + 4, true), nR = this.v.getUint16(o + 6, true); let q = o + (v === 3 ? 9 : 8); const voll = (n) => (v === 1 ? Math.ceil(n / 8) * 8 : n);
    const name = new TextDecoder().decode(b.subarray(q, q + nN)).replace(/\0.*$/, ""); q += voll(nN); const t = this.typ(q); q += voll(nT); const D = this.raum(q); q += voll(nR); const n = D.reduce((a, c) => a * c, 1);
    let wert = null; if (t.T) { wert = Array.from(new t.T(b.slice(q, q + n * t.g).buffer), Number); if (n === 1) wert = wert[0]; } else if (t.klasse === 3) wert = new TextDecoder().decode(b.subarray(q, q + t.g)).replace(/\0.*$/, "");
    return { name, wert };
  }

  /** Blöcke eines Halden-Speichers („fractal heap“): [[Adresse, Länge, Bytes bis zum ersten Eintrag], …] */
  halde(h) {
    const { b, v } = this, S = []; if (h < 0 || v.getUint32(h, false) !== 0x46524850) return S;      // „FRHP“
    const summe = b[h + 9] & 2 ? 4 : 0, breite = v.getUint16(h + 110, true), start = this.zahl(h + 112, 8), bits = v.getUint16(h + 128, true), wurzel = this.adr(h + 132), reihen = v.getUint16(h + 140, true), vor = 13 + Math.ceil(bits / 8) + summe, nimm = (a, n) => { if (a >= 0 && v.getUint32(a, false) === 0x46484442) S.push([a, n, vor]); };      // „FHDB“
    if (!reihen) nimm(wurzel, start); else { let q = wurzel + 13 + Math.ceil(bits / 8); for (let r = 0; r < reihen; r++) for (let k = 0; k < breite; k++, q += 8) nimm(this.adr(q), start * 2 ** Math.max(0, r - 1)); }
    return S;
  }
  /** Attribute, die in der Halde liegen: Statt deren Verzeichnis zu lesen, werden die gesuchten Namen in den Blöcken gefunden */
  ausHalde(o, namen, aus) {
    const b = this.b; for (const [a, n] of this.halde(this.adr(o + 2 + (b[o + 1] & 1 ? 2 : 0)))) { const t = new TextDecoder("latin1").decode(b.subarray(a, a + n));
      for (const name of namen) { const i = t.indexOf(name + "\0"); if (i > 9 && b[a + i - 9] === 3) { const w = this.attribut(a + i - 9); if (w.name === name && w.wert !== null) aus[name] = w.wert; } } }
  }

  /** Datensatz: { form: [..], werte: typisiertes Feld, attribute: { … } } */
  async lies(name) {
    const wo = this.felder.get(name); if (wo === undefined) throw new Error(`HDF5: „${name}“ fehlt`);
    let t = null, D = null, ablage = null, filter = []; const attribute = {}, b = this.b;
    for (const m of this.kopf(wo)) {
      if (m.typ === 1) D = this.raum(m.o); else if (m.typ === 3) t = this.typ(m.o); else if (m.typ === 8) ablage = m.o; else if (m.typ === 11) filter = this.filter(m.o);
      else if (m.typ === 21) this.ausHalde(m.o, ["scale_factor", "add_offset", "_FillValue", "units"], attribute);
      else if (m.typ === 12) { try { const a = this.attribut(m.o); if (a.wert !== null) attribute[a.name] = a.wert; } catch { /* fremde Attributart: nicht gebraucht */ } }
    }
    if (!t?.T || !D || ablage === null) throw new Error(`HDF5: „${name}“ hat einen unbekannten Aufbau`);
    const n = D.reduce((a, c) => a * c, 1), roh = new Uint8Array(n * t.g), art = b[ablage + 1]; if (b[ablage] !== 3) throw new Error(`HDF5: Ablage Version ${b[ablage]} nicht unterstützt`);
    if (art === 0) { const l = this.v.getUint16(ablage + 2, true); roh.set(b.subarray(ablage + 4, ablage + 4 + l)); }
    else if (art === 1) { const a = this.adr(ablage + 2); if (a >= 0) roh.set(b.subarray(a, a + roh.length)); }
    else { const r = b[ablage + 2] - 1, baum = this.adr(ablage + 3), C = []; for (let k = 0; k < r; k++) C.push(this.v.getUint32(ablage + 11 + 4 * k, true));
      if (baum >= 0) for (const c of this.bloecke(baum, r)) { let d = b.subarray(c.adr, c.adr + c.n);
        for (let k = filter.length - 1; k >= 0; k--) { if (c.maske & (1 << k)) continue; const f = filter[k]; if (f === 1) d = await entpacke(d); else if (f === 2) d = entmische(d, t.g); else if (f === 3) d = d.subarray(0, d.length - 4); else throw new Error(`HDF5: Filter ${f} nicht unterstützt`); }
        this.setzeBlock(roh, D, d, c.ab, C, t.g); } }
    return { form: D, werte: new t.T(roh.buffer), attribute };
  }
  filter(o) {
    const b = this.b, v = b[o], n = b[o + 1], L = []; let q = o + (v === 1 ? 8 : 2);
    for (let k = 0; k < n; k++) { const id = this.v.getUint16(q, true); let nN = 0; if (v === 1 || id >= 256) { nN = this.v.getUint16(q + 2, true); q += 4; } else q += 2; const w = this.v.getUint16(q + 2, true); q += 4 + (v === 1 ? Math.ceil(nN / 8) * 8 : nN) + 4 * w; if (v === 1 && w % 2) q += 4; L.push(id); }
    return L;
  }
  /** Blöcke aus dem B-Baum Version 1 (Knotenart 1): { n (Bytes gepackt), maske, ab: [Anfang je Achse], adr } */
  bloecke(o, r) {
    const { v, b } = this; if (v.getUint32(o, false) !== 0x54524545) throw new Error("HDF5: B-Baum erwartet"); const stufe = b[o + 5], n = v.getUint16(o + 6, true), L = [], S = 8 + 8 * (r + 1); let q = o + 24;
    for (let k = 0; k < n; k++, q += S + 8) { const adr = this.adr(q + S); if (stufe) L.push(...this.bloecke(adr, r)); else { const ab = []; for (let a = 0; a < r; a++) ab.push(this.zahl(q + 8 + 8 * a, 8)); L.push({ n: v.getUint32(q, true), maske: v.getUint32(q + 4, true), ab, adr }); } }
    return L;
  }
  setzeBlock(roh, D, d, ab, C, g) {
    const r = D.length, letzte = Math.min(C[r - 1], D[r - 1] - ab[r - 1]) * g, i = new Array(r - 1).fill(0);
    for (;;) { let ziel = 0, quelle = 0, drin = true; for (let a = 0; a < r - 1; a++) { const p = ab[a] + i[a]; if (p >= D[a]) drin = false; ziel = ziel * D[a] + p; quelle = quelle * C[a] + i[a]; }
      if (drin) { const z = (ziel * D[r - 1] + ab[r - 1]) * g, q = quelle * C[r - 1] * g; roh.set(d.subarray(q, q + letzte), z); }
      let a = r - 2; while (a >= 0 && ++i[a] >= C[a]) i[a--] = 0; if (a < 0) return; }
  }
}
