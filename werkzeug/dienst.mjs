// dienst.mjs – kleiner Webserver zum Ausprobieren: spiel/ unter /, die Kacheln aus ~/.local/share/gleitschirm-daten/kacheln unter /kacheln/.
// Aufruf: node werkzeug/dienst.mjs [port] [adresse]   (Vorgabe 8765, nur 127.0.0.1)
import { createServer } from "node:http";
import { createReadStream, statSync } from "node:fs";
import { join, normalize, extname } from "node:path";

const port = +(process.argv[2] || 8765), adresse = process.argv[3] || "127.0.0.1";
const SPIEL = new URL("../spiel/", import.meta.url).pathname;
const KACHELN = process.env.HOME + "/.local/share/gleitschirm-daten/kacheln/";
const ARTEN = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json",
  ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".u16": "application/octet-stream", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };

createServer((req, res) => {
  let pfad = decodeURIComponent(new URL(req.url, "http://x").pathname);
  let basis = SPIEL;
  if (pfad === "/fassung.json") { res.writeHead(204).end(); return; }      // schreibt erst das Einspielen (js/aktuell.js); hier ruht die Aktualisierung
  if (pfad.startsWith("/kacheln/")) { basis = KACHELN; pfad = pfad.slice(9); }
  if (pfad.endsWith("/")) pfad += "index.html";
  const datei = normalize(join(basis, pfad));
  if (!datei.startsWith(basis)) { res.writeHead(403).end(); return; }
  try {
    const st = statSync(datei);
    const marke = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs / 1000).toString(36)}"`; if (req.headers["if-none-match"] === marke) { res.writeHead(304, { ETag: marke }).end(); return; }
    res.writeHead(200, { ETag: marke, "Content-Type": ARTEN[extname(datei)] || "application/octet-stream", "Content-Length": st.size, "Cache-Control": "no-cache" });
    createReadStream(datei).pipe(res);
  } catch { res.writeHead(404).end("nicht gefunden"); }
}).listen(port, adresse, () => console.log(`http://${adresse}:${port}/`));
