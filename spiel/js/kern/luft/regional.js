// regional.js – Winde, die das ganze Gebirge antreibt: An sonnigen Tagen heizt sich die Luft über den Alpen stärker als über dem Flachland,
// der Druck fällt, und die Ebenen strömen nach („Alpenpumpen“). Im Norden heißt das Bayerischer Wind, im Süden saugt die Poebene ebenso. Ohne three.js.
//
// Gemessen an freien Hügeln und Gipfeln am Alpenrand (MeteoSchweiz, GeoSphere Austria, DWD, Stundenwerte 2022–2026, trockene Sonnentage mit schwachem
// Höhenwind; jeweils Abweichung vom Tagesmittel, das nimmt den großräumigen Wind heraus):
// - Nordseite, 11 Stationen (Hörnli, Sulzberg, Hohenpeißenberg, Loferer Alm, Kolomansberg, Feuerkogel …): setzt gegen 10 Uhr ein, am stärksten 16–18 Uhr,
//   gegen 22 Uhr vorbei, nachts schwächer umgekehrt. März bis August gleich stark, im Herbst etwas schwächer, im Winter kaum noch.
// - Südseite, 5 Stationen (Cimetta, Matro, Flattnitz, Villacher Alpe, Kanzelhöhe): dasselbe aus Süden.
// - Höhe: reicht bis gut 2000 m; darüber fließt die Luft zurück (Zugspitze, Titlis, Säntis: nachmittags Zusatzwind aus Südost).
// Der Zusatz kommt zum gewählten Höhenwind dazu; was Täler und Grate daraus machen, rechnet das Strömungsfeld.
//
// ANNAHMEN: Rückfluss 0,35 der Stärke; die beiden Seiten treffen sich gut in der Mitte des Gebirges; bei kräftigem Höhenwind geht der Zusatz darin unter.
import { klemme, glatt } from "../mathe.js";

// Alpenrand als Linienzug [Länge, Breite]
const NORDRAND = [[7.3, 46.75], [8.3, 47.0], [9.0, 47.2], [9.6, 47.45], [10.3, 47.55], [11.1, 47.63], [12.1, 47.75], [13.0, 47.82], [13.8, 47.9], [15.0, 47.85]];
const SUEDRAND = [[7.5, 45.35], [8.3, 45.75], [9.0, 45.8], [9.8, 45.75], [10.6, 45.6], [11.3, 45.75], [12.0, 45.95], [12.6, 46.1], [13.3, 46.2], [13.8, 46.05], [15.0, 46.3]];
// Woher es um 16 Uhr weht: am Nordrand vom Bodensee aus Nordwest, in Bayern und Salzburg fast aus Nord
const NORDWIND = [[8.9, 308], [9.9, 316], [11.0, 340], [12.0, 345], [14.0, 345]], SUEDWIND = 177;
// Im Schweizer Mittelland zwischen Alpen und Jura zieht es nur halb so stark (Hörnli, Tänikon, Pfäffikon, Cham, Zürich)
const NORDKRAFT = [[8.2, 0.4], [8.9, 0.55], [9.6, 1]];
const linie = (L, x) => { if (x <= L[0][0]) return L[0][1]; for (let i = 1; i < L.length; i++) if (x <= L[i][0]) return L[i - 1][1] + (L[i][1] - L[i - 1][1]) * (x - L[i - 1][0]) / (L[i][0] - L[i - 1][0]); return L[L.length - 1][1]; };

/** Wie stark beide Seiten an diesem Ort ziehen: { nord, sued } je 0…1, ausN Windrichtung der Nordseite, spaet: Stunden, die der Wind bis hierher braucht
 *  (am Rand Höchstwert 16–17 Uhr, Hahnenkamm 18 Uhr, Schmittenhöhe und Patscherkofel 20 Uhr) */
