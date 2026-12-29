// Alle Gebiete in einer Liste, für Werkzeuge und Prüfungen. Es zählen nur die, deren Kacheln schon gerechnet sind (gebiet.json liegt da):
// So stört ein Gebiet, das gerade erst entsteht, die Prüfung der anderen nicht. Im Spiel steht die Liste in js/haupt.js (GEBIETE).
import fs from "node:fs";
const DATEN = process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`;
export const GEBIETE = ["koessen", "allgaeu", "tegernsee", "salzburg", "pustertal", "grappa", "vorarlberg"].filter((g) => fs.existsSync(`${DATEN}/kacheln/${g}/gebiet.json`));
