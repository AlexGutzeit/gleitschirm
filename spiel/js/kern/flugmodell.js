// flugmodell.js – Flugphysik des Gleitschirms (ohne Zeichnung, läuft im Browser und in Node).
//
// Modell (Claude, 26.12.2026):
// • Schirm + Pilot als ein starrer Körper mit Schwerpunkt fast beim Piloten (Pendel). Die Kappe ist ein Bogen aus
//   N Flügelstücken; jedes Stück sieht seine EIGENE Anströmung (Fahrt + Drehung + Wind an seiner Stelle) und hat seinen
//   eigenen Anstellwinkel, seine Bremse und seinen Füllzustand. Daraus ergeben sich Kurven, Rollen, Pendeln, Abriss,
//   Trudeln und Klapper ohne eigene Regeln.
// • Induzierte Strömung: diskrete Traglinie auf dem Bogen – an jeder Stücksgrenze geht ein Wirbel nach hinten ab, seine
//   Stärke ist der Sprung der Zirkulation. Daraus folgen Abwind und induzierter Widerstand je Stück, auch bei ungleicher
//   Last (Bremse einseitig, Klapper mit Randwirbel, Böe unter einer Seite); verzögert um den Aufbau des Nachlaufs.
// • Mitbewegte Luft: eingeschlossene Luft (träge, ohne Gewicht) und Scheinmasse der umströmten Kappe; Bewegungsgleichung
//   als zusätzliche Trägheit (nur gegen Beschleunigung, siehe schritt()).
// • Bremse: wirkt auf die äußeren Stücke (Wölbung ↑, Widerstand ↑, Abriss früher). Beschleuniger: weniger Anstellung.
//   Gewichtsverlagerung: Moment aus dem seitlich versetzten Pilotengewicht.
// • Klapper: fällt der Anstellwinkel eines Stücks unter alphaKlapp, fällt es ein (Füllung → 0) und reißt Nachbarn mit;
//   Wiederöffnen von selbst, schneller mit Pumpen. Eingeklappt: kein Auftrieb, Widerstand des Tuchs.
// • Ohren: Der Pilot zieht die äußeren A-Leinen, die Flügelenden falten sich unter die Kappe und bleiben zu, solange er hält. Danach
//   öffnen sie wie ein Klapper: von selbst oder erst mit Bremsimpuls, je nach Schirm.
// • B-Stall (nur Schirme mit drei Leinenebenen): Die heruntergezogenen B-Leinen knicken das Profil, die Strömung reißt über der ganzen
//   Spannweite ab, die Kappe sinkt fast senkrecht. Losgelassen kippt sie vor und fliegt wieder an.
// • Abgerissen: Platte als Normalkraft plus Nasensog (Tangentialkraft zur Vorderkante, Sheldahl & Klimas 1981).
// • Pilot an den Karabinern: Kappe und gespannte Leinen sind auch in Wirklichkeit EIN starrer Körper (A- und B-Gurt laufen am
//   selben Karabiner zusammen) und drehen sich um den Piloten. Der Pilot selbst hängt dort beweglich: Er pendelt um die
//   Karabinerachse nach (≈ 1,6 s) und kann sich gegen die Kappe verdrehen – die Tragegurte halten ihn nur wie eine
//   Zweifadenaufhängung. Dreht die Kappe nach einem Klapper schnell weg, bleibt er zurück und twistet ein; dann klemmen die
//   Bremsleinen. Das Drehmoment wirkt auf die Kappe zurück, das Nachpendeln (Hebel 0,3 m) nicht (vernachlässigt).
// • Verhänger: z.halt (Füllung, die je Stück höchstens möglich ist) setzt zusammenstoss.js nach einer Berührung mit einem anderen Schirm.
// • Krawatte: Nach einem großen Klapper kann das Ohr zwischen die eigenen Leinen geraten und öffnet dann nicht mehr (z.krawatte: seite, breite als Anteil der
//   Halbspannweite, fest 1 … 0). Sein Tuch bremst außen, der Schirm dreht dorthin in die Spirale. Lösen: Drehung stoppen, Stabiloleine ziehen (Hände „an den Ohren“),
//   tief pumpen, notfalls Fullstall. Bei schneller Drehung sitzt sie fest.
//   z.rettung: gezogener Rettungsschirm (rettung.js); z.geholt: wie weit der Gleitschirm danach eingeholt ist (0 … 1).
// Annahmen: keine Verformung der Kappe außer Bremse/Klapper, Leinen immer gespannt, Scheinmasse ohne
// Wind-Beschleunigung, Nachlauf körperfest nach hinten.
// Ersatzterme (als ERSATZTERM markiert): Nick-, Roll- und Gierdämpfung, Verformung der Kappe beim Gewichtverlagern.

import { v, add, sub, mul, addS, dot, cross, len, norm, klemme, glatt, q, dreh, drehZurueck, qSchritt, qAchse, qMul, invertiere6, matVec6 } from "./mathe.js";
import { retterSchritt, fuellgrenze } from "./rettung.js";

export const G = 9.81;
const RAD = Math.PI / 180;
// Gezogene Bremse wölbt das Profil: Der Staupunkt bleibt auch bei kleinerem Anstellwinkel unter der Nase, die Klappgrenze wandert mit. Nach der Theorie dünner Profile (Glauert 1927, Klappe über 20–30 % der Tiefe)
// um das 0,54- bis 0,56-Fache der Verschiebung des Nullauftriebs. Deshalb verhindert schnelles Nachziehen einen Klapper (DHV-Info 186), dauerndes Anbremsen aber kaum: Dabei sinkt der Anstellwinkel mit.
const KLAPP_BREMSE = 0.55;
const RHO0 = 1.10;         // Dichte für Scheinmasse und eingeschlossene Luft (≈ 1000 m)

export function luftdichte(h) { return 1.225 * Math.pow(Math.max(0.3, 1 - 2.25577e-5 * h), 4.2559); }

