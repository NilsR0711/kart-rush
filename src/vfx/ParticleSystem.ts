/**
 * ParticleSystem – GPU-friendly particle system.
 *
 * Two pools (additive + normal), each ONE `THREE.Points` with a custom shader.
 * All particle data lives in typed arrays; live particles are kept
 * compact at the start of the array (swap-remove), `drawRange` = number of
 * live particles. There are no allocations per frame or per emit().
 *
 * Textures (4×2 atlas, canvas): soft, spark, smoke, star, square, ring,
 * shard, twinkle. Sparks/streaks can be oriented along their projected
 * velocity in the vertex shader via `stretch`.
 */
import * as THREE from 'three';
import type { IKart } from '../core/types';
import type { KartModel } from './KartModelFactory';
import { KartFxEmitter, GlobalFxListener } from './KartFX';

export type ParticleTexture = 'soft' | 'spark' | 'smoke' | 'star' | 'square' | 'ring' | 'shard' | 'twinkle';
export type ParticleBlending = 'additive' | 'normal';

const TEXTURE_INDEX: Record<ParticleTexture, number> = {
  soft: 0,
  spark: 1,
  smoke: 2,
  star: 3,
  square: 4,
  ring: 5,
  shard: 6,
  twinkle: 7,
};

export interface EmitConfig {
  position: THREE.Vector3;
  /** Number of particles (default 1) */
  count?: number;
  /** Position spread (sphere radius) */
  spread?: number;
  /** Base velocity */
  velocity?: THREE.Vector3;
  /** Random spread per axis (±) */
  velocitySpread?: number;
  /** Multiplicative velocity spread 0..1 */
  speedJitter?: number;
  /** Lifetime in seconds */
  life?: number;
  /** ± lifetime spread (seconds) */
  lifeJitter?: number;
  /** Size (world meters) at start / end */
  sizeStart?: number;
  sizeEnd?: number;
  /** Multiplicative size spread 0..1 */
  sizeJitter?: number;
  /** Start color or palette (random pick) */
  color?: number | readonly number[];
  /** End color (default = start color) */
  colorEnd?: number;
  alphaStart?: number;
  alphaEnd?: number;
  /** Fall acceleration (m/s², positive = downward) */
  gravity?: number;
  /** Air drag (1/s) */
  drag?: number;
  blending?: ParticleBlending;
  texture?: ParticleTexture;
  /** Rotation speed (rad/s, random sign) */
  spin?: number;
  /** Random start rotation */
  randomRotation?: boolean;
  /** Orient sprite along its projected velocity (sparks/streaks) */
  stretch?: boolean;
}

// ---------------------------------------------------------------------------
// Atlas texture
// ---------------------------------------------------------------------------

let atlasTexture: THREE.CanvasTexture | null = null;
const CELL = 64;

