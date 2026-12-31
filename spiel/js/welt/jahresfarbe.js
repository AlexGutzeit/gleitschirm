// jahresfarbe.js – Vegetation nach Jahreszeit als Shader-Baustein, gemeinsam für Gelände (Luftbild) und Bäume.
//
// Die Luftbilder sind Sommeraufnahmen. Im März sind Wiesen strohbraun und Laubwälder kahl, das Grün steigt erst mit den Wochen den
// Hang hinauf (Phänologie: rund einen Monat je 1000 Höhenmeter); im Herbst wandert es wieder hinunter. Grenzen: kern/jahreszeit.js.
// Was Wiese, Laub- oder Nadelwald ist, verrät die Farbe im Luftbild: grün und hell = Wiese, grün und mittel = Laubwald, dunkel = Nadelwald
// (bleibt immer grün). Die Helligkeit des Luftbilds bleibt erhalten, nur der Farbton wechselt – so bleibt jede Zeichnung (Wege, Schläge, Kronen).
// uniform jahr: x Grenze Wiese (m), y Grenze Laub (m), z 1 = Herbst, w Schnee auf den Bäumen (0…1). x ≥ 8000 = überall Sommer (kostet dann nichts).
export const jahresfarbeGLSL = /* glsl */`
// Ausgebrannte, unbunte Flächen im Luftbild (Schotterwege, Pflaster, Plätze, Kies): dort linear 0,6–0,9, in echt
// reflektieren Schotter und Beton nur ≈ 0,3–0,4 (Asphalt weniger). Oberhalb 0,22 sanft zusammendrücken. Im Hochgebirge ist
// Helles meist Kalkfels und Schutt: im Bild 0,5–0,65, in der Sonne überbelichtet bis 1, gemessen für verwitterten Kalk ≈ 0,3–0,45. Dort im Ganzen
// dunkler (die Zeichnung im Fels bleibt), nur das Ausgebrannte gestaucht; sonst sieht das Karwendel im Juli verschneit aus. Firn über ≈ 2800 m bleibt hell.
// Für das Gelände im Flug und die Inselkarte (a linear, h Meereshöhe)
vec3 ohneGlanz(vec3 a, float h) {
  float hi0 = max(a.r, max(a.g, a.b)); if (hi0 <= 0.22) return a;
  float sat0 = (hi0 - min(a.r, min(a.g, a.b))) / hi0;
  float hochF = smoothstep(1700.0, 2100.0, h), firn = smoothstep(2750.0, 3050.0, h) * smoothstep(0.55, 0.75, hi0);
  float daempf = max(1.0 - smoothstep(0.08, mix(0.3, 0.45, hochF), sat0), 0.75 * hochF);      // oben ist auch das Gras zwischen dem Schutt überbelichtet
  // Kies und Schotter sind im bayerischen Bild rosa (Rot/Grün bis 1,35); Kalkkies liegt bei 1,05–1,1
  a.r = mix(a.r, min(a.r, a.g * 1.1), 0.85 * smoothstep(0.22, 0.34, hi0) * (1.0 - smoothstep(0.4, 0.55, sat0)));
  float fels0 = hi0 * mix(1.0, 0.52, smoothstep(0.24, 0.56, hi0)); fels0 = mix(min(fels0, 0.34 + (fels0 - 0.34) * 0.35), 0.36 + (max(hi0, 0.36) - 0.36) * 0.4, firn);
  return a * mix(1.0, mix(0.22 + (hi0 - 0.22) * 0.4, fels0, hochF) / hi0, daempf);
}
uniform vec4 jahr;
vec3 tonGras(float Y) { return Y * mix(vec3(1.16, 0.99, 0.62), vec3(1.12, 1.01, 0.55), jahr.z); }
// z: 0…1 Zufall je Baum bzw. Fleck – im Herbst zwischen Gelb, Orange und Braun
vec3 tonLaub(float Y, float z) { return Y * mix(vec3(1.0, 0.83, 0.67), mix(vec3(1.62, 1.12, 0.24), vec3(1.75, 0.82, 0.24), z), jahr.z); }
float ohneGruen(float h, float grenze) { return smoothstep(grenze - 320.0, grenze + 320.0, h); }
vec3 jahresFarbe(vec3 a, float h, float z) {
  if (jahr.x > 8000.0) return a;
  float Y = dot(a, vec3(0.2126, 0.7152, 0.0722));
  float veg = smoothstep(0.0, 0.022, a.g - max(a.r, a.b));
  float gras = smoothstep(0.066, 0.1, Y), laub = smoothstep(0.042, 0.066, Y) * (1.0 - gras);
  float hz = h + (z - 0.5) * 260.0;
  a = mix(a, tonGras(Y), 0.86 * veg * gras * ohneGruen(hz, jahr.x));
  // im Luftbild ist Laub nicht sicher von dunkler Wiese zu trennen: dort nur halb so bunt wie die einzelnen Bäume
  return mix(a, mix(tonGras(Y), tonLaub(Y, z), 1.0 - 0.5 * jahr.z), 0.9 * veg * laub * ohneGruen(hz, jahr.y));
}`;
