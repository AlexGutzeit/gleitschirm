// strecke.js – Streckenplanung: Wo trägt es zu welcher Stunde, und welche Runde passt in den Tag? Ohne three.js (läuft auch in Node).
//
// So denkt auch ein Streckenflieger beim Blick auf die Karte: den sonnigen, angeströmten Kämmen folgen, Täler an schmalen Stellen queren, nicht
// durch Berge hindurch, die über die Basis ragen, und rechtzeitig daheim sein.
//
//  1. Raster (1 km) rund um den Start. Je Feld: höchste und mittlere Höhe, wie weit es über die Umgebung ragt, nach welchen Himmelsrichtungen
//     seine Hänge schauen. Daraus der „Tragwert“ f (0 Tal … 1 bester Kamm) je Stunde: Sonne auf den Hängen, Wind auf den Hängen, Lee.
//  2. Reisegeschwindigkeit je Feld nach der alten Faustformel (MacCready): V = Vg · w / (w + s), w = Steigen im Mittel, s = Sinken im Gleiten.
//  3. Schnellster Weg (Dijkstra) mit der Uhr: Vormittags tragen Osthänge, abends Westhänge.
//  4. Wendepunkte: bekannte Gipfel und Startplätze. Bewertet werden Dreiecke und Ziel-Rück-Flüge nach Kilometern (gleichseitige Dreiecke zählen wie
//     in den Online-Wettbewerben mehr), sodass die Zeit bis zum Ende der Thermik gut gefüllt ist.
// ANNAHMEN: alle Gewichte im Tragwert; Lufträume kennt die Planung nicht.
import { klemme, glatt, zufall } from "./mathe.js";
import { steigwert } from "./luft/schichtung.js";

const R = 1000, FAHRT = 10.5, SINKEN = 1.2, RICHT = 8, NEIG = 0.62;      // Feldgröße m, m/s, m/s, Hangrichtungen, Neigung der Musterhänge (tan)
const NACHBARN = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]];
const luftholen = typeof window === "undefined" ? async () => {} : () => new Promise((r) => setTimeout(r));

/** Wie viele Stunden darf eine Runde haben? rest: Stunden bis zum Ende der Thermik, zuegig: geplante durch wirkliche Zeit der letzten Runde (≤ 1).
 *  Reserve [A]: die letzte halbe Stunde trägt schlecht, und unterwegs geht rund ein Achtel der Zeit für Umwege und tiefe Stellen drauf. Bleibt am Ende
 *  Tag übrig, hängt der Autopilot lieber noch eine Runde an, als eine zu große nicht heimzubringen. */
export const planDauer = (rest, zuegig = 1) => Math.min(8, (rest - 0.6) * 0.88 * Math.min(1, Math.max(0.6, zuegig)));

/**
 * Karte der Tragwerte rund um einen Ort. tag: aus tagUm(); weite: halbe Kantenlänge in m
 * rueck: { basis(h), feld(x, z), trag(i, h), … }
 */