export function regionalOrt(lat, lon) {
  const n = linie(NORDRAND, lon), s = linie(SUEDRAND, lon), q = (lat - s) / (n - s);          // 0 Südrand … 1 Nordrand
  const tief = klemme(Math.min(q, 1 - q) / 0.35, 0, 1);                                    // 0 am Rand … 1 mitten im Gebirge
  return { nord: linie(NORDKRAFT, lon) * glatt(0.52, 0.80, q) * (1 - glatt(40, 120, (lat - n) * 111.2)), sued: (1 - glatt(0.42, 0.62, q)) * (1 - glatt(40, 120, (s - lat) * 111.2)), ausN: linie(NORDWIND, lon) + 25 * tief, tief, spaet: 3 * tief };
}

// Tagesgang in m/s in freier Luft: Heizung (bezogen auf 215 W/m²) mit Verzug, über Schnee schwächer; trifft die mittleren Tagesgänge aller vier Jahreszeiten auf 0,6 km/h
export const PUMPE = { kraft: 3.49, nacht: 1.33, tag: 6.0, abend: 3.78, schnee: 0.25 };
export const pumpSchritt = (w, H, schneefrei, DT) => w + ((H > 0 ? PUMPE.kraft * (1 - PUMPE.schnee * (1 - schneefrei)) * H / 215 : -PUMPE.nacht) - w) * DT / (H > 0 ? PUMPE.tag : PUMPE.abend);

/** Zusatzwind in der Höhe z: ort aus regionalOrt, kraft (m/s, tags positiv), h Ortszeit, grund: Stärke des Höhenwinds (m/s) */
export function regionalWind(ort, z, kraft, h, grund = 0) {
  if (!(ort.nord + ort.sued > 0)) return { x: 0, z: 0 };
  // unten voll, gegen 2300 m (tief im Gebirge 2700 m) null, darüber Rückfluss, der bis gut 4000 m ausläuft
  const o = 2300 + 400 * ort.tief, f = (1 - glatt(o - 800, o, z) - 0.35 * glatt(o, o + 400, z) * (1 - glatt(o + 900, o + 1900, z))) * kraft * (1 - 0.7 * glatt(5, 11, grund)), dreh = 5 * klemme(h - 16, -6, 6);
  const a = (ort.ausN + dreh) * Math.PI / 180, b = (SUEDWIND + dreh) * Math.PI / 180;
  return { x: -f * (ort.nord * Math.sin(a) + ort.sued * Math.sin(b)), z: f * (ort.nord * Math.cos(a) + ort.sued * Math.cos(b)) };
}

