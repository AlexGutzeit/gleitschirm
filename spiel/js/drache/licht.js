// licht.js – Sonnenlicht für Haut und Feuer des Drachen. In der Drachenwacht kam es aus der Tageszeit, hier vom Himmel des Gleitschirm-Spiels.
import * as THREE from "../../vendor/three.module.js";
export const LICHT = { uSonne: { value: new THREE.Vector3(0.4, 0.8, 0.4) } };
const hoerer = new Set(); let stand = { sonnenFarbe: 0xfff2dd, sonnenKraft: 1, helle: 1 };
export function beiTageszeit(fn) { hoerer.add(fn); fn(stand); return () => hoerer.delete(fn); }
/** richtung zur Sonne (Vector3), farbe (THREE.Color), kraft 0…1 */
export function setzeSonne(richtung, farbe, kraft) { LICHT.uSonne.value.copy(richtung).normalize(); stand = { sonnenFarbe: farbe, sonnenKraft: kraft, helle: kraft }; for (const f of hoerer) f(stand); }
