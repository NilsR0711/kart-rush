/**
 * Sky dome with gradient shader, sun/moon, stars (night), and horizon haze.
 * The dome automatically follows the camera: in the vertex shader, the
 * translation of the view matrix is ignored and the depth is pinned to
 * the far plane (xyww).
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
  // Gradient: ground -> horizon -> zenith
  float upMix = smoothstep(0.0, 0.55, h);
  float downMix = smoothstep(0.0, -0.25, h);
  vec3 col = mix(uHorizon, uTop, upMix);
  col = mix(col, uBottom, downMix);
  // Horizon haze
  float haze = exp(-abs(h) * 9.0) * uHaze;
  col += uHorizon * haze * 0.35;

  // Sun / moon
  float sd = dot(d, uSunDir);
  float disc = smoothstep(1.0 - uSunSize, 1.0 - uSunSize * 0.35, sd);
  float glow = pow(max(sd, 0.0), 48.0) * 0.55 + pow(max(sd, 0.0), 8.0) * 0.12;
  col += uSunColor * (disc * 1.4 + glow);

  // Stars (only above the horizon, with a slight twinkle)
  if (uStars > 0.0 && h > 0.02) {
    vec3 cell = floor(d * 140.0);
    float r = hash13(cell);
    float star = step(0.985, r);
    float tw = 0.6 + 0.4 * sin(uTime * 2.0 + r * 60.0);
    // Fade stars out toward the horizon
    star *= smoothstep(0.02, 0.2, h) * tw;
    col += vec3(star) * uStars * (0.7 + 0.3 * hash13(cell + 7.0));
    // Milky-Way-like haze band
    float band = exp(-pow(abs(d.x * 0.7 + d.y * 0.4), 2.0) * 12.0) * 0.08;
    col += vec3(0.35, 0.3, 0.6) * band * uStars;
  }

  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

export interface SkyMesh extends THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  /** Uniform access for animation (uTime) */
  readonly skyUniforms: {
    uTime: THREE.IUniform<number>;
  };
}

/** Creates the sky dome for a theme. The mesh does not need to be moved. */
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
