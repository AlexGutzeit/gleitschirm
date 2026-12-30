// stoerung.js – was ein Pilot tut, wenn die Kappe klappt, abreißt oder sich verhängt. Für Autopilot und Mitflieger, ohne three.js.
//   Dazu klapperArt(): Front- oder Seitenklapper, für die Meldung im Flug.
//   fange(S, z, ein, F, dt, agl): ein = was er sonst gerade steuern würde, F = sein Gedächtnis ({}, bleibt über den Flug), agl = Höhe über Grund (m).
//   Rückgabe: Steuerung für schritt(), solange etwas zu retten ist, sonst null. retter: true = er zieht den Rettungsschirm.
// Reihenfolge wie im Sicherheitstraining: Kurs halten (Gewicht und dosierte Bremse auf der offenen Seite), dann öffnen (pumpen, Stabiloleine). Beim Abriss
// Hände hoch, das Vorschießen abfangen. Dreht oder fällt es zu lange weiter, oder ist der Boden nah: Rettungsschirm. Er merkt nur, was man am Schirm spürt
// und sieht (Lage, Drehung, Druck in den Bremsen, Kappe), und braucht F.verzug Sekunden, bis er handelt [A].
import { klemme, glatt, lageWinkel, dreh } from "./mathe.js";

export function fange(S, z, ein, F, dt, agl = 999) {
  if (z.rettung || !z._ohrHalt) return null;      // _ohrHalt fehlt vor dem ersten Rechenschritt
  let l = 0, r = 0, halb = 0, aL = 0, aR = 0, oL = 1e-9, oR = 1e-9;
  for (let i = 0; i < S.N; i++) { const s = S.stuecke[i], f = z.f[i], zu = Math.max(0, 1 - f - z._ohrHalt[i]) * s.S; if (s.seite < 0) { l += zu; halb += s.S; aL += z.abriss[i] * f * s.S; oL += f * s.S; } else { r += zu; aR += z.abriss[i] * f * s.S; oR += f * s.S; } }
  l /= halb; r /= halb; aL /= oL; aR /= oR;
  const W = z.krawatte, abriss = (aL * oL + aR * oR) / (oL + oR), gewollt = z.bStall > 0.02 || z.ohren > 0.02 && !W, sinken = -dreh(z.qq, z.vb).y, gier = Math.abs(z.om.y);
  const klapper = Math.max(l, r) > 0.22, gerissen = abriss > 0.4 && !gewollt, wild = klapper || gerissen || W;
  // Wie lange fliegt der Schirm schon nicht mehr, sondern fällt oder kreiselt? Ruhige Abschnitte zählen zurück.
  const schlimm = !gewollt && (sinken > 9 || gier > 1.7 && sinken > 5 || wild && sinken > 5.5 || Math.abs(z.pilot.gier) > 2.5 && sinken > 4);
  F.schlimm = klemme((F.schlimm || 0) + (schlimm ? dt : -1.5 * dt), 0, 20);
  F.seit = wild ? (F.seit || 0) + dt : 0; F.ruhe = wild ? 0 : (F.ruhe ?? 9) + dt;
  // Entscheidung nach der Zeit, die bis zum Boden bleibt: Der Retter braucht rund 60 m
  const bleibt = (agl - 60) / Math.max(1, sinken), geduld = agl < 80 ? 1 : klemme(1 + (agl - 80) * 0.016 + Math.max(0, bleibt) * 0.12, 1, 7);
  if (F.schlimm > geduld && schlimm) { F.retter = true; return { bremseL: 0, bremseR: 0, gewicht: 0, beschleuniger: 0, retter: true }; }
  const nick = lageWinkel(z.qq).nick ?? 0, schiesst = nick < -14 && z.om.x < -0.25;
  if (!wild) {
    // Danach noch das Vorschießen abfangen, dann fliegt er normal weiter
    if (F.ruhe < 3 && F.war && schiesst) return { ...ein, bremseL: 0.45, bremseR: 0.45, beschleuniger: 0, ohren: 0 };
    if (F.ruhe > 3) F.war = false; return null;
  }
  if (gewollt || F.seit < (F.verzug ?? 0.6) && !F.war) return F.seit < 0.25 ? null : { ...ein, beschleuniger: 0 };
  F.war = true;
  if (gerissen && !W) { const fang = schiesst ? 0.45 : 0; return { bremseL: fang, bremseR: fang, gewicht: 0, beschleuniger: 0 }; }      // Hände hoch, bis die Strömung wieder anliegt
  if (!W && Math.min(l, r) > 0.22 && Math.abs(l - r) < 0.25) { const zug = F.seit < 1.6 ? 0.35 : 0.1; return { bremseL: zug, bremseR: zug, gewicht: 0, beschleuniger: 0 }; }      // Frontklapper: kurzer Impuls, dann Hände hoch
  const s = W ? W.seite : l > r ? -1 : 1, hin = -s * z.om.y, offen = s < 0 ? aR : aL, breit = W ? W.breite : Math.max(l, r) * 0.6;
  // Gegenbremse: so viel, dass die Drehung steht; meldet die offene Seite den nahenden Abriss (weicher Druck), sofort nachlassen
  const gegen = klemme(0.12 + 0.5 * breit + 0.35 * klemme(hin, -0.4, 0.8), 0, W ? 0.45 : 0.4) * (1 - 0.8 * glatt(0.12, 0.4, offen));
  F.takt = (F.takt || 0) + dt; const pumpt = F.seit > 1.4 && hin < 0.5 && !W ? Math.max(0, Math.sin(F.takt * 2 * Math.PI / 1.1)) * 0.65 : 0;
  const raus = { gewicht: -s, beschleuniger: 0, bremseL: s < 0 ? pumpt : gegen, bremseR: s < 0 ? gegen : pumpt }; if (W && F.seit > 1.2) raus.ohren = 1;
  return raus;
}

/**
 * Welche Art Klapper ist das? Für die Meldung im Flug. F = Gedächtnis ({}): Entschieden wird im ersten Drittel einer Sekunde, danach bleibt es dabei, bis
 * die Kappe wieder steht (sonst wechselte die Meldung beim Aufgehen oder bei einem Gegenklapper). Gewollt angelegte Ohren zählen nicht.
 * Rückgabe: "" (keiner), "front" (beide Seiten ähnlich weit, die Mitte am meisten), "beide" (nur beide Enden), "links" oder "rechts".
 */
export function klapperArt(S, z, F) {
  if (!z._ohrHalt || !(z.geklappt - (z.ohrNach ? 0.3 : 0) > (F.art ? 0.06 : 0.12))) { F.art = ""; return ""; }
  if (F.art && z.t - F.von > 0.35) return F.art;
  let l = 0, r = 0, mitte = 0, breit = 0, ganz = 0;
  for (let i = 0; i < S.N; i++) { const s = S.stuecke[i], zu = Math.max(0, 1 - z.f[i] - z._ohrHalt[i]) * s.S; ganz += s.S; if (s.seite < 0) l += zu; else r += zu; if (Math.abs(s.u) < 0.35) { mitte += zu; breit += s.S; } }
  if (!F.art) F.von = z.t;
  return F.art = Math.abs(l - r) > 0.4 * Math.max(l, r) ? (l > r ? "links" : "rechts") : mitte / breit > 0.8 * (l + r) / ganz ? "front" : "beide";
}
