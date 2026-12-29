// netz.mjs – Lagen packen und nachführen: Wie genau und wie ruhig sieht man einen kreisenden Schirm über eine schlechte Leitung? Aufruf: node test/netz.mjs
import { schreibe, lies, Mitpiloten, EINTRAG } from "../spiel/js/netz/mitpiloten.js";
import { schirmFuer } from "../spiel/js/kern/mitflieger.js";
import { startZustand } from "../spiel/js/kern/flugmodell.js";
import { qAchse, qMul, v } from "../spiel/js/kern/mathe.js";
let schlecht = 0; const pruefe = (ok, was) => { console.log(ok ? "  ok  " : "FEHLER", was); if (!ok) schlecht++; };
const S = schirmFuer("epsilon"), z = startZustand(S, { x: -12345.67, y: 2345.6, z: 54321.09 }, 77); z.bL = 0.4; z.bR = 0.1; z.ws = -0.5; z.bar = 0.3; z.pilot.nick = 0.2; z.pilot.gier = -0.6; for (let i = 0; i < 5; i++) z.f[i] = 0.3;
{ const d = new DataView(new ArrayBuffer(EINTRAG)); schreibe(d, 0, 5 * 32 + 3, 1234560, S, z, { v: { x: 9.87, y: -1.2, z: 3.3 }, steigen: 2.3, kurbelt: true }); const l = lies(d, 0, 1234700);
  pruefe(l.nr === 163 && Math.abs(l.t - 1234560) < 11 && Math.abs(l.x - z.p.x) < 0.01 && Math.abs(l.z - z.p.z) < 0.01 && Math.abs(l.vx - 9.87) < 0.01 && Math.abs(l.q[1] - z.qq.y) < 1e-4 && Math.abs(l.bL - 0.4) < 0.01 && Math.abs(l.ws + 0.5) < 0.01 && Math.abs(l.fL - 0.3) < 0.01 && l.fR === 1 && Math.abs(l.gier + 0.6) < 0.03 && l.steigen === 2.3 && l.kurbelt && !l.gelandet, "hin und zurück gleich"); }
// Kreis mit 40 m Radius, 10 m/s, 2 m/s steigen; Meldungen alle `takt` ms mit schwankender Laufzeit und Ausfällen
const R = 40, W = 10 / R, ort = (t) => ({ x: R * Math.cos(W * t), y: 1000 + 2 * t, z: R * Math.sin(W * t) }), fahrt = (t) => ({ x: -R * W * Math.sin(W * t), y: 2, z: R * W * Math.cos(W * t) });
for (const [name, takt, laufzeit, jitter, verlust, grenze, ruck] of [["nah, gute Leitung", 100, 40, 20, 0, 0.15, 1], ["nah, Handynetz", 100, 120, 150, 0.1, 0.5, 2.5], ["bis 4 km", 300, 60, 60, 0.02, 0.4, 1.5], ["fern", 1000, 60, 60, 0.02, 3, 5]]) {
  const M = new Mitpiloten(); M.melde({ nr: 32, schirm: "epsilon", bot: false, name: "Anna", farben: {}, helm: 0.2, jacke: 1 }); const post = []; let saat = 5; const zz = () => (saat = saat * 16807 % 2147483647) / 2147483647; let naechste = 0, fehler = 0, sprung = 0, alt = null, verzug = 0, n = 0, ankunft = 0;
  for (let ms = 1e6; ms < 1e6 + 60000; ms += 1000 / 60) {
    if (ms >= 1e6 + naechste) { naechste += takt; if (zz() > verlust) { const t = ms / 1000, d = new DataView(new ArrayBuffer(2 + EINTRAG)); d.setUint8(0, 1); d.setUint8(1, 1); Object.assign(z.p, ort(t)); z.qq = qAchse(v(0, 1, 0), -W * t); schreibe(d, 2, 32, ms, S, z, { v: fahrt(t), steigen: 2 }); ankunft = Math.max(ankunft, ms + laufzeit + jitter * zz()); post.push([ankunft, d]); } }
    while (post.length && post[0][0] <= ms) M.nimm(post.shift()[1], ms);
    M.stelle(ms, 1 / 60); const a = M.alle[0]; if (!a || ms < 1e6 + 8000) continue; const soll = ort(a.zeit / 1000), e = Math.hypot(a.p.x - soll.x, a.p.y - soll.y, a.p.z - soll.z); fehler = Math.max(fehler, e); verzug += ms - a.zeit; n++;
    if (alt) sprung = Math.max(sprung, Math.abs(Math.hypot(a.p.x - alt.x, a.p.y - alt.y, a.p.z - alt.z) * 60 - Math.hypot(10, 2))); alt = { ...a.p };
  }
  pruefe(fehler < grenze && sprung < ruck, `${name}: höchstens ${fehler.toFixed(2)} m neben der Bahn, ${(verzug / n).toFixed(0)} ms zurück, Tempo schwankt um höchstens ${sprung.toFixed(1)} m/s, dreht ${M.alle[0].dreht.toFixed(0)}°/s (wahr ${(W * 57.2958).toFixed(0)})`);
  M.stelle(1e6 + 70000, 0.1); pruefe(M.alle.length === 0, "  verstummt → verschwindet");
}
{ // Verhängt und am Rettungsschirm: zwei Bits in den Merkmalen
  const M = new Mitpiloten(); M.melde({ nr: 32, schirm: "codexL", bot: false, name: "Anna", farben: {}, helm: 0.2, jacke: 1 }); const S = M.nach.get(32).S, z = startZustand(S, { x: 5, y: 1000, z: 5 }, 0); z.verhaengt = {}; z.rettung = { offen: 1 };
  for (let k = 0; k < 30; k++) { const d = new DataView(new ArrayBuffer(2 + EINTRAG)); d.setUint8(0, 1); d.setUint8(1, 1); schreibe(d, 2, 32, 1e6 + 100 * k, S, z, { v: v(0, -5, 0) }); M.nimm(d, 1e6 + 100 * k + 50); M.stelle(1e6 + 100 * k + 60, 0.1); }
  const a = M.alle[0]; pruefe(a.z.verhaengt === true && a.z.rettung?.offen === 1 && Math.abs(a.z.rettung.p.y - a.p.y - 7.1) < 0.01, "verhängt und Rettungsschirm kommen an"); z.verhaengt = null; z.rettung = null; const d = new DataView(new ArrayBuffer(2 + EINTRAG)); d.setUint8(0, 1); d.setUint8(1, 1); schreibe(d, 2, 32, 1e6 + 3100, S, z, { v: v(0, -5, 0) }); M.nimm(d, 1e6 + 3150); for (let k = 0; k < 6; k++) M.stelle(1e6 + 3160 + 100 * k, 0.1); pruefe(!a.z.verhaengt && !a.z.rettung, "und verschwinden wieder");
}
console.log(schlecht ? `${schlecht} Fehler` : "alles gut"); process.exit(schlecht ? 1 : 0);
