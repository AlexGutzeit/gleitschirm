// zip.mjs – Dateien aus einem Zip im Speicher lesen (ohne Zusatzpaket), für bw_dgm.mjs und bayern_dgm.mjs
import { inflateRawSync } from "node:zlib";

/** Dateien eines Zips über das Inhaltsverzeichnis am Ende */
export function* dateien(b) {
  let i = b.length - 22; while (i >= 0 && b.readUInt32LE(i) !== 0x06054b50) i--;
  if (i < 0) throw new Error("kein Zip");
  let p = b.readUInt32LE(i + 16);
  for (let k = b.readUInt16LE(i + 10); k > 0; k--) {
    if (b.readUInt32LE(p) !== 0x02014b50) throw new Error("Zip-Verzeichnis");
    const art = b.readUInt16LE(p + 10), gepackt = b.readUInt32LE(p + 20), roh = b.readUInt32LE(p + 24), nl = b.readUInt16LE(p + 28), ort = b.readUInt32LE(p + 42);
    const name = b.toString("latin1", p + 46, p + 46 + nl);
    yield { name, roh, lies: () => { const a = ort + 30 + b.readUInt16LE(ort + 26) + b.readUInt16LE(ort + 28), d = b.subarray(a, a + gepackt); return art === 0 ? d : inflateRawSync(d, { maxOutputLength: 64e6 }); } };
    p += 46 + nl + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
}
