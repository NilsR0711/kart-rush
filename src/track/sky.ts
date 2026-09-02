/**
 * Sky-Dome mit Gradient-Shader, Sonne/Mond, Sternen (Nacht) und Horizont-Dunst.
 * Der Dome folgt automatisch der Kamera: Im Vertex-Shader wird die Translation
 * der View-Matrix ignoriert und die Tiefe auf die Far-Plane gelegt (xyww).
 */
import * as THREE from 'three';
import type { TrackTheme } from '../core/types';
import { paletteFor } from './palette';

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  mat4 rotView = mat4(mat3(viewMatrix));
  vec4 clip = projectionMatrix * rotView * vec4(position, 1.0);
  gl_Position = clip.xyww;
}
`;

const SKY_FRAG = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uBottom;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunSize;
uniform float uStars;
uniform float uTime;
uniform float uHaze;

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  // Gradient: Boden -> Horizont -> Zenit
  float upMix = smoothstep(0.0, 0.55, h);
  float downMix = smoothstep(0.0, -0.25, h);
  vec3 col = mix(uHorizon, uTop, upMix);
  col = mix(col, uBottom, downMix);
  // Horizont-Dunst
  float haze = exp(-abs(h) * 9.0) * uHaze;
  col += uHorizon * haze * 0.35;

  // Sonne / Mond
  float sd = dot(d, uSunDir);
  float disc = smoothstep(1.0 - uSunSize, 1.0 - uSunSize * 0.35, sd);
  float glow = pow(max(sd, 0.0), 48.0) * 0.55 + pow(max(sd, 0.0), 8.0) * 0.12;
  col += uSunColor * (disc * 1.4 + glow);

  // Sterne (nur oberhalb des Horizonts, mit leichtem Funkeln)
  if (uStars > 0.0 && h > 0.02) {
    vec3 cell = floor(d * 140.0);
    float r = hash13(cell);
    float star = step(0.985, r);
    float tw = 0.6 + 0.4 * sin(uTime * 2.0 + r * 60.0);
    // Sterne zum Horizont hin ausblenden
    star *= smoothstep(0.02, 0.2, h) * tw;
    col += vec3(star) * uStars * (0.7 + 0.3 * hash13(cell + 7.0));
    // Milchstraßen-artiger Schleier
    float band = exp(-pow(abs(d.x * 0.7 + d.y * 0.4), 2.0) * 12.0) * 0.08;
    col += vec3(0.35, 0.3, 0.6) * band * uStars;
  }

  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

export interface SkyMesh extends THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  /** Uniform-Zugriff für Animation (uTime) */
  readonly skyUniforms: {
    uTime: THREE.IUniform<number>;
  };
}

/** Erzeugt den Sky-Dome für ein Thema. Der Mesh muss nicht bewegt werden. */
export function createSky(theme: TrackTheme): SkyMesh {
  const pal = paletteFor(theme);
  const sunDir = new THREE.Vector3(...pal.sunDir).normalize();
  const uniforms = {
    uTop: { value: new THREE.Color(pal.skyTop) },
    uHorizon: { value: new THREE.Color(pal.skyHorizon) },
    uBottom: { value: new THREE.Color(pal.skyBottom) },
    uSunDir: { value: sunDir },
    uSunColor: { value: new THREE.Color(pal.sunColor) },
    uSunSize: { value: pal.sunSize },
    uStars: { value: pal.stars ? 1 : 0 },
    uTime: { value: 0 },
    uHaze: { value: theme === 'desert' ? 1.4 : theme === 'night' ? 0.6 : 1.0 },
  };
  const material = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    depthFunc: THREE.LessEqualDepth,
    fog: false,
  });
  const geometry = new THREE.SphereGeometry(1, 48, 24);
  const mesh = new THREE.Mesh(geometry, material) as SkyMesh;
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  mesh.name = 'SkyDome';
  Object.defineProperty(mesh, 'skyUniforms', { value: { uTime: uniforms.uTime }, enumerable: false });
  return mesh;
}
