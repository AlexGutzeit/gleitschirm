// rauschen.mjs – läuft jedes Dauergeräusch ohne Loch und ohne hörbare Naht? Der Ton wird im Browser in den Speicher statt auf den Lautsprecher gerechnet (OfflineAudioContext)
// und in 40-ms-Stücken gemessen. Aufruf (mit Speichergrenze): node test/rauschen.mjs [adresse]       TON=/pfad/ton.js: stattdessen eine ältere Fassung messen
import fs from "node:fs";
import { chromium } from "playwright";
const url = process.argv[2] || "http://127.0.0.1:8765/", b = await chromium.launch(), s = await b.newPage(); let schlecht = 0;
if (process.env.TON) await s.route("**/js/ton.js*", (r) => r.fulfill({ contentType: "text/javascript", body: fs.readFileSync(process.env.TON, "utf8").replaceAll('"./kern/', '"/js/kern/') }));
await s.route("**/leer.html", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><title>Ton</title>" })); await s.goto(new URL("leer.html", url).href);
const erg = await s.evaluate(async () => {
  const { Ton, nahtlos } = await import(new URL("js/ton.js", location.href).href), SR = 48000, SEK = 30, aus = {}, W = Math.round(0.04 * SR);
  const miss = (d) => { const e = []; for (let i = W * 25; i + W <= d.length; i += W) { let q = 0; for (let k = 0; k < W; k++) q += d[i + k] ** 2; e.push(Math.sqrt(q / W)); } const o = [...e].sort((x, y) => x - y), m = o[o.length >> 1], loch = e.map((v, i) => [v / m, 1 + i * 0.04]).filter((v) => v[0] < 0.3); return { leisestes: +(o[0] / m).toFixed(2), loecher: loch.length, bei: loch.filter((v, i) => !i || v[1] - loch[i - 1][1] > 0.1).map((v) => +v[1].toFixed(1)) }; };
  for (const [name, regler] of [["Fahrtwind tief", "grollG"], ["Fahrtwind hell", "zischG"], ["Blätter", "blattG"], ["Bach", "flussG"], ["Regen", "regenG"], ["Tropfen", "prassG"], ["Flattern", "flatG"]]) {
    let C = null; window.AudioContext = window.webkitAudioContext = function () { return C = new OfflineAudioContext(1, SR * SEK, SR); }; const T = new Ton(); T.baue(); T.haupt.gain.value = 0.9; T[regler].gain.value = regler === "grollG" ? 1 : 0.4; aus[name] = miss((await C.startRendering()).getChannelData(0));
  }
  for (const n of ["feuerstrahl", "wasserstrahl"]) for (const [wie, f] of [["roh", (c, x) => x], ["nahtlos", nahtlos]]) { if (!f) continue; const C = new OfflineAudioContext(1, SR * SEK, SR), a = await fetch(new URL(`modelle/drache/klang/${n}.mp3`, location.href)); if (!a.ok) continue; const q = C.createBufferSource(); q.buffer = f(C, await C.decodeAudioData(await a.arrayBuffer())); q.loop = true; q.connect(C.destination); q.start(); aus[`${n} ${wie}`] = miss((await C.startRendering()).getChannelData(0)); }
  return aus;
});
for (const [n, v] of Object.entries(erg)) { const roh = / roh$/.test(n), ok = v.loecher === 0; if (!ok && !roh) schlecht++; console.log(`${ok ? "ok    " : roh ? "(roh) " : "FEHLER"} ${n.padEnd(22)} leisestes Stück ${v.leisestes} vom Üblichen, Löcher ${v.loecher}${v.bei.length ? ` bei ${v.bei.join(", ")} s` : ""}`); }
console.log(schlecht ? `${schlecht} FEHLER` : "ALLES GUT"); await b.close(); process.exit(schlecht ? 1 : 0);
