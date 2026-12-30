// ton.js – alle Klänge werden im Browser erzeugt (keine fremden Aufnahmen, also keine Lizenzfragen).
//
// Vario [A, angelehnt an übliche Werkseinstellungen]: Steigton ab +0,1 m/s, Ton und Takt steigen mit dem Steigen; Schnüffler
//   (leises Knistern) zwischen −0,5 und +0,1 m/s, also wenn die Luft schon trägt, man aber noch sinkt; Sinkton unter −2,5 m/s,
//   tiefer je stärker. Die Pieptöne werden auf dem Takt der Tonausgabe vorausgeplant, damit sie gleichmäßig kommen.
// Fahrtwind: Rauschen am Helm und am Gurtzeug. Schallleistung von Strömungsgeräusch wächst etwa mit v⁵…v⁶; hier Amplitude
//   ≈ v^2,5 (tiefes Grollen) und v³ (Zischen). Böen nach der Turbulenz. Leinen singen durch Wirbelablösung (Strouhal:
//   f ≈ 0,2 · v / d, Leinen 0,8…1,3 mm → 1,5…3 kHz bei Trimmfahrt), hörbar erst mit Beschleuniger.
// Schirm: Flattern der Hinterkante bei tiefer Bremse und Strömungsabriss, Knall beim Klapper, Plopp beim Wiederöffnen,
//   Aufsetzen bei der Landung. Regen: Prasseln einzelner Tropfen auf Helm und Kappe, dazu Rauschen. Donner: Knall und Grollen, je weiter weg,
//   desto dumpfer und länger (der Blitzkanal ist kilometerlang, sein Schall kommt nacheinander an).
// Umgebung nahe am Boden: Kuhglocken auf Weiden (Alm Juni–September), Vögel im Wald (Frühjahr am meisten), Blätterrauschen
//   bei Wind, Fluss, Kirchenglocken (Viertel- und Stundenschlag, Mittag- und Abendläuten). Pegel ≈ 1/Abstand, hohe Töne
//   verlieren mit der Strecke (Luftdämpfung), der Schall kommt um Abstand / 343 m/s verspätet an, links/rechts nach der Blickrichtung.
import { klemme, glatt } from "./kern/mathe.js";

const SCHALL = 343;
function zufall(seed) { let s = (seed >>> 0) || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
const hash = (a, b, c = 0) => { let h = Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663) ^ Math.imul(c | 0, 83492791); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.2832 * r());

// Rauschen (gleichverteilt, Streuung 1/3) hinter einem Filter: Effektivwert aus der Rauschbandbreite, damit die Pegel unten
// als Effektivwerte gelten. Tiefpass 2. Ordnung: ≈ 1,11 · fc; Bandpass: ≈ π/2 · f/Q.
const effTief = (fc, sr) => Math.sqrt((2 * 1.11 * fc) / (3 * sr));
const effBand = (f, Q, sr) => Math.sqrt((Math.PI * f / Q) / (3 * sr));

// ------------------------------------------------------------------ Klänge vorab berechnen
function puffer(ctx, sek, fuelle, spitze = 0.9) {
  const sr = ctx.sampleRate, n = Math.ceil(sek * sr), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0);
  fuelle(d, sr);
  let m = 0; for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(d[i]));
  const k = m > 0 ? spitze / m : 1, aus = Math.floor(n * 0.94);
  for (let i = 0; i < n; i++) d[i] *= k * (i > aus ? (n - i) / (n - aus) : 1);
  return b;
}
// Dauerrauschen: läuft als Schleife, darf also am Ende NICHT ausklingen wie die Einzelklänge aus puffer() – sonst hört man bei jedem Umlauf ein Loch (Alex 30.12.2026).
// Weißes Rauschen hat keine Naht: Jeder Wert ist vom vorigen unabhängig, auch der erste vom letzten.
function rauschband(ctx, sek, rnd) { const n = Math.ceil(sek * ctx.sampleRate), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = rnd() * 2 - 1; return b; }
/** Aufnahme nahtlos machen: weg s vorn und hinten abschneiden (MP3 hat dort Stille), das Ende ueber s lang in den Anfang blenden (gleiche Leistung) */
export function nahtlos(ctx, buf, weg = 0.06, ueber = 0.35) {
  const sr = buf.sampleRate, a = Math.floor(weg * sr), u = Math.floor(ueber * sr), n = buf.length - 2 * a - u; if (n < 4 * u) return buf; const b = ctx.createBuffer(buf.numberOfChannels, n, sr);
  for (let k = 0; k < buf.numberOfChannels; k++) { const q = buf.getChannelData(k), d = b.getChannelData(k); for (let i = 0; i < n; i++) d[i] = q[a + i]; for (let i = 0; i < u; i++) { const w = (i + 0.5) / u * Math.PI / 2; d[i] = q[a + i] * Math.sin(w) + q[a + n + i] * Math.cos(w); } }
  return b;
}
// Summe abklingender Teiltöne [Frequenz, Amplitude, Zeitkonstante], per Drehung statt Math.sin (schnell)
function teiltoene(d, sr, teile) {
  for (const [f, a, tau] of teile) {
    if (f > sr * 0.45) continue;
    const w = 2 * Math.PI * f / sr, c = Math.cos(w), s = Math.sin(w), k = Math.exp(-1 / (tau * sr));
    let x = 1, y = 0, amp = a;
    for (let i = 0; i < d.length && amp > 2e-5; i++) { d[i] += amp * y; const nx = x * c - y * s; y = x * s + y * c; x = nx; amp *= k; }
  }
}
function anschlag(d, sr, rnd, laut, dauer, hoch = true) {
  let lp = 0; const n = Math.floor(dauer * sr);
  for (let i = 0; i < n; i++) { const r = rnd() * 2 - 1; lp += (r - lp) * 0.35; d[i] += laut * (hoch ? r - lp : lp) * (1 - i / n) ** 2; }
}

