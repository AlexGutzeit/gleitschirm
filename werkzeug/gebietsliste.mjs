// Alle Gebiete in einer Liste, für Werkzeuge und Prüfungen. Es zählen nur die, deren Kacheln schon gerechnet sind (gebiet.json liegt da):
// So stört ein Gebiet, das gerade erst entsteht, die Prüfung der anderen nicht. Im Spiel steht die Liste in js/haupt.js (GEBIETE).
// Gebiete in Arbeit bleiben von selbst draußen, bis sie hier aus IN_ARBEIT gestrichen werden; MIT=meran nimmt eines für Prüfungen dazu,
// OHNE=grappa lässt zusätzlich eines aus. (Bis 30.12.2026 musste jedes halbfertige Gebiet von Hand mit OHNE genannt werden.)
import fs from "node:fs";
const DATEN = process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`;
const IN_ARBEIT = ["zentralschweiz", "bernina", "bergamo", "tessin"], wahl = (n) => (process.env[n] || "").split(",");
export const GEBIETE = ["koessen", "allgaeu", "tegernsee", "salzburg", "pustertal", "grappa", "vorarlberg", "tauern", "meran", "gardasee", "kaernten", "julisch", "zentralschweiz", "bernina", "bergamo", "tessin"].filter((g) => !wahl("OHNE").includes(g) && (!IN_ARBEIT.includes(g) || wahl("MIT").includes(g)) && fs.existsSync(`${DATEN}/kacheln/${g}/gebiet.json`));
// Kurze Namen für die Gebietsschilder der 3D-Karte am Handy (hochkant passen die langen nicht nebeneinander)
export const KURZ = { koessen: "Kössen", allgaeu: "Allgäu", tegernsee: "Tegernsee", salzburg: "Salzburg", pustertal: "Dolomiten", grappa: "Bassano", vorarlberg: "Vorarlberg", tauern: "Innsbruck", meran: "Meran", gardasee: "Gardasee", kaernten: "Kärnten", julisch: "Tolmin", zentralschweiz: "Schwyz", bernina: "Engadin", bergamo: "Bergamo", tessin: "Tessin" };
