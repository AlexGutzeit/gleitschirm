// platz.js – Speicherplatz auf diesem Gerät (Idee Alex, 30.12.2026): keine feste Begrenzung; wird es zu viel, sagt das Spiel Bescheid. Dann kann man Flüge löschen (vorher als Datei sichern)
// oder das gespeicherte Gelände, das sich jederzeit neu laden lässt. Im Flug stört nichts, der Hinweis kommt erst im Hauptmenü.
// Wie viel ein Gerät hergibt, sagt der Browser (navigator.storage.estimate, für alle Seiten derselben Adresse zusammen und nur ungefähr). Gelände liegt nur dort im Speicher, wo die Seite
// drumherum einen Service Worker hat; auf einem schlichten Webserver gibt es diesen Vorrat nicht, dann bleibt es beim Flugbuch.
const KNAPP = 0.8, REST = 300e6, WIEDER = 3 * 864e5, MERKER = "gleitschirm.platzSpaeter", LOHNT = 20e6;
const zahl = (v, n) => v.toFixed(n).replace(".", ",");
export const gross = (b) => (b >= 0.95e9 ? `${zahl(b / 1e9, b < 9.95e9 ? 1 : 0)}\u00a0GB` : b >= 0.95e6 ? `${zahl(b / 1e6, b < 9.95e6 ? 1 : 0)}\u00a0MB` : `${Math.max(1, Math.round(b / 1e3))}\u00a0kB`);

// Gehört dieser Eintrag zum Gelände dieses Spiels? Im selben Speicher liegen auch andere Seiten, die gehen uns nichts an. Die Übersichtskarte bleibt (9 MB, damit startet das Menü)
const WURZEL = new URL("kacheln/", document.baseURI).href, unser = (url) => url.startsWith(WURZEL) && !url.startsWith(`${WURZEL}uebersicht/`);
async function jeSpeicher(tu) { if (!("caches" in window)) return; for (const name of await caches.keys()) { const c = await caches.open(name), k = (await c.keys()).filter((r) => unser(r.url)); if (k.length) await tu(c, k); } }
/** gespeichertes Gelände: Zahl der Dateien und ungefähre Größe (aus bis zu 40 Stichproben je Speicher) */
export async function gelaendeImSpeicher() {
  let n = 0, bytes = 0;
  await jeSpeicher(async (c, k) => { const m = Math.min(40, k.length); let s = 0; for (let i = 0; i < m; i++) { const a = await c.match(k[Math.floor((i + 0.5) * k.length / m)]); s += a ? (await a.blob()).size : 0; } n += k.length; bytes += s / m * k.length; });
  return { n, bytes };
}
export async function loescheGelaende(weiter = () => {}) { let n = 0; await jeSpeicher(async (c, k) => { for (let i = 0; i < k.length; i += 100) { await Promise.all(k.slice(i, i + 100).map((r) => c.delete(r))); n += Math.min(100, k.length - i); weiter(n); } }); return n; }

/** ort: Einblendung (<b>, [data-gelaende], [data-buch], [data-spaeter]) · feld: Abschnitt im Menü (<p>, dieselben Knöpfe), feld.closest("details") öffnet ihn
 *  speicher: Flugspeicher · frei(): darf jetzt etwas eingeblendet werden? · buch(): Flugbuch öffnen */
