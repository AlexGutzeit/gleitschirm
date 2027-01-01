// platz.js – Speicherplatz auf diesem Gerät (Idee Alex, 30.12.2026): keine feste Begrenzung; wird es zu viel, sagt das Spiel Bescheid. Dann kann man Flüge löschen (vorher als Datei sichern)
// oder das gespeicherte Gelände, das sich jederzeit neu laden lässt. Im Flug stört nichts, der Hinweis kommt erst im Hauptmenü.
// Wie viel ein Gerät hergibt, sagt der Browser (navigator.storage.estimate, für alle Seiten derselben Adresse zusammen und nur ungefähr).
import { vorrat } from "./welt/vorrat.js"; import { wetterspeicher } from "./wetterabruf.js";
// Gebiete einzeln (Wunsch Alex, 30.12.2026: „oft geflogene behalten und nur mal ausprobierte wieder löschen“): je Gebiet Größe, eigene Flüge, „Schützen“ und „Löschen“. Nichts verschwindet von selbst; geschützte Gebiete lässt „Alle löschen“ stehen (hieß zuerst „Behalten“, das verstand Alex als Pflicht).
// Gespeichert ist je Gebiet nur, was man überflogen hat, nicht das ganze Gebiet.
const KNAPP = 0.8, REST = 300e6, WIEDER = 3 * 864e5, MERKER = "gleitschirm.platzSpaeter", BEHALTEN = "gleitschirm.behalten", LOHNT = 20e6;
const zahl = (v, n) => v.toFixed(n).replace(".", ",");
export const gross = (b) => (b >= 0.95e9 ? `${zahl(b / 1e9, b < 9.95e9 ? 1 : 0)}\u00a0GB` : b >= 0.95e6 ? `${zahl(b / 1e6, b < 9.95e6 ? 1 : 0)}\u00a0MB` : `${Math.max(1, Math.round(b / 1e3))}\u00a0kB`);

/** gespeichertes Gelände (welt/vorrat.js): Zahl der Dateien und Bytes, gesamt und je Gebiet. Was das Menü für alle Gebiete braucht, zählt extra */
async function gelaendeImSpeicher() { return (await vorrat.bereit()) ? vorrat.uebersicht() : { n: 0, bytes: 0, grund: 0, je: new Map() }; }
const loescheGelaende = (weiter, welche) => vorrat.loesche(weiter, welche);
const liesBehalten = () => { try { const l = JSON.parse(localStorage.getItem(BEHALTEN) || "[]"); return new Set(Array.isArray(l) ? l : []); } catch { return new Set(); } };

/** ort: Einblendung (<b>, [data-gelaende], [data-buch], [data-spaeter]) · feld: Abschnitt im Menü (<p>, dieselben Knöpfe), feld.closest("details") öffnet ihn
 *  zahl: Kurzfassung in der Überschrift · flaechen(): Map Gebiet → fein geladene km²
 *  liste: hier kommen die Gebiete einzeln hinein (<ul>) · gebiete(): [{ id, name, orte: [Startplatznamen] }]
 *  speicher: Flugspeicher · frei(): darf jetzt etwas eingeblendet werden? · buch(): Flugbuch öffnen */
