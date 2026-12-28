// gebiet.mjs – überträgt Startplätze, Texte, Bauwerke usw. aus der Gebietsdatei nach kacheln/<gebiet>/gebiet.json, ohne die Höhen neu zu rechnen.
// Aufruf: node werkzeug/gebiet.mjs <gebiet>      Geänderte Rechtecke (stufen) verlangen dagegen hoehen.mjs.
import { readFileSync, writeFileSync } from "node:fs";
const g = process.argv[2], K = `${process.env.HOME}/.local/share/gleitschirm-daten/kacheln/${g}`, G = JSON.parse(readFileSync(new URL(`./gebiete/${g}.json`, import.meta.url)));
writeFileSync(`${K}/gebiet.json`, JSON.stringify({ ...G, stufen: JSON.parse(readFileSync(`${K}/stufen.json`)) }, null, 1)); console.log(g, G.startplaetze.length, "Startplätze,", G.landeplaetze.length, "Landeplätze,", (G.bauwerke || []).length, "besondere Bauwerke");