// Kuhglocke (Schelle): unharmonische Teiltöne, die zwei stärksten doppelt mit kleiner Verstimmung (Schwebung) [A]
function kuhglocke(ctx, rnd, f0) {
  const tau0 = 0.13 + 0.17 * rnd();
  const v = [1, 1.49, 2.12, 2.83, 3.58, 4.71].map((r) => r * (1 + (rnd() - 0.5) * 0.05));
  const a = [0.5, 1, 0.65, 0.45, 0.28, 0.16];
  const teile = v.map((r, i) => [f0 * r, a[i] * (0.8 + 0.4 * rnd()), tau0 / r ** 0.8]);
  teile.push([f0 * v[1] * 1.004, 0.4, tau0 / 1.4], [f0 * 1.006, 0.25, tau0]);
  return puffer(ctx, 1.4, (d, sr) => { teiltoene(d, sr, teile); anschlag(d, sr, rnd, 0.25, 0.006); });
}
// Kirchenglocke: Teiltöne bezogen auf den Nominal N (Unterton ½·Prim, Prim, kleine Terz, Quinte, Nominal, Oberquinte …) [A]
function kirchenglocke(ctx, rnd, N, sek) {
  const g = Math.sqrt(560 / N);   // größere Glocke klingt länger
  const T = [[0.25, 0.4, 4.0], [0.5, 0.55, 2.8], [0.6, 0.5, 2.2], [0.75, 0.2, 1.4], [1, 0.7, 1.5], [1.25, 0.12, 0.9], [1.5, 0.3, 0.8],
    [2, 0.22, 0.55], [2.5, 0.12, 0.4], [3, 0.08, 0.3]];
  const teile = T.map(([r, a, tau]) => [N * r * (1 + (rnd() - 0.5) * 0.004), a, tau * g]);
  teile.push([N * 0.25 * 1.003, 0.25, 4 * g], [N * 0.5 * 1.0025, 0.3, 2.8 * g], [N * 0.6 * 1.002, 0.2, 2.2 * g]);
  return puffer(ctx, sek, (d, sr) => { teiltoene(d, sr, teile); anschlag(d, sr, rnd, 0.35, 0.012); }, 0.8);
}
// Vogelstrophen: Folgen kurzer Pfeiftöne mit Gleiten [A, grob nach Buchfink, Zilpzalp, Kohlmeise, Amsel, Rotkehlchen]
const ARTEN = ["fink", "zilpzalp", "meise", "amsel", "rotkehlchen"];
const ARTGEWICHT = [0.3, 0.15, 0.2, 0.15, 0.2];
function vogel(ctx, art, rnd) {
  const noten = [];   // [Beginn, Dauer, f0, f1, Lautstärke, Vibrato]
  let t = 0.02;
  if (art === "fink") {
    const n = 7 + Math.floor(rnd() * 4); let f = 5200 + 600 * rnd();
    for (let i = 0; i < n; i++) { const d = 0.055 - i * 0.002; noten.push([t, d, f, f - 900, 0.8]); t += d + 0.03 - i * 0.0015; f -= 160 + 60 * rnd(); }
    noten.push([t + 0.02, 0.09, 2900, 5600, 1]); noten.push([t + 0.13, 0.12, 5200, 2300, 0.9]); t += 0.3;
  } else if (art === "zilpzalp") {
    const n = 6 + Math.floor(rnd() * 6), hoch = 4700 + 300 * rnd(), tief = 3900 + 250 * rnd();
    for (let i = 0; i < n; i++) { const f = (i + (rnd() < 0.15 ? 1 : 0)) % 2 ? tief : hoch; noten.push([t, 0.075, f + 500, f - 400, 0.9]); t += 0.3 + 0.08 * rnd(); }
  } else if (art === "meise") {
    const n = 3 + Math.floor(rnd() * 4), a = 5400 + 400 * rnd(), b = 3500 + 300 * rnd();
    for (let i = 0; i < n; i++) { noten.push([t, 0.09, a, a - 300, 0.8]); noten.push([t + 0.12, 0.13, b, b - 150, 1]); t += 0.42; }
  } else if (art === "amsel") {
    const n = 4 + Math.floor(rnd() * 4);
    for (let i = 0; i < n; i++) { const d = 0.1 + 0.18 * rnd(), f0 = 1700 + 1300 * rnd(); noten.push([t, d, f0, f0 * (0.8 + 0.45 * rnd()), 0.7 + 0.3 * rnd(), 1]); t += d + 0.04 + 0.08 * rnd(); }
    const m = 4 + Math.floor(rnd() * 5);
    for (let i = 0; i < m; i++) { noten.push([t, 0.03, 6000 + 1500 * rnd(), 4500 + 1500 * rnd(), 0.35]); t += 0.05; }
  } else {
    const n = 10 + Math.floor(rnd() * 12);
    for (let i = 0; i < n; i++) { const d = 0.035 + 0.07 * rnd(), f0 = 3000 + 4500 * rnd(); noten.push([t, d, f0, f0 * (0.75 + 0.5 * rnd()), 0.5 + 0.5 * rnd()]); t += d + 0.015 + 0.07 * rnd(); }
  }
  return puffer(ctx, t + 0.2, (d, sr) => {
    for (const [t0, dauer, f0, f1, laut, vib] of noten) {
      const i0 = Math.floor(t0 * sr), n = Math.floor(dauer * sr);
      let ph = 0;
      for (let i = 0; i < n && i0 + i < d.length; i++) {
        const u = i / n, f = (f0 + (f1 - f0) * u) * (vib ? 1 + 0.025 * Math.sin(2 * Math.PI * 24 * i / sr) : 1);
        ph += 2 * Math.PI * f / sr;
        const h = Math.sin(Math.PI * u) ** 0.6 * laut;
        d[i0 + i] += h * (Math.sin(ph) + 0.1 * Math.sin(2 * ph));
      }
    }
  }, 0.8);
}
// Knall beim Klapper: dumpfer Schlag des Tuchs, dazu kurzes Rauschen
function knall(ctx, rnd) {
  return puffer(ctx, 0.6, (d, sr) => {
    teiltoene(d, sr, [[68, 0.9, 0.09], [130, 0.5, 0.05], [210, 0.2, 0.03]]);
    let lp = 0, lp2 = 0; const a = 1 - Math.exp(-2 * Math.PI * 800 / sr);
    for (let i = 0; i < d.length; i++) { const t = i / sr, r = rnd() * 2 - 1; lp += (r - lp) * a; lp2 += (lp - lp2) * a; d[i] += 2.2 * lp2 * Math.exp(-t / 0.12) + 0.35 * (r - lp) * Math.exp(-t / 0.015); }
  });
}
function plopp(ctx, rnd) {
  return puffer(ctx, 0.3, (d, sr) => {
    teiltoene(d, sr, [[95, 0.8, 0.04], [190, 0.3, 0.025]]);
    let lp = 0; const a = 1 - Math.exp(-2 * Math.PI * 1500 / sr);
    for (let i = 0; i < d.length; i++) { const t = i / sr; lp += (rnd() * 2 - 1 - lp) * a; d[i] += 1.4 * lp * Math.exp(-t / 0.035); }
  });
}
function dumpf(ctx, rnd) {
  return puffer(ctx, 0.5, (d, sr) => {
    teiltoene(d, sr, [[55, 1, 0.08], [110, 0.3, 0.04]]);
    let lp = 0; const a = 1 - Math.exp(-2 * Math.PI * 300 / sr);
    for (let i = 0; i < d.length; i++) { const t = i / sr; lp += (rnd() * 2 - 1 - lp) * a; d[i] += 3 * lp * Math.exp(-t / 0.06); }
  });
}
// Rascheln: der Schirm fällt nach der Landung zusammen (Tuch, unregelmäßige Stöße)
function raschel(ctx, rnd) {
  const stoss = Array.from({ length: 9 }, (_, i) => [0.05 + i * 0.13 + 0.06 * rnd(), (1 - i / 10) * (0.5 + 0.5 * rnd())]);
  return puffer(ctx, 1.5, (d, sr) => {
    let lp = 0; const a = 1 - Math.exp(-2 * Math.PI * 900 / sr);
    for (let i = 0; i < d.length; i++) {
      const t = i / sr, r = rnd() * 2 - 1; lp += (r - lp) * a;
      let h = 0; for (const [t0, s] of stoss) h += s * Math.exp(-((t - t0) ** 2) / (2 * 0.04 ** 2));
      d[i] += (r - lp) * h;
    }
  }, 0.7);
}

