/**
 * Straßen-Meshes: Fahrbahn-Ribbon, Seitenschürzen, Randsteine, Banden,
 * Start-/Ziellinie mit Torbogen und leuchtende Boost-Pads.
 */
import * as THREE from 'three';
import type { BoostPad, TrackTheme } from '../core/types';
import type { TrackLayout } from './curves';
import { paletteFor } from './palette';
import { TrackSampler, createTrackSample, wrapT } from './spatial';
import type { TrackTextures } from './textures';

/** Länge einer Asphalt-Kachel entlang der Strecke (Meter) */
const ASPHALT_TILE = 9;
/** Höhe der Straße über der Mittellinie (kleiner Versatz gegen Terrain) */
const ROAD_LIFT = 0.0;

export interface RoadBuild {
  group: THREE.Group;
  boostPads: BoostPad[];
  /** Zeit-Uniform der Boost-Pads (im update erhöhen) */
  boostTime: THREE.IUniform<number>;
  /** Für dispose */
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
  /** Neon-Materialien (Nacht) zum Pulsieren */
  emissiveMaterials: THREE.MeshStandardMaterial[];
}

interface StripOptions {
  /** Parameter der Ringe (aufsteigend, dürfen >1 oder <0 sein) */
  ts: number[];
  latA: (t: number, hw: number) => number;
  latB: (t: number, hw: number) => number;
  liftA?: number;
  liftB?: number;
  /** UV: u über die Breite (0..1 * uScale), v entlang in Metern / vTile */
  uScale?: number;
  vTile?: number;
  /** Segmente überspringen (z. B. Lücke) */
  skip?: (t0: number, t1: number) => boolean;
  /** Normale: 'surface' (Streckennormale) oder 'outward' (seitlich) */
  normalMode?: 'surface' | 'outwardA' | 'outwardB' | 'up';
}

/**
 * Generischer Streifen entlang der Strecke: pro Ring zwei Vertices (A links, B rechts).
 */
