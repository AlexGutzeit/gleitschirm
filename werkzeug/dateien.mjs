// dateien.mjs – spiel/dateien.json: alle Dateien des Spiels mit Kennung (Anfang der SHA-256). Danach hebt spiel/sw.js eine vollständige Fassung für den Start ohne Netz auf.
// Nach jeder Änderung am Spiel neu aufrufen (einspielen.sh und github-abgleich.sh tun es). Aufruf: node werkzeug/dateien.mjs [spielordner]
import { createHash } from "node:crypto"; import { readdirSync, readFileSync, writeFileSync } from "node:fs"; import { join } from "node:path";
const O = process.argv[2] || new URL("../spiel/", import.meta.url).pathname, aus = {}, NICHT = /^(dateien\.json|fassung\.json|sw\.js|NOTIZEN\.md|kacheln\/.*|sonden\/.*|.*\.vor-.*)$/;
for (const e of readdirSync(O, { recursive: true, withFileTypes: true })) { if (!e.isFile()) continue; const p = join(e.parentPath, e.name).slice(join(O, "/").length); if (!NICHT.test(p)) aus[p] = createHash("sha256").update(readFileSync(join(O, p))).digest("hex").slice(0, 12); }
const text = JSON.stringify(Object.fromEntries(Object.entries(aus).sort(([a], [b]) => (a < b ? -1 : 1))), null, 0) + "\n"; writeFileSync(join(O, "dateien.json"), text); console.log(`${Object.keys(aus).length} Dateien, ${text.length} Bytes`);