// ------------------------------------------------------------------ Profil eines Stücks
// ablIst: Ablösezustand der Strömung (0 anliegend … 1 abgelöst), der dem Anstellwinkel nachhinkt (siehe schritt); ohne Angabe
// gilt der eingeschwungene Wert. Solange die Strömung nach einem schnellen Anstieg noch anliegt, trägt das Profil über seinen
// ruhenden Höchstauftrieb hinaus (dynamischer Strömungsabriss, Leishman & Beddoes 1989; +25 % [A]).
export function polare(alpha, d, P, ablIst) {
  const a0 = P.alpha0 * RAD + P.bremseAlpha0 * RAD * d;
  const aMax = P.alphaMax * RAD + P.bremseAlphaMax * RAD * d;
  const clLin = P.a0 * (alpha - a0);
  const clMax = P.a0 * (aMax - a0);
  // Übergang in die abgelöste Strömung (ebene Platte)
  const tRuhe = glatt(aMax, aMax + P.stallBreite * RAD, alpha) * (alpha > 0 ? 1 : 0);
  const t = ablIst ?? tRuhe;
  const tn = glatt(-12 * RAD, -20 * RAD, alpha);        // stark negativ: Platte von oben
  // Abgerissen (große Anstellwinkel): Kraft steht senkrecht auf der Kappe (Normalkraft). Die tief gezogene Hinterkante
  // kippt die wirksame Sehne nach hinten (≈ 12° bei voller Bremse) – die Kappe hängt zurück. Freigegeben kippt sie wieder
  // vor, der Druckpunkt liegt weit hinten (Moment Nase runter) → der Schirm schießt vor und fliegt wieder an.
  // Kommt die Luft von hinten (Rückwärtsflug), verliert die Kappe den Innendruck: kaum Kraft außer Widerstand.
  const aP = alpha + 12 * RAD * d;
  const rueck = glatt(100 * RAD, 125 * RAD, Math.abs(aP));
  const cn = (0.10 + 1.45 * Math.abs(Math.sin(aP))) * (1 - 0.6 * d * 0.5) * (1 - 0.75 * rueck);
  // Nasensog: Auch abgerissen umströmt die Luft die dicke, runde Nase und saugt sie nach vorn; an der scharfen Hinterkante
  // nicht. Profilmessungen über 0–180° (Sheldahl & Klimas 1981) zeigen zur Vorderkante eine Tangentialkraft von
  // ≈ 0,02–0,03 bei α 65–75° und 0,07–0,11 bei 85–95°. Mit tief gezogener Hinterkante (Kappe als Schale) entfällt sie.
  const ct = P.nasensog * glatt(35 * RAD, 60 * RAD, aP) * (1 - glatt(105 * RAD, 125 * RAD, aP)) * (1 - d);
  const platteCl = cn * Math.cos(aP) * Math.sign(Math.sin(aP) || 1) + ct * Math.sin(aP);
  const platteCd = cn * Math.abs(Math.sin(aP)) - ct * Math.cos(aP) + 0.6 * rueck;
  let cl = Math.min(clLin, clMax * (1 + 0.25 * Math.max(0, tRuhe - t)));
  const cdB = P.cdBremse * (0.15 * d + 0.85 * d * d);  // ausgeschlagene Hinterkante: Widerstand wächst etwa quadratisch
  let cd = P.cd0 + P.k2 * (cl - P.clMinD) ** 2 + cdB;
  let cm = P.cm0 + P.cmBremse * d;
  // Gleich hinter dem Abriss hält ein gewölbtes Profil noch einen großen Teil seines Auftriebs (bei tiefer Bremse weniger:
  // die Kappe faltet sich), erst weit dahinter wird es zur Platte.
  const nachAbriss = clMax * (0.78 - 0.30 * glatt(aMax, aMax + 30 * RAD, alpha)) * (1 - 0.55 * d);
  const wPl = glatt(aMax + 12 * RAD, 65 * RAD, Math.abs(alpha));
  const clAb = nachAbriss * (1 - wPl) + platteCl * wPl;
  const cdAb = (cd + 0.30 * glatt(aMax, aMax + 15 * RAD, alpha)) * (1 - wPl) + (platteCd + cdB) * wPl;
  cl = cl * (1 - t) + clAb * t;  cd = cd * (1 - t) + cdAb * t;
  const tt = Math.max(t, tn);
  if (tn > 0) { cl = cl * (1 - tn) + platteCl * tn; cd = cd * (1 - tn) + (platteCd + cdB) * tn; }
  // Freigegeben füllt sich die Kappe von vorn, der Druckpunkt liegt weit hinten → Moment Nase runter (sie schießt vor);
  // mit tief gezogener Bremse hängt die Kappe zurück (leicht Nase hoch).
  cm = cm * (1 - tt) + (-(P.cmAbriss * (1 - d) - 0.05 * d) * Math.sin(aP)) * tt;
  return { cl, cd, cm, abriss: t, ruhe: tRuhe };
}