export async function baueTragkarte({ H, tag, x, z, weite }) {
  const K = Math.ceil(weite / R), n = 2 * K + 1, x0 = Math.round(x / R) * R - K * R - R / 2, z0 = Math.round(z / R) * R - K * R - R / 2, N = n * n, zG = H.zMin;
  await H.ladeUm(x, z, weite + 3000, zG);
  const hoch = new Float32Array(N).fill(NaN), mittel = new Float32Array(N).fill(NaN), rag = new Float32Array(N), hang = new Float32Array(N * RICHT), gx = new Float32Array(N), gz = new Float32Array(N), fein = new Uint8Array(N);
  const T = 5, d = R / T, e = n * T + 1, L = new Float32Array(e * 2), spitze = new Float32Array(N * 2);      // zeilenweise, je Feld 5 × 5 Stützstellen
  for (let j = 0; j < n; j++) {
    if (j % 8 === 7) await luftholen();
    const zeilen = []; for (let q = 0; q <= T; q++) { const Z = z0 + (j * T + q) * d, a = new Float32Array(e); for (let i = 0; i < e; i++) a[i] = H.hoehe(x0 + i * d, Z, zG); zeilen.push(a); }
    for (let i = 0; i < n; i++) {
      const k = j * n + i; let s = 0, m = 0, h = -1e9, sx = 0, sz = 0, ho = 0;
      for (let q = 0; q < T; q++) for (let p = 0; p < T; p++) {
        const o = i * T + p, a = zeilen[q][o]; if (!(a > -400)) continue; s += a; m++; if (a > h) { h = a; ho = q * T + p; }
        const ax = (zeilen[q][o + 1] - a) / d, az = (zeilen[q + 1][o] - a) / d, l = Math.hypot(ax, az); if (!(l > 0.08)) continue;
        sx += ax; sz += az; hang[k * RICHT + ((Math.round(Math.atan2(-ax, az) / (2 * Math.PI) * RICHT) + RICHT) % RICHT)] += Math.min(1, l) / 25;      // Richtung, in die der Hang schaut (0 = Nord, 2 = Ost)
      }
      if (m < 20) continue; hoch[k] = h; mittel[k] = s / m; gx[k] = sx / m; gz[k] = sz / m; spitze[k * 2] = (ho % T + 0.5) * d; spitze[k * 2 + 1] = ((ho / T | 0) + 0.5) * d;
      const X = x0 + (i + 0.5) * R, Z = z0 + (j + 0.5) * R; fein[k] = H.feinsteStufe(X, Z) >= 13 ? 1 : 0;
    }
  }
  // wie weit ragt das Feld über seine Umgebung (3 km)?
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let s = 0, m = 0; for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) { const v = mittel[klemme(j + b, 0, n - 1) * n + klemme(i + a, 0, n - 1)]; if (v > -400) { s += v; m++; } } rag[j * n + i] = m ? hoch[j * n + i] - s / m : 0; }
  const norm = Math.hypot(1, NEIG), schaut = Array.from({ length: RICHT }, (_, b) => { const a = b / RICHT * 2 * Math.PI; return [Math.sin(a), -Math.cos(a)]; }), lager = new Map();
  /** Tragwerte und Reisegeschwindigkeit je Feld zu einer vollen halben Stunde */
  function stunde(h) {
    const s = Math.round(h * 2) / 2; if (lager.has(s)) return lager.get(s);
    const st = tag.stand(s), sonne = tag.sonne(s).richtung, w = tag.hoehenwind(st.zi - 200, st.zi, s), ww = Math.hypot(w.x, w.z), basis = Math.min(st.zi, st.lcl), gut = steigwert(st), F = new Float32Array(N), V = new Float32Array(N);
    const licht = schaut.map(([a, b]) => Math.max(0, (sonne.x * a * NEIG + sonne.y + sonne.z * b * NEIG) / norm)), an = schaut.map(([a, b]) => -(w.x * a + w.z * b));
    for (let k = 0; k < N; k++) {
      if (!(mittel[k] > -400)) continue; let S = 0, W = 0, U = 0; for (let b = 0; b < RICHT; b++) { const a = hang[k * RICHT + b]; S += a * licht[b]; if (an[b] > 0) W += a * an[b]; else U -= a * an[b]; }
      const f = klemme(0.10 + 0.70 * glatt(0.06, 0.34, S) * glatt(-150, 400, rag[k]) + 0.35 * Math.min(1, W / 1.4) - (ww > 4 ? 0.35 * glatt(0.5, 2.5, U - W) : 0), 0.05, 1);
      F[k] = f; if (mittel[k] > basis - 150) continue;            // da kommt niemand drüber
      const steigen = Math.max(0.12, gut) * (0.22 + 0.78 * f) * 0.62, eng = 1 - 0.45 * glatt(basis - 450, basis - 50, hoch[k]);      // knapp unter der Basis über den Grat: mühsam
      V[k] = FAHRT * steigen / (steigen + SINKEN) * eng * (fein[k] ? 1 : 0.35);
    }
    const o = { F, V, basis, gut, wind: w, stand: st }; lager.set(s, o); return o;
  }
  const feld = (X, Z) => { const i = Math.floor((X - x0) / R), j = Math.floor((Z - z0) / R); return i < 0 || j < 0 || i >= n || j >= n ? -1 : j * n + i; };
  const ort = (k) => ({ x: x0 + (k % n + 0.5) * R, z: z0 + ((k / n | 0) + 0.5) * R });
  // Linie, auf der man fliegt: am Kamm, ein Stück zur Sonnenseite hinaus
  function linie(k, h) { const o = ort(k); if (rag[k] < 120) return o; const s = tag.sonne(h).richtung, l = Math.hypot(s.x, s.z) || 1; return { x: x0 + (k % n) * R + spitze[k * 2] + s.x / l * 150, z: z0 + (k / n | 0) * R + spitze[k * 2 + 1] + s.z / l * 150 }; }
  return { n, x0, z0, hoch, mittel, rag, fein, stunde, feld, ort, linie, tag };
}

