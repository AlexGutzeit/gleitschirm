// jahresfarbe.js – Vegetation nach Jahreszeit als Shader-Baustein, gemeinsam für Gelände (Luftbild) und Bäume.
//
// Die Luftbilder sind Sommeraufnahmen. Im März sind Wiesen strohbraun und Laubwälder kahl, das Grün steigt erst mit den Wochen den
// Hang hinauf (Phänologie: rund einen Monat je 1000 Höhenmeter); im Herbst wandert es wieder hinunter. Grenzen: kern/jahreszeit.js.
// Was Wiese, Laub- oder Nadelwald ist, verrät die Farbe im Luftbild: grün und hell = Wiese, grün und mittel = Laubwald, dunkel = Nadelwald
// (bleibt immer grün). Die Helligkeit des Luftbilds bleibt erhalten, nur der Farbton wechselt – so bleibt jede Zeichnung (Wege, Schläge, Kronen).
// uniform jahr: x Grenze Wiese (m), y Grenze Laub (m), z 1 = Herbst. x ≥ 8000 = überall Sommer (kostet dann nichts).
export const jahresfarbeGLSL = /* glsl */`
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