function drawStar(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, inner: number): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : inner;
    const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
    const x = cx + Math.cos(a) * rad;
    const y = cy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function buildAtlas(): THREE.CanvasTexture {
  if (atlasTexture) return atlasTexture;
  const c = document.createElement('canvas');
  c.width = CELL * 4;
  c.height = CELL * 2;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, c.width, c.height);
  const half = CELL / 2;

  const cell = (index: number, draw: (cx: number, cy: number) => void): void => {
    const col = index % 4;
    const row = Math.floor(index / 4);
    ctx.save();
    ctx.beginPath();
    ctx.rect(col * CELL, row * CELL, CELL, CELL);
    ctx.clip();
    draw(col * CELL + half, row * CELL + half);
    ctx.restore();
  };

  // 0: soft dot
  cell(0, (cx, cy) => {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, half);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.7)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - half, cy - half, CELL, CELL);
  });
  // 1: spark (horizontal streak with bright core)
  cell(1, (cx, cy) => {
    const g = ctx.createLinearGradient(cx - half, cy, cx + half, cy);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.5, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx, cy, half * 0.95, half * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();
    const g2 = ctx.createRadialGradient(cx, cy, 0, cx, cy, half * 0.3);
    g2.addColorStop(0, 'rgba(255,255,255,1)');
    g2.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g2;
    ctx.fillRect(cx - half, cy - half, CELL, CELL);
  });
  // 2: smoke cloud (several overlapping soft circles)
  cell(2, (cx, cy) => {
    const blobs: [number, number, number][] = [
      [0, 0, 0.55],
      [-0.28, -0.1, 0.4],
      [0.3, -0.05, 0.38],
      [0.05, 0.28, 0.36],
      [-0.1, -0.3, 0.33],
      [0.22, 0.24, 0.3],
    ];
    for (const [ox, oy, r] of blobs) {
      const g = ctx.createRadialGradient(cx + ox * half, cy + oy * half, 0, cx + ox * half, cy + oy * half, r * half);
      g.addColorStop(0, 'rgba(255,255,255,0.55)');
      g.addColorStop(0.6, 'rgba(255,255,255,0.25)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - half, cy - half, CELL, CELL);
    }
  });
  // 3: star
  cell(3, (cx, cy) => {
    ctx.fillStyle = 'rgba(255,255,255,1)';
    drawStar(ctx, cx, cy, half * 0.92, half * 0.42);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 3;
    ctx.stroke();
  });
  // 4: rectangle (confetti)
  cell(4, (cx, cy) => {
    ctx.fillStyle = 'rgba(255,255,255,1)';
    ctx.fillRect(cx - half * 0.7, cy - half * 0.4, half * 1.4, half * 0.8);
  });
  // 5: ring
  cell(5, (cx, cy) => {
    ctx.strokeStyle = 'rgba(255,255,255,1)';
    ctx.lineWidth = half * 0.28;
    ctx.beginPath();
    ctx.arc(cx, cy, half * 0.75, 0, Math.PI * 2);
    ctx.stroke();
    const g = ctx.createRadialGradient(cx, cy, half * 0.5, cx, cy, half);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - half, cy - half, CELL, CELL);
  });
  // 6: shard (triangle/splinter)
  cell(6, (cx, cy) => {
    ctx.fillStyle = 'rgba(255,255,255,1)';
    ctx.beginPath();
    ctx.moveTo(cx - half * 0.8, cy + half * 0.6);
    ctx.lineTo(cx + half * 0.1, cy - half * 0.85);
    ctx.lineTo(cx + half * 0.8, cy + half * 0.3);
    ctx.closePath();
    ctx.fill();
  });
  // 7: sparkle cross
  cell(7, (cx, cy) => {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, half * 0.35);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - half, cy - half, CELL, CELL);
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - half * 0.95, cy);
    ctx.lineTo(cx + half * 0.95, cy);
    ctx.moveTo(cx, cy - half * 0.95);
    ctx.lineTo(cx, cy + half * 0.95);
    ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - half * 0.5, cy - half * 0.5);
    ctx.lineTo(cx + half * 0.5, cy + half * 0.5);
    ctx.moveTo(cx + half * 0.5, cy - half * 0.5);
    ctx.lineTo(cx - half * 0.5, cy + half * 0.5);
    ctx.stroke();
  });

  atlasTexture = new THREE.CanvasTexture(c);
  atlasTexture.flipY = false;
  atlasTexture.minFilter = THREE.LinearFilter;
  atlasTexture.magFilter = THREE.LinearFilter;
  atlasTexture.generateMipmaps = false;
  return atlasTexture;
}

// ---------------------------------------------------------------------------
// Shader
// ---------------------------------------------------------------------------

