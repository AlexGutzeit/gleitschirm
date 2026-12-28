// rauschen.js – Zufallsfelder für die Schattierer aus einer gemeinsamen Textur (256² Zufallswerte, 16-Bit-Gleitkomma).
// Vorher rechnete jeder Bildpunkt seine Zufallswerte selbst aus: vier Streuwerte je Aufruf in der Ebene, acht im Raum. An Felswänden kostete
// das am Laptop 4–5 ms je Bild. Hier genügt je Aufruf ein Griff in die Textur, die Grafikkarte überblendet selbst.
// Im Raum: Schicht z liegt in der Textur um (37, 239)·z verschoben, der zweite Kanal trägt schon die nächste Schicht. Wiederholung nach 256 Feldern.
import * as THREE from "../../vendor/three.module.js";
import { zufall } from "../kern/mathe.js";

const N = 256;
let tex = null;
export function rauschTextur() {
  if (tex) return tex;
  const z = zufall(4711), w = Float32Array.from({ length: N * N }, z), d = new Uint16Array(2 * N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    d[2 * (y * N + x)] = THREE.DataUtils.toHalfFloat(w[y * N + x]);
    d[2 * (y * N + x) + 1] = THREE.DataUtils.toHalfFloat(w[((y + 239) % N) * N + (x + 37) % N]);
  }
  tex = new THREE.DataTexture(d, N, N, THREE.RGFormat, THREE.HalfFloatType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
  return tex;
}

// rausch(p) und rausch3(p): 0…1, weich (kubisch) zwischen ganzzahligen Punkten
export const rauschGLSL = /* glsl */`
uniform sampler2D rauschTex;
float rausch(vec2 p) {
  vec2 i = floor(p), f = p - i;
  return textureLod(rauschTex, (i + f * f * (3.0 - 2.0 * f) + 0.5) / 256.0, 0.0).r;
}
float rausch3(vec3 p) {
  vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);
  vec2 t = textureLod(rauschTex, (i.xy + mod(vec2(37.0, 239.0) * i.z, 256.0) + f.xy + 0.5) / 256.0, 0.0).rg;
  return mix(t.r, t.g, f.z);
}`;
