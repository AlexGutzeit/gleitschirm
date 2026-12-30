// aktuell.js – merkt, dass auf dem Server eine neue Fassung liegt, und lädt sie, ohne dass etwas verloren geht (Alex, 30.12.2026).
// Warum nötig: Die installierte App bleibt am Handy im Hintergrund am Leben. Beim Zurückwechseln läuft die alte Seite weiter, bis man sie ganz schließt.
// Erkannt wird es an fassung.json: Das Einspielen schreibt sie als Letztes, also erst, wenn alle Dateien liegen. Ohne diese Datei (eigener Rechner, fremder Server)
// wird nur einmal gefragt und alles ruht: Das Spiel braucht dafür keinen bestimmten Server. Es entscheidet auch selbst, denn nur das Spiel weiß sicher, wann Neuladen nichts kostet.
// Im Hauptmenü läuft ein kurzer Zähler, dann lädt sich die Seite neu; jede Eingabe schiebt ihn auf. Im Flug steht nur ein Hinweis da, geladen wird danach.
import { merkeHeim } from "./zurueck.js";
const ALLE = 4 * 60000, MINDESTENS = 20000, ZAEHLER = 6, NACH_EINGABE = 20, MERKER = "gleitschirm.geladenFuer";

/** ort: Element der Einblendung · frei(): "ja" (Hauptmenü, nichts läuft) | "karte" (3D-Karte offen: zeigen, nicht von selbst laden) | "warten" (anderes offen) | "runde" (nur auf Knopfdruck) | "flug"
 *  vorher(): sichert alles, darf warten · imFlug(): einmaliger Hinweis während des Flugs */
export function installiereAktuell({ ort, frei, vorher, imFlug, hole = holeFassung, lade = () => location.reload() }) {
  window.eigeneAktualisierung = true;      // Zeichen für eine Seite drumherum, die selbst auf Neues achtet: Dieses Spiel kümmert sich allein
  let meine = null, neue = null, gefragt = -1e9, bis = 0, gesagt = false, zu = false, geht = false, aus = false, uhr = 0; const text = ort.querySelector("b"), jetzt = ort.querySelector("[data-jetzt]"), spaeter = ort.querySelector("[data-spaeter]");
  const schon = () => { try { return sessionStorage.getItem(MERKER); } catch { return null; } };
  async function frage() {
    if (aus || neue || document.hidden || performance.now() - gefragt < MINDESTENS) return; gefragt = performance.now();
    const f = await hole(); if (f === false && meine === null) { clearInterval(uhr); aus = true; } if (!f) return; if (meine === null) meine = f; else if (f !== meine) { neue = f; bis = performance.now() + ZAEHLER * 1000; zeige(); }
  }
  async function los() {
    if (geht) return; geht = true; text.textContent = "Neue Fassung wird geladen …"; ort.hidden = false; jetzt.hidden = spaeter.hidden = true;
    try { sessionStorage.setItem(MERKER, neue); } catch { /* privates Fenster */ }
    await Promise.race([Promise.resolve().then(vorher).catch((e) => console.warn("Aktualisierung", e)), new Promise((r) => setTimeout(r, 4000))]); lade();      // höchstens 4 s aufs Sichern warten
  }
  function zeige() {
    if (!neue || geht) return; const lage = frei();
    if (lage === "flug") { ort.hidden = true; if (!gesagt) { gesagt = true; imFlug(); } bis = performance.now() + ZAEHLER * 1000; return; }
    if (lage === "warten") { ort.hidden = true; bis = Math.max(bis, performance.now() + ZAEHLER * 1000); return; }
    if (zu) return void (ort.hidden = true);
    // Von selbst nur einmal je Fassung: Kommt bei schlechtem Netz trotz Neuladen noch die alte Seite, soll sie sich nicht im Kreis laden
    const selbst = lage === "ja" && schon() !== neue, rest = Math.ceil((bis - performance.now()) / 1000); if (selbst && rest <= 0) return void los();
    ort.hidden = false; text.textContent = selbst ? `Neue Fassung verfügbar, wird in ${rest} s geladen` : lage === "runde" ? "Neue Fassung verfügbar. Du kommst danach in die Runde zurück." : "Neue Fassung verfügbar";
  }
  jetzt.addEventListener("click", los); spaeter.addEventListener("click", () => { zu = true; ort.hidden = true; });
  // Wer gerade etwas einstellt, wird nicht unterbrochen
  const eingabe = (e) => { if (neue && !ort.contains(e.target)) bis = Math.max(bis, performance.now() + NACH_EINGABE * 1000); }; for (const art of ["pointerdown", "keydown", "input", "wheel"]) addEventListener(art, eingabe, { capture: true, passive: true });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { bis = Math.max(bis, performance.now() + ZAEHLER * 1000); frage(); } }); addEventListener("online", frage);
  uhr = setInterval(frage, ALLE); setInterval(zeige, 500); frage();
  return { frage: () => { gefragt = -1e9; return frage(); }, /** nach einem Flug: „Später“ gilt nur bis hierhin */ wieder() { zu = false; }, get neue() { return neue; }, get meine() { return meine; } };
}
/** Kennung · false: gibt es hier nicht · null: gerade nicht zu erreichen. Wer das Spiel anbietet, kann daneben „heim“ eintragen: wohin „Beenden“ führt (zurueck.js) */
async function holeFassung() {
  try { const a = await fetch("fassung.json", { cache: "no-store" }); if (a.status === 404 || a.status === 204) { merkeHeim(null); return false; } if (!a.ok) return null; const d = await a.json(); merkeHeim(d.heim); return d.fassung || null; } catch { return null; }
}
