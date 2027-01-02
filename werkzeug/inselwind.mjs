// Talwind für die Windpfeile der 3D-Karte: fasst die Talwindkarten aller Gebiete (kacheln/<gebiet>/luft/talwind.bin) auf ein grobes Raster über die
// ganze Insel zusammen. Je Rasterfeld (1/8 z11-Kachel, gut 1,5 km) zählt das Talfeld mit dem stärksten Wind, samt seiner genauen Lage, damit der Pfeil im Tal steht.
//   node werkzeug/inselwind.mjs     → kacheln/uebersicht/talwind.gz: je Feld 6 Bytes (Ost, Süd in 1/14 m/s + 128; Talboden/16; Taltiefe/10; Lage im Feld x, z 0–255); Tiefe 0 = kein Tal
import fs from "node:fs"; import zlib from "node:zlib";
const K = process.env.HOME + "/.local/share/gleitschirm-daten/kacheln/", U = JSON.parse(fs.readFileSync(K + "uebersicht/uebersicht.json")), F = 8, nx = U.nx * F, ny = U.ny * F, aus = new Uint8Array(nx * ny * 6), stark = new Float32Array(nx * ny); let n = 0;
for (const g of U.gebiete) {
  const k = JSON.parse(fs.readFileSync(`${K}${g.id}/luft/talwind.json`)), b = fs.readFileSync(`${K}${g.id}/luft/talwind.bin`), f = k.felder, W = k.nx, H = k.ny; if (k.z !== U.z || b.length !== W * H * 4) throw new Error("Talwindkarte passt nicht: " + g.id);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const q = (j * W + i) * 4; if (!b[q + 3]) continue; const X = ((i + 0.5) / f + k.x - U.x) * F, Y = ((j + 0.5) / f + k.y - U.y) * F, a = Math.floor(X), c = Math.floor(Y); if (a < 0 || c < 0 || a >= nx || c >= ny) continue;
    const s = Math.hypot(b[q] - 128, b[q + 1] - 128) / 14, z = c * nx + a; if (s < 0.8 || s <= stark[z]) continue; if (!stark[z]) n++; stark[z] = s; aus.set([b[q], b[q + 1], b[q + 2], b[q + 3], Math.floor((X - a) * 256), Math.floor((Y - c) * 256)], z * 6);
  }
}
const gz = zlib.gzipSync(aus, { level: 9 }); fs.writeFileSync(K + "uebersicht/talwind.gz", gz); console.log(`${nx} × ${ny} Felder, ${n} mit Talwind, ${(gz.length / 1024).toFixed(0)} KB`);