// ------------------------------------------------------------------ Geometrie und Massen
export function baueSchirm(d, pilot, opt = {}) {
  const N = opt.stuecke || 24;
  const Sf = d.flaecheFlach, bf = Math.sqrt(d.streckungFlach * Sf), sf = bf / 2, k = d.sehnenSpitze, p = d.bogenExponent;
  const cRoot = Sf / (2 * sf * (k + (1 - k) * Math.PI / 4));
  const sehne = (u) => cRoot * (k + (1 - k) * Math.sqrt(Math.max(0, 1 - u * u)));
  // Bogen: Winkel phi(u) = phiTip·|u|^p, Punkte durch Aufsummieren
  function bogen(phiTip, M = 600) {
    const xs = [0], ys = [0];
    for (let i = 1; i <= M; i++) {
      const u = (i - 0.5) / M, ph = phiTip * Math.pow(u, p);
      xs.push(xs[i - 1] + Math.cos(ph) * sf / M); ys.push(ys[i - 1] - Math.sin(ph) * sf / M);
    }
    let Sp = 0; for (let i = 1; i <= M; i++) { const u = (i - 0.5) / M; Sp += 2 * sehne(u) * Math.cos(phiTip * Math.pow(u, p)) * sf / M; }
    return { xs, ys, M, bp: 2 * xs[M], Sp };
  }
  let lo = 0.1, hi = 1.7;
  for (let it = 0; it < 50; it++) { const m = (lo + hi) / 2, b = bogen(m); if (b.bp * b.bp / b.Sp > d.streckungProj) lo = m; else hi = m; }
  const phiTip = (lo + hi) / 2, B = bogen(phiTip);
  const anBogen = (u) => { const a = Math.abs(u) * B.M, i = Math.min(B.M - 1, Math.floor(a)), f = a - i; const x = B.xs[i] + (B.xs[i + 1] - B.xs[i]) * f, y = B.ys[i] + (B.ys[i + 1] - B.ys[i]) * f; return { x: Math.sign(u) * x, y }; };

  const H = d.leinenHoehe, zq = -0.10 * cRoot;
  const mW = d.gewichtSchirm, mP = pilot.startgewicht - mW;
  const roh = [];
  for (let i = 0; i < N; i++) {
    const u0 = -1 + 2 * i / N, u1 = u0 + 2 / N, uc = (u0 + u1) / 2;
    let S = 0; for (let j = 0; j < 20; j++) { const u = u0 + (j + 0.5) * (u1 - u0) / 20; S += sehne(u) * sf * (u1 - u0) / 20; }
    const ph = Math.sign(uc) * phiTip * Math.pow(Math.abs(uc), p);
    const b = anBogen(uc);
    // Pfeilung: die Hinterkante verläuft fast gerade, die Eintrittskante läuft zu den Ohren zurück → die Viertelsehne der
    // äußeren Stücke liegt hinter der Mitte (Richtungsstabilität wie bei einer Pfeilfeder)
    const zPfeil = zq + d.pfeilung * 0.75 * (cRoot - sehne(uc));
    roh.push({ u: uc, u0, u1, S, c: sehne(uc), phi: ph, r: v(b.x, H + b.y, zPfeil),
      n0: v(Math.sin(ph), Math.cos(ph), 0), t0: v(Math.cos(ph), -Math.sin(ph), 0), seite: uc < 0 ? -1 : 1,
      bremsGewicht: glatt(d.bremsBereich[0], d.bremsBereich[1], Math.abs(uc)) * (1 - 0.2 * glatt(0.9, 1.0, Math.abs(uc))),
      schraenkung: d.schraenkung * (1 - Math.cos(ph)),
      // Stabiloleine am B-Gurt: der Beschleuniger senkt die Ohren weniger ab als die Mitte
      barAnteil: 1 - d.beschleunigerOhr * glatt(0.6, 1.0, Math.abs(uc)) });
  }
  // Schwerpunkt (nur echte Masse)
  const rPilot0 = v(0, -0.30, 0.05);
  let cg = mul(rPilot0, mP);
  for (const s of roh) cg = addS(cg, s.r, mW * s.S / Sf);
  cg = mul(cg, 1 / (mP + mW));
  for (const s of roh) s.r = sub(s.r, cg);
  const rPilot = sub(rPilot0, cg), rLeinen = sub(v(0, H * 0.45, zq * 0.5), cg);

  // Massenmatrix (6×6) um den Schwerpunkt: Punktmassen + Eigenträgheit Pilot
  const Mrb = Array.from({ length: 6 }, () => new Array(6).fill(0));
  function punkt(M6, m, r) {
    const rx = [[0, -r.z, r.y], [r.z, 0, -r.x], [-r.y, r.x, 0]];   // [r]×
    for (let a = 0; a < 3; a++) {
      M6[a][a] += m;
      for (let b = 0; b < 3; b++) {
        M6[a][3 + b] += -m * rx[a][b];   // P = m v − m [r]× ω  (= m (v + ω×r))
        M6[3 + a][b] += m * rx[a][b];
        let s = 0; for (let c = 0; c < 3; c++) s += rx[a][c] * rx[c][b];
        M6[3 + a][3 + b] += -m * s;
      }
    }
  }
  punkt(Mrb, mP, rPilot);
  for (const s of roh) {
    punkt(Mrb, mW * s.S / Sf, s.r);
    punkt(Mrb, RHO0 * 0.6 * 0.19 * s.c * s.S, s.r);    // eingeschlossene Luft (träge, gewichtslos)
  }
  Mrb[3][3] += 10; Mrb[5][5] += 10;    // Pilot selbst (liegend im Gurtzeug); um die Hochachse dreht er sich eigenständig
  // Scheinmasse: je Stück senkrecht zur Fläche
  const Ma = Array.from({ length: 6 }, () => new Array(6).fill(0));
  for (const s of roh) {
    const ma = RHO0 * Math.PI / 4 * s.c * s.S * 0.84;
    const J = [s.n0.x, s.n0.y, s.n0.z, ...Object.values(cross(s.r, s.n0))];
    for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) Ma[a][b] += ma * J[a] * J[b];
  }
  const Mges = Mrb.map((r, i) => r.map((x, j) => x + Ma[i][j]));

  // Induzierte Strömung (diskrete Traglinie auf dem Bogen): an jeder Stücksgrenze k geht ein Wirbel nach hinten ab
  // (Körper +z), Stärke γ_k = Γ_{k−1} − Γ_k. Er induziert am Mittelpunkt jedes Stücks i (Querebene x-y, halber Wert des
  // fernen Nachlaufs, da halbunendlich): w = γ/(4π) · (ẑ × d)/|d|², d = P_i − B_k. Damit ergeben sich Abwind,
  // induzierter Widerstand, Munk-Verteilung des Bogens und die Randwirbel am Klapper von selbst.
  const grenze = [];
  for (let k = 0; k <= N; k++) { const u = -1 + 2 * k / N, b = anBogen(u); grenze.push({ x: b.x - cg.x, y: H + b.y - cg.y }); }
  const Kx = new Float64Array(N * (N + 1)), Ky = new Float64Array(N * (N + 1));
  for (let i = 0; i < N; i++) for (let k = 0; k <= N; k++) {
    const dx = roh[i].r.x - grenze[k].x, dy = roh[i].r.y - grenze[k].y, d2 = dx * dx + dy * dy;
    Kx[i * (N + 1) + k] = -dy / (4 * Math.PI * d2); Ky[i * (N + 1) + k] = dx / (4 * Math.PI * d2);
  }
  return {
    Kx, Ky, grenze,
    d, N, stuecke: roh, phiTip, spannweiteProj: B.bp, flaecheProj: B.Sp, cRoot, bf,
    masse: mP + mW, mPilot: mP, rPilot, rLeinen, cg, H,
    Mrb, Ma, Minv: invertiere6(Mges),
    wsMax: pilot.gewichtVerlagerung,
    // Aufhängung an den Tragegurten: Rückstellmoment je N Last [m]. Nicken: Schwerpunkt 0,30 m unter den Karabinern.
    // Gieren: Zweifadenaufhängung unten 0,47 m, oben im Mittel ≈ 0,55 der projizierten Spannweite, Länge H − 0,5 m
    haengung: { nick: 0.30, gier: 0.47 * 0.55 * B.bp / (4 * (H - 0.5)), Ix: 13 + mP * 0.09, Iy: 13 },
  };
}

