// autopilot.js – ein einfacher Pilot aus Regeln: Kurs halten, Bärte zentrieren. Ohne three.js.
// Dient als Testflieger (test/luft.mjs) und als Grundlage für Mitflieger und Autopilot. Er benutzt nur, was ein Pilot auch merkt:
// Vario, Kurs, Lage, Ort und den Abstand zum Gelände – nicht das Windfeld selbst.
//
// Zentrieren: Er merkt sich die letzten 24 s (Ort und Steigen), verschiebt die Orte mit der eigenen Winddrift (aus den Kreisen
// geschätzt) und legt den Kreis um die Stelle, an der es am besten stieg. Wird es überall schlechter, sucht er weiter.
import { lageWinkel, klemme, dreh } from "./mathe.js";
import { messwerte } from "./flugmodell.js";

const wink = (a) => ((a + 540) % 360 + 360) % 360 - 180, RAD = Math.PI / 180;

export function bauePilot(S, { einstieg = 0.4, radius = 36, hoehe = null } = {}) {
  let v = 0, vLang = 0, nickAlt = null, modus = "gleiten", seit = 0, richtung = 1, hAlt = null, i = 0, wx = 0, wz = 0, gx = 0, gz = 0, probe = 0; const spur = [];
  const M = { modus, steigen: 0, lang: 0, kurbeln: 0, mitte: null };
  /** zielKurs in Grad oder null; aufwind: false = nicht kreisen. Rückgabe: Steuerung für schritt() */
  function steuere(z, luft, dt, zielKurs, aufwind = true) {
    const m = messwerte(S, z, luft), dreht = -m.drehrate /* rechtsherum positiv */, L = lageWinkel(z.qq), nick = L.nick ?? 0, dn = nickAlt === null ? 0 : (nick - nickAlt) / dt; nickAlt = nick;
    const vz = hAlt === null ? 0 : (z.p.y - hAlt) / dt; hAlt = z.p.y; const vg = dreh(z.qq, z.vb);
    v += (vz - v) * Math.min(1, dt / 0.9); vLang += (vz - vLang) * Math.min(1, dt / 16); seit += dt;
    // Winddrift: Geschwindigkeit über Grund minus Fahrt in Blickrichtung, langsam gemittelt
    const kr = m.kurs * RAD; wx += (vg.x - Math.sin(kr) * m.fahrt - wx) * Math.min(1, dt / 8); wz += (vg.z + Math.cos(kr) * m.fahrt - wz) * Math.min(1, dt / 8);
    probe -= dt; if (probe <= 0) { probe = 0.4; spur.push({ x: z.p.x, z: z.p.z, t: z.t, v }); while (spur.length && z.t - spur[0].t > 24) spur.shift(); }
    const bodenNah = hoehe ? z.p.y - hoehe(z.p.x, z.p.z) : 1e4;
    let soll = 0;                                                   // gewünschte Drehrate °/s
    if (modus === "gleiten") {
      if (aufwind && v > einstieg && seit > 2.5 && bodenNah > 50) {
        modus = "kurbeln"; seit = 0; vLang = Math.max(0, v); spur.length = 0;
        richtung = Math.abs(dreht) > 3 ? Math.sign(dreht) : (z.t * 10 | 0) % 2 ? 1 : -1;
      } else if (zielKurs !== null) soll = klemme(wink(zielKurs - m.kurs) * 0.5, -18, 18);
    }
    if (modus === "kurbeln") {
      M.kurbeln += dt;
      let sx = 0, sz = 0, sw = 0; for (const p of spur) { const a = z.t - p.t, g = Math.exp(p.v / 0.7 - a / 30); sx += (p.x + wx * a) * g; sz += (p.z + wz * a) * g; sw += g; }
      const cx = sw ? sx / sw : z.p.x, cz = sw ? sz / sw : z.p.z, dx = z.p.x - cx, dz = z.p.z - cz, d = Math.hypot(dx, dz) || 1;
      // Kurs auf dem Kreis (rechtsherum: Tangente), nach innen gedreht, wenn er zu weit draußen ist
      const tangente = Math.atan2(-dz * richtung, -dx * richtung) / RAD, innen = Math.atan((d - radius) / radius * 1.1) / RAD * richtung;     // Kurs: 0 = Nord (−z), 90 = Ost (+x)
      const bahn = Math.atan2(vg.x - wx, -(vg.z - wz)) / RAD, fehler = wink(tangente + innen - bahn);
      soll = klemme(richtung * (m.fahrt / radius / RAD) + fehler * 0.35, -24, 24); if (seit < 5) soll = richtung * 17;
      M.mitte = { x: cx, z: cz };
      if (bodenNah < 40 || (seit > 24 && vLang < 0.15) || !aufwind) { modus = "gleiten"; seit = -10; }
    }
    M.modus = modus; M.steigen = v; M.lang = vLang; M.wind = { x: wx, z: wz };
    const f = klemme((soll - dreht) * 0.012 + soll * 0.009, -0.5, 0.5); i = klemme(i + (soll - dreht) * dt * 0.003, -0.15, 0.15);
    const b0 = (modus === "kurbeln" ? 0.12 : 0.04) + klemme(-dn * 0.010, -0.04, 0.35), r = f + i;      // schießt die Kappe vor, beidseits abfangen
    return { bremseL: klemme(b0 + Math.max(0, -r), 0, 0.75), bremseR: klemme(b0 + Math.max(0, r), 0, 0.75), gewicht: klemme(soll / 18, -1, 1), beschleuniger: 0 };
  }
  return { steuere, zustand: M };
}