function buildStrip(sampler: TrackSampler, o: StripOptions): THREE.BufferGeometry {
  const n = o.ts.length;
  const pos = new Float32Array(n * 2 * 3);
  const nor = new Float32Array(n * 2 * 3);
  const uv = new Float32Array(n * 2 * 2);
  const idx: number[] = [];
  const s = createTrackSample();
  const pA = new THREE.Vector3();
  const pB = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const liftA = o.liftA ?? 0;
  const liftB = o.liftB ?? 0;
  const uScale = o.uScale ?? 1;
  const vTile = o.vTile ?? ASPHALT_TILE;
  let vAccum = 0;
  let prev: THREE.Vector3 | null = null;
  for (let i = 0; i < n; i++) {
    const t = o.ts[i];
    sampler.sample(t, s);
    const hw = s.halfWidth;
    const la = o.latA(t, hw);
    const lb = o.latB(t, hw);
    pA.copy(s.position).addScaledVector(s.right, la).addScaledVector(s.normal, liftA + ROAD_LIFT);
    pB.copy(s.position).addScaledVector(s.right, lb).addScaledVector(s.normal, liftB + ROAD_LIFT);
    if (prev) vAccum += prev.distanceTo(s.position);
    prev = prev ?? new THREE.Vector3();
    prev.copy(s.position);

    const mode = o.normalMode ?? 'surface';
    if (mode === 'surface') nrm.copy(s.normal);
    else if (mode === 'up') nrm.set(0, 1, 0);
    else if (mode === 'outwardA') nrm.copy(s.right).multiplyScalar(-1);
    else nrm.copy(s.right);

    const a = i * 2;
    pos.set([pA.x, pA.y, pA.z, pB.x, pB.y, pB.z], a * 3);
    nor.set([nrm.x, nrm.y, nrm.z, nrm.x, nrm.y, nrm.z], a * 3);
    const v = vAccum / vTile;
    uv.set([0, v, uScale, v], a * 2);
    if (i > 0) {
      const t0 = o.ts[i - 1];
      if (!o.skip || !o.skip(t0, t)) {
        const p = (i - 1) * 2;
        idx.push(p, p + 1, a, p + 1, a + 1, a);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/** Parameterliste für einen Abschnitt [t0, t1] mit ungefähr `spacing` Metern Abstand. */
function rangeTs(sampler: TrackSampler, t0: number, t1: number, spacing: number): number[] {
  const meters = (t1 - t0) * sampler.length;
  const steps = Math.max(1, Math.ceil(meters / spacing));
  const ts: number[] = [];
  for (let i = 0; i <= steps; i++) ts.push(t0 + ((t1 - t0) * i) / steps);
  return ts;
}

/** Zusammenhängende Index-Bereiche, in denen `pred` gilt (zyklisch). */
function runs(count: number, pred: (i: number) => boolean, minLen: number): Array<[number, number]> {
  const result: Array<[number, number]> = [];
  let start = -1;
  // Startpunkt so wählen, dass wir nicht mitten in einem Lauf beginnen
  let offset = 0;
  while (offset < count && pred(offset)) offset++;
  if (offset >= count) return [[0, count]];
  for (let k = 0; k <= count; k++) {
    const i = (offset + k) % count;
    const on = k < count && pred(i);
    if (on && start < 0) start = k;
    if (!on && start >= 0) {
      if (k - start >= minLen) result.push([offset + start, offset + k]);
      start = -1;
    }
  }
  return result;
}

export function buildRoad(sampler: TrackSampler, layout: TrackLayout, theme: TrackTheme, tex: TrackTextures): RoadBuild {
  const pal = paletteFor(theme);
  const group = new THREE.Group();
  group.name = 'Road';
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const emissiveMaterials: THREE.MeshStandardMaterial[] = [];
  const L = sampler.length;
  const count = sampler.count;

  const gap = layout.gap;
  const gap0 = gap ? gap.t : -1;
  const gap1 = gap ? gap.t + gap.length / L : -1;
  const inGap = (t: number): boolean => {
    if (!gap) return false;
    const u = wrapT(t);
    return u > gap0 + 1e-6 && u < gap1 - 1e-6;
  };
  const skipGap = (t0: number, t1: number): boolean => gap !== undefined && (inGap((t0 + t1) * 0.5) || inGap(t0 + 1e-4) || inGap(t1 - 1e-4));

  // --- Fahrbahn ---
  const segs = count / 2;
  const roadTs: number[] = [];
  for (let i = 0; i <= segs; i++) roadTs.push(i / segs);
  const roadGeo = buildStrip(sampler, {
    ts: roadTs,
    latA: (_t, hw) => -hw,
    latB: (_t, hw) => hw,
    skip: skipGap,
  });
  geometries.push(roadGeo);
  const roadMat = new THREE.MeshStandardMaterial({
    map: tex.asphalt,
    roughness: theme === 'night' ? 0.55 : 0.9,
    metalness: theme === 'night' ? 0.15 : 0,
    color: 0xffffff,
  });
  materials.push(roadMat);
  const road = new THREE.Mesh(roadGeo, roadMat);
  road.receiveShadow = true;
  road.name = 'Asphalt';
  group.add(road);

  // --- Seitenschürzen (verdecken Terrain-Kanten) ---
  const skirtMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(pal.asphalt).multiplyScalar(0.75), roughness: 1 });
  materials.push(skirtMat);
  for (const side of [-1, 1] as const) {
    const skirt = buildStrip(sampler, {
      ts: roadTs,
      latA: (_t, hw) => side * hw,
      latB: (_t, hw) => side * (hw + 0.9),
      liftA: 0.0,
      liftB: -1.4,
      normalMode: side < 0 ? 'outwardA' : 'outwardB',
      skip: skipGap,
    });
    geometries.push(skirt);
    const m = new THREE.Mesh(skirt, skirtMat);
    m.receiveShadow = true;
    group.add(m);
  }

  // --- Randsteine in Kurven ---
  const curbThreshold = 1 / 75;
  const curbRuns = runs(count, (i) => Math.abs(sampler.curvature[i]) > curbThreshold && !inGap(i / count), 30);
  const curbMat = new THREE.MeshStandardMaterial({ map: tex.curb, roughness: 0.7 });
  materials.push(curbMat);
  for (const [a, b] of curbRuns) {
    // Randsteine auf beiden Seiten, leicht angehoben, mit kleiner Abschrägung nach außen
    const ts = rangeTs(sampler, a / count, b / count, 1.2);
    for (const side of [-1, 1] as const) {
      const top = buildStrip(sampler, {
        ts,
        latA: (_t, hw) => side * (hw - 0.05),
        latB: (_t, hw) => side * (hw + 1.1),
        liftA: 0.02,
        liftB: 0.11,
        uScale: 1,
        vTile: 4, // rot/weiß je 2 m
      });
      // UVs: u entlang der Strecke (Textur wiederholt sich in U), v über die Breite
      swapUv(top);
      geometries.push(top);
      const bevel = buildStrip(sampler, {
        ts,
        latA: (_t, hw) => side * (hw + 1.1),
        latB: (_t, hw) => side * (hw + 1.6),
        liftA: 0.11,
        liftB: 0.0,
        vTile: 4,
      });
      swapUv(bevel);
      geometries.push(bevel);
      const mTop = new THREE.Mesh(top, curbMat);
      const mBevel = new THREE.Mesh(bevel, curbMat);
      mTop.receiveShadow = true;
      mBevel.receiveShadow = true;
      group.add(mTop, mBevel);
    }
  }

  // --- Banden / Leitplanken ---
  const barrierMat = new THREE.MeshStandardMaterial({
    map: tex.barrier,
    roughness: 0.6,
    metalness: theme === 'night' ? 0.3 : 0.05,
    emissive: new THREE.Color(pal.barrierEmissive),
    emissiveMap: theme === 'night' ? tex.barrier : null,
    emissiveIntensity: theme === 'night' ? 0.9 : 0,
    side: THREE.DoubleSide,
  });
  materials.push(barrierMat);
  if (theme === 'night') emissiveMaterials.push(barrierMat);
  const barrierTs = rangeTs(sampler, 0, 1, 2.5);
  // Banden nicht direkt an der Schlucht (die Kante bleibt frei)
  const barrierSkip = (t0: number, t1: number): boolean => {
    if (!gap) return false;
    const pad = 10 / L;
    const u = wrapT((t0 + t1) * 0.5);
    return u > gap0 - pad && u < gap1 + pad;
  };
  for (const side of [-1, 1] as const) {
    const rail = buildStrip(sampler, {
      ts: barrierTs,
      latA: (_t, hw) => side * (hw + 2.1),
      latB: (_t, hw) => side * (hw + 2.1),
      liftA: 0.3,
      liftB: 1.0,
      normalMode: side < 0 ? 'outwardB' : 'outwardA',
      vTile: 4,
      skip: barrierSkip,
    });
    swapUv(rail);
    geometries.push(rail);
    const m = new THREE.Mesh(rail, barrierMat);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }
  // Pfosten
  const postGeo = new THREE.BoxGeometry(0.22, 1.05, 0.22);
  geometries.push(postGeo);
  const postMat = new THREE.MeshStandardMaterial({ color: theme === 'night' ? 0x30323c : 0x6a6d75, roughness: 0.6, metalness: 0.4 });
  materials.push(postMat);
  const postTs = rangeTs(sampler, 0, 1, 7);
  const postCount = postTs.length * 2;
  const posts = new THREE.InstancedMesh(postGeo, postMat, postCount);
  const mat4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3(1, 1, 1);
  let pi = 0;
  const smp = createTrackSample();
  for (const t of postTs) {
    if (barrierSkip(t, t)) continue;
    sampler.sample(t, smp);
    const yaw = Math.atan2(smp.tangent.x, smp.tangent.z);
    quat.setFromAxisAngle(up, yaw);
    for (const side of [-1, 1] as const) {
      pos.copy(smp.position).addScaledVector(smp.right, side * (smp.halfWidth + 2.1)).addScaledVector(smp.normal, 0.5);
      mat4.compose(pos, quat, scl);
      posts.setMatrixAt(pi++, mat4);
    }
  }
  posts.count = pi;
  posts.instanceMatrix.needsUpdate = true;
  posts.castShadow = true;
  posts.receiveShadow = true;
  group.add(posts);

  // --- Start-/Ziellinie ---
  const lineHalf = 2.2 / L;
  const lineGeo = buildStrip(sampler, {
    ts: rangeTs(sampler, -lineHalf, lineHalf, 1),
    latA: (_t, hw) => -hw + 0.4,
    latB: (_t, hw) => hw - 0.4,
    liftA: 0.03,
    liftB: 0.03,
  });
  // v soll 0..1 über die Linienlänge sein
  normalizeV(lineGeo);
  geometries.push(lineGeo);
  const lineMat = new THREE.MeshStandardMaterial({ map: tex.checker, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  materials.push(lineMat);
  const line = new THREE.Mesh(lineGeo, lineMat);
  line.receiveShadow = true;
  group.add(line);

  // --- Torbogen ---
  group.add(buildStartGate(sampler, theme, tex, geometries, materials, emissiveMaterials));

  // --- Boost-Pads ---
  const boostTime: THREE.IUniform<number> = { value: 0 };
  const boostMat = createBoostPadMaterial(boostTime, theme);
  materials.push(boostMat);
  const boostPads: BoostPad[] = [];
  const padHalfLen = 3.2;
  for (const t of layout.boostPads) {
    const half = padHalfLen / L;
    const geo = buildStrip(sampler, {
      ts: rangeTs(sampler, t - half, t + half, 1),
      latA: (_t, hw) => -hw * 0.6,
      latB: (_t, hw) => hw * 0.6,
      liftA: 0.04,
      liftB: 0.04,
    });
    normalizeV(geo);
    geometries.push(geo);
    const m = new THREE.Mesh(geo, boostMat);
    m.name = 'BoostPad';
    group.add(m);
    const s = sampler.sample(t, createTrackSample());
    boostPads.push({
      position: s.position.clone(),
      direction: s.tangent.clone(),
      // x = halbe Breite quer zur Fahrtrichtung, y = halbe Länge entlang der Fahrtrichtung
      halfSize: new THREE.Vector2(s.halfWidth * 0.6, padHalfLen),
    });
  }

  return { group, boostPads, boostTime, geometries, materials, emissiveMaterials };
}

/** Tauscht u/v (für Texturen, die sich entlang der Strecke wiederholen). */
function swapUv(g: THREE.BufferGeometry): void {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i);
    const v = uv.getY(i);
    uv.setXY(i, v, u);
  }
  uv.needsUpdate = true;
}

/** Skaliert v auf 0..1 über den gesamten Streifen. */
function normalizeV(g: THREE.BufferGeometry): void {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  let max = 0;
  for (let i = 0; i < uv.count; i++) max = Math.max(max, uv.getY(i));
  if (max <= 0) return;
  for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) / max);
  uv.needsUpdate = true;
}

