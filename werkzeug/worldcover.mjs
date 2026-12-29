// worldcover.mjs – Ausschnitte aus ESA WorldCover 10 m 2021 v200 (CC BY 4.0) laden, auch über mehrere 3°-Kacheln hinweg.
// Liest per HTTP-Teilabruf nur das Fenster aus der jeweiligen Kachel (Cloud-optimiertes GeoTIFF auf AWS) und hält es unter
// quellen/worldcover/<gebiet>-<Kachel><tag>.bin/.json vor; passt das gespeicherte Fenster nicht mehr zur verlangten Fläche,
// wird neu geladen. Gemeinsam benutzt von bedeckung.mjs und wald.mjs.
import "./rohdaten.mjs";
import { fromUrl } from "geotiff";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { worldcoverName } from "./geo.mjs";

const DATEN = process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`;
const QUELLE = `${DATEN}/quellen/worldcover`;

/** Fenster [lonMin, lonMax] × [latMin, latMax] laden; liefert klasse(lat, lon) → WorldCover-Klasse (0 = außerhalb). */
export async function worldcover(gebiet, tag, lonMin, lonMax, latMin, latMax) {
  mkdirSync(QUELLE, { recursive: true });
  const teile = [];
  for (let la = Math.floor(latMin / 3) * 3; la < latMax; la += 3) for (let lo = Math.floor(lonMin / 3) * 3; lo < lonMax; lo += 3) {
    const name = worldcoverName(la, lo);
    // verlangte Fläche ∩ dieser Kachel
    const f = { lonMin: Math.max(lonMin, lo), lonMax: Math.min(lonMax, lo + 3), latMin: Math.max(latMin, la), latMax: Math.min(latMax, la + 3) };
    const ablage = `${QUELLE}/${gebiet}-${name}${tag}.bin`, meta = `${QUELLE}/${gebiet}-${name}${tag}.json`;
    let fenster = existsSync(meta) ? JSON.parse(readFileSync(meta, "utf8")) : null, raster;
    const passt = fenster && existsSync(ablage) && fenster.lon0 <= f.lonMin + 1e-9 && fenster.lat0 >= f.latMax - 1e-9
      && fenster.lon0 + fenster.breite * fenster.rx >= f.lonMax - 1e-9 && fenster.lat0 + fenster.hoehe * fenster.ry <= f.latMin + 1e-9;
    if (passt) {
      raster = new Uint8Array(readFileSync(ablage));
      console.log(`WorldCover ${name}${tag} aus dem Zwischenspeicher: ${fenster.breite} × ${fenster.hoehe}`);
    } else {
      const url = `https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_${name}_Map.tif`;
      const bild = await (await fromUrl(url)).getImage();
      const [x0w, , , y1w] = bild.getBoundingBox();       // West, Süd, Ost, Nord
      const [rx, ry] = bild.getResolution();               // ry negativ
      const px = (lon) => (lon - x0w) / rx, py = (lat) => (lat - y1w) / ry;
      const w = [Math.max(0, Math.floor(px(f.lonMin))), Math.max(0, Math.floor(py(f.latMax))),
        Math.min(bild.getWidth(), Math.ceil(px(f.lonMax))), Math.min(bild.getHeight(), Math.ceil(py(f.latMin)))];
      [raster] = await bild.readRasters({ window: w });
      fenster = { lon0: x0w + w[0] * rx, lat0: y1w + w[1] * ry, rx, ry, breite: w[2] - w[0], hoehe: w[3] - w[1], url, abgerufen: new Date().toISOString() };
      writeFileSync(ablage, raster); writeFileSync(meta, JSON.stringify(fenster, null, 1));
      console.log(`WorldCover ${name}${tag} geladen: ${fenster.breite} × ${fenster.hoehe} Bildpunkte`);
    }
    teile.push({ ...fenster, raster });
  }
  return (lat, lon) => {
    for (const t of teile) {
      const i = Math.floor((lon - t.lon0) / t.rx), j = Math.floor((lat - t.lat0) / t.ry);
      if (i >= 0 && j >= 0 && i < t.breite && j < t.hoehe) return t.raster[j * t.breite + i];
    }
    return 0;
  };
}
