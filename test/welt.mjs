// welt.mjs – die Welt eines Gebiets samt allen Nachbargebieten ohne Bild, zusammengesetzt wie im Spiel (haupt.js): Prüfungen fliegen damit
// auch über Gebietsgrenzen. Zuerst genannt ist das Startgebiet; von ihm kommt der Weltursprung.
import fs from "node:fs";
import { Verbund } from "../spiel/js/kern/verbund.js";
import { Hoehen } from "../spiel/js/kern/gelaende-daten.js";
import { Luftdaten } from "../spiel/js/kern/luft/umgebung.js";
import { Leitungen } from "../spiel/js/kern/leitungen.js";
import { GEBIETE } from "../werkzeug/gebietsliste.mjs";

export const KACHELN = `${process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`}/kacheln/`;
const lies = (p) => { try { const b = fs.readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } catch { throw Object.assign(new Error(p), { gibtEsNicht: true }); } };
const json = async (p) => JSON.parse(fs.readFileSync(p));

/** geb: Startgebiet; allein: ohne Nachbarn (wie vor dem Verbund) */
export async function baueWelt(geb, allein = false) {
  const ordner = (g) => `${KACHELN}${g}/`, gebiete = [geb, ...(allein ? [] : GEBIETE.filter((g) => g !== geb))].map((g) => ({ name: g, ordner: ordner(g), gebiet: JSON.parse(fs.readFileSync(`${ordner(g)}gebiet.json`)) }));
  const verbund = new Verbund(gebiete), G = gebiete[0].gebiet, holen = async (p) => lies(verbund.weiche(ordner(geb) + p));
  const H = new Hoehen({ ...G, stufen: verbund.stufen }, holen), D = new Luftdaten(H, holen, gebiete.map((g) => async (p) => lies(g.ordner + p)));
  const index = await verbund.leitungsIndex(json), LT = new Leitungen(H, async (p) => (index.has(p.slice(11, -5)) ? json(verbund.weiche(ordner(geb) + p)) : null));
  /** in welchem Gebiet liegt ein Weltpunkt (nach der Kachel der Stufe z)? */
  const gebietBei = (x, z, stufe = 13) => { const k = H.weltZuKachel(x, z, stufe), o = verbund.ordner(stufe, Math.floor(k.fx), Math.floor(k.fy)); return gebiete.find((g) => g.ordner === o)?.name ?? null; };
  return { G, H, D, LT, verbund, landeplaetze: verbund.landeplaetze, gebietBei };
}
