// arbeiter.js – rechnet das Strömungsfeld im Hintergrund, damit das Bild nicht stockt. Eingabe und Ergebnis siehe feld.js.
import { rechneFeld, rechneFern } from "./feld.js";

// Liegt das neue Gitter genau auf dem letzten, startet die Druckgleichung mit dessen Lösung: ein Drittel der Runden reicht (spart Akku).
// Nicht in gemeinsamen Runden (E.frisch): Dort muss dasselbe Feld auf jedem Rechner gleich herauskommen, egal, was er davor gerechnet hat. E.knapp: nur die Bärte zurück, ohne die großen Gitter
let letzte = null;
onmessage = (ev) => {
  const { nr, E } = ev.data;
  try {
    if (E.fern === true) { const f = rechneFern(E); return postMessage({ nr, f }, [f.U.buffer, f.W.buffer, f.S.buffer]); }
    if (!E.frisch && letzte && letzte.x0 === E.x0 && letzte.z0 === E.z0 && letzte.n === E.n) { E.lam = letzte.lam; E.rundenWarm = 24; }
    const f = rechneFeld(E); letzte = { x0: E.x0, z0: E.z0, n: E.n, lam: f.lam }; delete f.lam;
    if (E.knapp) for (const k of ["U", "V", "W", "HX", "HZ", "HD", "hm", "lee", "leeV", "leeS", "waerme", "sonnig"]) f[k] = new Float32Array(0);
    const weg = [f.U.buffer, f.V.buffer, f.W.buffer, f.HX.buffer, f.HZ.buffer, f.HD.buffer, f.hm.buffer, f.lee.buffer, f.leeV.buffer, f.leeS.buffer, f.waerme.buffer, f.sonnig.buffer];
    for (const b of f.baerte) weg.push(b.V.buffer, b.R.buffer, b.wk.buffer, b.cx.buffer, b.cz.buffer);
    postMessage({ nr, f }, weg);
  } catch (e) { postMessage({ nr, fehler: `${e.message}\n${e.stack}` }); }
};
