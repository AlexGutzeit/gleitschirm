// luftbild-pixel.js – Bildpunkte einer Luftbild-Kachel (256², RGBA) für Wald und Häuser; kleiner Vorrat, damit beide
// dieselbe Kachel nur einmal holen und entpacken.
const vorrat = new Map();
export const PW = 256;

export function luftbildPixel(basis, z, x, y) {
  const key = `${z}/${x}/${y}`;
  if (vorrat.has(key)) { const p = vorrat.get(key); vorrat.delete(key); vorrat.set(key, p); return p; }
  const p = fetch(`${basis}bild/${z}/${x}/${y}.jpg`).then((r) => (r.ok ? r.blob() : null)).then((b) => (b ? createImageBitmap(b) : null))
    .then((bmp) => {
      if (!bmp) return null;
      const c = new OffscreenCanvas(PW, PW), g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(bmp, 0, 0, PW, PW); bmp.close?.();
      return g.getImageData(0, 0, PW, PW).data;
    })
    .catch(() => null);
  vorrat.set(key, p);
  while (vorrat.size > 16) vorrat.delete(vorrat.keys().next().value);
  return p;
}
