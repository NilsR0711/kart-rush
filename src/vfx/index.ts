/**
 * VFX module – public exports.
 *
 * Renderer setup (by the orchestrator):
 *   const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
 *   renderer.toneMapping = THREE.ACESFilmicToneMapping;
 *   renderer.toneMappingExposure = 1.05;
 *   renderer.outputColorSpace = THREE.SRGBColorSpace;
 *   renderer.shadowMap.enabled = true;
 *   renderer.shadowMap.type = THREE.PCFSoftShadowMap;
 *
 * Frame flow:
 *   kartVisuals.update(dt, elapsed)  → model animation
 *   particles.update(dt, camera)     → emission + simulation
 *   cameraRig.update(dt, lookBack)
 *   postfx.setBoost(cameraRig.boostIntensity)
 *   postfx.render(dt)                → instead of renderer.render()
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