// Tropfen auf gespanntem Tuch und Helmschale: kurze, gedämpfte Klicks in zufälliger Folge, nahtlos umlaufend
function prasseln(ctx, rnd) {
  const sr = ctx.sampleRate, n = Math.floor(11 * sr), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0); let m = 0;
  for (let k = 0; k < 5320; k++) { const i0 = Math.floor(rnd() * n), f = 900 * 6 ** rnd(), a = 0.15 + 0.85 * rnd() ** 4, tau = (0.0012 + 0.003 * rnd()) * sr, w = 2 * Math.PI * f / sr; for (let i = 0; i < 5 * tau; i++) d[(i0 + i) % n] += a * Math.exp(-i / tau) * Math.sin(w * i); }
  for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(d[i])); for (let i = 0; i < n; i++) d[i] *= 0.9 / m;
  return b;
}
function donner(ctx, rnd, nah) {
  const sek = nah ? 7 : 11, S = Array.from({ length: nah ? 9 : 12 }, (_, i) => [i ? 0.2 + (sek - 4) * rnd() ** 1.3 : 0.05, (i ? 0.25 + 0.55 * rnd() : nah ? 1 : 0.5), 0.12 + 0.7 * rnd()]);
  return puffer(ctx, sek, (d, sr) => { let l1 = 0, l2 = 0, l3 = 0; const a = 1 - Math.exp(-2 * Math.PI * (nah ? 160 : 70) / sr), h = 1 - Math.exp(-2 * Math.PI * 1500 / sr);
    for (let i = 0; i < d.length; i++) { const t = i / sr, r = rnd() * 2 - 1; l1 += (r - l1) * a; l2 += (l1 - l2) * a; l3 += (r - l3) * h; let e = 0; for (const [t0, s, tau] of S) if (t > t0) e += s * Math.min(1, (t - t0) / 0.03) * Math.exp(-(t - t0) / tau); d[i] = l2 * e * 6 + (nah ? 0.5 * l3 * Math.exp(-t / 0.09) : 0); } });
}

// ------------------------------------------------------------------ Ton
export class Ton {
  constructor(orte = null, H = null) {
    this.orte = orte; this.H = H;
    this.ctx = null; this.fertig = false;
    this.pegel = { vario: 1, umgebung: 1 }; this.schnueffler = true;   // Lautstärken (0 = stumm), siehe tonregler.js
    this.ohr = { x: 0, y: 0, z: 0 }; this.rechts = { x: 1, y: 0, z: 0 };
    this.rnd = zufall(20261227);
    this.zuruecksetzen();
  }
  zuruecksetzen() {
    this.vT = 0; this.piepT = 0; this.boe = 0; this.flatTakt = 11; this.klAlt = 0; this.klZeit = 0; this.klSperre = 0;
    this.herden = new Map(); this.kuehe = []; this.kuhZeit = 0;
    this.saenger = []; this.vogelZeit = 0;
    this.wasserZeit = 0; this.waldUnten = 0; this.fluss = null;
    this.kirchenListe = []; this.kirchZeit = 0; this.viertel = null; this.schlaege = []; this.laeuten = new Map();
  }
  get still() { return this.pegel.vario <= 0 && this.pegel.umgebung <= 0; }