const VERTEX = /* glsl */ `
  attribute vec3 aVelocity;
  attribute vec4 aColor;
  attribute vec4 aMisc; // size, life 0..1, rotation, type(+8 if stretch)
  uniform float uScale;
  uniform float uAspect;
  varying vec4 vColor;
  varying float vRot;
  varying float vType;
  varying float vLife;

  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float type = mod(aMisc.w, 8.0);
    float stretch = step(8.0, aMisc.w);
    float rot = aMisc.z;
    if (stretch > 0.5) {
      vec4 mv2 = modelViewMatrix * vec4(position + aVelocity * 0.05, 1.0);
      vec4 p1 = projectionMatrix * mv;
      vec4 p2 = projectionMatrix * mv2;
      vec2 d = (p2.xy / p2.w - p1.xy / p1.w) * vec2(uAspect, 1.0);
      rot = atan(d.y, d.x);
    }
    vColor = aColor;
    vRot = rot;
    vType = type;
    vLife = aMisc.y;
    float ps = aMisc.x * uScale / max(0.2, -mv.z);
    gl_PointSize = min(ps, 1024.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform sampler2D uAtlas;
  varying vec4 vColor;
  varying float vRot;
  varying float vType;
  varying float vLife;

  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    // gl_PointCoord has y pointing down → mirror the rotation so +rot = counter-clockwise
    float c = cos(vRot);
    float s = sin(vRot);
    uv = vec2(c * uv.x + s * uv.y, -s * uv.x + c * uv.y);
    // Cut off corners that stick out of the cell when rotated
    if (abs(uv.x) > 0.5 || abs(uv.y) > 0.5) discard;
    float col = mod(vType, 4.0);
    float row = floor(vType / 4.0);
    vec2 atlasUv = (uv + 0.5 + vec2(col, row)) / vec2(4.0, 2.0);
    vec4 tex = texture2D(uAtlas, atlasUv);
    float alpha = tex.a * vColor.a;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(vColor.rgb * tex.rgb, alpha);
  }
`;

// ---------------------------------------------------------------------------
// Pool
// ---------------------------------------------------------------------------

class Pool {
  readonly capacity: number;
  alive = 0;
  readonly points: THREE.Points;
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.ShaderMaterial;

  // GPU attributes
  readonly pos: Float32Array;
  readonly vel: Float32Array;
  readonly col: Float32Array;
  readonly misc: Float32Array;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly velAttr: THREE.BufferAttribute;
  private readonly colAttr: THREE.BufferAttribute;
  private readonly miscAttr: THREE.BufferAttribute;

  // CPU data
  readonly age: Float32Array;
  readonly maxLife: Float32Array;
  readonly sizeStart: Float32Array;
  readonly sizeEnd: Float32Array;
  readonly colStart: Float32Array;
  readonly colEnd: Float32Array;
  readonly alphaStart: Float32Array;
  readonly alphaEnd: Float32Array;
  readonly gravity: Float32Array;
  readonly drag: Float32Array;
  readonly spin: Float32Array;

  constructor(capacity: number, blending: ParticleBlending, atlas: THREE.Texture) {
    this.capacity = capacity;
    this.pos = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.col = new Float32Array(capacity * 4);
    this.misc = new Float32Array(capacity * 4);
    this.age = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
    this.sizeStart = new Float32Array(capacity);
    this.sizeEnd = new Float32Array(capacity);
    this.colStart = new Float32Array(capacity * 3);
    this.colEnd = new Float32Array(capacity * 3);
    this.alphaStart = new Float32Array(capacity);
    this.alphaEnd = new Float32Array(capacity);
    this.gravity = new Float32Array(capacity);
    this.drag = new Float32Array(capacity);
    this.spin = new Float32Array(capacity);

    this.geometry = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.velAttr = new THREE.BufferAttribute(this.vel, 3).setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    this.miscAttr = new THREE.BufferAttribute(this.misc, 4).setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('aVelocity', this.velAttr);
    this.geometry.setAttribute('aColor', this.colAttr);
    this.geometry.setAttribute('aMisc', this.miscAttr);
    this.geometry.setDrawRange(0, 0);
    // Bounding sphere huge so it is never culled
    this.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uAtlas: { value: atlas },
        uScale: { value: 500 },
        uAspect: { value: 1 },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: blending === 'additive' ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = blending === 'additive' ? 20 : 10;
    this.points.name = `particles-${blending}`;
  }

