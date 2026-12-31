// sonne.js – Sonnenstand (NOAA-Näherung, auf etwa 0,5° genau) und Einstrahlung auf geneigte Flächen. Ohne three.js.
// Richtungen in Weltachsen: x = Ost, y = oben, z = Süd.

const RAD = Math.PI / 180;

// Mitteleuropäische Zeit mit Sommerzeit (letzter Sonntag im März bis letzter Sonntag im Oktober, jeweils 1 Uhr UTC)
function letzterSonntag(jahr, monat) { const d = new Date(Date.UTC(jahr, monat + 1, 0)); return d.getUTCDate() - d.getUTCDay(); }
export function utcVersatz(jahr, monat, tag, stunde) {
  const a = Date.UTC(jahr, 2, letzterSonntag(jahr, 2), 1), b = Date.UTC(jahr, 9, letzterSonntag(jahr, 9), 1);
  const t = Date.UTC(jahr, monat, tag, stunde - 1);
  return t >= a && t < b ? 2 : 1;
}

// Sonnenstand zu Ortszeit (MEZ/MESZ). monat 0…11. Rückgabe: Höhe und Azimut (0 = Nord, 90 = Ost) in Grad, Richtung zur Sonne.
export function sonnenstand(lat, lon, jahr, monat, tag, ortsStunde) {
  const utc = ortsStunde - utcVersatz(jahr, monat, tag, ortsStunde);
  const n = Math.floor((Date.UTC(jahr, monat, tag) - Date.UTC(jahr, 0, 1)) / 86400000) + 1;
  const g = 2 * Math.PI / 365 * (n - 1 + (utc - 12) / 24);
  const zeitgl = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const dekl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)
    - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const wahreZeit = utc * 60 + zeitgl + 4 * lon;               // Minuten wahre Ortszeit
  const H = (wahreZeit / 4 - 180) * RAD, phi = lat * RAD;      // Stundenwinkel
  const sinH = Math.sin(phi) * Math.sin(dekl) + Math.cos(phi) * Math.cos(dekl) * Math.cos(H);
  const hoehe = Math.asin(Math.max(-1, Math.min(1, sinH)));
  const az = Math.atan2(-Math.sin(H), Math.tan(dekl) * Math.cos(phi) - Math.sin(phi) * Math.cos(H));
  const azimut = ((az / RAD) + 360) % 360;
  const ce = Math.cos(hoehe);
  return {
    hoehe: hoehe / RAD, azimut,
    richtung: { x: ce * Math.sin(az), y: Math.sin(hoehe), z: -ce * Math.cos(az) },
  };
}

// Direkte Einstrahlung (W/m²) auf eine Fläche mit Normale n bei Sonnenrichtung s. Klarer Himmel, Luftmasse nach Kasten & Young,
// Abschwächung nach Meinel (0,7^(AM^0,678)); dazu das Himmelslicht. Schatten durch Berge NICHT berücksichtigt.
export function einstrahlung(n, s, hoeheUeberMeer = 1000) {
  if (s.y <= 0) return 0;
  const cosI = n.x * s.x + n.y * s.y + n.z * s.z;
  return Math.max(0, cosI) * direkt(s, hoeheUeberMeer) + himmelslicht(n, s, hoeheUeberMeer);
}
function direkt(s, h) {
  const zen = Math.acos(Math.min(1, s.y)) / RAD;
  const am = 1 / (Math.cos(zen * RAD) + 0.50572 * Math.pow(96.07995 - zen, -1.6364));
  return 1361 * ((1 - 0.14 * h / 1000) * Math.pow(0.7, Math.pow(am, 0.678)) + 0.14 * h / 1000);
}
// Himmelslicht (W/m²), auch im Schatten: Der blaue Himmel gibt über den Tag fast gleich viel (50–110 W/m²), sein Anteil steigt darum von gut einem Zehntel am
// Mittag auf ein Viertel bei tiefer Sonne (angepasst an das Klarhimmelmodell von Ineichen & Perez bei Trübung 3)
export function himmelslicht(n, s, h = 1000) { return s.y <= 0 ? 0 : (0.09 + 0.045 / Math.max(0.1, s.y)) * direkt(s, h) * s.y * (1 + n.y) / 2; }
