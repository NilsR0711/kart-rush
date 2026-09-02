/**
 * PostFX – Nachbearbeitungs-Pipeline:
 *   RenderPass → UnrealBloomPass (dezent) → SpeedFX (radiale Unschärfe,
 *   Vignette, minimale chromatische Aberration) → OutputPass.
 *
 * Anforderungen an den Renderer (vom Orchestrator zu setzen):
 *   renderer.toneMapping      = THREE.ACESFilmicToneMapping
 *   renderer.toneMappingExposure = 1.0 (…1.1)
 *   renderer.outputColorSpace = THREE.SRGBColorSpace
 *   renderer.shadowMap.enabled = true
 *   renderer.shadowMap.type    = THREE.PCFSoftShadowMap
 * Der OutputPass übernimmt Tone-Mapping + sRGB-Konvertierung am Ende der Kette,
 * daher darf `renderer.render()` NICHT zusätzlich aufgerufen werden – nur
 * `postfx.render(dt)`.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

export type PostFXQuality = 'low' | 'medium' | 'high';

/** Radiale Bewegungsunschärfe + Vignette + chromatische Aberration */
const SpeedFXShader = {
  name: 'SpeedFX',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uStrength: { value: 0 },
    uTime: { value: 0 },
    uAspect: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uStrength;
    uniform float uTime;
    uniform float uAspect;
    varying vec2 vUv;

    // Kleines Dither-Rauschen gegen Banding in den Blur-Taps
    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453);
    }

    void main() {
      vec2 center = vec2(0.5, 0.5);
      vec2 toCenter = center - vUv;
      vec2 aspectVec = vec2(uAspect, 1.0);
      float dist = length(toCenter * aspectVec) * 1.15;

      // Radiale Unschärfe: Stärke wächst quadratisch zum Rand
      float blurAmount = uStrength * dist * dist * 0.09;
      vec3 col = vec3(0.0);
      const int TAPS = 10;
      float jitter = hash(vUv) * 0.8;
      float total = 0.0;
      for (int i = 0; i < TAPS; i++) {
        float f = (float(i) + jitter) / float(TAPS);
        vec2 uv = vUv + toCenter * blurAmount * f;
        float w = 1.0 - f * 0.5;
        // Chromatische Aberration: Kanäle leicht radial versetzen
        float ca = (0.0008 + uStrength * 0.0035) * dist;
        vec2 dir = normalize(toCenter + 1e-5);
        col.r += texture2D(tDiffuse, uv + dir * ca).r * w;
        col.g += texture2D(tDiffuse, uv).g * w;
        col.b += texture2D(tDiffuse, uv - dir * ca).b * w;
        total += w;
      }
      col /= total;

      // Vignette: Grund-Vignette + stärkere beim Boost, Boost tönt den Rand leicht warm
      float vig = smoothstep(0.35, 1.25, dist);
      float vigStrength = 0.28 + uStrength * 0.4;
      vec3 vigColor = mix(vec3(0.0), vec3(0.18, 0.06, 0.0), uStrength);
      col = mix(col, vigColor, vig * vigStrength);

      // Speedlines-Schimmer am Rand bei Boost
      float angle = atan(toCenter.y, toCenter.x * uAspect);
      float lines = pow(abs(sin(angle * 36.0 + uTime * 40.0)), 32.0) * pow(abs(sin(angle * 7.0 - uTime * 3.0)), 2.0);
      col += lines * smoothstep(0.55, 1.2, dist) * uStrength * 0.06;

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export class PostFX {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly bloomPass: UnrealBloomPass;
  private readonly speedPass: ShaderPass;
  private readonly outputPass: OutputPass;

  private boost = 0;
  private boostSmoothed = 0;
  private time = 0;
  private quality: PostFXQuality = 'high';
  private width = 1;
  private height = 1;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    this.renderer = renderer;
    const size = renderer.getSize(new THREE.Vector2());
    this.width = Math.max(1, size.x);
    this.height = Math.max(1, size.y);

    this.composer = new EffectComposer(renderer);
    this.renderPass = new RenderPass(scene, camera);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(this.width, this.height), 0.35, 0.45, 0.85);
    this.speedPass = new ShaderPass(SpeedFXShader);
    this.outputPass = new OutputPass();

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.speedPass);
    this.composer.addPass(this.outputPass);

    this.setQuality('high');
  }

  /** Kamera austauschen (z. B. nach Rig-Wechsel) */
  setCamera(camera: THREE.Camera): void {
    this.renderPass.camera = camera;
  }

  setScene(scene: THREE.Scene): void {
    this.renderPass.scene = scene;
  }

  /** Boost-Intensität 0..1 (steuert Unschärfe, Vignette, Aberration) */
  setBoost(intensity: number): void {
    this.boost = THREE.MathUtils.clamp(intensity, 0, 1);
  }

  setQuality(q: PostFXQuality): void {
    this.quality = q;
    const dpr = window.devicePixelRatio || 1;
    let ratio = 1;
    if (q === 'high') ratio = Math.min(dpr, 2);
    else if (q === 'medium') ratio = Math.min(dpr, 1.25);
    else ratio = Math.min(dpr, 1) * 0.75;
    this.renderer.setPixelRatio(ratio);
    this.composer.setPixelRatio(ratio);
    this.bloomPass.enabled = q !== 'low';
    this.bloomPass.strength = q === 'high' ? 0.35 : 0.28;
    this.resize(this.width, this.height);
  }

  getQuality(): PostFXQuality {
    return this.quality;
  }

  resize(w: number, h: number): void {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    this.renderer.setSize(this.width, this.height, false);
    this.composer.setSize(this.width, this.height);
    this.bloomPass.resolution.set(this.width, this.height);
    (this.speedPass.uniforms.uAspect as THREE.IUniform<number>).value = this.width / this.height;
  }

  render(dt: number): void {
    this.time += dt;
    this.boostSmoothed += (this.boost - this.boostSmoothed) * (1 - Math.exp(-dt * 8));
    const u = this.speedPass.uniforms;
    (u.uStrength as THREE.IUniform<number>).value = this.boostSmoothed;
    (u.uTime as THREE.IUniform<number>).value = this.time;
    this.composer.render(dt);
  }

  dispose(): void {
    this.composer.dispose();
    this.bloomPass.dispose();
    this.speedPass.dispose();
    this.outputPass.dispose();
    this.renderPass.dispose();
  }
}
