/**
 * Öffentliche API des Strecken-Moduls.
 *
 * Typische Verwendung (Game/Orchestrator):
 *   const track = buildTrack(def, renderer);
 *   scene.add(track.group);
 *   const lighting = createTrackLighting(def.theme);
 *   scene.add(lighting.group); scene.fog = lighting.fog; scene.background = lighting.background;
 *   const sky = createSky(def.theme); scene.add(sky);
 *   // pro Frame:
 *   track.update(dt, elapsed); lighting.updateShadowTarget(player.position); sky.skyUniforms.uTime.value = elapsed;
 */
export { buildTrack, WALL_DISTANCE } from './TrackBuilder';
export { createTrackLighting, type TrackLighting } from './lighting';
export { createSky, type SkyMesh } from './sky';
export { TRACK_LAYOUTS, getLayout, type TrackLayout } from './curves';
export { TrackSampler, buildSamplerFromLayout, wrapT, deltaT } from './spatial';
export { PALETTES, paletteFor, type ThemePalette } from './palette';
