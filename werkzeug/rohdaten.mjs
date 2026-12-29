// rohdaten.mjs – Sperre: Die Rohdaten (quellen/, kacheln/*/bild-roh/) dürfen auf einem anderen Rechner liegen und als Verknüpfung eingebunden sein. Zeigt die
// Verknüpfung ins Leere, bricht das Werkzeug hier ab, statt alles für fehlend zu halten und neu zu laden. Benutzung: import "./rohdaten.mjs"; in Python steht dieselbe Zeile im Werkzeug.
import { existsSync, lstatSync } from "node:fs";
const q = `${process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`}/quellen`;
let link = false; try { link = lstatSync(q).isSymbolicLink(); } catch { /* noch keine Daten: neuer Arbeitsplatz */ }
if (link && !existsSync(q)) { console.error("ABBRUCH: Rohdaten sind nicht eingebunden (./rohdaten.sh an)"); process.exit(3); }