export function installierePlatz({ ort, feld, liste, zahl: kurz, flaechen, gebiete, speicher, frei, buch }) {
  const behalten = liesBehalten();
  const text = ort.querySelector("b"), info = feld.querySelector("p"), k = (w, art) => w.querySelector(`[data-${art}]`); let stand = null, offen = false, arbeitet = false; const wartend = [];      // Flüge, die nicht mehr hineinpassten: { noch, datei }
  async function messe() {
    const [e, f, g, w] = await Promise.all([navigator.storage?.estimate?.().catch(() => null), speicher.groesse().catch(() => ({ n: 0, bytes: 0 })), gelaendeImSpeicher().catch(() => ({ n: 0, bytes: 0, grund: 0, je: new Map() })), wetterspeicher()]), je = await jeGebiet(g).catch(() => []);
    const rest = je.filter((q) => !behalten.has(q.id)); g.frei = { n: rest.reduce((a, q) => a + q.n, 0), bytes: rest.reduce((a, q) => a + q.bytes, 0) };
    return stand = { je, belegt: e?.usage ?? 0, grenze: e?.quota ?? 0, fluege: f, gelaende: g, wetter: w };
  }
  /** eine Zeile je Gebiet: Größe, dort gestartete Flüge, letzter Flug. Ordner, die es im Spiel nicht mehr gibt, stehen zusammen in einer */
  async function jeGebiet(g) {
    const bekannt = gebiete(), wo = new Map(bekannt.flatMap((b) => b.orte.map((o) => [o, b.id]))), zeilen = new Map(), km = flaechen();
    for (const [ordner, e] of g.je) { const b = bekannt.find((q) => q.id === ordner), id = b ? ordner : ""; const z = zeilen.get(id) ?? { id, name: b?.name ?? "Frühere Karten", ordner: new Set(), n: 0, bytes: 0, km: 0, fluege: 0, zuletzt: 0 }; z.ordner.add(ordner); z.km += km.get(ordner) || 0; z.n += e.n; z.bytes += e.bytes; zeilen.set(id, z); }
    for (const f of await speicher.liste().catch(() => [])) { const z = zeilen.get(wo.get(f.ort)); if (f.sim && z) { z.fluege++; z.zuletzt = Math.max(z.zuletzt, f.gespeichert); } }
    // Vom Hinüberschauen: Gebiete, in denen nur grobe Fernsicht liegt und niemand geflogen ist, stehen zusammen in einer Zeile
    const fern = [...zeilen.values()].filter((z) => z.id && z.km < 1 && !z.fluege && !behalten.has(z.id)); if (fern.length) { for (const z of fern) zeilen.delete(z.id); zeilen.set("fern", { id: "fern", name: "Fernsicht in andere Gebiete", ordner: new Set(fern.flatMap((z) => [...z.ordner])), n: fern.reduce((a, z) => a + z.n, 0), bytes: fern.reduce((a, z) => a + z.bytes, 0), km: 0, fluege: 0, zuletzt: 0 }); }
    return [...zeilen.values()].sort((a, b) => b.fluege - a.fluege || b.bytes - a.bytes);
  }
  function zeigeGebiete() {
    liste.replaceChildren(...stand.je.map((z) => {
      const li = document.createElement("li"), wort = document.createElement("div"), name = document.createElement("b"), klein = document.createElement("span"), halte = document.createElement("button"), weg = document.createElement("button"), fest = behalten.has(z.id);
      name.textContent = z.name; klein.textContent = `${gross(z.bytes)}, ${z.km >= 1 ? `${Math.round(z.km)} km²` : "nur grob"}${z.id === "fern" ? "" : " · "}${z.id === "fern" ? "" : z.fluege ? `${z.fluege === 1 ? "1 Flug" : `${z.fluege} Flüge`}, zuletzt ${new Date(z.zuletzt).toLocaleDateString("de-DE", { day: "numeric", month: "numeric", year: "2-digit" })}` : "kein Flug"}`; wort.append(name, klein);
      halte.dataset.behalten = z.id; halte.textContent = fest ? "✓ Geschützt" : "Schützen"; halte.setAttribute("aria-pressed", fest); halte.title = fest ? "„Alle löschen“ lässt dieses Gebiet stehen. Drücken gibt es wieder frei." : "Von „Alle löschen“ ausnehmen"; halte.hidden = !z.id || z.id === "fern";
      halte.addEventListener("click", () => { if (arbeitet) return; if (behalten.has(z.id)) behalten.delete(z.id); else behalten.add(z.id); try { localStorage.setItem(BEHALTEN, JSON.stringify([...behalten])); } catch { /* privates Fenster: gilt bis zum Neuladen */ }
        const rest = stand.je.filter((q) => !behalten.has(q.id)); stand.gelaende.frei = { n: rest.reduce((a, q) => a + q.n, 0), bytes: rest.reduce((a, q) => a + q.bytes, 0) }; zeige(); liste.querySelector(`[data-behalten="${z.id}"]`)?.focus({ preventScroll: true }); });
      weg.dataset.weg = z.id; weg.textContent = "Löschen"; weg.disabled = fest; sicher(weg, () => einzeln(z, weg)); li.append(wort, halte, weg); return li;
    }));
  }
  async function einzeln(z, knopf) {
    if (arbeitet) return; arbeitet = true; for (const b of feld.querySelectorAll("button")) b.disabled = true; knopf.textContent = "Löscht …";
    try { await loescheGelaende(() => {}, (g) => z.ordner.has(g)); await nachholen().catch(() => {}); } catch (e) { console.warn("Speicher", e); }
    await messe(); arbeitet = false; for (const b of feld.querySelectorAll("button")) b.disabled = false; zeige();
  }
  const knapp = (s) => s.grenze > 0 && (s.belegt / s.grenze > KNAPP || s.grenze - s.belegt < REST);
  const spaeter = () => { try { return Date.now() - +(localStorage.getItem(MERKER) || 0) < WIEDER; } catch { return false; } };
  const fasseKurz = () => { const g = vorrat.db ? vorrat.uebersicht() : null; kurz.textContent = g?.n ? `${gross(g.bytes)} · ansehen und löschen` : "Einmal Geladenes geht auch ohne Netz"; };
  function zeige() {
    fasseKurz();
    ort.hidden = !(offen && frei()); if (!stand) return; const s = stand, G = s.gelaende, L = G.frei, F = s.fluege, haelt = L.n < G.n;
    if (offen && !arbeitet) { text.textContent = wartend.length ? (wartend.length > 1 ? `${wartend.length} Flüge passen` : "Dein letzter Flug passt") + " nicht mehr auf dieses Gerät. Schaffe Platz oder sichere als Datei." : `Der Speicher auf diesem Gerät wird knapp: ${gross(s.belegt)} von ${gross(s.grenze)} belegt.${haelt ? " Geschützte Gebiete bleiben." : ""}${L.bytes >= LOHNT ? "" : " Flüge kannst du vor dem Löschen als Datei sichern."}`;
      k(ort, "gelaende").hidden = L.bytes < LOHNT; k(ort, "gelaende").textContent = `${haelt ? "Übriges Gelände" : "Gelände"} löschen (${gross(L.bytes)})`; k(ort, "buch").hidden = !F.n && !wartend.length; k(ort, "buch").textContent = wartend.length ? "Als Datei sichern" : "Flüge löschen"; }
    if (arbeitet) return;
    info.innerHTML = `${G.n ? `<b>${gross(G.bytes)} geladen.</b> Dort fliegst du ohne neue Daten, auch ganz ohne Netz. Auf der 3D-Karte ist es grün umrandet. Es bleibt, bis du es löschst; „Schützen“ nimmt ein Gebiet von „Alle löschen“ aus.` : "<b>Noch kein Gelände geladen.</b> Es kommt beim Fliegen von selbst dazu."}<br><span>${G.grund ? `Dazu ${gross(G.grund)} für Menü und 3D-Karte. ` : ""}${s.wetter?.bytes ? `Gemerktes Wetter echter Tage: ${gross(s.wetter.bytes)}, räumt sich selbst auf. ` : ""}${F.n ? `${F.n === 1 ? "1 Flug" : `${F.n} Flüge`} im Flugbuch (${gross(F.bytes)}).` : "Noch keine Flüge im Flugbuch."}${s.grenze ? ` Der Browser erlaubt bis ${gross(s.grenze)}, belegt sind ${gross(s.belegt)}.` : ""}</span>`;
    zeigeGebiete(); k(feld, "gelaende").hidden = !L.n || s.je.length < 2; k(feld, "gelaende").textContent = haelt ? `Alle übrigen löschen (${gross(L.bytes)})` : `Alle löschen (${gross(L.bytes)})`; k(feld, "buch").hidden = !F.n;
  }
  async function raeume() {
    if (arbeitet) return; arbeitet = true; const knoepfe = [...ort.querySelectorAll("button"), ...feld.querySelectorAll("button")]; for (const b of knoepfe) b.disabled = true;
    const sag = (t) => { text.textContent = t; info.textContent = t; }; sag("Gelände wird gelöscht …"); let n = 0;
    try { n = await loescheGelaende((m) => sag(`Gelände wird gelöscht … ${m} Dateien`), (g) => !behalten.has(g)); const da = wartend.length; await nachholen(); sag(`${n} Dateien gelöscht${da && !wartend.length ? ", dein Flug ist jetzt gespeichert" : ""}. ${behalten.size ? "Geschützte Gebiete sind noch da, das übrige" : "Das"} Gelände lädt beim nächsten Flug neu.`); } catch (e) { console.warn("Speicher", e); sag("Das hat nicht geklappt. Bitte lösche Flüge im Flugbuch."); }
    for (const b of knoepfe) { b.disabled = false; if (feld.contains(b) && b.closest("li")) b.disabled = true; if (ort.contains(b) && !b.matches("[data-spaeter]")) b.hidden = true; } k(ort, "spaeter").textContent = "Gut"; await messe(); setTimeout(() => { arbeitet = false; k(ort, "spaeter").textContent = "Später"; offen = !!wartend.length || knapp(stand) && !spaeter(); zeige(); }, 4000);
  }
  async function nachholen() { while (wartend.length) { await wartend[0].noch(); wartend.shift(); } }
  const zu = () => { offen = false; ort.hidden = true; if (!wartend.length) try { localStorage.setItem(MERKER, Date.now()); } catch { /* privates Fenster */ } };
  // Löschen erst beim zweiten Druck: Das Gelände ist zwar nur geladen, ohne Netz fehlt es aber, bis man wieder online war
  const sicher = (b, tu = raeume) => b.addEventListener("click", () => { if (b.dataset.sicher) { delete b.dataset.sicher; return tu(); } const alt = b.textContent; b.dataset.sicher = "1"; b.textContent = "Wirklich löschen?"; setTimeout(() => { if (b.dataset.sicher) { delete b.dataset.sicher; b.textContent = alt; } }, 4000); });
  sicher(k(ort, "gelaende")); sicher(k(feld, "gelaende")); k(ort, "spaeter").addEventListener("click", zu); k(feld, "buch").addEventListener("click", () => buch());
  k(ort, "buch").addEventListener("click", () => { if (wartend.length) { for (const w of wartend.splice(0)) w.datei(); return zu(); } zu(); buch(); });
  const klappe = feld.closest("details"); klappe?.addEventListener("toggle", () => { if (klappe.open) { info.textContent = "Wird gemessen …"; liste.replaceChildren(); messe().then(zeige); } });
  /** im Hauptmenü und nach jedem Flug: wird es eng? */
  async function pruefe() {
    await vorrat.bereit(); if (klappe?.open && !arbeitet) messe().then(zeige); else fasseKurz();
    if (arbeitet) return; if (wartend.length) { await nachholen().catch(() => {}); if (wartend.length) { offen = true; return zeige(); } }      // vielleicht hat man inzwischen Flüge gelöscht
    const e = await navigator.storage?.estimate?.().catch(() => null); if (!e?.quota || !knapp({ belegt: e.usage, grenze: e.quota }) || spaeter()) return; await messe(); offen = true; zeige(); }
  setInterval(() => { if (offen || !ort.hidden) ort.hidden = !(offen && frei()); }, 500);
  return { pruefe, messe, /** Ein Flug ließ sich nicht ablegen: noch() versucht es erneut, datei() lädt ihn herunter */ async voll(noch, datei) { wartend.push({ noch, datei }); await messe(); offen = true; zeige(); }, get stand() { return stand; }, /** ein Flug wartet noch auf Platz: jetzt nicht neu laden */ get wartet() { return wartend.length > 0; } };
}
/** Fehler, weil der Platz ausgegangen ist (und nicht etwa, weil der Browser keinen Speicher erlaubt) */
export const istVoll = (e) => /Quota/i.test(e?.name || "") || e?.code === 22;