  /** After the CPU update: upload attributes */
  upload(): void {
    const n = this.alive;
    this.geometry.setDrawRange(0, n);
    if (n === 0) return;
    this.posAttr.addUpdateRange(0, n * 3);
    this.velAttr.addUpdateRange(0, n * 3);
    this.colAttr.addUpdateRange(0, n * 4);
    this.miscAttr.addUpdateRange(0, n * 4);
    this.posAttr.needsUpdate = true;
    this.velAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.miscAttr.needsUpdate = true;
  }

  /** Replace particle i with the last live particle */
  remove(i: number): void {
    const last = this.alive - 1;
    if (i !== last) {
      const s3 = last * 3;
      const d3 = i * 3;
      const s4 = last * 4;
      const d4 = i * 4;
      for (let k = 0; k < 3; k++) {
        this.pos[d3 + k] = this.pos[s3 + k];
        this.vel[d3 + k] = this.vel[s3 + k];
        this.colStart[d3 + k] = this.colStart[s3 + k];
        this.colEnd[d3 + k] = this.colEnd[s3 + k];
      }
      for (let k = 0; k < 4; k++) {
        this.col[d4 + k] = this.col[s4 + k];
        this.misc[d4 + k] = this.misc[s4 + k];
      }
      this.age[i] = this.age[last];
      this.maxLife[i] = this.maxLife[last];
      this.sizeStart[i] = this.sizeStart[last];
      this.sizeEnd[i] = this.sizeEnd[last];
      this.alphaStart[i] = this.alphaStart[last];
      this.alphaEnd[i] = this.alphaEnd[last];
      this.gravity[i] = this.gravity[last];
      this.drag[i] = this.drag[last];
      this.spin[i] = this.spin[last];
    }
    this.alive = last;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.points.removeFromParent();
  }
}

// ---------------------------------------------------------------------------
// ParticleSystem
// ---------------------------------------------------------------------------

const _tmpColor = new THREE.Color();

export class ParticleSystem {
  private readonly scene: THREE.Scene;
  private readonly additive: Pool;
  private readonly normal: Pool;
  private readonly atlas: THREE.CanvasTexture;
  private readonly kartEmitters: KartFxEmitter[] = [];
  private readonly globalFx: GlobalFxListener;
  private pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  private viewportHeight = window.innerHeight;
  private elapsed = 0;

  constructor(scene: THREE.Scene, capacity = 4000) {
    this.scene = scene;
    this.atlas = buildAtlas();
    this.additive = new Pool(capacity, 'additive', this.atlas);
    this.normal = new Pool(capacity, 'normal', this.atlas);
    scene.add(this.normal.points, this.additive.points);
    this.globalFx = new GlobalFxListener(this);
  }

  /** Number of live particles (debug/HUD) */
  get aliveCount(): number {
    return this.additive.alive + this.normal.alive;
  }

  /** Pixel ratio & viewport height for correct point sizes (call after setQuality/resize) */
  setViewport(heightPx: number, pixelRatio: number): void {
    this.viewportHeight = heightPx;
    this.pixelRatio = pixelRatio;
  }

  /** Register a kart: its state is read every frame and effects are emitted automatically */
  attachKart(kart: IKart, model: KartModel): void {
    if (this.kartEmitters.some((e) => e.kart === kart)) return;
    this.kartEmitters.push(new KartFxEmitter(this, kart, model));
  }

  detachKart(kart: IKart): void {
    const idx = this.kartEmitters.findIndex((e) => e.kart === kart);
    if (idx >= 0) {
      this.kartEmitters[idx].dispose();
      this.kartEmitters.splice(idx, 1);
    }
  }

  /** All registered karts (e.g. for lightning effects) */
  get attachedKarts(): readonly KartFxEmitter[] {
    return this.kartEmitters;
  }