  // im Klick aufrufen: Handys erlauben Ton erst nach einer Berührung
  wecke() {
    if (this.still) return;
    if (!this.ctx) this.baue();
    else if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
  }
  // Lautstärke von Vario und Umgebung (Faktoren, 0 = stumm)
  setzePegel(vario, umgebung, schnueffler = this.schnueffler) {
    const warStill = this.still;
    this.pegel.vario = vario; this.pegel.umgebung = umgebung; this.schnueffler = schnueffler;
    if (!this.ctx) { if (warStill && this.laeuft) this.starte(); return; }
    const t = this.ctx.currentTime;
    this.varioBus.gain.setTargetAtTime(vario, t, 0.03); this.umgebungBus.gain.setTargetAtTime(umgebung, t, 0.03);
    if (this.still) { if (!warStill) setTimeout(() => { if (this.still) this.ctx.suspend(); }, 200); }
    else if (warStill && this.laeuft) { this.ctx.resume().catch(() => {}); this.haupt.gain.cancelScheduledValues(t); this.haupt.gain.setTargetAtTime(0.9, t, 0.05); }
  }
  // Hörprobe im Menü oder in der Pause: Fahrtwind bei Trimmfahrt, drei Pieptöne wie bei +2 m/s, eine Kuhglocke
  probe() {
    if (this.laeuft || this.still) return;
    this.wecke();
    if (!this.ctx || !this.fertig) return;
    clearTimeout(this.pauseUhr);
    this.ctx.resume().catch(() => {});
    const t = this.ctx.currentTime, h = this.haupt.gain;
    this.fahrtwind(0.016, 10.5, 0);
    h.cancelScheduledValues(t); h.setTargetAtTime(0.9, t, 0.05); h.setTargetAtTime(0, t + 1.5, 0.12);
    this.vG.gain.cancelScheduledValues(t); this.vG.gain.setValueAtTime(0, t); this.setze(this.sG.gain, 0, 0.02);
    if (this.pegel.vario > 0) for (let i = 0; i < 3; i++) this.piep(t + 0.25 + i * 0.263, t + 0.39 + i * 0.263, 880, 0.16);
    if (!(this.probeKuh > t)) { this.spiele(this.kuhPuffer[2], t + 1.05, 0.2); this.probeKuh = t + 1.5; }
    this.pauseUhr = setTimeout(() => { if (!this.laeuft) this.ctx.suspend(); }, 2300);
  }
  starte() {
    this.wecke();
    this.zuruecksetzen();
    this.laeuft = true;
    if (this.ctx && !this.still) { clearTimeout(this.pauseUhr); this.ctx.resume().catch(() => {}); this.haupt.gain.cancelScheduledValues(this.ctx.currentTime); this.haupt.gain.setTargetAtTime(0.9, this.ctx.currentTime, 0.15); }
  }
  pause(an, langsam = false) {
    this.laeuft = !an;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    clearTimeout(this.pauseUhr);
    this.haupt.gain.cancelScheduledValues(t);
    if (an) {
      this.haupt.gain.setTargetAtTime(0, t, langsam ? 0.5 : 0.04);
      this.pauseUhr = setTimeout(() => this.ctx.suspend(), langsam ? 2500 : 250);
    } else if (!this.still) {
      this.ctx.resume().catch(() => {});
      this.haupt.gain.setTargetAtTime(0.9, t, 0.08);
    }
  }

  baue() {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return;
    const ctx = this.ctx = new C({ latencyHint: "interactive" }), sr = ctx.sampleRate, rnd = this.rnd;
    this.sr = sr;
    const komp = ctx.createDynamicsCompressor();
    komp.threshold.value = -12; komp.knee.value = 8; komp.ratio.value = 4; komp.attack.value = 0.004; komp.release.value = 0.25;
    this.haupt = ctx.createGain(); this.haupt.gain.value = 0;
    this.haupt.connect(komp).connect(ctx.destination);
    const gain = (v = 0) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const bus = (wert, ziel = this.haupt) => { const g = gain(wert); g.connect(ziel); return g; };
    const filter = (typ, f, q) => { const b = ctx.createBiquadFilter(); b.type = typ; b.frequency.value = f; b.Q.value = q; return b; };
    this.varioBus = bus(this.pegel.vario); this.umgebungBus = bus(this.pegel.umgebung);   // die beiden Regler
    this.windBus = bus(1, this.umgebungBus); this.schirmBus = bus(1, this.umgebungBus); this.umweltBus = bus(1, this.umgebungBus);
    // zwei lange Bänder verschiedener Länge, abwechselnd benutzt: Das Gemisch wiederholt sich erst nach Minuten
    this.weiss = [rauschband(ctx, 19, rnd), rauschband(ctx, 23.7, rnd)]; let band = 0;
    const quelle = (versatz) => { const s = ctx.createBufferSource(); s.buffer = this.weiss[band++ % 2]; s.loop = true; s.start(0, versatz * 5); return s; };
    const welle = (obertoene) => ctx.createPeriodicWave(new Float32Array(obertoene.length + 1), Float32Array.from([0, ...obertoene]));

    // Vario: Piezo-ähnlich (ungerade Obertöne kräftig), eigener Oszillator für den Sinkton
    const piezo = welle([1, 0.12, 0.33, 0.05, 0.15, 0.02, 0.07]);
    this.vOsz = ctx.createOscillator(); this.vOsz.setPeriodicWave(piezo); this.vOsz.frequency.value = 700;
    this.vG = gain(0); this.vOsz.connect(this.vG).connect(this.varioBus); this.vOsz.start();
    this.sOsz = ctx.createOscillator(); this.sOsz.setPeriodicWave(piezo); this.sOsz.frequency.value = 400;
    this.sG = gain(0); this.sOsz.connect(this.sG).connect(this.varioBus); this.sOsz.start();
    // Fahrtwind
    this.grollF = filter("lowpass", 160, 0.7); this.grollG = gain();
    quelle(0).connect(this.grollF).connect(this.grollG).connect(this.windBus);
    this.zischF = filter("bandpass", 2000, 0.5); this.zischG = gain();
    quelle(1.3).connect(this.zischF).connect(this.zischG).connect(this.windBus);
    this.leinen = [1.3e-3, 0.8e-3].map((d, i) => { const f = filter("bandpass", 2000, 18), g = gain(); quelle(2.1 + i * 0.7).connect(f).connect(g).connect(this.windBus); return { d, f, g }; });
    // Schirm: Flattern = Rauschen, im Takt der flatternden Hinterkante an- und abgeschwellt
    this.flatF = filter("lowpass", 700, 0.7); this.flatG = gain(0);
    quelle(2.7).connect(this.flatF).connect(this.flatG).connect(this.schirmBus);
    this.flatLfo = ctx.createOscillator(); this.flatLfo.setPeriodicWave(welle([1, 0.7, 0.5, 0.3, 0.15])); this.flatLfo.frequency.value = 11;
    this.flatTiefe = gain(0); this.flatLfo.connect(this.flatTiefe).connect(this.flatG.gain); this.flatLfo.start();
    // Umgebung, dauernd: Blätter, Fluss
    this.blattF = filter("bandpass", 3000, 0.5); this.blattG = gain();
    this.blattLfo = ctx.createOscillator(); this.blattLfo.frequency.value = 0.23; this.blattTiefe = gain(0);
    this.blattLfo.connect(this.blattTiefe).connect(this.blattG.gain); this.blattLfo.start();
    quelle(0.7).connect(this.blattF).connect(this.blattG).connect(this.umweltBus);
    this.flussF = filter("lowpass", 1400, 0.5); this.flussH = filter("highpass", 200, 0.5); this.flussG = gain();
    this.flussP = ctx.createStereoPanner ? ctx.createStereoPanner() : gain(1);
    quelle(3.3).connect(this.flussH).connect(this.flussF).connect(this.flussG).connect(this.flussP).connect(this.umweltBus);

    // Regen am Piloten
    this.regenF = filter("bandpass", 3200, 0.4); this.regenG = gain(); quelle(1.9).connect(this.regenF).connect(this.regenG).connect(this.windBus);
    this.prassG = gain(); const pr = ctx.createBufferSource(); pr.buffer = prasseln(ctx, rnd); pr.loop = true; pr.connect(this.prassG).connect(this.schirmBus); pr.start();

    // Einzelklänge
    this.kuhPuffer = [430, 520, 600, 690, 790, 900, 1040].map((f) => kuhglocke(ctx, rnd, f * (0.97 + 0.06 * rnd())));
    this.vogelPuffer = {};
    for (const a of ARTEN) this.vogelPuffer[a] = [0, 1, 2].map(() => vogel(ctx, a, rnd));
    this.knall = knall(ctx, rnd); this.plopp = plopp(ctx, rnd); this.dumpf = dumpf(ctx, rnd); this.raschel = raschel(ctx, rnd);
    this.glockenPuffer = null;
    setTimeout(() => {
      this.glockenPuffer = { gross: kirchenglocke(ctx, rnd, 560, 7), klein: kirchenglocke(ctx, rnd, 1000, 4.5), kapelle: kirchenglocke(ctx, rnd, 1350, 3.5) };
    }, 60);
    this.fertig = true;
  }

