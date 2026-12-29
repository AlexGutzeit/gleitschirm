// geo.mjs – Koordinaten für die Datenkette (nur Werkzeug, nicht im Spiel).
// WGS84 (Länge/Breite) ↔ MGI Austria Lambert (EPSG:31287) und Web-Mercator-Kacheln.
// MGI → WGS84: 7-Parameter-Helmert wie in der EPSG/PROJ-Definition von 31287
// (+towgs84=577.326,90.129,463.919,5.137,1.474,5.297,2.4232, Drehungen als „Position Vector“).

const RAD = Math.PI / 180, SEK = RAD / 3600;
const WGS = { a: 6378137, f: 1 / 298.257223563 };
const BES = { a: 6377397.155, f: 1 / 299.1528128 };
const H7 = { tx: 577.326, ty: 90.129, tz: 463.919, rx: 5.137 * SEK, ry: 1.474 * SEK, rz: 5.297 * SEK, s: 2.4232e-6 };

function geoZuXyz(lat, lon, h, e) {
  const e2 = e.f * (2 - e.f), s = Math.sin(lat), N = e.a / Math.sqrt(1 - e2 * s * s);
  return [(N + h) * Math.cos(lat) * Math.cos(lon), (N + h) * Math.cos(lat) * Math.sin(lon), (N * (1 - e2) + h) * s];
}
function xyzZuGeo([x, y, z], e) {
  const e2 = e.f * (2 - e.f), p = Math.hypot(x, y), lon = Math.atan2(y, x);
  let lat = Math.atan2(z, p * (1 - e2)), h = 0;
  for (let i = 0; i < 8; i++) { const s = Math.sin(lat), N = e.a / Math.sqrt(1 - e2 * s * s); h = p / Math.cos(lat) - N; lat = Math.atan2(z, p * (1 - e2 * N / (N + h))); }
  return [lat, lon, h];
}
// Position Vector: X_wgs = T + (1+s)·R·X_mgi mit R = [[1,−rz,ry],[rz,1,−rx],[−ry,rx,1]]
function mgiZuWgsXyz([x, y, z]) {
  const { tx, ty, tz, rx, ry, rz, s } = H7, k = 1 + s;
  return [tx + k * (x - rz * y + ry * z), ty + k * (rz * x + y - rx * z), tz + k * (-ry * x + rx * y + z)];
}
function wgsZuMgiXyz([x, y, z]) {   // Umkehrung (kleine Winkel: transponierte Drehung)
  const { tx, ty, tz, rx, ry, rz, s } = H7, k = 1 / (1 + s);
  const u = (x - tx) * k, v = (y - ty) * k, w = (z - tz) * k;
  return [u + rz * v - ry * w, -rz * u + v + rx * w, ry * u - rx * v + w];
}

// Lambert konform, 2 Standardparallelen, auf Bessel (EPSG:31287)
const L = (() => {
  const e = Math.sqrt(BES.f * (2 - BES.f)), p1 = 49 * RAD, p2 = 46 * RAD, p0 = 47.5 * RAD, l0 = 13.333333333333 * RAD;
  const m = (p) => Math.cos(p) / Math.sqrt(1 - e * e * Math.sin(p) ** 2);
  const t = (p) => Math.tan(Math.PI / 4 - p / 2) / Math.pow((1 - e * Math.sin(p)) / (1 + e * Math.sin(p)), e / 2);
  const n = (Math.log(m(p1)) - Math.log(m(p2))) / (Math.log(t(p1)) - Math.log(t(p2)));
  const F = m(p1) / (n * Math.pow(t(p1), n)), r0 = BES.a * F * Math.pow(t(p0), n);
  return { e, n, F, r0, l0, t, x0: 400000, y0: 400000 };
})();
function lccVor(lat, lon) {
  const r = BES.a * L.F * Math.pow(L.t(lat), L.n), th = L.n * (lon - L.l0);
  return [L.x0 + r * Math.sin(th), L.y0 + L.r0 - r * Math.cos(th)];
}
function lccZurueck(x, y) {
  const dx = x - L.x0, dy = L.r0 - (y - L.y0), r = Math.sign(L.n) * Math.hypot(dx, dy), th = Math.atan2(dx, dy);
  const t = Math.pow(r / (BES.a * L.F), 1 / L.n);
  let lat = Math.PI / 2 - 2 * Math.atan(t);
  for (let i = 0; i < 10; i++) { const es = L.e * Math.sin(lat); lat = Math.PI / 2 - 2 * Math.atan(t * Math.pow((1 - es) / (1 + es), L.e / 2)); }
  return [lat, th / L.n + L.l0];
}

/** WGS84 Grad → EPSG:31287 Meter [x, y] */
export function wgsZuLambert(latG, lonG) {
  const [la, lo] = xyzZuGeo(wgsZuMgiXyz(geoZuXyz(latG * RAD, lonG * RAD, 0, WGS)), BES);
  return lccVor(la, lo);
}
/** EPSG:31287 Meter → WGS84 Grad [lat, lon] */
export function lambertZuWgs(x, y) {
  const [la, lo] = lccZurueck(x, y);
  const [lat, lon] = xyzZuGeo(mgiZuWgsXyz(geoZuXyz(la, lo, 0, BES)), WGS);
  return [lat / RAD, lon / RAD];
}

// Web-Mercator-Kacheln (XYZ, wie basemap.at / OSM)
export const kachelZuLon = (x, z) => x / 2 ** z * 360 - 180;
export const kachelZuLat = (y, z) => { const n = Math.PI - 2 * Math.PI * y / 2 ** z; return Math.atan(Math.sinh(n)) / RAD; };
export const lonZuKachel = (lon, z) => (lon + 180) / 360 * 2 ** z;
export const latZuKachel = (lat, z) => { const r = lat * RAD; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; };