// ------------------------------------------------------------------ Nässe
// Tropfen auf dem Obersegel machen die Oberfläche rau und wellig: Die Strömung löst früher ab, der Schirm geht mit weniger Bremse und bei Ohren
// ohne Gas leichter in den Sackflug (Warnung aller Hersteller). Stärke [A]: durchnässt 2,2° weniger bis zum Abriss, etwas mehr Widerstand;
// das Wassergewicht (1–2 kg) ist vernachlässigt. Kräftiger Regen durchnässt in ≈ 2 min, im Fahrtwind trocknet der Schirm in ≈ 10 min.
export function naesse(z, regen, dt) { z.nass = klemme((z.nass || 0) + dt * (regen > 0.02 ? regen / 120 : -1 / 600), 0, 1); }
function nassesProfil(S, nass) { const N = S._nass || (S._nass = { ...S.d.profil, von: 0 }); if (N.von !== nass) { N.von = nass; N.alphaMax = S.d.profil.alphaMax - 2.2 * nass; N.cd0 = S.d.profil.cd0 + 0.0025 * nass; } return N; }

// ------------------------------------------------------------------ Zustand
export function startZustand(S, pos, kursGrad, fahrt = 10.8) {
  const qq = qAchse(v(0, 1, 0), -kursGrad * RAD);   // Kurs 0 = Nord (−z), im Uhrzeigersinn
  return {
    p: { ...pos }, vb: v(0, -1.1, -fahrt), om: v(), qq, t: 0,
    f: new Float64Array(S.N).fill(1), alpha: new Float64Array(S.N), abriss: new Float64Array(S.N),
    wi: Float64Array.from({ length: 2 * S.N }, (_, j) => (j % 2 ? -0.6 : 0)), bL: 0, bR: 0, bLalt: 0, bRalt: 0, ws: 0, bar: 0,
    beschl: v(), kraftG: 1, geklappt: 0, abrissAnteil: 0, schlaff: 0, leer: 0, ohren: 0, bStall: 0, bNach: 0, ohrFlaeche: 0, ohrNach: 0,
    // Pilot gegenüber der Kappe: Winkel (rad) und eigene Drehraten um Quer- und Hochachse
    pilot: { nick: 0, gier: 0, wx: 0, wy: 0, moment: 0 },
    krawatte: null, wuerfel: Math.random,       // wuerfel: Zufall für das Verhängen (0 … 1); () => 1 schaltet es für Messungen ab
  };
}

// Lage des Piloten in der Welt (Kappe + eigene Verdrehung + eigenes Pendeln)
export function pilotLage(z) { return qMul(qMul(z.qq, qAchse(v(0, 1, 0), z.pilot.gier)), qAchse(v(1, 0, 0), z.pilot.nick)); }

// Rückstellung beim Eindrehen: erst wie eine Zweifadenaufhängung (sin), nach einer halben Umdrehung liegen die Leinenbündel
// umeinander – sie drehen nur noch schwach, aber stetig zurück
function twistMoment(psi) { const a = Math.abs(psi), s = Math.sign(psi); return s * (a < Math.PI / 2 ? Math.sin(a) : 1 - 0.65 * glatt(Math.PI / 2, 3.5, a)); }

function pendelPilot(S, z, dt) {
  const h = S.haengung, R = z.pilot, last = S.mPilot * G * klemme(z.kraftG, 0.05, 6);
  const kx = last * h.nick, ky = last * h.gier;
  const mx = -kx * Math.sin(R.nick) - 2 * 0.35 * Math.sqrt(kx * h.Ix) * (R.wx - z.om.x);      // Dämpfung ≈ 0,35: Körperspannung [A]
  const my = -ky * twistMoment(R.gier) - 2 * 0.22 * Math.sqrt(ky * h.Iy) * (R.wy - z.om.y);   // ≈ 0,22: Leinenreibung [A]
  R.wx += mx / h.Ix * dt; R.wy += my / h.Iy * dt;
  R.nick = klemme(R.nick + (R.wx - z.om.x) * dt, -1.4, 1.4); R.gier += (R.wy - z.om.y) * dt;
  R.moment = -my;
}

// Profil im B-Stall: oben geknickte Platte, die Luft kommt von unten. Die Hauptkraft steht senkrecht auf der Kappe (cn, Größenordnung Fallschirm [A]),
// der Knick quer durch die Kappe bremst auch jede Bewegung längs (ct). Sie greift dort an, wo die B-Leinen halten (cm) → die Kappe steht über dem Piloten.
// rein, los: Handbewegung je Sekunde · kipp: Losgelassen glättet sich das Profil, die A-Leinen tragen wieder und ziehen die Nase nach unten · daempf: Führen der Gurte
// beim Freigeben. Beides geeicht auf Vorschießen A bis ≈ 35°, B und C bis ≈ 45° ohne Frontklapper; bis zum Fliegen vergehen 3–4 s (echt eher 1–3 s).
const BS = { cn: 1.35, ct: 0.6, cm: -0.05, kipp: 0.5, daempf: 2.4, zeit: 3, rein: 1.3, los: 2.5 };
function bStallProfil(pol, alpha, k) {
  const n = BS.cn * Math.sin(alpha), t = BS.ct * Math.cos(alpha), si = Math.sin(alpha), co = Math.cos(alpha);
  pol.cl += (n * co - t * si - pol.cl) * k;
  pol.cd += (n * si + t * co - pol.cd) * k;
  pol.cm += (BS.cm * si - pol.cm) * k;
  pol.ruhe = Math.max(pol.ruhe, k);
}