  // Zielwert eines Reglers weich anfahren (nur bei merklicher Änderung neu setzen)
  setze(p, wert, tau) {
    if (p._ziel !== undefined && Math.abs(p._ziel - wert) <= 1e-5 + 0.01 * Math.abs(wert)) return;
    p._ziel = wert; p.setTargetAtTime(wert, this.ctx.currentTime, tau);
  }
  // Abstand und Seite (−1 links … 1 rechts) einer Schallquelle vom Ohr (Kamera)
  ort(q) {
    const dx = q.x - this.ohr.x, dy = q.y - this.ohr.y, dz = q.z - this.ohr.z, d = Math.hypot(dx, dy, dz) || 1;
    return { d, seite: 0.85 * (dx * this.rechts.x + dy * this.rechts.y + dz * this.rechts.z) / d };
  }
  // Einzelklang abspielen; mit Ort: Luftdämpfung (Tiefpass sinkt mit dem Abstand [A]) und links/rechts
  spiele(buf, t, laut, o = null, rate = 1, bus = this.umweltBus) {
    if (!buf || laut < 3e-4) return;
    const ctx = this.ctx, s = ctx.createBufferSource();
    s.buffer = buf; s.playbackRate.value = rate;
    let k = s;
    if (o && o.d > 120) { const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = klemme(1800 * (1000 / o.d) ** 0.6, 600, 16000); f.Q.value = 0.5; k.connect(f); k = f; }
    const g = ctx.createGain(); g.gain.value = laut; k.connect(g); k = g;
    if (o && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = klemme(o.seite, -1, 1); k.connect(p); k = p; }
    k.connect(bus);
    s.start(Math.max(t, ctx.currentTime));
  }

  // ---------------------------------------------------------------- je Bild
  // w: { vario, fahrt, sigma, bremse, abriss, geklappt, p, agl, ohr, rechts, uhr, monat, bodenwind }
  aktualisiere(dt, w) {
    if (!this.ctx || !this.fertig || this.ctx.state !== "running" || this.still || !this.laeuft) return;
    this.ohr = w.ohr; this.rechts = w.rechts;
    this.vT += (w.vario - this.vT) * Math.min(1, dt / 0.3);   // Vario-Glättung ≈ 0,3 s (übliche Geräte 0,3…1 s)
    this.variometer(this.vT, this.pegel.vario > 0);
    this.fahrtwind(dt, w.fahrt, w.sigma);
    this.schirm(dt, w);
    const nass = w.regen || 0; this.setze(this.regenG.gain, 0.035 * nass / effBand(3200, 0.4, this.sr), 0.3); this.setze(this.prassG.gain, 0.3 * nass ** 0.7, 0.3);
    if (this.orte && this.H) { this.kuhglocken(dt, w); this.voegel(dt, w); this.rauschen(dt, w); this.glocken(dt, w); }
  }

