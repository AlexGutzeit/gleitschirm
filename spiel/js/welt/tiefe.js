// tiefe.js – sparsame Fassung des logarithmischen Tiefenpuffers.
// three.js schreibt die logarithmische Tiefe je Bildpunkt (gl_FragDepth). Damit kann die Grafikkarte verdeckte Flächen nicht
// überspringen: Gelände hinter Bäumen und Graten wurde voll gerechnet und dann verworfen. Für Dreiecke, die klein gegen ihren
// Abstand sind, genügt dieselbe Tiefe je Eckpunkt (define TIEFE_ECKE). Zwischen den Ecken liegt sie etwas zu weit hinten:
// Gelände z15 bei 120 m < 0,9 m, bei 400 m < 0,3 m, z11 ab 16 km < 2 m – Bäume und Häuser davor bleiben richtig.
// Für ganz Nahes (Schirm, Pilot, Bäume bis 140 m, Kacheln unter 120 m) bleibt die genaue Fassung.
// Schräge Nah-Ebenen (Spiegelbild) wirken hier nicht, weil gl_Position.z ersetzt wird: dort im Fragment-Shader selbst abschneiden.
export const tiefeVertKopf = /* glsl */`
#ifdef TIEFE_ECKE
uniform float logDepthBufFC;
#else
#include <logdepthbuf_pars_vertex>
#endif
`;
export const tiefeVert = /* glsl */`
#ifdef TIEFE_ECKE
  gl_Position.z = (log2(max(1e-6, 1.0 + gl_Position.w)) * logDepthBufFC - 1.0) * gl_Position.w;
#else
  #include <logdepthbuf_vertex>
#endif
`;
export const tiefeFragKopf = /* glsl */`
#ifndef TIEFE_ECKE
#include <logdepthbuf_pars_fragment>
#endif
`;
export const tiefeFrag = /* glsl */`
#ifndef TIEFE_ECKE
  #include <logdepthbuf_fragment>
#endif
`;
// Zeichenreihenfolge für Undurchsichtiges: von vorn nach hinten, ohne Rücksicht aufs Material (three sortiert sonst zuerst danach)
export const vonVorn = (a, b) => a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || a.z - b.z || a.id - b.id;
