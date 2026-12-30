// Alle Gebiete in einer Liste, für Werkzeuge und Prüfungen. Es zählen nur die, deren Kacheln schon gerechnet sind (gebiet.json liegt da):
// So stört ein Gebiet, das gerade erst entsteht, die Prüfung der anderen nicht. Im Spiel steht die Liste in js/haupt.js (GEBIETE).
// OHNE=tauern lässt ein halbfertiges Gebiet aus, z. B. solange seine Bilder noch rechnen.
import fs from "node:fs";
const DATEN = process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`;
export const GEBIETE = ["koessen", "allgaeu", "tegernsee", "salzburg", "pustertal", "grappa", "vorarlberg", "tauern", "meran", "gardasee"].filter((g) => !(process.env.OHNE || "").split(",").includes(g) && fs.existsSync(`${DATEN}/kacheln/${g}/gebiet.json`));
// Kurze Namen für die Gebietsschilder der 3D-Karte am Handy (hochkant passen die langen nicht nebeneinander)
export const KURZ = { koessen: "Kössen", allgaeu: "Allgäu", tegernsee: "Tegernsee", salzburg: "Salzburg", pustertal: "Dolomiten", grappa: "Bassano", vorarlberg: "Vorarlberg", tauern: "Innsbruck", meran: "Meran", gardasee: "Gardasee" };