// Verhängtes Ohr [A]: Tuch zwischen den Leinen, halb gefüllt und quer im Wind – mehr Widerstand als frei wehendes. Ein breites liegt mehrfach gefaltet, seine
// Stirnfläche wächst kaum mit der Breite (falt). Der Sack füllt sich in auf Sekunden. Geeicht: ⅙ der Halbspannweite hält man mit Gewicht, ab ¼ geht es ohne
// Eingreifen in die Spirale (Kurvenradius unter V²/g), bei der Hälfte in ein stehendes Trudeln mit 10–12 m/s.
const KRAWATTE = { cd: 0.05, falt: 0.16, max: 0.7, auf: 1.5, kipp: 0.49 };
function krawatte(S, z, ein, dt, pumpL, pumpR) {
  const dreh = Math.abs(z.om.y), W = z.krawatte;
  if (!W) {
    if (z.ohren > 0.02 || z.bStall > 0.02 || z.rettung) return;
    for (const seite of [-1, 1]) {
      let zu = 0, ganz = 0; for (let i = 0; i < S.N; i++) { const s = S.stuecke[i]; if (s.seite === seite) { zu += (1 - z.f[i]) * s.S; ganz += s.S; } } const g = zu / ganz; if (g < 0.42 || z.f[seite < 0 ? 0 : S.N - 1] > 0.4) continue;
      // je größer der Klapper und je schneller er dreht oder die Kappe schießt, desto eher schlägt das Ohr durch die Leinen
      const rate = (S.d.klapp.krawatte || 0) * (g - 0.35) / 0.5 * (0.4 + dreh / 0.8 + Math.abs(z.om.x) / 1.2); if (z.wuerfel() < rate * dt) { z.krawatte = { seite, breite: klemme(g * (0.3 + 0.5 * z.wuerfel()), 0.12, 0.5), fest: 1, zeit: 0 }; return; }
    }
    return;
  }
  W.zeit += dt; const ruhig = 1 - 0.85 * glatt(0.7, 1.7, dreh), schwer = 0.45 + 2 * W.breite, pump = Math.min(1, (W.seite < 0 ? pumpL : pumpR) / 1.5);
  W.stabilo = klemme((W.stabilo || 0) + (ein.ohren ? 2 : -4) * dt, 0, 1);
  W.fest -= dt * (ruhig * (0.16 * W.stabilo + 0.13 * pump) / schwer + (W.breite < 0.2 ? 0.02 : 0) + 1.1 * glatt(0.7, 0.9, z.abrissAnteil) * glatt(0.6, 0.8, Math.min(z.bL, z.bR))); if (W.fest <= 0) z.krawatte = null;
}

const bremsWirkung = (B, tot) => { const x = Math.max(0, (B - tot) / (1 - tot)); return Math.pow(x, 1.15); };