  variometer(v, an) {
    const jetzt = this.ctx.currentTime, schnueffler = this.schnueffler;
    const sinkt = an && v < -2.5;
    this.setze(this.sG.gain, sinkt ? 0.1 : 0, 0.04);
    if (sinkt) this.setze(this.sOsz.frequency, klemme(400 + 40 * (v + 2.5), 180, 400), 0.05);
    if (this.piepT < jetzt) this.piepT = jetzt + 0.01;
    while (this.piepT < jetzt + 0.15) {
      const t0 = this.piepT;
      if (an && v >= 0.1) {
        const vv = Math.min(v, 8), T = 1 / (1.8 + 1.0 * vv), lang = T * (0.5 + 0.02 * vv);
        this.piep(t0, t0 + lang, 650 + 115 * vv, 0.16);
        this.piepT = t0 + T;
      } else if (an && schnueffler && v > -0.5) {
        const x = (v + 0.5) / 0.6;   // 0 … 1 bis zur Steigschwelle
        this.piep(t0, t0 + 0.018, 420 + 120 * x, 0.04 + 0.03 * x);
        this.piepT = t0 + (0.7 + 0.6 * this.rnd()) / (5 + 6 * x);
      } else { this.piepT = jetzt + 0.03; break; }
    }
  }
  piep(t0, t1, f, L) {
    const g = this.vG.gain, a = 0.004;
    this.vOsz.frequency.setValueAtTime(f, t0);
    g.setValueAtTime(0, t0); g.linearRampToValueAtTime(L, t0 + a);
    g.setValueAtTime(L, Math.max(t0 + a, t1 - a)); g.linearRampToValueAtTime(0, t1);
  }

  fahrtwind(dt, fahrt, sigma) {
    const sr = this.sr, x = Math.max(0, fahrt) / 10;   // 10 m/s ≈ Trimmfahrt
    // Böen: zufälliger Verlauf mit Zeitkonstante 0,3 s, Stärke nach der Turbulenz
    const tau = 0.3; this.boe += -this.boe / tau * dt + Math.sqrt(2 * dt / tau) * gauss(this.rnd);
    const b = 1 + klemme(sigma, 0, 1.5) * 0.45 * this.boe;
    const fg = 110 + 60 * x, fz = 1200 + 900 * x;
    this.setze(this.grollF.frequency, fg, 0.1); this.setze(this.zischF.frequency, fz, 0.1);
    this.setze(this.grollG.gain, Math.min(0.3, 0.04 * x ** 2.5) * Math.max(0.2, b) / effTief(fg, sr), 0.06);
    this.setze(this.zischG.gain, Math.min(0.2, 0.018 * x ** 3) * Math.max(0.5, 1 + 0.5 * (b - 1)) / effBand(fz, 0.5, sr), 0.08);
    for (const l of this.leinen) {
      const f = klemme(0.2 * fahrt / l.d, 200, 9000);
      this.setze(l.f.frequency, f, 0.1);
      this.setze(l.g.gain, Math.min(0.025, 0.02 * Math.max(0, x - 0.95) ** 2 / 0.25) / effBand(f, 18, sr), 0.15);
    }
  }

  schirm(dt, w) {
    const jetzt = this.ctx.currentTime;
    // Flattern: tiefe Bremse (Hinterkante), Abriss, eingeklapptes Tuch (größer, langsamer) [A]
    const I = Math.min(1, glatt(0.6, 0.95, w.bremse) * 0.45 + w.abriss * 1.2 + w.geklappt * 1.4);
    const kl = Math.min(1, w.geklappt * 3);
    this.flatTakt += ((7 + 7 * (1 - kl)) * (0.85 + 0.3 * this.rnd()) - this.flatTakt) * Math.min(1, dt * 3);
    this.setze(this.flatLfo.frequency, this.flatTakt, 0.1);
    const pegel = 0.13 * I / effTief(700, this.sr);
    this.setze(this.flatG.gain, pegel * 0.55, 0.08); this.setze(this.flatTiefe.gain, pegel * 0.45, 0.08);
    // Klapper und Wiederöffnen aus der Änderung der eingefallenen Fläche
    this.klZeit += dt;
    if (this.klZeit >= 0.08) {
      const d = w.geklappt - this.klAlt; this.klZeit = 0; this.klAlt = w.geklappt;
      if (jetzt > this.klSperre) {
        if (d > 0.025) { this.spiele(this.knall, jetzt, Math.min(0.7, 0.25 + 3 * d), null, 0.9 + 0.2 * this.rnd(), this.schirmBus); this.klSperre = jetzt + 0.3; }
        else if (d < -0.025) { this.spiele(this.plopp, jetzt, Math.min(0.45, 0.15 + 3 * -d), null, 0.9 + 0.25 * this.rnd(), this.schirmBus); this.klSperre = jetzt + 0.2; }
      }
    }
  }
  // Blitz in d Metern Abstand: Der Schall braucht d / 343 s; über ≈ 15 km hört man nichts mehr
  donner(d, seite) {
    if (!this.ctx || !this.fertig || this.still || !this.laeuft || d > 16000) return;
    if (!this.donnerPuffer) this.donnerPuffer = [donner(this.ctx, this.rnd, true), donner(this.ctx, this.rnd, false), donner(this.ctx, this.rnd, false)];
    this.spiele(this.donnerPuffer[d < 2500 ? 0 : 1 + Math.floor(this.rnd() * 2)], this.ctx.currentTime + d / SCHALL, Math.min(0.85, 0.75 * (2000 / Math.max(700, d)) ** 0.9), { d, seite: seite * 0.6 }, 0.85 + 0.3 * this.rnd());
  }
  /** Tuch und Leinen eines anderen Schirms (wucht: m/s gegeneinander) oder der aufgehende Rettungsschirm */
  stoss(wucht) {
    if (!this.ctx || !this.fertig || this.still) return; const t = this.ctx.currentTime, l = Math.min(0.8, 0.25 + 0.03 * wucht);
    this.spiele(this.knall, t, l, null, 0.75 + 0.2 * this.rnd(), this.schirmBus); this.spiele(this.raschel, t + 0.05, 0.6 * l, null, 1.1, this.schirmBus); if (wucht > 6) this.spiele(this.dumpf, t, 0.6 * l, null, 1.2, this.schirmBus);
  }
  landung(hart) {
    if (!this.ctx || !this.fertig || this.still) return;
    const t = this.ctx.currentTime;
    this.spiele(this.dumpf, t, hart ? 0.7 : 0.35, null, 1, this.schirmBus);
    this.spiele(this.raschel, t + 0.35, 0.22, null, 1, this.schirmBus);
    this.setze(this.flatG.gain, 0, 0.05); this.setze(this.flatTiefe.gain, 0, 0.05);
    for (const g of [this.grollG.gain, this.zischG.gain, ...this.leinen.map((l) => l.g.gain), this.sG.gain]) this.setze(g, 0, 0.15);
    this.piepT = t + 1e6;   // Vario still
    this.vG.gain.cancelScheduledValues(t); this.vG.gain.setTargetAtTime(0, t, 0.02);
  }