/** Schnellster Weg von einem Feld zu allen anderen. rueck: Wege zu diesem Feld hin. Rückgabe: Ankunft in s, Vorgänger */
export function wege(TK, von, uhr, { rueck = false, bis = 1e9 } = {}) {
  const { n } = TK, N = n * n, t = new Float32Array(N).fill(Infinity), vor = new Int32Array(N).fill(-1), fertig = new Uint8Array(N), hk = [von], ht = [0]; t[von] = 0;
  const rein = (k, v) => { let i = hk.length; hk.push(k); ht.push(v); while (i) { const p = (i - 1) >> 1; if (ht[p] <= v) break; hk[i] = hk[p]; ht[i] = ht[p]; i = p; } hk[i] = k; ht[i] = v; };
  const raus = () => { const k = hk[0], lk = hk.pop(), lt = ht.pop(), m = hk.length; if (m) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= m) break; if (c + 1 < m && ht[c + 1] < ht[c]) c++; if (ht[c] >= lt) break; hk[i] = hk[c]; ht[i] = ht[c]; i = c; } hk[i] = lk; ht[i] = lt; } return k; };
  while (hk.length) {
    const k = raus(); if (fertig[k]) continue; fertig[k] = 1; if (t[k] > bis) break;
    const S = TK.stunde(uhr + (rueck ? 0 : t[k] / 3600)), i = k % n, j = (k / n) | 0, v0 = S.V[k]; if (!(v0 > 0) && k !== von) continue;
    for (const [a, b] of NACHBARN) {
      const p = i + a, q = j + b; if (p < 0 || q < 0 || p >= n || q >= n) continue; const m = q * n + p, v1 = S.V[m]; if (fertig[m] || !(v1 > 0)) continue;
      if (Math.abs(a) + Math.abs(b) === 3) { const z1 = (j + (Math.abs(b) === 2 ? b / 2 : 0)) * n + i + (Math.abs(a) === 2 ? a / 2 : 0); if (!(S.V[z1] > 0)) continue; }
      const l = Math.hypot(a, b), wind = (S.wind.x * a + S.wind.z * b) / l * (rueck ? -1 : 1), v = Math.max(1.5, 2 / (1 / (v0 || v1) + 1 / v1) + 0.6 * wind), d = t[k] + l * R / v;
      if (d < t[m]) { t[m] = d; vor[m] = k; rein(m, d); }
    }
  }
  return { t, vor, von, rueck };
}
/** Felder vom Anfang des Wegs bis nach k (bei rueck: von k bis zum Ziel) */
function felder(w, k) { const l = []; for (let i = 0; k >= 0 && i < 4000; i++) { l.push(k); if (k === w.von) break; k = w.vor[k]; } return w.rueck ? l : l.reverse(); }

