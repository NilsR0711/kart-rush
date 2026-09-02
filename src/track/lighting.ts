/**
 * Beleuchtung je Thema: Sonne mit Schatten (orthographische Schattenkamera,
 * die dem Spieler folgt), Hemisphären- und Umgebungslicht, Nebel, Hintergrund.
 */
import * as THREE from 'three';
import type { TrackTheme } from '../core/types';
import { paletteFor } from './palette';

export interface TrackLighting {
  /** Enthält Sonne, Sonnen-Target, Hemi- und Ambient-Licht – der Szene hinzufügen. */
  group: THREE.Group;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  ambient: THREE.AmbientLight;
  fog: THREE.Fog;
  background: THREE.Color;
  /** Normalisierte Richtung zur Sonne */
  sunDirection: THREE.Vector3;
  /**
   * Schattenkamera um eine Weltposition (z. B. Spieler-Kart) zentrieren.
   * Sollte einmal pro Frame aufgerufen werden.
   */
  updateShadowTarget(position: THREE.Vector3): void;
  dispose(): void;
}

/** Halbe Kantenlänge des Schattenbereichs (Meter) */
const SHADOW_HALF = 60;
/** Abstand der Lichtquelle vom Ziel entlang der Sonnenrichtung */
const SUN_DISTANCE = 220;

export function createTrackLighting(theme: TrackTheme): TrackLighting {
  const pal = paletteFor(theme);
  const group = new THREE.Group();
  group.name = 'TrackLighting';

  const sunDirection = new THREE.Vector3(...pal.sunDir).normalize();
  const sun = new THREE.DirectionalLight(pal.sunColor, pal.sunIntensity);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const cam = sun.shadow.camera;
  cam.left = -SHADOW_HALF;
  cam.right = SHADOW_HALF;
  cam.top = SHADOW_HALF;
  cam.bottom = -SHADOW_HALF;
  cam.near = 10;
  cam.far = SUN_DISTANCE + 260;
  sun.shadow.bias = -0.00035;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 2;
  sun.position.copy(sunDirection).multiplyScalar(SUN_DISTANCE);
  sun.target.position.set(0, 0, 0);
  group.add(sun);
  group.add(sun.target);

  const hemi = new THREE.HemisphereLight(pal.hemiSky, pal.hemiGround, pal.hemiIntensity);
  hemi.position.set(0, 200, 0);
  group.add(hemi);

  const ambient = new THREE.AmbientLight(pal.ambient, pal.ambientIntensity);
  group.add(ambient);

  const fog = new THREE.Fog(pal.fogColor, pal.fogNear, pal.fogFar);
  const background = new THREE.Color(pal.fogColor);

  // Schattenkamera nur aktualisieren, wenn sich das Ziel merklich bewegt hat
  // (verhindert Schatten-Flackern durch Sub-Texel-Verschiebungen).
  const lastTarget = new THREE.Vector3(Infinity, Infinity, Infinity);
  const texel = (SHADOW_HALF * 2) / 2048;
  const snap = texel * 4;

  const updateShadowTarget = (position: THREE.Vector3): void => {
    const sx = Math.round(position.x / snap) * snap;
    const sy = Math.round(position.y / snap) * snap;
    const sz = Math.round(position.z / snap) * snap;
    if (sx === lastTarget.x && sy === lastTarget.y && sz === lastTarget.z) return;
    lastTarget.set(sx, sy, sz);
    sun.target.position.set(sx, sy, sz);
    sun.position.set(sx, sy, sz).addScaledVector(sunDirection, SUN_DISTANCE);
    sun.target.updateMatrixWorld();
  };

  const dispose = (): void => {
    sun.dispose();
    hemi.dispose();
    ambient.dispose();
    group.clear();
  };

  return { group, sun, hemi, ambient, fog, background, sunDirection, updateShadowTarget, dispose };
}