  // ---------------------------------------------------------------- Umgebung
  kuhglocken(dt, w) {
    const jetzt = this.ctx.currentTime;
    this.kuhZeit -= dt;
    if (this.kuhZeit < 0) {
      this.kuhZeit = 0.5;
      this.kuehe.length = 0;
      if (w.agl < 700) {
        const G = 220, R = 650, ci = Math.floor(w.p.x / G), cj = Math.floor(w.p.z / G), n = Math.ceil(R / G);
        for (let j = cj - n; j <= cj + n; j++) for (let i = ci - n; i <= ci + n; i++) {
          const key = `${i},${j}`;
          let h = this.herden.get(key);
          if (h === undefined) { h = this.herde(i, j, G, w.monat); if (h === undefined) continue; this.herden.set(key, h); }
          if (h) for (const k of h) if ((k.d = this.ort(k).d) < R) this.kuehe.push(k);
        }
        if (this.kuehe.length > 14) { this.kuehe.sort((a, b) => a.d - b.d); this.kuehe.length = 14; }   // mehr hört man nicht heraus, kostet aber
      }
    }
    const ruhe = w.uhr > 11.5 && w.uhr < 15 ? 0.7 : 1;   // [A] über Mittag liegen viele und käuen wieder
    for (const k of this.kuehe) {
      if (!k.naechst) k.naechst = jetzt + 3 * this.rnd();
      if (k.naechst > jetzt + 0.1) continue;
      const o = this.ort(k), laut = 0.5 * k.laut * 10 / Math.max(10, o.d), t = Math.max(k.naechst, jetzt) + o.d / SCHALL;
      this.spiele(this.kuhPuffer[k.glocke], t, laut, o, k.rate);
      if (this.rnd() < 0.35) this.spiele(this.kuhPuffer[k.glocke], t + 0.04 + 0.05 * this.rnd(), laut * 0.45, o, k.rate);   // Klöppel springt nach
      k.naechst = Math.max(k.naechst, jetzt) + (this.rnd() < 0.7 ? 0.25 + 0.45 * this.rnd() : (0.8 + 3.5 * this.rnd()) / ruhe);
    }
  }
  // Herde in einer Rasterzelle (fest je Zelle): nur auf Wiese, nicht im Wald, Wasser oder Dorf, nicht zu steil;
  // Alm (über 1250 m) im Almsommer Juni–September, im Tal Mai–Oktober seltener [A]. undefined = Daten fehlen noch.
  herde(i, j, G, monat) {
    const h = hash(i, j, 11);
    const cx = (i + 0.2 + 0.6 * hash(i, j, 12)) * G, cz = (j + 0.2 + 0.6 * hash(i, j, 13)) * G;
    const a = this.orte.art(cx, cz);
    if (!a) return undefined;
    const hb = this.H.hoehe(cx, cz);
    if (!Number.isFinite(hb) || hb < -100) return null;
    const g = this.H.gefaelle(cx, cz, 25), steil = Math.atan(Math.hypot(g.x, g.z)) * 180 / Math.PI;
    const alm = hb > 1250, p = alm ? (monat >= 5 && monat <= 8 ? 0.5 : 0) : (monat >= 4 && monat <= 9 ? 0.2 : 0);
    if (h > p || !a.wiese || a.wald > 0.15 || a.wasser > 0.05 || a.haeuser > 2 || steil > 30 || hb > 2100) return null;
    const r = zufall(Math.floor(h * 1e9) + 1), n = 3 + Math.floor(r() * 8), kuehe = [];
    for (let q = 0; q < n; q++) {
      const wk = r() * 6.2832, d = 6 + 40 * Math.sqrt(r()), x = cx + Math.cos(wk) * d, z = cz + Math.sin(wk) * d;
      kuehe.push({ x, z, y: this.H.hoehe(x, z) + 1, glocke: Math.floor(r() * this.kuhPuffer.length), rate: 0.9 + 0.25 * r(), laut: 0.55 + 0.45 * r(), naechst: 0 });
    }
    return kuehe;
  }

  voegel(dt, w) {
    const jetzt = this.ctx.currentTime;
    // Gesang [A]: Frühjahr am meisten, Hochsommer weniger, Herbst kaum; morgens mehr, über Mittag weniger
    const jahr = [0, 0, 0.2, 1, 1, 0.85, 0.5, 0.25, 0.15, 0.1, 0, 0][w.monat] ?? 0.3;
    const tag = w.uhr < 10 ? 1.3 : w.uhr < 12 ? 1 : w.uhr < 16 ? 0.6 : 0.9;
    this.vogelZeit -= dt;
    if (this.vogelZeit < 0) {
      this.vogelZeit = 0.7;
      this.saenger = this.saenger.filter((s) => this.ort(s).d < 260);
      const ziel = w.agl < 200 ? Math.round(5 * jahr * tag) : 0;
      if (this.saenger.length < ziel) {
        const wk = this.rnd() * 6.2832, d = 20 + 150 * Math.sqrt(this.rnd()), x = w.p.x + Math.cos(wk) * d, z = w.p.z + Math.sin(wk) * d;
        const a = this.orte.art(x, z);
        if (a && a.wald > 0.4) {
          let r = this.rnd(), i = 0; while (i < ARTEN.length - 1 && r > ARTGEWICHT[i]) { r -= ARTGEWICHT[i]; i++; }
          this.saenger.push({ x, z, y: this.H.hoehe(x, z) + 12 + 10 * this.rnd(), art: ARTEN[i], naechst: jetzt + 0.5 + 3 * this.rnd() });
        }
      }
    }
    for (const s of this.saenger) {
      if (s.naechst > jetzt + 0.1) continue;
      const o = this.ort(s), liste = this.vogelPuffer[s.art], buf = liste[Math.floor(this.rnd() * liste.length)];
      const t = Math.max(s.naechst, jetzt) + o.d / SCHALL;
      this.spiele(buf, t, 0.28 * 10 / Math.max(10, o.d), o, 0.97 + 0.06 * this.rnd());
      s.naechst = t + buf.duration + 3 + 7 * this.rnd();   // Strophe, Pause, Strophe …
    }
  }