/** Wegpunkte alle 400 m aus einer Feldfolge, geglättet; ecken: Stellen, die genau getroffen werden (Start, Wenden) */
function strasse(TK, abschnitte, H) {
  const aus = []; let s = 0;
  for (const A of abschnitte) {
    let P = A.felder.map((k, i) => (i === 0 ? A.von : i === A.felder.length - 1 ? A.nach : TK.linie(k, A.uhr))); if (P.length < 2) P = [A.von, A.nach];
    for (let r = 0; r < 2; r++) P = P.map((p, i) => (i === 0 || i === P.length - 1 ? p : { x: 0.25 * (P[i - 1].x + P[i + 1].x) + 0.5 * p.x, z: 0.25 * (P[i - 1].z + P[i + 1].z) + 0.5 * p.z }));
    const F = TK.stunde(A.uhr).F;
    for (let i = 1; i < P.length; i++) {
      const a = P[i - 1], b = P[i], l = Math.hypot(b.x - a.x, b.z - a.z), m = Math.max(1, Math.round(l / 400));
      for (let q = aus.length ? 1 : 0; q <= m; q++) { const p = { x: a.x + (b.x - a.x) * q / m, z: a.z + (b.z - a.z) * q / m }, k = TK.feld(p.x, p.z); if (aus.length) s += Math.hypot(p.x - aus.at(-1).x, p.z - aus.at(-1).z); aus.push({ ...p, s, f: k < 0 ? 0.1 : F[k], hoch: k < 0 ? H.hoehe(p.x, p.z) : TK.hoch[k] }); }
    }
    aus.at(-1).wende = A.name;
  }
  return aus;
}

const km = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) / 1000;

/** Feste Wendepunkte (von Hand auf der Karte gesetzt) zu einer Strecke verbinden. punkte: [{ x, z, name }], von: { x, z } */
export async function verbinde({ H, TK, von, punkte, uhr }) {
  const abschnitte = []; let a = von, t = uhr, k = reiseFeld(TK, a, uhr);
  for (const b of punkte) {
    const w = wege(TK, k, t), m = reiseFeld(TK, b, t, w); if (m < 0) return null;
    abschnitte.push({ felder: felder(w, m), von: a, nach: b, name: b.name, uhr: t + w.t[m] / 7200 }); t += w.t[m] / 3600; a = b; k = m; await luftholen();
  }
  // Erreicht ist ein Punkt sonst ab 800 m, der letzte ab 1500 m. Wer einen in der Nähe setzt, wäre damit sofort da: Bei kurzen Stücken ist der Kreis kleiner
  const S = strasse(TK, abschnitte, H); let l = 0; S.filter((p) => p.wende).forEach((p, i, L) => { const v = i ? punkte[i - 1] : von; p.kreis = Math.max(150, Math.min(i === L.length - 1 ? 1500 : 800, 0.4 * Math.hypot(p.x - v.x, p.z - v.z))); }); for (let i = 0; i < punkte.length; i++) l += km(i ? punkte[i - 1] : von, punkte[i]);
  return { punkte: S, wenden: punkte, km: l, stunden: t - uhr, art: "eigene Strecke", TK };
}
/** Feld eines Orts; ist es unfliegbar (Gipfel über der Basis) oder unerreichbar, das nächste brauchbare */
function reiseFeld(TK, p, uhr, w = null) {
  const k = TK.feld(p.x, p.z); if (k < 0) return -1; const V = TK.stunde(uhr).V, gut = (q) => (w ? w.t[q] < 1e9 : V[q] > 0); if (gut(k)) return k;
  let best = -1, d0 = 1e9; const i = k % TK.n, j = (k / TK.n) | 0; for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) { const x = i + a, z = j + b, d = a * a + b * b; if (x < 0 || z < 0 || x >= TK.n || z >= TK.n || d >= d0) continue; if (gut(z * TK.n + x)) { d0 = d; best = z * TK.n + x; } }
  return best;
}

/**
 * Eine Runde für den Tag. start: { x, z, name }, namen: [{ x, z, name, h, rang }] mögliche Wendepunkte, dauer: Stunden, die der Flug füllen darf
 * Rückgabe: { punkte: alle 400 m { x, z, s, f, hoch, wende? }, wenden, km, stunden, art, TK, heim(x, z, uhr) } oder null
 */