export function installierePlatz({ ort, feld, speicher, frei, buch }) {
  const text = ort.querySelector("b"), info = feld.querySelector("p"), k = (w, art) => w.querySelector(`[data-${art}]`); let stand = null, offen = false, arbeitet = false; const wartend = [];      // Flüge, die nicht mehr hineinpassten: { noch, datei }
  async function messe() {
    const [e, f, g] = await Promise.all([navigator.storage?.estimate?.().catch(() => null), speicher.groesse().catch(() => ({ n: 0, bytes: 0 })), gelaendeImSpeicher().catch(() => ({ n: 0, bytes: 0 }))]);
    return stand = { belegt: e?.usage ?? 0, grenze: e?.quota ?? 0, fluege: f, gelaende: g };
  }
  const knapp = (s) => s.grenze > 0 && (s.belegt / s.grenze > KNAPP || s.grenze - s.belegt < REST);
  const spaeter = () => { try { return Date.now() - +(localStorage.getItem(MERKER) || 0) < WIEDER; } catch { return false; } };
  function zeige() {
    ort.hidden = !(offen && frei()); if (!stand) return; const s = stand, G = s.gelaende, F = s.fluege;
    if (offen && !arbeitet) { text.textContent = wartend.length ? (wartend.length > 1 ? `${wartend.length} Flüge passen` : "Dein letzter Flug passt") + " nicht mehr auf dieses Gerät. Schaffe Platz oder sichere als Datei." : `Der Speicher auf diesem Gerät wird knapp: ${gross(s.belegt)} von ${gross(s.grenze)} belegt.${G.bytes >= LOHNT ? "" : " Flüge kannst du vor dem Löschen als Datei sichern."}`;
      k(ort, "gelaende").hidden = G.bytes < LOHNT; k(ort, "gelaende").textContent = `Gelände löschen (${gross(G.bytes)})`; k(ort, "buch").hidden = !F.n && !wartend.length; k(ort, "buch").textContent = wartend.length ? "Als Datei sichern" : "Flüge löschen"; }
    if (arbeitet) return;
    info.innerHTML = `<b>Flüge:</b> ${F.n ? `${F.n} im Flugbuch, ${gross(F.bytes)}` : "noch keine"}<br><b>Gelände:</b> ${G.n ? `etwa ${gross(G.bytes)} gespeichert, damit schon beflogene Gegenden schneller da sind` : "nichts fest gespeichert"}${s.grenze ? `<br><b>Gerät:</b> der Browser erlaubt bis ${gross(s.grenze)}, belegt sind ${gross(s.belegt)}` : ""}`;
    k(feld, "gelaende").hidden = !G.n; k(feld, "buch").hidden = !F.n;
  }
  async function raeume() {
    if (arbeitet) return; arbeitet = true; const knoepfe = [...ort.querySelectorAll("button"), ...feld.querySelectorAll("button")]; for (const b of knoepfe) b.disabled = true;
    const sag = (t) => { text.textContent = t; info.textContent = t; }; sag("Gelände wird gelöscht …"); let n = 0;
    try { n = await loescheGelaende((m) => sag(`Gelände wird gelöscht … ${m} Dateien`)); const da = wartend.length; await nachholen(); sag(`${n} Dateien gelöscht${da && !wartend.length ? ", dein Flug ist jetzt gespeichert" : ""}. Das Gelände lädt beim nächsten Flug neu.`); } catch (e) { console.warn("Speicher", e); sag("Das hat nicht geklappt. Bitte lösche Flüge im Flugbuch."); }
    for (const b of knoepfe) { b.disabled = false; if (ort.contains(b) && !b.matches("[data-spaeter]")) b.hidden = true; } k(ort, "spaeter").textContent = "Gut"; await messe(); setTimeout(() => { arbeitet = false; k(ort, "spaeter").textContent = "Später"; offen = !!wartend.length || knapp(stand) && !spaeter(); zeige(); }, 4000);
  }
  async function nachholen() { while (wartend.length) { await wartend[0].noch(); wartend.shift(); } }
  const zu = () => { offen = false; ort.hidden = true; if (!wartend.length) try { localStorage.setItem(MERKER, Date.now()); } catch { /* privates Fenster */ } };
  // Löschen erst beim zweiten Druck: Das Gelände ist zwar nur geladen, ohne Netz fehlt es aber, bis man wieder online war
  const sicher = (b) => b.addEventListener("click", () => { if (b.dataset.sicher) { delete b.dataset.sicher; return raeume(); } const alt = b.textContent; b.dataset.sicher = "1"; b.textContent = "Wirklich löschen?"; setTimeout(() => { if (b.dataset.sicher) { delete b.dataset.sicher; b.textContent = alt; } }, 4000); });
  sicher(k(ort, "gelaende")); sicher(k(feld, "gelaende")); k(ort, "spaeter").addEventListener("click", zu); k(feld, "buch").addEventListener("click", () => buch());
  k(ort, "buch").addEventListener("click", () => { if (wartend.length) { for (const w of wartend.splice(0)) w.datei(); return zu(); } zu(); buch(); });
  const klappe = feld.closest("details"); klappe?.addEventListener("toggle", () => { if (klappe.open) { info.textContent = "Wird gemessen …"; messe().then(zeige); } });
  /** im Hauptmenü und nach jedem Flug: wird es eng? */
  async function pruefe() {
    if (arbeitet) return; if (wartend.length) { await nachholen().catch(() => {}); if (wartend.length) { offen = true; return zeige(); } }      // vielleicht hat man inzwischen Flüge gelöscht
    const e = await navigator.storage?.estimate?.().catch(() => null); if (!e?.quota || !knapp({ belegt: e.usage, grenze: e.quota }) || spaeter()) return; await messe(); offen = true; zeige(); }
  setInterval(() => { if (offen || !ort.hidden) ort.hidden = !(offen && frei()); }, 500);
  return { pruefe, messe, /** Ein Flug ließ sich nicht ablegen: noch() versucht es erneut, datei() lädt ihn herunter */ async voll(noch, datei) { wartend.push({ noch, datei }); await messe(); offen = true; zeige(); }, get stand() { return stand; }, /** ein Flug wartet noch auf Platz: jetzt nicht neu laden */ get wartet() { return wartend.length > 0; } };
}
/** Fehler, weil der Platz ausgegangen ist (und nicht etwa, weil der Browser keinen Speicher erlaubt) */
export const istVoll = (e) => /Quota/i.test(e?.name || "") || e?.code === 22;