/** WGS84 Grad → UTM (ETRS89 ≈ WGS84, Abweichung < 1 m) [Ost, Nord] in Meter; Krüger-Reihe nach Karney (Fehler ≪ 1 mm). */
export function wgsZuUtm(latG, lonG, zone = 32) {
  const a = WGS.a, f = WGS.f, n = f / (2 - f), k0 = 0.9996, e = Math.sqrt(f * (2 - f));
  const A = a / (1 + n) * (1 + n * n / 4 + n ** 4 / 64);
  const al = [n / 2 - 2 * n * n / 3 + 5 * n ** 3 / 16, 13 * n * n / 48 - 3 * n ** 3 / 5, 61 * n ** 3 / 240];
  const lat = latG * RAD, dl = (lonG - (zone * 6 - 183)) * RAD;
  const t = Math.sinh(Math.atanh(Math.sin(lat)) - e * Math.atanh(e * Math.sin(lat)));
  const xi = Math.atan2(t, Math.cos(dl)), eta = Math.atanh(Math.sin(dl) / Math.sqrt(1 + t * t));
  let E = eta, N = xi;
  for (let j = 1; j <= 3; j++) { E += al[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta); N += al[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta); }
  return [500000 + k0 * A * E, k0 * A * N];
}

// Schweizer Landesvermessung LV95 (EPSG:2056): strenge schiefachsige Zylinderprojektion über die Kugel (swisstopo „Formeln und Konstanten“), Bezug CH1903+ (Bessel),
// gegen WGS84 nur verschoben (674,374 / 15,056 / 405,346 m)
const CH = (() => {
  const e2 = BES.f * (2 - BES.f), e = Math.sqrt(e2), p0 = (46 + 57 / 60 + 8.66 / 3600) * RAD, l0 = (7 + 26 / 60 + 22.5 / 3600) * RAD, s = Math.sin(p0);
  const R = BES.a * Math.sqrt(1 - e2) / (1 - e2 * s * s), al = Math.sqrt(1 + e2 / (1 - e2) * Math.cos(p0) ** 4), b0 = Math.asin(s / al);
  const K = Math.log(Math.tan(Math.PI / 4 + b0 / 2)) - al * Math.log(Math.tan(Math.PI / 4 + p0 / 2)) + al * e / 2 * Math.log((1 + e * s) / (1 - e * s));
  return { e, l0, R, al, b0, K };
})();
/** WGS84 Grad → LV95 [Ost, Nord] in Meter */
export function wgsZuLv95(latG, lonG) {
  const [x, y, z] = geoZuXyz(latG * RAD, lonG * RAD, 0, WGS), [p, la] = xyzZuGeo([x - 674.374, y - 15.056, z - 405.346], BES), { e, l0, R, al, b0, K } = CH, s = Math.sin(p);
  const b = 2 * (Math.atan(Math.exp(al * Math.log(Math.tan(Math.PI / 4 + p / 2)) - al * e / 2 * Math.log((1 + e * s) / (1 - e * s)) + K)) - Math.PI / 4), l = al * (la - l0);
  const q = Math.atan2(Math.sin(l), Math.sin(b0) * Math.tan(b) + Math.cos(b0) * Math.cos(l)), c = Math.asin(Math.cos(b0) * Math.sin(b) - Math.sin(b0) * Math.cos(b) * Math.cos(l));
  return [2600000 + R * q, 1200000 + R / 2 * Math.log((1 + Math.sin(c)) / (1 - Math.sin(c)))];
}
/** UTM [Ost, Nord] → WGS84 Grad [lat, lon] (Näherungsumkehr von wgsZuUtm, Fehler < 1 mm) */
export function utmZuWgs(E, N, zone = 32) {
  let lat = N / 111200, lon = zone * 6 - 183 + (E - 500000) / (111320 * Math.cos(lat * RAD));
  for (let i = 0; i < 6; i++) { const [e, n] = wgsZuUtm(lat, lon, zone); lat += (N - n) / 111180; lon += (E - e) / (111320 * Math.cos(lat * RAD)); }
  return [lat, lon];
}

// Mehrere Rechtecke je Zoomstufe (zusammenhängende Region): stufen = [{ z, x: [x0, x1], y: [y0, y1] }, …] aus stufen.json
/** alle Kacheln der Stufe z ohne Doppelte, als [x, y], zeilenweise sortiert */
export function stufenKacheln(stufen, z) {
  const gesehen = new Set(), liste = [];
  for (const s of stufen) if (s.z === z)
    for (let y = s.y[0]; y <= s.y[1]; y++) for (let x = s.x[0]; x <= s.x[1]; x++) {
      const k = x * 65536 + y;
      if (!gesehen.has(k)) { gesehen.add(k); liste.push([x, y]); }
    }
  return liste.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}
/** umschließendes Rechteck aller Rechtecke der Stufe z ({ z, x, y } oder null) */
export function stufenHuelle(stufen, z) {
  let h = null;
  for (const s of stufen) if (s.z === z)
    h = h ? { z, x: [Math.min(h.x[0], s.x[0]), Math.max(h.x[1], s.x[1])], y: [Math.min(h.y[0], s.y[0]), Math.max(h.y[1], s.y[1])] } : { z, x: [...s.x], y: [...s.y] };
  return h;
}
/** WorldCover-Kachelname (3°-Raster) eines Punkts */
export const worldcoverName = (lat, lon) => `N${String(Math.floor(lat / 3) * 3).padStart(2, "0")}E${String(Math.floor(lon / 3) * 3).padStart(3, "0")}`;
