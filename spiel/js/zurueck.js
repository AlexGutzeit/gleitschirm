// zurueck.js – Zurück-Taste (Handy, Wischgeste, Browser): Sie bedient das Spiel, statt die Seite zu verlassen. Vorbild ist die Drachenwacht (komfort.js, 12.12.2026).
// Im Browser-Verlauf liegen bis zu SOLL zusätzliche Einträge; jeder Druck verbraucht einen (Ereignis „popstate“), und das Spiel führt stattdessen zurueck() aus.
// Chrome überspringt Einträge, die eine Seite ohne Fingertipp angelegt hat: Sie entstehen deshalb nur nach einer echten Berührung (isTrusted), je Geste einer.
// Beim Fliegen füllt jedes Loslassen den Vorrat auf. Verlassen wird die Seite nur über verlasse() – oder durch mehr als SOLL Drücke ohne jede Berührung dazwischen;
// ebenso, wenn man seit dem Öffnen noch gar nichts angetippt hat. Beides lässt der Browser nicht verhindern.
//
// Beenden (Alex, 30.12.2026) braucht keinen bestimmten Server. Der Reihe nach: 1. die Übersicht, die der Anbieter in fassung.json eingetragen hat ("heim": "/" oder
// {"adresse": "/", "name": "App-Übersicht"}), 2. die Seite, von der man kam, 3. das Fenster schließen – das erlauben Browser nur, wenn es nichts anderes gezeigt hat –,
// 4. bleibt alles beim Alten: ein ruhiger Schlussbildschirm (haupt.js).
const SOLL = 4, marke = (st) => +st?.gleitschirm || 0;      // jeder Zusatzeintrag trägt seine Nummer, der Grundeintrag 0

const HEIM = "gleitschirm.heim";
/** Eintrag des Anbieters merken, damit „Beenden“ auch ohne Netz weiß, wohin. null: es gibt keinen */
export function merkeHeim(h) { try { if (h) localStorage.setItem(HEIM, JSON.stringify(typeof h === "string" ? { adresse: h } : h)); else localStorage.removeItem(HEIM); } catch { /* privates Fenster */ } }
/** { adresse, name } oder null; nur http(s), nie das Spiel selbst */
export function heim() {
  try { const h = JSON.parse(localStorage.getItem(HEIM)); if (!h?.adresse) return null; const u = new URL(h.adresse, location.href); return /^https?:$/.test(u.protocol) && !(u.origin === location.origin && u.pathname === location.pathname) ? { adresse: u.href, name: String(h.name || "Übersicht").slice(0, 40) } : null; } catch { return null; }
}

export function installiereZurueck(zurueck, beiRueckkehr) {
  let tiefe = marke(history.state), zuletzt = -1e9, geht = false, warte = 0;
  // Der Browser hebt verlassene Seiten im Ganzen auf: Kommt man mit „Vorwärts“ zurück, ist das Spiel wieder da wie vorher
  addEventListener("pagehide", () => clearTimeout(warte)); addEventListener("pageshow", (ev) => { if (ev.persisted) { geht = false; tiefe = marke(history.state); beiRueckkehr?.(); } });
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
    /** Spiel beenden (Reihenfolge siehe oben). Ein Gebietswechsel lädt die Seite neu, deshalb zählen alle Einträge dieser Seite. sonst(): der Browser lässt nichts davon zu */
    verlasse(sonst) {
      geht = true; const ziel = heim(), nav = globalThis.navigation, hier = nav?.currentEntry?.index ?? -1; let schritte = tiefe + 1, davor = null;
      if (hier >= 0) { const L = nav.entries(); let i = hier; while (i > 0 && new URL(L[i - 1].url).pathname === location.pathname) i--; schritte = hier - i + 1; davor = i > 0 ? L[i - 1].url : null; }
      // Kam man von der Übersicht, geht es im Verlauf zurück; sonst wird sie anstelle des Spiels geöffnet
      if (ziel && davor?.split("#")[0] !== ziel.adresse.split("#")[0]) location.replace(ziel.adresse); else if (history.length > schritte) history.go(-schritte); else window.close();
      warte = setTimeout(() => { geht = false; sonst?.(); }, 1500);
    },
  };
}
