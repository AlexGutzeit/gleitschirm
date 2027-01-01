// sw.js – lässt das Spiel ohne Netz starten (Alex, 30.12.2026). Gehört nur diesem Ordner und braucht keinen bestimmten Server.
// Netz zuerst; aus dem Speicher kommt etwas nur, wenn das Netz weg ist oder hängt. Gespeichert wird nie Stück für Stück, sondern immer eine ganze Fassung auf einmal:
// dateien.json (werkzeug/dateien.mjs) zählt alle Dateien mit Kennung auf, geholt wird nur, was sich geändert hat, und erst wenn alles da ist, ersetzt es die alte Fassung in einem Zug.
// So passen Seite und Skripte im Speicher immer zusammen. Gelände geht hier nicht durch, das macht js/welt/vorrat.js.
// Eigene Datenbank statt Cache API: Der Service Worker einer Seite drumherum räumt fremde Zwischenspeicher derselben Adresse vielleicht weg.
const WURZEL = new URL("./", self.location.href), WARTEN = 4000, WARTEN_TEIL = 20000, NIE = /^(kacheln\/|sonden\/|fassung\.json$|dateien\.json$|sw\.js$)/;
const versprich = (a) => new Promise((ja, nein) => { a.onsuccess = () => ja(a.result); a.onerror = () => nein(a.error); });
let offen = null; const db = () => offen ??= (() => { const a = indexedDB.open("gleitschirm-programm", 1); a.onupgradeneeded = () => a.result.createObjectStore("datei"); return versprich(a).then((d) => { d.onversionchange = () => { d.close(); offen = null; }; return d; }, (e) => { offen = null; throw e; }); })();
const lies = async (pfad) => { try { const d = await versprich((await db()).transaction("datei").objectStore("datei").get(pfad)); return d && new Response(d.b, { headers: { "Content-Type": d.typ } }); } catch { return undefined; } };
const herkunft = new Map();      // Fenster → true, wenn die Seite selbst aus dem Speicher kam: Dann kommt alles andere auch von dort

self.addEventListener("install", (e) => e.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const r = e.request, u = new URL(r.url); if (r.method !== "GET" || u.origin !== WURZEL.origin || !u.pathname.startsWith(WURZEL.pathname) || r.headers.has("range")) return;
  const pfad = decodeURIComponent(u.pathname.slice(WURZEL.pathname.length)); if (NIE.test(pfad)) return;
  e.respondWith(r.mode === "navigate" ? seite(e, r) : datei(e, r, pfad));
});
/** [Antwort, aus dem Speicher?] */
async function hole(r, pfad, warten) {
  const netz = fetch(r).then((a) => [a, false]); let uhr;
  const speicher = async () => { const a = await lies(pfad); return a ? [a, true] : netz; };      // nichts gespeichert: weiter aufs Netz warten
  try { return await Promise.race([netz.catch((e) => lies(pfad).then((a) => { if (a) return [a, true]; throw e; })), new Promise((ja, nein) => { uhr = setTimeout(() => speicher().then(ja, nein), warten); })]); } finally { clearTimeout(uhr); }
}
async function seite(e, r) {
  const [a, alt] = await hole(r, "index.html", r.cache === "no-cache" || r.cache === "reload" ? WARTEN_TEIL : WARTEN);
  if (e.resultingClientId) { herkunft.set(e.resultingClientId, alt); if (herkunft.size > 50) herkunft.delete(herkunft.keys().next().value); } return a;
}
async function datei(e, r, pfad) { if (herkunft.get(e.clientId)) { const a = await lies(pfad); if (a) return a; } return (await hole(r, pfad, WARTEN_TEIL))[0]; }

self.addEventListener("message", (e) => { if (e.data === "fassung") e.waitUntil((laeuft ??= fassung().finally(() => { laeuft = null; })).catch((x) => console.info("Fassung für den Start ohne Netz", x?.message || x))); });
let laeuft = null;
async function fassung() {
  const a = await fetch(new URL("dateien.json", WURZEL), { cache: "no-store" }); if (!a.ok) return; const soll = await a.json(), d = await db();
  const s = d.transaction("datei").objectStore("datei"), [k, w] = await Promise.all([versprich(s.getAllKeys()), versprich(s.getAll())]), da = new Map(k.map((q, i) => [q, w[i].h])), neu = [], fehlt = Object.keys(soll).filter((p) => da.get(p) !== soll[p]);
  if (!fehlt.length && k.length === Object.keys(soll).length) return;
  await Promise.all(Array.from({ length: 4 }, async () => { for (let p; (p = fehlt.shift());) { const x = await fetch(new URL(p, WURZEL), { cache: "no-cache" }); if (!x.ok) throw new Error(`${x.status} bei ${p}`); const b = await x.arrayBuffer(), h = [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((q) => q.toString(16).padStart(2, "0")).join(""); if (!h.startsWith(soll[p])) throw new Error(`${p} passt nicht zur Liste`);      // gerade wird eingespielt: nächstes Mal
    neu.push([p, { b, typ: x.headers.get("Content-Type") || "", h: soll[p] }]); } }));
  const t = d.transaction("datei", "readwrite"), o = t.objectStore("datei"); for (const [p, x] of neu) o.put(x, p); for (const p of k) if (!(p in soll)) o.delete(p);
  await new Promise((ja, nein) => { t.oncomplete = ja; t.onerror = t.onabort = () => nein(t.error); });
}