// Örtliche Winde, die man vor dem Start kennen sollte (nur für den Wetterbericht; im Spiel stecken sie in der Talwindkarte). [Breite, Länge, Umkreis km, erster und letzter Monat, Text]
// Quellen: Garda Trentino (Ora, Pelér), SRF Meteo (Malojawind), skisport.com/hinterstoder (Stodertal), sonst eigene Auswertung der Messreihen (Wind in 10 m Höhe an Sonnentagen gegen 16 Uhr)
const ORTSWINDE = [
  [45.80, 10.85, 24, 2, 9, "<b>Ora:</b> Ab etwa 11 Uhr zieht kräftiger Südwind vom Gardasee herauf, bis die Sonne weg ist; früh weht der Pelér aus Norden."],
  [46.06, 8.74, 22, 3, 9, "<b>Inverna:</b> Am Nachmittag zieht Südwind über den Lago Maggiore ins Gebirge, ab Locarno als kräftiger Talwind aus Westen bis Bellinzona; nachts und früh weht die Tramontana aus Norden."],
  [46.14, 9.42, 17, 2, 9, "<b>Breva:</b> Ab etwa 11 Uhr weht Südwind vom Comer See herauf, ins Veltlin und nach Chiavenna hinein; nachts und früh kommt der Tivano aus Norden."],
  [45.84, 10.13, 17, 3, 9, "<b>Iseosee und Val Camonica:</b> Nachmittags zieht Südwind über den See ins Tal hinauf, bei Darfo Boario um 17 km/h am Boden."],
  [46.46, 9.80, 14, 3, 9, "<b>Malojawind:</b> Im Oberengadin weht es nachmittags verkehrt herum, von Maloja talab über die Seen (um 20 km/h)."],
  [46.72, 9.55, 9, 3, 9, "<b>Lenzerheide:</b> Der Talwind aus Chur schwappt nachmittags über den Sattel nach Süden (um 20 km/h aus Nord)."],
  [46.88, 9.52, 12, 3, 9, "<b>Churer Rheintal:</b> einer der stärksten Talwinde der Ostschweiz, nachmittags um 20 km/h am Boden, Böen über 40."],
  [46.70, 8.61, 13, 3, 9, "<b>Oberes Reusstal:</b> Die Schöllenen wirken wie eine Düse, in Andermatt weht es nachmittags mit 20 km/h aus Nord, Böen über 40."],
  [47.03, 9.07, 9, 3, 9, "<b>Glarnerland:</b> nachmittags kräftiger Talwind, um 20 km/h am Boden."],
  [46.79, 9.82, 9, 3, 9, "<b>Davos:</b> Nachmittags kommt der Prättigauer Talwind über Wolfgang und weht talab, aus Nordost."],
  [47.13, 10.22, 12, 3, 9, "<b>Arlberg:</b> Nachmittags schwappt Westwind über den Pass und weht in St. Anton talab."],
  [46.97, 10.19, 9, 3, 9, "<b>Galtür:</b> Nachmittags weht der Wind talab, aus Westsüdwest über die Bielerhöhe."],
  [47.53, 14.18, 24, 3, 9, "<b>Mittleres Ennstal:</b> Nachmittags weht ein mäßiger Talwind aus Nordost, von Admont Richtung Gröbming (am Boden 5 bis 9 km/h)."],
  [47.70, 14.15, 7, 3, 9, "<b>Stodertal:</b> Am Weststart der Höss wird nachmittags vor starkem Talwind gewarnt."],
  [46.66, 10.60, 20, 3, 9, "<b>Vinschgau:</b> eines der windigsten Täler Südtirols."],
  [47.58, 9.45, 30, 4, 9, "<b>Bodensee:</b> An sonnigen Tagen zieht ab dem späten Vormittag Seewind auf die Ufer, am Boden 6 bis 12 km/h: in Friedrichshafen und Lindau aus West bis Südwest, am Schweizer Ufer aus Nord bis Nordost. Nachts weht es vom Land zum See."],
];
const RUND = ["Nord", "Nordost", "Ost", "Südost", "Süd", "Südwest", "West", "Nordwest"];
/** Hinweise für den Wetterbericht: Zusatzwind vom Flachland her und örtliche Winde. kraft: Stunde → m/s (baueTag().pumpe), uhr: Schreibweise der Zeit */
export function regionalText(ort, kraft, lat, lon, monat, uhr = (h) => `${Math.floor(h)}:${String(Math.round(h % 1 * 60)).padStart(2, "0")}`) {
  let t = "", b = 0, um = 16, ab = null; for (let h = 7; h <= 21; h += 0.5) { const k = kraft(h - ort.spaet); if (k > b) { b = k; um = h; } if (ab === null && k > 0.15) ab = h; }
  const s = Math.max(ort.nord, ort.sued) * b;
  if (s > 1.2 && ab !== null) {           // darunter (≈ 4 km/h) merkt man nichts davon
    const nord = ort.nord >= ort.sued, aus = RUND[Math.round((nord ? ort.ausN : SUEDWIND) / 45) % 8];
    t += `<b>${nord ? (lon > 9.8 && lon < 14 ? "Bayerischer Wind" : "Alpenpumpen") : "Südwind aus dem Vorland"}:</b> Das warme Gebirge saugt ab etwa ${uhr(ab)} Uhr Luft aus ${nord ? "dem Flachland" : "dem Süden"} an, am stärksten gegen ${uhr(um)} Uhr mit rund ${Math.round(s * 3.6)} km/h aus ${aus}, bis gut 2000 m hinauf. ${nord ? "Südhänge" : "Nordhänge"} geraten dann eher ins Lee. `;
  }
  for (const [la, lo, r, m0, m1, text] of ORTSWINDE) if (monat >= m0 && monat <= m1 && Math.hypot((lat - la) * 111.2, (lon - lo) * 111.2 * Math.cos(la * Math.PI / 180)) < r) t += text + " ";
  return t;
}
