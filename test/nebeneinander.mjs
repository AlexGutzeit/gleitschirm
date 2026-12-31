// nebeneinander.mjs – mehrere Prüfungen gleichzeitig, so viele wie Kerne und freier Speicher hergeben.
// Aufruf: node test/nebeneinander.mjs "starts koessen" "starts grappa" "SEED=4 landen" …   (Name ohne test/ und .mjs; MB=600 Speicher je Prüfung, AUS=<Ordner> für die Protokolle)
// Nichts für Bildraten: dafür muss der Rechner frei sein.
import { spawn } from "node:child_process"; import { availableParallelism, freemem } from "node:os"; import { mkdirSync, openSync, readFileSync, closeSync } from "node:fs";
const L = process.argv.slice(2), AUS = process.env.AUS || "/tmp/gs-pruefungen", MB = +(process.env.MB || 600), hier = new URL(".", import.meta.url).pathname; mkdirSync(AUS, { recursive: true });
const frei = () => { try { return +readFileSync("/proc/meminfo", "latin1").match(/MemAvailable:\s+(\d+)/)[1] / 1024; } catch { return freemem() / 1048576; } }, voll = Math.max(1, availableParallelism() - 1);
let laeuft = 0, i = 0, schlecht = 0; const T0 = Date.now(), sek = () => ((Date.now() - T0) / 1000).toFixed(0).padStart(4);
const einer = () => {
  const text = L[i++], teile = text.split(/\s+/), umg = {}; while (/^[A-Z]+=/.test(teile[0])) { const [k, v] = teile.shift().split("="); umg[k] = v; }
  const datei = `${AUS}/${text.replace(/[^\wäöüß=-]+/gi, "_")}.txt`, fd = openSync(datei, "w"), p = spawn(process.execPath, [...process.execArgv, `${hier}${teile[0]}.mjs`, ...teile.slice(1)], { env: { ...process.env, ...umg }, stdio: ["ignore", fd, fd] }); laeuft++;
  p.on("close", (code) => { closeSync(fd); laeuft--; const z = readFileSync(datei, "utf8").trimEnd().split("\n"), fehler = z.filter((q) => /^FEHLER/.test(q)).length; if (code || fehler) schlecht++; console.log(`${sek()} s  ${code || fehler ? "FEHLER" : "ok    "} ${text}: ${z.at(-1).slice(0, 150)}`); weiter(); });
};
const weiter = () => { while (i < L.length && laeuft < voll && (!laeuft || frei() > MB * 1.5)) { einer(); if (laeuft > 1) { setTimeout(weiter, 2500); return; } } if (!laeuft && i >= L.length) { console.log(schlecht ? `${schlecht} von ${L.length} mit Fehlern` : `alle ${L.length} in Ordnung`); process.exit(schlecht ? 1 : 0); } };
weiter();