  rauschen(dt, w) {
    this.wasserZeit -= dt;
    if (this.wasserZeit < 0) {
      this.wasserZeit = 0.5;
      let wald = 0, n = 0;
      for (const [dx, dz] of [[0, 0], [30, 0], [-30, 0], [0, 30], [0, -30]]) { const a = this.orte.art(w.p.x + dx, w.p.z + dz); if (a) { wald += a.wald; n++; } }
      this.waldUnten = n ? wald / n : 0;
      // nächstes fließendes Wasser: Ringe um den Fußpunkt
      let best = null;
      if (w.agl < 300) for (const r of [0, 35, 80, 150, 250]) {
        for (let q = 0, m = r ? 12 : 1; q < m; q++) {
          const wk = q / m * 6.2832, x = w.p.x + Math.cos(wk) * r, z = w.p.z + Math.sin(wk) * r, a = this.orte.art(x, z);
          if (a && a.fluss > 0.35 && a.wasser > 0.3) { const q2 = { x, y: this.H.hoehe(x, z), z }, d = this.ort(q2).d; if (!best || d < best.d) { best = q2; best.d = d; } }
        }
        if (best) break;
      }
      this.fluss = best;
    }
    // Blätter: Wind in den Kronen, Stärke ~ Wind² [A], nur knapp über dem Wald zu hören
    const U = w.bodenwind, dB = Math.max(15, w.agl + 8);
    const blatt = Math.min(0.06, 0.05 * this.waldUnten * Math.min(1.5, (U / 5) ** 2) * 20 / dB) / effBand(3000, 0.5, this.sr);
    this.setze(this.blattG.gain, blatt * 0.7, 0.4); this.setze(this.blattTiefe.gain, blatt * 0.3, 0.4);
    if (this.fluss) {
      const o = this.ort(this.fluss);
      this.setze(this.flussG.gain, 0.05 * 20 / Math.max(20, o.d) / effTief(1400, this.sr) * 0.7, 0.3);
      if (this.flussP.pan) this.setze(this.flussP.pan, o.seite, 0.3);
    } else this.setze(this.flussG.gain, 0, 0.5);
  }

  glocken(dt, w) {
    const jetzt = this.ctx.currentTime, gp = this.glockenPuffer;
    if (!gp) return;
    this.kirchZeit -= dt;
    if (this.kirchZeit < 0) { this.orte.kirchen(w.p.x, w.p.z, 3500, this.kirchenListe); this.kirchZeit = this.orte.kirchenFehlen ? 0.4 : 4; }
    // Uhrschlag [A]: zur Viertelstunde 1–3 Schläge der kleinen Glocke, zur vollen Stunde 4 und danach die Stunde mit der großen
    const q = Math.floor(w.uhr * 4 + 1e-6);
    if (this.viertel === null) this.viertel = q;
    if (q !== this.viertel) {
      this.viertel = q;
      const m = q % 4, stunde = Math.floor(q / 4) % 24, h = stunde % 12 || 12;
      for (const c of this.kirchenListe) {
        let t = jetzt + 1 + hash(c.id, q) * 6;   // die Uhren gehen nicht ganz gleich
        if (c.art === "kirche") {
          for (let i = 0, nv = m === 0 ? 4 : m; i < nv; i++) { this.schlaege.push({ t, c, buf: gp.klein, laut: 0.8 }); t += 1.6; }
          if (m === 0) { t += 2; for (let i = 0; i < h; i++) { this.schlaege.push({ t, c, buf: gp.gross, laut: 1 }); t += 2.6; } }
        }
        // Mittag- und Abendläuten [A]: 12 und 19 Uhr, gut zwei Minuten
        if (m === 0 && (stunde === 12 || stunde === 19)) this.laeuten.set(c.id, { c, naechst: t + 4, ende: t + 4 + (c.art === "kirche" ? 140 : 80), n: 0, takt: c.art === "kirche" ? 1.05 : 0.7 });
      }
    }
    // fällige Schläge (Abfahrt an der Kirche + Laufzeit des Schalls)
    for (let i = this.schlaege.length - 1; i >= 0; i--) {
      const s = this.schlaege[i], o = this.ort(s.c);
      if (s.t + o.d / SCHALL > jetzt + 0.15) continue;
      this.schlaege.splice(i, 1);
      this.spiele(s.buf, s.t + o.d / SCHALL, s.laut * this.kirchLaut(s.c, o), o);
    }
    for (const [id, l] of this.laeuten) {
      const o = this.ort(l.c);
      while (l.naechst + o.d / SCHALL < jetzt + 0.15 && l.naechst < l.ende) {
        const i = l.n++, an = Math.min(1, (i + 1) / 10), aus = Math.min(1, (l.ende - l.naechst) / 8);
        this.spiele(l.c.art === "kirche" ? gp.gross : gp.kapelle, l.naechst + o.d / SCHALL, this.kirchLaut(l.c, o) * an * aus * (i % 2 ? 0.75 : 1), o);
        l.naechst += l.takt * (0.97 + 0.06 * this.rnd());
      }
      if (l.naechst >= l.ende || o.d > 4500) this.laeuten.delete(id);
    }
  }
  kirchLaut(c, o) { return o.d > 3500 ? 0 : (c.art === "kirche" ? 4.5 : 1.5) * 10 / Math.max(10, o.d); }
}