// ------------------------------------------------------------------ Kräfte
export function kraefte(S, z, ein, luft) {
  const d = S.d, P = z.nass > 0.02 ? nassesProfil(S, z.nass) : d.profil;
  const rho = luftdichte(z.p.y);
  const gB = drehZurueck(z.qq, v(0, -G, 0));
  let F = mul(gB, S.masse), M = v();
  const kappe = 1 - 0.97 * (z.geholt || 0);           // eingeholter Schirm (am Rettungsschirm): kaum noch Tuch im Wind
  if (z.geholt) M = add(M, add(cross(S.rPilot, mul(gB, S.masse * z.geholt)), mul(z.om, -60 * z.geholt)));
  // Verhänger: Das Gurtzeug kippt zur weichen Seite, dort trägt der Tragegurt weniger (Gegengewicht gleicht es aus)
  const ws = (z.krawatte ? klemme(z.ws + z.krawatte.seite * KRAWATTE.kipp * glatt(0.12, 0.35, z.krawatte.breite), -1.2, 1.2) : z.ws) * S.wsMax;
  // ERSATZTERM: gewichtWirkung > 1 = die belastete Seite verformt sich (Profil steiler, Kappe schert), der Schirm lenkt stärker
  // ein, als es der starre Hebel allein täte
  M = add(M, cross(v(ws * (d.gewichtWirkung || 1), 0, 0), mul(gB, S.mPilot)));
  M.y += z.pilot.moment;                              // der Pilot zieht über die Tragegurte an der Kappe
  const dTh = -d.beschleunigerWinkel * RAD * z.bar;
  // Kleine Klapper hängen dicht an der Faltlinie, große schleppen ihr Tuch weiter außen nach (mehr Hebel, dreht stärker weg)
  const tuchInnen = Math.min(1, d.klapp.tuchInnen + d.klapp.tuchKlein * (1 - glatt(0.42, 0.68, z.geklappt)));
  const bl = bremsWirkung(z.bL, d.bremsTotweg), br = bremsWirkung(z.bR, d.bremsTotweg);
  // Wind am Schwerpunkt (für Scheinmasse und Bezugsfahrt)
  const wCg = drehZurueck(z.qq, luft(z.p, z.t));
  const vaCg = sub(z.vb, wCg);
  for (let i = 0; i < S.N; i++) {
    const s = S.stuecke[i];
    const th = (d.einstellwinkel + s.schraenkung) * RAD + dTh * s.barAnteil;
    const ct = Math.cos(th), st = Math.sin(th);
    const c = v(s.n0.x * st, s.n0.y * st, -ct), n = v(s.n0.x * ct, s.n0.y * ct, st), sp = s.t0;
    const pw = add(z.p, dreh(z.qq, s.r));
    const wB = drehZurueck(z.qq, luft(pw, z.t));
    let va = sub(add(z.vb, cross(z.om, s.r)), wB);
    va.x -= z.wi[2 * i]; va.y -= z.wi[2 * i + 1];   // induzierte Strömung am Stück (Abwind)
    const vs = dot(va, sp), vp = addS(va, sp, -vs);
    const V2 = dot(vp, vp); if (V2 < 1e-4) continue;
    const V = Math.sqrt(V2);
    const alpha = Math.atan2(-dot(vp, n), dot(vp, c));
    const dB = (s.seite < 0 ? bl : br) * s.bremsGewicht;
    const pol = polare(alpha, dB, P, z.abriss[i]);
    if (z.bStall > 0) bStallProfil(pol, alpha, z.bStall);
    if (z.bNach > 0 && z.bStall < 1) pol.cm -= BS.kipp * z.bNach * (1 - z.bStall) * pol.abriss * Math.sin(alpha);
    const fill = z.f[i];
    const qd = 0.5 * rho * V2 * s.S * kappe;
    const dh = mul(vp, -1 / V), lh = cross(dh, sp);
    let Fi = add(mul(lh, qd * pol.cl * fill), mul(dh, qd * pol.cd * fill));
    Fi = addS(Fi, sp, -0.5 * rho * Math.abs(vs) * vs * s.S * 0.02);
    F = add(F, Fi);
    M = add(M, add(cross(s.r, Fi), mul(sp, qd * s.c * pol.cm * fill)));
    if (fill < 0.98) {
      // Eingefallenes Tuch: Vorn klappt es an der Faltlinie unter die Kappe, hinten hängt es noch an seinen Leinen. Sein
      // Widerstand greift deshalb zwischen dem alten Platz und der nächsten offenen Stelle an (tuchInnen: 0 = am alten Platz,
      // 1 = an der Faltlinie). Gestreckte Flügel mit wenig Leinen halten es weiter außen → sie drehen stärker weg.
      let jo = -1;
      for (let dj = 1; dj < S.N && jo < 0; dj++) for (const j of [i - dj, i + dj]) if (j >= 0 && j < S.N && z.f[j] > 0.5) { jo = j; break; }
      // Gehaltene Ohren liegen gefaltet an der Kappe und schlagen im Wind: Widerstand an der Faltlinie, cdOhr je Tuchfläche
      const ohr = z._ohrHalt[i], kr = z._krawatte[i], innen = tuchInnen * (1 - kr), rT = jo < 0 ? s.r : add(s.r, mul(sub(S.stuecke[jo].r, s.r), (innen + (1 - innen) * ohr) * (1 - fill)));
      const cdT = kr > 0 ? d.klapp.cdTuch + (z._krCd - d.klapp.cdTuch) * kr : d.klapp.cdTuch, FT = mul(dh, qd * (cdT + (d.cdOhr - cdT) * ohr) * (1 - fill));
      F = add(F, FT); M = add(M, cross(rT, FT));
    }
    z.alpha[i] = alpha; z._dB[i] = dB;
    z._ablSoll[i] = pol.ruhe; z._ablTau[i] = klemme((pol.ruhe > z.abriss[i] ? 1.6 : 2.4) * s.c / V, 0.05, 0.8);   // Ablösen schneller als Anlegen [A]
    z._gam[i] = klemme(0.5 * V * s.c * pol.cl * fill, -0.5 * V * s.c, 1.2 * V * s.c);   // Zirkulation (Kutta-Joukowski)
  }
  // Pilot und Leinen
  for (const [r, cda] of [[add(S.rPilot, v(ws, 0, 0)), d.pilotCdA], [S.rLeinen, d.leinenCdA]]) {
    const wB = drehZurueck(z.qq, luft(add(z.p, dreh(z.qq, r)), z.t));
    const va = sub(add(z.vb, cross(z.om, r)), wB);
    const Fd = mul(va, -0.5 * rho * cda * len(va));
    F = add(F, Fd); M = add(M, cross(r, Fd));
  }
  // ERSATZTERM (Annahme): Nick- und Rolldämpfung durch Pilot im Gurtzeug, Leinen und Verformung der Kappe, die das starre Modell
  // nicht von selbst hat; wächst mit dem Staudruck. Dämpfungsgrad des Nickpendelns ≈ 0,35.
  const qRel = Math.min(2.5, dot(vaCg, vaCg) / (10.8 * 10.8));
  // ERSATZTERM (Annahme): Gierdämpfung. Das Stückmodell liefert von sich aus nur Cn_r ≈ −0,006 bis −0,009; aus Flugdaten
  // bestimmte Werte für Gleitfallschirme liegen bei −0,012 (Zhao u. a. 2023) bis −0,085 (Slegers & Costello 2005),
  // Moment = Cn_r · ½ρV²·S·b · b·r/(2V). Abgelöste Teile dämpfen kaum noch (Trudeln).
  const Vg = Math.max(4, len(vaCg));
  const gier = d.gierDaempfung * (1 - 0.7 * z.abrissAnteil * (1 - z.bStall)) * 0.25 * rho * Vg * S.flaecheProj * S.spannweiteProj * S.spannweiteProj * z.om.y;
  // ERSATZTERM (Annahme): schlaffe Kappe nach dem Abriss. Solange sie sich nicht wieder prall gefüllt hat, verformt sie sich beim Vorschießen
  // und schluckt Nickbewegung – tiefe, wenig gestreckte Einsteigerflügel viel, schmale Wettbewerbsflügel kaum (stallDaempfung je Klasse).
  // Wer aus voller Bremse schlagartig loslässt, statt sie erst bei halber Bremse füllen zu lassen (leer), verliert die Hälfte davon.
  // Aus dem B-Stall gibt der Pilot die Gurte in seiner Hand frei und führt sie dabei: Das bremst das Vorkippen zusätzlich (BS.daempf).
  const nickD = d.nickDaempfung * (1 - z.schlaff) + d.nickGrund * (d.stallDaempfung * (1 - 0.5 * z.leer) * z.schlaff + BS.daempf * z.bNach);
  M = add(M, mul(v(-nickD * Math.max(0.3, qRel) * z.om.x, gier, -d.rollDaempfung * Math.max(0.3, qRel) * z.om.z), kappe));
  // Zirkulation → abgehende Wirbel an den Stücksgrenzen → induzierte Strömung je Stück (Sollwert, siehe schritt)
  const N1 = S.N + 1;
  for (let i = 0; i < S.N; i++) {
    let wx = 0, wy = 0;
    for (let k = 0; k <= S.N; k++) {
      const g = (k > 0 ? z._gam[k - 1] : 0) - (k < S.N ? z._gam[k] : 0);
      wx += S.Kx[i * N1 + k] * g; wy += S.Ky[i * N1 + k] * g;
    }
    z._wiSoll[2 * i] = wx; z._wiSoll[2 * i + 1] = wy;
  }
  return { F, M, wCg, vaCg };
}