export async function planeStrecke({ H, tag, start, namen, uhr, dauer, seed = 1, weite = null, meiden = null }) {
  const zz = zufall(seed), TK = await baueTragkarte({ H, tag, x: start.x, z: start.z, weite: weite ?? klemme(dauer * 10500 + 3000, 12000, 62000) });
  const S = reiseFeld(TK, start, uhr); if (S < 0) return null; const Tmax = dauer * 3600, hin = wege(TK, S, uhr, { bis: Tmax * 0.75 }), heim = wege(TK, S, uhr + dauer * 0.75, { rueck: true, bis: Tmax });
  // Wendepunkte: je 6-km-Block der beste (guter Tragwert, eigenständiger Gipfel)
  const blocks = new Map(), F = TK.stunde(uhr + dauer * 0.45);
  for (const g of namen) {
    if (meiden?.has(g.name)) continue;      // in einer weiteren Runde geht es zu anderen Gipfeln
    const k = TK.feld(g.x, g.z); if (k < 0 || !TK.fein[k] || km(start, g) < 4 || (g.h ?? 0) > F.basis + 350) continue; const m = reiseFeld(TK, g, uhr, hin); if (m < 0 || hin.t[m] + heim.t[m] > Tmax) continue;
    const w = F.F[m] + 0.12 * Math.min(4, Math.sqrt(g.rang ?? 1)) + 0.1 * zz(), b = `${Math.floor(g.x / 6000)}/${Math.floor(g.z / 6000)}`; if (!(blocks.get(b)?.w > w)) blocks.set(b, { ...g, k: m, w });
  }
  let kand = [...blocks.values()].sort((a, b) => b.w - a.w).slice(0, 48); const L = [];
  const nimm = (P, T, l, faktor, art) => { const voll = T / Tmax; if (voll > 1 || l < 5) return; L.push({ P, T, l, art, wert: l * faktor * (0.93 + 0.14 * zz()) * (P.reduce((s, p) => s + p.w, 0) / P.length * 0.35 + 0.75) }); };
  for (const p of kand) {
    const l = 2 * km(start, p); nimm([p], hin.t[p.k] + heim.t[p.k], l, 1, "Ziel und zurück");
    const w = wege(TK, p.k, uhr + hin.t[p.k] / 3600, { bis: Tmax - hin.t[p.k] }); p.weg = w; await luftholen();
    for (const q of kand) { if (q === p || !(w.t[q.k] < 1e9)) continue; const s = [km(start, p), km(p, q), km(q, start)], u = s[0] + s[1] + s[2], T = hin.t[p.k] + w.t[q.k] + heim.t[q.k]; if (Math.min(...s) < 0.12 * u) continue; const fai = Math.min(...s) >= 0.28 * u; nimm([p, q], T, u, fai ? 1.45 : 1.15, fai ? "FAI-Dreieck" : "Dreieck"); }
  }
  if (!L.length) return null;
  L.sort((a, b) => b.wert - a.wert);
  let best = null;
  for (const c of L.slice(0, 1 + Math.floor(zz() * 3)).slice(-1).concat(L.slice(0, 6))) { const r = baue(c); r.luecke = groessteLuecke(r.punkte, TK, uhr + dauer / 2); if (!best || r.luecke < best.luecke) best = r; if (r.luecke <= 0) break; }
  return best;

  function baue(c) {
    const [p, q] = c.P, A = [{ felder: felder(hin, p.k), von: start, nach: p, name: p.name, uhr: uhr + hin.t[p.k] / 7200 }]; let t = uhr + hin.t[p.k] / 3600, l = p;
    if (q) { A.push({ felder: felder(p.weg, q.k), von: p, nach: q, name: q.name, uhr: t + p.weg.t[q.k] / 7200 }); t += p.weg.t[q.k] / 3600; l = q; }
    A.push({ felder: felder(heim, l.k), von: l, nach: start, name: start.name, uhr: t + heim.t[l.k] / 7200 });
    return { punkte: strasse(TK, A, H), wenden: [...c.P, start].map((w) => ({ x: w.x, z: w.z, name: w.name, h: w.h })), km: c.l, stunden: c.T / 3600, art: c.art, TK,
      heim: (x, z, h) => { const k = reiseFeld(TK, { x, z }, h, heim); return k < 0 ? null : { punkte: strasse(TK, [{ felder: felder(heim, k), von: { x, z }, nach: start, name: start.name, uhr: h }], H), wenden: [start], km: km({ x, z }, start), stunden: heim.t[k] / 3600, art: "Heimweg", TK }; } };
  }
}
/** Wie viele Meter fehlen an der weitesten Talquerung, wenn man knapp unter der Basis losgleitet? (≤ 0: geht überall) */
function groessteLuecke(P, TK, uhr) {
  const basis = TK.stunde(uhr).basis; let y = basis - 200, fehlt = -1e9;
  for (let i = 1; i < P.length; i++) { const d = P[i].s - P[i - 1].s; if (P[i].f >= 0.5 && P[i].hoch > basis - 1600) { fehlt = Math.max(fehlt, P[i].hoch - 350 - y); y = basis - 200; } else y -= d / 7.5; fehlt = Math.max(fehlt, P[i].hoch < basis - 200 ? P[i].hoch + 60 - y : 0); }
  return fehlt;
}

