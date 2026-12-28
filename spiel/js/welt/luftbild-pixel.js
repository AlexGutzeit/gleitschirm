// luftbild-pixel.js – Bildpunkte einer Luftbild-Kachel (256², RGBA) für Wald und Häuser; kleiner Vorrat, damit beide
// dieselbe Kachel nur einmal holen und entpacken.
import { abruf } from "./abruf.js";

const vorrat = new Map();
export const PW = 256;

// Bildpunkte einer Datei (PW × PW, RGBA) oder null, wenn es sie nicht gibt
export async function bildpunkte(url) {
  const b = await abruf(url, "blob"); if (!b) return null;
  const bmp = await createImageBitmap(b), g = new OffscreenCanvas(PW, PW).getContext("2d", { willReadFrequently: true });
  g.drawImage(bmp, 0, 0, PW, PW); bmp.close();
  return g.getImageData(0, 0, PW, PW).data;
}

export function luftbildPixel(basis, z, x, y) {
  const key = `${z}/${x}/${y}`;
  if (vorrat.has(key)) { const p = vorrat.get(key); vorrat.delete(key); vorrat.set(key, p); return p; }
  const p = bildpunkte(`${basis}bild/${z}/${x}/${y}.jpg`);
  p.catch(() => { if (vorrat.get(key) === p) vorrat.delete(key); });   // Netzfehler nicht als „kein Bild“ merken
  vorrat.set(key, p);
  while (vorrat.size > 16) vorrat.delete(vorrat.keys().next().value);
  return p;
}