// ------------------------------------------------------------------ ein Rechenschritt
// ein = { bremseL, bremseR (0…1), gewicht (−1 links … 1 rechts), beschleuniger (0…1), ohren, bStall (0 oder 1: Hände an den A- bzw. B-Gurten) }
// luft(posWelt, t) → Wind in Weltachsen (inkl. Turbulenz)
export function schritt(S, z, ein, luft, dt) {
  if (!z._dB) { z._dB = new Float64Array(S.N); z._gam = new Float64Array(S.N); z._wiSoll = new Float64Array(2 * S.N); z._ablSoll = new Float64Array(S.N); z._ablTau = new Float64Array(S.N).fill(0.3); z._ohrHalt = new Float64Array(S.N); z._krawatte = new Float64Array(S.N); }
  // Hände und Füße sind nicht beliebig schnell
  const rate = (ist, soll, r) => ist + klemme(soll - ist, -r * dt, r * dt);
  z.bLalt = z.bL; z.bRalt = z.bR;
  const frei = 1 - glatt(1.9, 2.8, Math.abs(z.pilot.gier));       // eingetwistet: Die Bremsleinen klemmen zwischen den Gurten
  // Ohren und B-Stall: Die Hände greifen an die Gurte, so lange bremst niemand. Eingetwistet kommt keiner an die Leinen
  z.bStall = rate(z.bStall, ein.bStall && S.d.leinen > 2 && frei > 0.5 ? 1 : 0, z.bStall > 0 && !ein.bStall ? BS.los : BS.rein);
  const K0 = z.krawatte; z.ohren = rate(z.ohren, ein.ohren && !K0 && !ein.bStall && frei > 0.5 ? 1 : 0, z.ohren > 0 && !ein.ohren ? 4 : 1.4);
  const amGurt = 1 - Math.max(z.ohren, z.bStall);
  if (z.rettung) ein = {};                                         // Wer den Retter gezogen hat, steuert nicht mehr
  const eine = (seite) => (K0 && ein.ohren && K0.seite === seite ? 0 : amGurt);      // eine Hand zieht die Stabiloleine, die andere bremst weiter
  z.bL = rate(z.bL, klemme(ein.bremseL || 0, 0, 1) * eine(-1), 3.5 * frei);
  z.bR = rate(z.bR, klemme(ein.bremseR || 0, 0, 1) * eine(1), 3.5 * frei);
  z.ws = rate(z.ws, klemme(ein.gewicht || 0, -1, 1), 2.5);
  z.bar = rate(z.bar, klemme(ein.beschleuniger || 0, 0, 1), 1.5);

  const { F, M, wCg, vaCg } = kraefte(S, z, ein, luft), Mrb = z.Mrb || S.Mrb, Minv = z.Minv || S.Minv;
  // Kirchhoff: d/dt[P;H] + ω×P … ; Scheinmasse auf Fahrt durch die Luft
  const nu = [z.vb.x, z.vb.y, z.vb.z, z.om.x, z.om.y, z.om.z];
  // Die Scheinmasse wirkt nur als Trägheit gegen Beschleunigung. Ihre stationären Anteile (Munk-Moment u. ä.) stecken
  // schon in den Profilbeiwerten – sie hier noch einmal zu rechnen, zählte sie doppelt (Lissaman & Brown 1993).
  const Prb = matVec6(Mrb, nu);
  const P = v(Prb[0], Prb[1], Prb[2]), Hh = v(Prb[3], Prb[4], Prb[5]);
  const rF = sub(F, cross(z.om, P));
  const rM = sub(sub(M, cross(z.om, Hh)), cross(z.vb, P));
  const acc = matVec6(Minv, [rF.x, rF.y, rF.z, rM.x, rM.y, rM.z]);
  z.vb = v(z.vb.x + acc[0] * dt, z.vb.y + acc[1] * dt, z.vb.z + acc[2] * dt);
  z.om = v(z.om.x + acc[3] * dt, z.om.y + acc[4] * dt, z.om.z + acc[5] * dt);
  // Sicherung gegen Zahlenfehler
  if (!(len(z.om) < 20)) z.om = mul(norm(z.om), 20);
  z.p = addS(z.p, dreh(z.qq, z.vb), dt);
  z.qq = qSchritt(z.qq, z.om, dt);
  // Die induzierte Strömung folgt der Zirkulation verzögert (Aufbau des Nachlaufs, ≈ einige Sehnenlängen Flugweg)
  const kw = Math.min(1, dt / 0.15);
  for (let j = 0; j < 2 * S.N; j++) z.wi[j] += (z._wiSoll[j] - z.wi[j]) * kw;
  // Ablösen und Anlegen der Strömung brauchen einige Sehnenlängen Flugweg
  for (let i = 0; i < S.N; i++) z.abriss[i] += (z._ablSoll[i] - z.abriss[i]) * Math.min(1, dt / z._ablTau[i]);
  // Last (g) am Piloten: Beschleunigung ohne Schwerkraft, in Richtung Körper-oben
  const aB = v(acc[0], acc[1], acc[2]);
  z.beschl = aB;
  const al = v(acc[3], acc[4], acc[5]), aP = add(add(aB, cross(z.om, z.vb)), add(cross(al, S.rPilot), cross(z.om, cross(z.om, S.rPilot))));      // am Piloten, nicht am Schwerpunkt
  z.kraftG = (dot(sub(aP, drehZurueck(z.qq, v(0, -G, 0))), v(0, 1, 0))) / G;

  pendelPilot(S, z, dt);

  // Klapper und Wiederöffnen
  const K = S.d.klapp;
  const pumpL = Math.abs(z.bL - z.bLalt) / dt, pumpR = Math.abs(z.bR - z.bRalt) / dt;
  const Vluft = len(vaCg); krawatte(S, z, ein, dt, pumpL, pumpR); const W = z.krawatte; z._krawatte.fill(0);
  if (W) z._krCd = K.cdTuch + (Math.min(KRAWATTE.max, KRAWATTE.cd + KRAWATTE.falt / W.breite) - K.cdTuch) * Math.min(1, W.zeit / KRAWATTE.auf);
  let geklappt = 0, abr = 0, ohrF = 0;
  const falte = 1 - S.d.ohrAnteil * z.ohren;                       // Faltlinie der Ohren (Anteil der Halbspannweite)
  for (let i = 0; i < S.N; i++) {
    const s = S.stuecke[i], ohr = z._ohrHalt[i] = z.ohren > 0.02 ? glatt(falte - 0.05, falte + 0.05, Math.abs(s.u)) : 0;
    if (ohr > 0 && z.f[i] > 1 - ohr) z.f[i] = Math.max(1 - ohr, z.f[i] - dt * 4);
    const aK = (K.alphaKlapp + KLAPP_BREMSE * S.d.profil.bremseAlpha0 * z._dB[i] - (K.ohrFest || 0) * glatt(0.8, 1.0, Math.abs(s.u))) * RAD;   // Stabilo: fester
    if (W && s.seite === W.seite) z._krawatte[i] = glatt(1 - W.breite - 0.06, 1 - W.breite + 0.04, Math.abs(s.u));
    const a = z.alpha[i];
    if (a < aK && Vluft > 4) z.f[i] -= dt * Math.min(8, (aK - a) / RAD * 1.4);   // je tiefer unter der Schwelle, desto schneller
    else if (z.f[i] < 1 - ohr && a > aK + 1.5 * RAD && Vluft > 5) {
      const pump = s.seite < 0 ? pumpL : pumpR;
      // Reißverschluss: Füllung und Zug kommen aus der stehenden Kappe nebenan (Querbelüftung), der Klapper geht von dort her auf
      const nebenan = Math.max(i ? z.f[i - 1] : 0, i < S.N - 1 ? z.f[i + 1] : 0), zug = K.grund + K.zug * Math.max(0, nebenan - z.f[i]);
      z.f[i] += dt * K.oeffnen * zug * (0.4 + 0.6 * z.f[i]) * (1 + K.pumpen * Math.min(1, pump));
    }
  }
  // Außen ohne Halt: Bleibt außerhalb eines Klappers nur ein kleiner Rest offen (Ohr), fehlt ihm der Zug in der Spannweite – er
  // fällt mit ein und öffnet erst, wenn die Kappe von innen her wieder steht. Ein großer Rest trägt sich an seinen Leinen selbst.
  for (const richtung of [-1, 1]) {
    let halt = 1;
    for (let k = 0; k < S.N / 2; k++) {
      const i = richtung < 0 ? S.N / 2 - 1 - k : S.N / 2 + k;
      if (halt < 0.5 && z.f[i] > halt) z.f[i] -= dt * 7 * (0.5 - halt) * 2;
      const klein = glatt(0.55, 0.35, 1 - Math.abs(S.stuecke[i].u));
      halt = Math.min(halt, 1 - klein * (1 - Math.min(1, z.f[i] + 0.12)));   // 0,12: Das nächste Stück darf dem inneren etwas voraus sein
    }
  }
  // Durchreißen zu den Nachbarn
  for (let i = 0; i < S.N; i++) {
    if (z.f[i] > 0.5) continue;
    for (const j of [i - 1, i + 1]) {
      if (j < 0 || j >= S.N || z.f[j] <= z.f[i]) continue;
      const marge = (z.alpha[j] - K.alphaKlapp * RAD) / RAD;
      z.f[j] -= dt * K.ausbreitung * 6 * (0.5 - z.f[i]) * (1 - glatt(2, 6, marge));
    }
  }
  const hoechstens = fuellgrenze(z);
  for (let i = 0; i < S.N; i++) { const kr = z._krawatte[i], h = Math.min(hoechstens, z.halt ? z.halt[i] : 1, kr > 0 ? 1 - kr * (0.55 + 0.35 * W.fest) : 1); z.f[i] = klemme(z.f[i], 0.03, h); geklappt += (1 - z.f[i]) * S.stuecke[i].S; ohrF += Math.min(1 - z.f[i], z._ohrHalt[i]) * S.stuecke[i].S; abr += z.abriss[i] * S.stuecke[i].S; }
  z.geklappt = geklappt / S.d.flaecheFlach;
  z.ohrFlaeche = ohrF / S.d.flaecheFlach;                          // davon gewollt: gehaltene Ohren
  z.ohrNach = z.ohren > 0 ? 1 : z.geklappt > 0.04 ? z.ohrNach : 0;    // Ohren gehalten oder gerade am Aufgehen (für Bild, Ton und Meldung)
  z.abrissAnteil = abr / S.d.flaecheFlach;
  // schlaff: steht sofort mit dem Abriss, strafft sich danach in gut einer Sekunde. leer: tief gebremst fällt die Kappe in sich zusammen,
  // bei halber Bremse füllt sie sich in etwa einer Sekunde wieder (Vorfüllen), ganz losgelassen kommt sie dazu nicht mehr rechtzeitig
  // bNach: 1 im B-Stall, klingt nach dem Loslassen ab (siehe kraefte)
  z.bNach = z.bStall > 0.5 ? 1 : Math.max(0, z.bNach - dt / BS.zeit);
  z.schlaff = Math.max(z.abrissAnteil * (1 - glatt(0.12, 0.35, z.geklappt - z.ohrFlaeche)), z.schlaff - dt / 1.2);      // nach einem Klapper nicht: Da bleibt der Rest der Kappe prall
  const bm = (z.bL + z.bR) / 2, leerSoll = glatt(0.7, 0.95, bm) * z.abrissAnteil;
  z.leer += (leerSoll - z.leer) * Math.min(1, dt / (leerSoll > z.leer ? 0.8 : bm > 0.2 ? 0.9 : 4));
  z.t += dt;
  if (z.rettung) retterSchritt(S, z, luft, dt);
}

// ------------------------------------------------------------------ Anzeigewerte
export function messwerte(S, z, luft) {
  const vW = dreh(z.qq, z.vb);
  const w = luft(z.p, z.t);
  const va = sub(vW, w);
  const vor = dreh(z.qq, v(0, 0, -1));
  return {
    fahrt: len(va), grund: Math.hypot(vW.x, vW.z), vario: vW.y,
    kurs: (Math.atan2(vor.x, -vor.z) / RAD + 360) % 360,
    bahnKurs: (Math.atan2(vW.x, -vW.z) / RAD + 360) % 360,
    wind: w, drehrate: dot(dreh(z.qq, z.om), v(0, 1, 0)) / RAD,
  };
}