/** Verfolgt den Flug entlang einer Strecke: welcher Punkt ist erreicht, was kommt als Nächstes? */
export function verfolge(route) {
  let P = route.punkte, i = 0; const V = { route, punkte: P, fertig: false, erreicht: [], naechste: 0, minuten: 0 };
  const wendeNach = (k) => { for (let j = k; j < P.length; j++) if (P[j].wende) return j; return P.length - 1; };
  let w = wendeNach(1);
  /** Ort melden; gibt den Namen der Wende zurück, wenn sie gerade erreicht wurde */
  V.nimm = (p) => {
    if (V.fertig) return null; let d0 = 1e18, best = i; const bis = Math.min(w, i + 20);
    for (let j = i; j <= bis; j++) { const d = (P[j].x - p.x) ** 2 + (P[j].z - p.z) ** 2; if (d < d0) { d0 = d; best = j; } } i = best;
    if (Math.hypot(P[w].x - p.x, P[w].z - p.z) < (P[w].kreis ?? (w >= P.length - 1 ? 1500 : 800))) { const name = P[w].wende; V.erreicht.push(name); V.naechste++; i = w; if (w >= P.length - 1) V.fertig = true; else w = wendeNach(w + 1); return name; }
    return null;
  };
  V.setze = (r) => { P = V.punkte = r.punkte; V.route = r; i = 0; w = wendeNach(1); V.naechste = 0; V.fertig = false; };
  /** Er ist weit neben die Linie geraten: Weg von hier zur nächsten Wende neu suchen, danach geht es weiter wie geplant */
  V.vonHier = (p, uhr, H) => {
    const TK = V.route.TK; if (!TK) return false; const k = reiseFeld(TK, p, uhr); if (k < 0) return false; const w0 = wege(TK, k, uhr), m = reiseFeld(TK, P[w], uhr, w0); if (m < 0) return false;
    const neu = strasse(TK, [{ felder: felder(w0, m), von: { x: p.x, z: p.z }, nach: P[w], name: P[w].wende, uhr: uhr + w0.t[m] / 7200 }], H), ab = neu.at(-1).s - P[w].s; neu.at(-1).kreis = P[w].kreis;
    P = neu.concat(P.slice(w + 1).map((q) => ({ ...q, s: q.s + ab }))); i = 0; w = wendeNach(1); V.punkte = P; return true;
  };
  /** Punkt der Strecke, s Meter voraus (höchstens bis zur nächsten Wende) */
  V.vor = (s) => { const z = P[i].s + s; let j = i; while (j < w && P[j].s < z) j++; return P[j]; };
  V.ab = (k) => P[Math.min(P.length - 1, i + k)]; V.letzter = () => P.length - 1 - i;
  V.fortschritt = (x, z) => { let d0 = 1e18, b = i; for (let j = i, e = Math.min(w, i + 24); j <= e; j++) { const d = (P[j].x - x) ** 2 + (P[j].z - z) ** 2; if (d < d0) { d0 = d; b = j; } } return { s: P[b].s - P[i].s, quer: Math.sqrt(d0), f: P[b].f }; };
  Object.defineProperties(V, { rest: { get: () => P[P.length - 1].s - P[i].s }, bisWende: { get: () => P[w].s - P[i].s }, wende: { get: () => P[w] }, hier: { get: () => P[i] } });
  return V;
}