/** Leuchtende Chevron-Fläche mit scrollendem Muster. */
export function createBoostPadMaterial(time: THREE.IUniform<number>, theme: TrackTheme): THREE.ShaderMaterial {
  const colA = theme === 'night' ? new THREE.Color(0x00e5ff) : new THREE.Color(0xffa000);
  const colB = theme === 'night' ? new THREE.Color(0x7c4dff) : new THREE.Color(0xffe066);
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: time,
      uColA: { value: colA },
      uColB: { value: colB },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec2 vUv;
      uniform float uTime;
      uniform vec3 uColA;
      uniform vec3 uColB;
      void main() {
        // Chevrons: Spitze in Fahrtrichtung (v wächst entlang der Strecke)
        float chev = vUv.y * 4.0 - abs(vUv.x - 0.5) * 2.2 - uTime * 2.5;
        float stripe = step(0.5, fract(chev));
        vec3 col = mix(uColA * 0.55, uColB, stripe);
        // Rahmen
        float edge = min(min(vUv.x, 1.0 - vUv.x) * 12.0, min(vUv.y, 1.0 - vUv.y) * 14.0);
        col = mix(uColB * 1.4, col, clamp(edge, 0.0, 1.0));
        gl_FragColor = vec4(col * 1.35, 1.0);
        #include <colorspace_fragment>
      }`,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    toneMapped: false,
  });
}

/** Torbogen über der Startlinie mit Banner, Pfeilern und Fähnchen. */
function buildStartGate(
  sampler: TrackSampler,
  theme: TrackTheme,
  tex: TrackTextures,
  geometries: THREE.BufferGeometry[],
  materials: THREE.Material[],
  emissiveMaterials: THREE.MeshStandardMaterial[],
): THREE.Group {
  const pal = paletteFor(theme);
  const s = sampler.sample(0, createTrackSample());
  const hw = s.halfWidth;
  const g = new THREE.Group();
  g.name = 'StartGate';
  g.position.copy(s.position);
  g.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);
  // Lokal: +Z = Fahrtrichtung, -X = rechts (siehe core/types: right = tangent × normal)

  const pillarGeo = new THREE.CylinderGeometry(0.55, 0.7, 9, 12);
  const ringGeo = new THREE.TorusGeometry(0.62, 0.12, 8, 16);
  const beamGeo = new THREE.BoxGeometry(hw * 2 + 7, 1.1, 1.4);
  const bannerGeo = new THREE.PlaneGeometry(hw * 2 + 3, 2.6);
  const flagGeo = new THREE.ConeGeometry(0.35, 1.2, 4);
  geometries.push(pillarGeo, ringGeo, beamGeo, bannerGeo, flagGeo);

  const pillarMat = new THREE.MeshStandardMaterial({ color: pal.curbB, roughness: 0.6 });
  const ringMat = new THREE.MeshStandardMaterial({ color: pal.curbA, roughness: 0.6 });
  const beamMat = new THREE.MeshStandardMaterial({ color: theme === 'night' ? 0x1c1c26 : 0x2c2f38, roughness: 0.5, metalness: 0.4 });
  const bannerMat = new THREE.MeshStandardMaterial({
    map: tex.banner,
    side: THREE.DoubleSide,
    roughness: 0.8,
    emissive: theme === 'night' ? new THREE.Color(0xffffff) : new THREE.Color(0x000000),
    emissiveMap: theme === 'night' ? tex.banner : null,
    emissiveIntensity: theme === 'night' ? 0.8 : 0,
  });
  const flagMat = new THREE.MeshStandardMaterial({ color: pal.curbA, roughness: 0.7 });
  materials.push(pillarMat, ringMat, beamMat, bannerMat, flagMat);
  if (theme === 'night') emissiveMaterials.push(bannerMat);

  for (const side of [-1, 1] as const) {
    const x = side * (hw + 2.8);
    const pillar = new THREE.Mesh(pillarGeo, pillarMat);
    pillar.position.set(x, 4.5, 0);
    pillar.castShadow = true;
    g.add(pillar);
    for (let k = 0; k < 4; k++) {
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(x, 1.5 + k * 2.1, 0);
      ring.rotation.x = Math.PI / 2;
      g.add(ring);
    }
  }
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.position.set(0, 9.2, 0);
  beam.castShadow = true;
  g.add(beam);

  const banner = new THREE.Mesh(bannerGeo, bannerMat);
  banner.position.set(0, 7.4, 0);
  banner.rotation.y = Math.PI; // Vorderseite zeigt entgegen der Fahrtrichtung (zu den Fahrern)
  g.add(banner);

  for (let k = -3; k <= 3; k++) {
    const flag = new THREE.Mesh(flagGeo, flagMat);
    flag.position.set((k * (hw * 2 + 6)) / 6, 10.3, 0);
    flag.castShadow = true;
    g.add(flag);
  }
  return g;
}
