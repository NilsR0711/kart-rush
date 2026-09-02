/**
 * VFX-Modul – öffentliche Exporte.
 *
 * Renderer-Setup (vom Orchestrator):
 *   const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
 *   renderer.toneMapping = THREE.ACESFilmicToneMapping;
 *   renderer.toneMappingExposure = 1.05;
 *   renderer.outputColorSpace = THREE.SRGBColorSpace;
 *   renderer.shadowMap.enabled = true;
 *   renderer.shadowMap.type = THREE.PCFSoftShadowMap;
 *
 * Frame-Ablauf:
 *   kartVisuals.update(dt, elapsed)  → Modell-Animation
 *   particles.update(dt, camera)     → Emission + Simulation
 *   cameraRig.update(dt, lookBack)
 *   postfx.setBoost(cameraRig.boostIntensity)
 *   postfx.render(dt)                → statt renderer.render()
 */
export { buildKartModel } from './KartModelFactory';
export type { KartModel } from './KartModelFactory';
export { KartVisuals } from './KartVisuals';
export { ParticleSystem } from './ParticleSystem';
export type { EmitConfig, ParticleTexture, ParticleBlending } from './ParticleSystem';
export { KartFxEmitter, GlobalFxListener } from './KartFX';
export * as presets from './presets';
export { CameraRig } from './CameraRig';
export type { CameraMode } from './CameraRig';
export { PostFX } from './PostFX';
export type { PostFXQuality } from './PostFX';
