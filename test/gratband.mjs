// gratband.mjs [Wind km/h] – Windband an einem idealen, langen Rücken (400 m hoch, 27°): Wie weit reicht der Aufwind über den Grat und nach hinten?
// Vergleich: ebene Potentialströmung (Laplace für die Stromfunktion, 12,5-m-Gitter), einmal anliegend, einmal mit abgelöstem Lee – die Totluft hinter dem Grat wirkt
// für die Strömung oben wie ein verlängerter Berg, deshalb steigt es in der Höhe auch über und hinter dem Grat noch. Ohne Thermik, ohne Talwind, neutrale Luft.
import { readFileSync, promises as fsp } from "node:fs";
import { Hoehen } from "../spiel/js/kern/gelaende-daten.js";
import { Luftdaten, eingabe } from "../spiel/js/kern/luft/umgebung.js";
import { rechneFeld } from "../spiel/js/kern/luft/feld.js";
const kmh = +(process.argv[2] || 25), U0 = kmh / 3.6, P = `${process.env.GLEITSCHIRM_DATEN || `${process.env.HOME}/.local/share/gleitschirm-daten`}/kacheln/koessen`;
const holen = async (p) => { const b = await fsp.readFile(`${P}/${p}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }, G = JSON.parse(readFileSync(`${P}/gebiet.json`)), H = new Hoehen(G, holen), D = new Luftdaten(H, holen);
const HB = 400, B = 785, XS = [-600, -400, -200, -100, 0, 100, 200, 350, 500, 700], YS = [30, 60, 100, 150, 250, 400, 600];   // XS: Abstand vor dem Grat, negativ = dahinter
const FORMEN = { ruecken: (x) => HB * Math.max(0, 1 - Math.abs(x) / B), kante: (x) => (x > 0 ? HB : HB * Math.max(0, 1 + x / B)) };   // Wind nach +x, Grat bei x = 0
// Vergleichsrechnung: ψ = 0 am Boden, ψ = U·y am Rand; w = −∂ψ/∂x
function laplace(boden) { const d = 12.5, nx = 800, ny = 240, psi = new Float64Array(nx * ny), fest = new Uint8Array(nx * ny), X = (i) => (i - nx / 2) * d;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const q = j * nx + i, y = j * d; if (y <= boden(X(i))) { fest[q] = 1; psi[q] = 0; } else { psi[q] = y; if (j === ny - 1 || i === 0 || i === nx - 1) fest[q] = 1; } }
  for (let r = 0; r < 1500; r++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const q = j * nx + i; if (!fest[q]) psi[q] += 1.97 * ((psi[q - 1] + psi[q + 1] + psi[q - nx] + psi[q + nx]) / 4 - psi[q]); }
  return (x, y) => { const f = x / d + nx / 2, g = y / d, i = Math.floor(f), j = Math.floor(g), u = f - i, v = g - j, w = (a, b) => -(psi[b * nx + a + 1] - psi[b * nx + a - 1]) / (2 * d); return (w(i, j) * (1 - u) + w(i + 1, j) * u) * (1 - v) + (w(i, j + 1) * (1 - u) + w(i + 1, j + 1) * u) * v; }; }
const m0 = H.geoZuWelt(G.startplaetze[0].lat, G.startplaetze[0].lon), W = { monat: 6, jahr: 2026, tag: 15, thermik: 1, labil: 0, wind: U0, windRichtung: 270, bezugHoehe: 1000, schneePlus: 0, turbulenz: 0 };
const E0 = await eingabe({ H, daten: D, x: m0.x, z: m0.z, uhr: 6, wahl: W });
function spiel(form, stabil) { const E = { ...E0, runden: 200, stand: { ...E0.stand, klar: 0, jahrF: 0, hangab: 0 } }, e = E.n + 1; E.ecken = new Float32Array(e * e); const xm = E.x0 + E.n * E.dx / 2;
  for (let j = 0; j < e; j++) for (let i = 0; i < e; i++) E.ecken[j * e + i] = 600 + form(E.x0 + i * E.dx - xm);
  E.boden = new Uint8Array(E.n * E.n).fill(0x50); E.boden2 = new Uint8Array(E.n * E.n); E.boden3 = new Uint8Array(E.n * E.n); E.tal = new Uint8Array(E.n * E.n * 4).map((_, k) => (k % 4 < 2 ? 128 : 0)); E.talwind = 0;
  E.stand.thetaTab = { y0: 0, dy: 25, v: Float32Array.from({ length: 240 }, (_, i) => 290 + stabil * i * 25 / 1000) }; E.wind = { x: { y0: 0, dy: 100, v: new Float32Array(60).fill(U0) }, z: { y0: 0, dy: 100, v: new Float32Array(60) } };
  const F = rechneFeld(E), n = F.n, j = n >> 1, lies = (A, nx, nk, fx, fy) => { const i = Math.floor(fx), k = Math.floor(fy), u = fx - i, v = fy - k, a = (p, q) => A[(q * nk + j) * nx + p]; return (a(i, k) * (1 - u) + a(i + 1, k) * u) * (1 - v) + (a(i, k + 1) * (1 - u) + a(i + 1, k + 1) * u) * v; };
  return { w: (x, y) => lies(F.V, n, n, (xm + x - F.x0) / F.dx - 0.5, (600 + y - F.y0) / F.dy), u: (x, y) => lies(F.U, n + 1, n, (xm + x - F.x0) / F.dx, (600 + y - F.y0) / F.dy - 0.5) }; }
const zeile = (t, f) => { console.log(`${t}\n über Grat ${XS.map((x) => String(x).padStart(6)).join("")}`); for (const y of YS) console.log(`${String(y).padStart(6)} m  ${XS.map((x) => f(-x, HB + y).toFixed(1).padStart(6)).join("")}`); };
for (const [name, form] of Object.entries(FORMEN)) { console.log(`\n=== ${name}, Wind ${kmh} km/h; Abstand vor dem Grat (m, negativ = dahinter)`);
  const an = laplace(form), ab = name === "ruecken" ? laplace((x) => (x <= 0 ? form(x) : Math.max(form(x), HB * Math.max(0, 1 - x / 3200)))) : null;
  zeile("Vergleich, anliegend (m/s)", (x, y) => U0 * an(x, y)); if (ab) zeile("Vergleich, Lee abgelöst", (x, y) => U0 * ab(x, y));
  const n0 = spiel(form, 0), n3 = spiel(form, 3.5); zeile("Spiel, neutral", n0.w); zeile("Spiel, 3,5 K/km stabil", n3.w); console.log(`Wind im Spiel über dem Grat 60 m: ${(3.6 * n0.u(0, HB + 60)).toFixed(0)} km/h, 400 m darüber ${(3.6 * n0.u(0, HB + 400)).toFixed(0)}`); }