  emit(cfg: EmitConfig): void {
    const pool = cfg.blending === 'additive' ? this.additive : this.normal;
    const count = cfg.count ?? 1;
    const spread = cfg.spread ?? 0;
    const vel = cfg.velocity;
    const vSpread = cfg.velocitySpread ?? 0;
    const speedJitter = cfg.speedJitter ?? 0;
    const life = cfg.life ?? 1;
    const lifeJitter = cfg.lifeJitter ?? 0;
    const sizeStart = cfg.sizeStart ?? 0.3;
    const sizeEnd = cfg.sizeEnd ?? sizeStart;
    const sizeJitter = cfg.sizeJitter ?? 0;
    const alphaStart = cfg.alphaStart ?? 1;
    const alphaEnd = cfg.alphaEnd ?? 0;
    const gravity = cfg.gravity ?? 0;
    const drag = cfg.drag ?? 0;
    const spin = cfg.spin ?? 0;
    const type = TEXTURE_INDEX[cfg.texture ?? 'soft'] + (cfg.stretch ? 8 : 0);
    const color = cfg.color ?? 0xffffff;
    const colorIsArray = typeof color !== 'number';

    for (let n = 0; n < count; n++) {
      if (pool.alive >= pool.capacity) {
        // Pool full: sacrifice the oldest (random) particle
        pool.remove(Math.floor(Math.random() * pool.alive));
      }
      const i = pool.alive++;
      const i3 = i * 3;
      const i4 = i * 4;

      // Position (sphere spread)
      let ox = 0;
      let oy = 0;
      let oz = 0;
      if (spread > 0) {
        ox = (Math.random() * 2 - 1) * spread;
        oy = (Math.random() * 2 - 1) * spread;
        oz = (Math.random() * 2 - 1) * spread;
        const l = Math.sqrt(ox * ox + oy * oy + oz * oz);
        if (l > spread) {
          const f = spread / l;
          ox *= f;
          oy *= f;
          oz *= f;
        }
      }
      pool.pos[i3] = cfg.position.x + ox;
      pool.pos[i3 + 1] = cfg.position.y + oy;
      pool.pos[i3 + 2] = cfg.position.z + oz;

      // Velocity
      const jitter = 1 + (Math.random() * 2 - 1) * speedJitter;
      pool.vel[i3] = ((vel ? vel.x : 0) + (Math.random() * 2 - 1) * vSpread) * jitter;
      pool.vel[i3 + 1] = ((vel ? vel.y : 0) + (Math.random() * 2 - 1) * vSpread) * jitter;
      pool.vel[i3 + 2] = ((vel ? vel.z : 0) + (Math.random() * 2 - 1) * vSpread) * jitter;

      // Color
      const c = colorIsArray ? color[Math.floor(Math.random() * color.length)] : color;
      _tmpColor.setHex(c);
      pool.colStart[i3] = _tmpColor.r;
      pool.colStart[i3 + 1] = _tmpColor.g;
      pool.colStart[i3 + 2] = _tmpColor.b;
      if (cfg.colorEnd !== undefined) _tmpColor.setHex(cfg.colorEnd);
      pool.colEnd[i3] = _tmpColor.r;
      pool.colEnd[i3 + 1] = _tmpColor.g;
      pool.colEnd[i3 + 2] = _tmpColor.b;
      pool.col[i4] = pool.colStart[i3];
      pool.col[i4 + 1] = pool.colStart[i3 + 1];
      pool.col[i4 + 2] = pool.colStart[i3 + 2];
      pool.col[i4 + 3] = alphaStart;

      // Lifetime, size, physics
      pool.age[i] = 0;
      pool.maxLife[i] = Math.max(0.02, life + (Math.random() * 2 - 1) * lifeJitter);
      const sj = 1 + (Math.random() * 2 - 1) * sizeJitter;
      pool.sizeStart[i] = sizeStart * sj;
      pool.sizeEnd[i] = sizeEnd * sj;
      pool.alphaStart[i] = alphaStart;
      pool.alphaEnd[i] = alphaEnd;
      pool.gravity[i] = gravity;
      pool.drag[i] = drag;
      pool.spin[i] = spin * (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 0.8);

      pool.misc[i4] = pool.sizeStart[i];
      pool.misc[i4 + 1] = 0;
      pool.misc[i4 + 2] = cfg.randomRotation ? Math.random() * Math.PI * 2 : 0;
      pool.misc[i4 + 3] = type;
    }
  }

