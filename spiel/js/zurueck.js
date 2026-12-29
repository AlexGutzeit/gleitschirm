// zurueck.js – Zurück-Taste (Handy, Wischgeste, Browser): Sie bedient das Spiel, statt die Seite zu verlassen. Vorbild ist die Drachenwacht (komfort.js, 12.12.2026).
// Im Browser-Verlauf liegen bis zu SOLL zusätzliche Einträge; jeder Druck verbraucht einen (Ereignis „popstate“), und das Spiel führt stattdessen zurueck() aus.
// Chrome überspringt Einträge, die eine Seite ohne Fingertipp angelegt hat: Sie entstehen deshalb nur nach einer echten Berührung (isTrusted), je Geste einer.
// Beim Fliegen füllt jedes Loslassen den Vorrat auf. Verlassen wird die Seite nur über verlasse() – oder durch mehr als SOLL Drücke ohne jede Berührung dazwischen;
// ebenso, wenn man seit dem Öffnen noch gar nichts angetippt hat. Beides lässt der Browser nicht verhindern.
const SOLL = 4, marke = (st) => +st?.gleitschirm || 0;      // jeder Zusatzeintrag trägt seine Nummer, der Grundeintrag 0

export function installiereZurueck(zurueck) {
  let tiefe = marke(history.state), zuletzt = -1e9, geht = false;
  const lege = () => { try { history.pushState({ gleitschirm: tiefe + 1 }, ""); tiefe++; } catch { /* gesperrter Rahmen */ } };
  addEventListener("popstate", (ev) => {
    const vorher = tiefe; tiefe = marke(ev.state); if (geht || tiefe >= vorher) return;      // die Vorwärts-Taste meldet sich genauso: nichts tun
    try { zurueck(); } catch (e) { console.error("Zurück-Taste", e); }
    if (!geht && tiefe === 0) lege();      // Vorrat leer: gleich nachlegen. Ohne Tipp kann Chrome den Eintrag überspringen, schlechter als ohne ihn wird es dadurch nicht
  });
  const nachGeste = () => { const j = performance.now(); if (geht || tiefe >= SOLL || j - zuletzt < 300) return; zuletzt = j; lege(); };      // ein Tipp löst „pointerup“ und „click“ aus: trotzdem nur ein Eintrag
  for (const art of ["click", "pointerup", "keyup"]) addEventListener(art, (ev) => { if (ev.isTrusted) setTimeout(nachGeste, 0); }, true);
  return {
    get tiefe() { return tiefe; },
    /** Spiel beenden: dorthin, wo man herkam. Ein Gebietswechsel lädt die Seite neu, deshalb zählen alle Einträge dieser Seite. Gibt es kein Davor, wird das Fenster geschlossen */
    verlasse(sonst) {
      geht = true; const nav = globalThis.navigation, hier = nav?.currentEntry?.index ?? -1; let schritte = tiefe + 1;
      if (hier >= 0) { const L = nav.entries(); let i = hier; while (i > 0 && new URL(L[i - 1].url).pathname === location.pathname) i--; schritte = hier - i + 1; }
      if (history.length > schritte) history.go(-schritte); else window.close();
      setTimeout(() => { geht = false; sonst?.(); }, 1200);      // noch da: Der Browser lässt es nicht zu
    },
  };
}
