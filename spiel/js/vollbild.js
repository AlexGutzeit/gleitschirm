// vollbild.js – Vollbild an und wieder zurück zur normalen Browseransicht (Alex, 30.12.2026). Alle Knöpfe mit [data-vollbild] schalten um; kann der Browser es nicht (iPhone), verschwinden sie.
// Lädt sich die Seite neu (anderes Gebiet, neue Fassung), verlässt jeder Browser das Vollbild, und hinein darf man nur mit einer echten Berührung: Es kommt deshalb beim nächsten Tippen wieder.
const RAUS = "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5", REIN = "M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5", MERKER = "gleitschirm.vollbild", W = document.documentElement;
const da = () => document.fullscreenElement ?? document.webkitFullscreenElement ?? null;
const merke = (v) => { try { if (v) sessionStorage.setItem(MERKER, Date.now()); else sessionStorage.removeItem(MERKER); } catch { /* privates Fenster */ } };

export function installiereVollbild() {
  const knoepfe = [...document.querySelectorAll("[data-vollbild]")], geht = document.fullscreenEnabled ?? document.webkitFullscreenEnabled ?? false; for (const k of knoepfe) k.hidden = !geht; if (!geht) return { an: () => false, schalte() {} };
  let weg = -1e9, nochmal = false, gewollt = false;
  const zeige = () => { const an = !!da(), t = an ? "Zurück zur normalen Browseransicht" : "Vollbild"; document.body.classList.toggle("vollbild", an); for (const k of knoepfe) { k.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${an ? REIN : RAUS}"/></svg>`; k.title = t; k.setAttribute("aria-label", t); } };
  async function hinein() {
    nochmal = false; await (W.requestFullscreen ? W.requestFullscreen({ navigationUI: "hide" }) : W.webkitRequestFullscreen?.());
    // Esc öffnet im Flug die Karte. Im Vollbild würde der Browser die Taste sonst selbst nehmen; wer sie lange hält, kommt trotzdem immer hinaus
    navigator.keyboard?.lock?.(["Escape"])?.catch?.(() => {});
  }
  const hinaus = () => { gewollt = true; navigator.keyboard?.unlock?.(); return document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen?.(); };
  const schalte = () => Promise.resolve(da() ? hinaus() : hinein()).catch((e) => console.info("Vollbild", e.message));
  for (const k of knoepfe) k.addEventListener("click", () => { nochmal = false; schalte(); k.blur(); });      // ohne blur löste die Leertaste (Hände hoch) den Knopf gleich noch einmal aus
  for (const art of ["fullscreenchange", "webkitfullscreenchange"]) document.addEventListener(art, () => { if (!da()) { weg = gewollt ? -1e9 : performance.now(); gewollt = false; } zeige(); });
  // Nur wenn die Seite im Vollbild neu geladen wurde (und nicht, wenn man irgendwann später zurückkommt)
  addEventListener("pagehide", () => merke(!!da() || performance.now() - weg < 400)); try { nochmal = Date.now() - +(sessionStorage.getItem(MERKER) || 0) < 30000; } catch { /* privates Fenster */ } merke(false);
  if (nochmal) { const wieder = (e) => { if (!nochmal) return ab(); if (!e.isTrusted || e.target.closest?.("[data-vollbild], select")) return; ab(); hinein().catch(() => {}); }, ab = () => { nochmal = false; for (const art of ["pointerup", "keydown"]) removeEventListener(art, wieder, true); }; for (const art of ["pointerup", "keydown"]) addEventListener(art, wieder, true); }
  zeige(); return { an: () => !!da(), schalte };
}
