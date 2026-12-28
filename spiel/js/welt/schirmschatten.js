// schirmschatten.js – Schatten des eigenen Schirms und des Piloten am Boden, im Gelände-Shader gerechnet (ohne Schattenkarte, alle Stufen).
// Die Kappe wirft näherungsweise eine Ellipse, der Pilot einen kleinen Fleck. Die Sonne ist 0,53° groß: Mit jedem Meter Abstand wird der Rand
// 9 mm breiter, ab rund 250 m über Grund bleibt nur ein blasser Fleck. Beim Landen zeigt der Schatten, wie nah der Boden ist.
import * as THREE from "../../vendor/three.module.js";

export const schirmSchattenUniforms = () => ({ schirmOrt: { value: new THREE.Vector4(0, 0, 0, 0) }, schirmQuer: { value: new THREE.Vector4() }, schirmLang: { value: new THREE.Vector4() }, pilotOrt: { value: new THREE.Vector4() } });

export const schirmSchattenGLSL = /* glsl */`
uniform vec4 schirmOrt;    // Mitte der Kappe, 1 = da
uniform vec4 schirmQuer;   // Spannweite: q·xyz = 1 am Rand (senkrecht zur Sonne); w = halbe Tiefe (m)
uniform vec4 schirmLang;   // Tiefe ebenso
uniform vec4 pilotOrt;     // Mitte des Piloten, Radius (m)
float schirmSonne(vec3 p) {
  if (schirmOrt.w < 0.5) return 1.0;
  vec3 q = p - schirmOrt.xyz;
  float t = -dot(q, sonneRichtung);
  if (t <= 0.0 || t > 900.0) return 1.0;
  float r = length(vec2(dot(q, schirmQuer.xyz), dot(q, schirmLang.xyz)));
  if (r > 6.0) return 1.0;
  float w = 0.03 + t * 0.0047 / schirmQuer.w, g = max(1.0, w * 0.85), s = (1.0 - smoothstep(1.0 - min(w, 1.0), 1.0 + min(w, 1.0), r / g)) / g;
  vec3 k = p - pilotOrt.xyz; float tp = -dot(k, sonneRichtung);
  float rp = length(k + sonneRichtung * tp) / pilotOrt.w, wp = 0.1 + max(tp, 0.0) * 0.0047 / pilotOrt.w, gp = max(1.0, wp * 0.85);
  float sp = (1.0 - smoothstep(1.0 - min(wp, 1.0), 1.0 + min(wp, 1.0), rp / gp)) / (gp * gp);
  return (1.0 - 0.8 * s) * (1.0 - 0.95 * sp);                       // das Tuch lässt rund ein Fünftel Licht durch
}`;

const Q = new THREE.Vector3(), L = new THREE.Vector3(), N = new THREE.Vector3();
// ort: Mitte der Kappe; quer, lang: halbe Spannweite und halbe Tiefe als Weltvektoren; pilot: Mitte des Piloten
export function setzeSchirmSchatten(u, sonne, ort, quer, lang, pilot) {
  if (!ort || sonne.y < 0.05) { u.schirmOrt.value.w = 0; return; }
  // senkrecht zur Sonne projizieren, dann die Gegenbasis: q·A = 1 an der Flügelspitze, q·B = 1 an der Vorderkante
  Q.copy(quer).addScaledVector(sonne, -quer.dot(sonne)); L.copy(lang).addScaledVector(sonne, -lang.dot(sonne));
  if (L.length() < 0.3) L.setLength(0.3 + 1e-6);                    // Kappe genau von der Kante beleuchtet
  N.crossVectors(Q, L); const d = N.dot(sonne); if (Math.abs(d) < 0.05) { u.schirmOrt.value.w = 0; return; }
  const halb = Math.abs(d) / Q.length();
  u.schirmQuer.value.set(...new THREE.Vector3().crossVectors(L, sonne).multiplyScalar(1 / d).toArray(), halb);
  u.schirmLang.value.set(...new THREE.Vector3().crossVectors(sonne, Q).multiplyScalar(1 / d).toArray(), 0);
  u.schirmOrt.value.set(ort.x, ort.y, ort.z, 1); u.pilotOrt.value.set(pilot.x, pilot.y, pilot.z, 0.42);
}
