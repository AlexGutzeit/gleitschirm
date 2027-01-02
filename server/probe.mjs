// probe.mjs – prüft den Rundendienst mit nachgestellten Browsern: node probe.mjs
import { spawn } from "node:child_process";
import WebSocket from "ws";
const PORT = 8799, warte = (ms) => new Promise((r) => setTimeout(r, ms)); let schlecht = 0;
const pruefe = (ok, was) => { console.log(ok ? "  ok  " : "FEHLER", was); if (!ok) schlecht++; };
const dienst = spawn(process.execPath, ["rundendienst.mjs"], { cwd: import.meta.dirname, env: { ...process.env, PORT, GS_GNADE: "3", GS_LEER: "4", GS_HERZ: "1000", GS_HERKUNFT: "http://gut" }, stdio: ["ignore", "pipe", "inherit"] });
await new Promise((r) => dienst.stdout.once("data", r));
class B {                                                      // ein nachgestellter Browser
  constructor(origin = "http://gut", port = PORT) { this.post = []; this.lagen = []; this.wolken = []; this.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin }); this.ws.on("message", (d, b) => { if (b && d[0] === 3) this.wolken.push(d); else if (b) for (let o = 2; o < d.length; o += 40) this.lagen.push({ nr: d.readUInt16LE(o), x: d.readInt32LE(o + 4) / 100, t: Date.now() }); else this.post.push(JSON.parse(d)); }); this.ws.on("close", (c) => { this.zu = c; }); this.ws.on("error", (e) => { this.err = e.message; }); }
  auf() { return new Promise((r) => { this.ws.on("open", () => r(true)); this.ws.on("error", () => r(false)); }); }
  s(o) { this.ws.send(JSON.stringify(o)); }
  async hol(t, ms = 1500) { for (let i = 0; i < ms / 20; i++) { const k = this.post.findIndex((n) => n.t === t); if (k >= 0) return this.post.splice(k, 1)[0]; await warte(20); } return null; }
  liste(i, j, stufe, zahl = 1, lang = 16 + zahl * 156, art = 0) { const b = Buffer.alloc(lang); b[0] = 3; b[1] = art; b.writeUInt16LE(stufe, 2); b.writeInt16LE(i, 4); b.writeInt16LE(j, 6); b.writeUInt16LE(zahl, 12); if (lang > 20) b.writeUInt32LE(i * 100 + j, 16); this.ws.send(b); }
  lage(nr, x, z = 0) { const b = Buffer.alloc(42); b[0] = 1; b[1] = 1; b.writeUInt16LE(nr, 2); b.writeInt32LE(x * 100, 6); b.writeInt32LE(z * 100, 14); this.ws.send(b); }
}
const W = { monat: 5, zeit: 13, wind: 8, thermik: 1, windaus: "auto", windgrad: 315 }, F = (k) => ({ k, schirm: "codex", bot: k > 0, farben: { a: 1, b: 2, c: 3, muster: 1 }, helm: 0.4, jacke: 2 });
try {
  const fremd = new B("http://boese"); pruefe(!(await fremd.auf()), "fremde Herkunft wird abgewiesen");
  const a = new B(), b = new B(), c = new B(); await Promise.all([a.auf(), b.auf(), c.auf()]);
  a.s({ t: "liste", v: 2 }); pruefe((await a.hol("runden"))?.liste.length === 0, "leere Liste"); a.s({ t: "liste", v: 99 }); pruefe((await a.hol("fehler"))?.neuladen, "alte Fassung wird erkannt");
  b.s({ t: "liste" }); await b.hol("runden");
  a.s({ t: "erstelle", name: "  <b>Anna</b>\u202e ", gebiet: "koessen", ort: "Unterberghorn", wetter: { ...W, wind: 500 }, bots: 12, kraft: 2 });
  const A = await a.hol("drin"); pruefe(A && A.name === "bAnna/b" && A.runde.wetter.wind === 60 && A.leiter === 0 && A.liste.length === 1, `Runde eröffnet, Name gesäubert, Wetter begrenzt (${A?.name}, ${A?.runde.wetter.wind})`);
  const l = await b.hol("runden"); pruefe(l?.liste.length === 1 && l.liste[0].piloten === 1, "neue Runde erscheint von selbst in der Liste");
  a.s({ t: "flieger", neu: [F(0)] }); const an = []; for (let i = 0; i < 3; i++) an.push((await a.hol("anteil", 300))?.bots); pruefe(an.includes(12), `alle Bots beim Ersten (${an})`);
  b.s({ t: "anfragen", runde: A.runde.id, name: "Bert", kraft: 1 }); pruefe(await b.hol("warte"), "Anfrage wartet"); const q = await a.hol("anfrage"); pruefe(q?.name === "Bert", "Leiter sieht die Anfrage");
  b.s({ t: "antwort", id: q.id, ja: true }); await warte(100); pruefe(!b.post.some((n) => n.t === "drin"), "selbst annehmen geht nicht");
  a.s({ t: "antwort", id: q.id, ja: true }); const Bd = await b.hol("drin"); pruefe(Bd?.du === 1 && Bd.flieger.length === 1 && Bd.runde.seed === A.runde.seed, "angenommen, sieht schon fliegende Schirme und dieselbe Luftkennung");
  b.s({ t: "flieger", neu: [F(0), F(1), { ...F(2), bot: false }] }); await warte(150); pruefe(a.post.filter((n) => n.t === "flieger").length === 2, "Schirme angemeldet, falsche verworfen"); const aA = a.post.filter((n) => n.t === "anteil").at(-1), bA = b.post.filter((n) => n.t === "anteil").at(-1); pruefe(aA?.bots === 8 && bA?.bots === 4, `Bots nach Kraft geteilt (${aA?.bots}/${bA?.bots})`);
  a.s({ t: "baerte", neu: [[5, 1, 2, 3, 0, 0, 700], ["x", 1, 2, 3, 0, 0, 700], [6, 1e9, 2, 3, 0, 0, 700], [7, 1, 2, 3]] }); await warte(80); b.s({ t: "baerte", neu: [[5, 9, 9, 9, 0, 1, 800]] }); await warte(80); const bb = b.post.filter((n) => n.t === "baerte").flatMap((n) => n.neu); pruefe(bb.length === 2 && bb[1][6] === 700 && !a.post.some((n) => n.t === "baerte"), "erste Bartmeldung gilt, der Zweite bekommt sie zurück, Unsinn verworfen");
  pruefe(bb[0][7] === 15, "eine Ablösestelle gilt 15 Zeitstufen"); b.s({ t: "halten", ids: [5, 99], bis: 40 }); b.s({ t: "halten", ids: [5, 99, "x"], bis: 16 }); b.s({ t: "halten", ids: [5], bis: 16 }); await warte(80); const ha = a.post.filter((n) => n.t === "halten"), hb = b.post.filter((n) => n.t === "halten");
  pruefe(ha.length === 1 && hb.length === 1 && ha[0].bis === 16 && String(ha[0].ids) === "5", "Verlängerung gilt für alle, nur einmal, nicht beliebig weit und nur für bekannte Stellen");
  // Wolkenlisten: die erste je Kachel und Zeitstufe geht an alle anderen, Unfug an keinen
  pruefe(A.kann?.includes("wolken"), "der Dienst sagt, dass er Wolken weiterreicht"); a.liste(3, 4, 0, 2); await warte(80); b.liste(3, 4, 0, 5); b.liste(3, 4, 1, 150); b.liste(3, 4, 40); b.liste(9, 9, 0, 3, 200); b.ws.send(Buffer.from([3, 0, 0, 0, 9])); b.liste(3, 4, 1, 1, 172, 1); b.liste(3, 4, 0, 1, 172, 2); await warte(120);
  pruefe(b.wolken.length === 1 && b.wolken[0].length === 328 && b.wolken[0].readInt16LE(4) === 3 && a.wolken.length === 1 && a.wolken[0].readUInt16LE(2) === 1 && b.ws.readyState === 1, `Wolkenlisten: erste gilt, falsche Stufe und Länge verworfen (${b.wolken.length}/${a.wolken.length})`);
  a.liste(3, 4, 0, 3, 484, 1); await warte(80); pruefe(b.wolken.length === 2 && b.wolken[1][1] === 1, "ein Vorlauf zählt für sich");
  a.post = a.post.filter((n) => n.t !== "anteil"); b.s({ t: "rechnet", an: false }); pruefe((await a.hol("anteil"))?.bots === 12, "gelandet: Bots gehen an die anderen"); b.s({ t: "rechnet", an: true }); await warte(80);
  c.s({ t: "liste" }); a.s({ t: "offen", an: true }); await warte(300); c.s({ t: "anfragen", runde: A.runde.id, name: "Bert" }); const C = await c.hol("drin"); pruefe(C?.name === "Bert 2" && C.baerte.length === 1, "offene Runde: gleich dabei, doppelter Name bekommt eine Zahl, Bärte sind da"); await warte(60); pruefe(c.wolken.length === 3 && c.wolken.filter((q) => q[1] === 0).map((q) => q.readUInt16LE(2)).join() === "1,0", `und je Kachel die zwei neuesten Wolkenlisten und den Vorlauf (${c.wolken.length})`);
  c.s({ t: "flieger", neu: [F(0)] }); await warte(50); a.lagen.length = b.lagen.length = c.lagen.length = 0;
  for (let i = 0; i < 40; i++) { a.lage(0, i); b.lage(32, 500); b.lage(33, 2500); c.lage(64, 30000); c.lage(0, 777); await warte(50); }
  const n = (B_, nr) => B_.lagen.filter((q) => q.nr === nr).length; pruefe(n(a, 32) >= 16 && n(a, 33) >= 4 && n(a, 33) <= 9 && n(a, 64) >= 1 && n(a, 64) <= 4, `Weitergabe nach Entfernung in 2 s: nah ${n(a, 32)}, 2,5 km ${n(a, 33)}, 30 km ${n(a, 64)}`); pruefe(!b.lagen.some((q) => q.x === 777) && !a.lagen.some((q) => q.nr === 0), "fremde Nummern verworfen, eigenes nicht zurück");
  a.s({ t: "uhr", c: 42 }); const u = await a.hol("uhr"); pruefe(u?.c === 42 && u.s > 1500, `Rundenuhr läuft (${u?.s} ms)`);
  b.s({ t: "funk", text: "Hier <i>steigt</i> es" }); pruefe((await a.hol("funk"))?.text === "Hier isteigt/i es", "Funkspruch gesäubert"); b.s({ t: "funk", text: "zu schnell" }); await warte(100); pruefe(!a.post.some((n) => n.t === "funk"), "Funk gebremst");
  { const e = new B(); await e.auf(); e.s({ t: "anfragen", runde: A.runde.id, name: "Ede" }); const E = await e.hol("drin"), an = E?.flieger.find((f) => f.nr === 0); pruefe(an?.spur?.length >= 1 && an.lage === undefined && E.flieger.find((f) => f.nr === 33)?.spur === undefined, "wer später kommt, bekommt die Flugspuren"); e.s({ t: "verlasse" }); await warte(100); }
  // Leiter fällt aus und kommt zurück
  a.post.length = 0; b.post.length = 0; a.ws.terminate(); const p = await b.hol("piloten"); await warte(100); const p2 = b.post.filter((n) => n.t === "piloten").at(-1) || p; pruefe(p2.leiter === 1 && b.post.some((n) => n.t === "fort" && n.nr === 0), "Leitung geht über, Schirm verschwindet");
  const a2 = new B(); await a2.auf(); a2.s({ t: "zurueck", schluessel: A.schluessel }); pruefe((await a2.hol("drin"))?.du === 0, "Rückkehr mit Schlüssel auf den alten Platz"); const x = new B(); await x.auf(); x.s({ t: "zurueck", schluessel: "falsch" }); pruefe(await x.hol("vorbei"), "falscher Schlüssel: vorbei");
  x.ws.send("{kaputt"); x.ws.send(Buffer.from([1, 9, 0])); x.s({ t: "__proto__" }); x.s({ t: "constructor" }); x.s({ t: "lagen" }); x.s({ t: "erstelle" }); await warte(100); pruefe(x.ws.readyState === 1 && dienst.exitCode === null, "Unsinn schadet nicht");
  for (let i = 0; i < 500; i++) x.s({ t: "liste" }); await warte(300); pruefe(x.post.filter((n) => n.t === "runden").length <= 121, "Flutbremse greift");
  a2.s({ t: "verlasse" }); b.s({ t: "verlasse" }); c.ws.terminate(); await warte(300); const g = await (await fetch(`http://127.0.0.1:${PORT}/gesund`)).json(); pruefe(g.runden === 1 && g.piloten === 0, `leere Runde wartet noch (${JSON.stringify(g)})`); await warte(10500); const g2 = await (await fetch(`http://127.0.0.1:${PORT}/gesund`)).json(); pruefe(g2.runden === 0, "und verschwindet dann");
  // höchstens drei Runden je Adresse; verlassene machen sofort Platz, belegte nicht
  const neue = async (q) => { q.post.length = 0; q.s({ t: "erstelle", name: "Uli", gebiet: "koessen", ort: "Unterberghorn", wetter: W, bots: 0, kraft: 1 }); for (let i = 0; i < 60; i++) { if (q.post.some((n) => n.t === "drin")) return true; if (q.post.some((n) => n.t === "fehler")) return false; await warte(20); } return false; }, uli = new B(); await uli.auf(); let ging = 0; for (let i = 0; i < 5; i++) { if (await neue(uli)) ging++; uli.s({ t: "verlasse" }); await warte(60); } pruefe(ging === 5, `fünfmal nacheinander eröffnet und verlassen (${ging})`);
  const V = [new B(), new B(), new B(), new B()]; await Promise.all(V.map((q) => q.auf())); const geht = []; for (const q of V) geht.push(await neue(q)); pruefe(geht.join() === "true,true,true,false", `belegte Runden bleiben, die vierte wird abgelehnt (${geht})`); for (const q of [uli, ...V]) q.ws.close();
  // im Zeitraffer (Zeitstufe 0,05 s): Abgelaufene Ablösestellen bekommt ein Späteinsteiger nicht mehr
  const rasch = spawn(process.execPath, ["rundendienst.mjs"], { cwd: import.meta.dirname, env: { ...process.env, PORT: PORT + 1, GS_STUFE: "0.05", GS_HERKUNFT: "http://gut" }, stdio: ["ignore", "pipe", "inherit"] });
  try { await new Promise((r) => rasch.stdout.once("data", r)); const neu = async () => { const q = new B("http://gut", PORT + 1); await q.auf(); return q; }, e = await neu(), f = await neu(), g = await neu();
    e.s({ t: "erstelle", name: "Eva", gebiet: "koessen", ort: "Unterberghorn", wetter: W, bots: 0, kraft: 1, offen: true }); const E = await e.hol("drin"); e.s({ t: "offen", an: true }); e.s({ t: "baerte", neu: [[5, 1, 2, 3, 0, 0, 700]] }); await warte(150);
    f.s({ t: "anfragen", runde: E.runde.id, name: "Finn" }); const fr = await f.hol("drin"); await warte(1800); g.s({ t: "anfragen", runde: E.runde.id, name: "Gitti" }); const sp = await g.hol("drin"); pruefe(fr?.baerte.length === 1 && sp?.baerte.length === 0, `abgelaufene Ablösestellen fallen weg (früh ${fr?.baerte.length}, später ${sp?.baerte.length})`);
  } finally { rasch.kill(); }
} finally { dienst.kill(); }
console.log(schlecht ? `${schlecht} Fehler` : "alles gut"); process.exit(schlecht ? 1 : 0);