  update(dt: number, camera: THREE.Camera): void {
    dt = Math.min(dt, 0.1);
    this.elapsed += dt;

    // Kart-gebundene Emitter
    for (const e of this.kartEmitters) e.update(dt, this.elapsed);

    // Point size scaling: world meters → pixels at distance 1
    let scale = 500;
    let aspect = 1;
    if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
      const pc = camera as THREE.PerspectiveCamera;
      scale = (this.viewportHeight * this.pixelRatio) / (2 * Math.tan(THREE.MathUtils.degToRad(pc.fov) * 0.5));
      aspect = pc.aspect;
    }
    for (const pool of [this.additive, this.normal]) {
      (pool.material.uniforms.uScale as THREE.IUniform<number>).value = scale;
      (pool.material.uniforms.uAspect as THREE.IUniform<number>).value = aspect;
      this.simulate(pool, dt);
      pool.upload();
    }
  }

  private simulate(pool: Pool, dt: number): void {
    let i = 0;
    while (i < pool.alive) {
      const age = pool.age[i] + dt;
      const maxLife = pool.maxLife[i];
      if (age >= maxLife) {
        pool.remove(i);
        continue;
      }
      pool.age[i] = age;
      const t = age / maxLife;
      const i3 = i * 3;
      const i4 = i * 4;

      // Integration
      pool.vel[i3 + 1] -= pool.gravity[i] * dt;
      const dragF = Math.max(0, 1 - pool.drag[i] * dt);
      pool.vel[i3] *= dragF;
      pool.vel[i3 + 1] *= dragF;
      pool.vel[i3 + 2] *= dragF;
      pool.pos[i3] += pool.vel[i3] * dt;
      pool.pos[i3 + 1] += pool.vel[i3 + 1] * dt;
      pool.pos[i3 + 2] += pool.vel[i3 + 2] * dt;

      // Size / color / alpha (alpha with a short fade-in against popping)
      const fadeIn = Math.min(1, age * 12);
      pool.misc[i4] = pool.sizeStart[i] + (pool.sizeEnd[i] - pool.sizeStart[i]) * t;
      pool.misc[i4 + 1] = t;
      pool.misc[i4 + 2] += pool.spin[i] * dt;
      pool.col[i4] = pool.colStart[i3] + (pool.colEnd[i3] - pool.colStart[i3]) * t;
      pool.col[i4 + 1] = pool.colStart[i3 + 1] + (pool.colEnd[i3 + 1] - pool.colStart[i3 + 1]) * t;
      pool.col[i4 + 2] = pool.colStart[i3 + 2] + (pool.colEnd[i3 + 2] - pool.colStart[i3 + 2]) * t;
      pool.col[i4 + 3] = (pool.alphaStart[i] + (pool.alphaEnd[i] - pool.alphaStart[i]) * t) * fadeIn;
      i++;
    }
  }

  /** Remove all particles immediately (e.g. on race restart) */
  clear(): void {
    this.additive.alive = 0;
    this.normal.alive = 0;
    this.additive.upload();
    this.normal.upload();
  }

  dispose(): void {
    this.globalFx.dispose();
    for (const e of this.kartEmitters) e.dispose();
    this.kartEmitters.length = 0;
    this.additive.dispose();
    this.normal.dispose();
    this.scene.remove(this.additive.points, this.normal.points);
  }
}
