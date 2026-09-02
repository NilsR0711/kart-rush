/**
 * Zentrale Tuning-Konstanten. Physik in Metern / Sekunden.
 */
export const PHYSICS = {
  /** Basis-Höchstgeschwindigkeit (m/s) bei Speed-Stat 0.5 */
  BASE_MAX_SPEED: 32,
  /** Zusätzliche Höchstgeschwindigkeit bei Speed-Stat 1.0 */
  SPEED_STAT_BONUS: 8,
  BASE_ACCEL: 14,
  ACCEL_STAT_BONUS: 8,
  BRAKE_DECEL: 30,
  REVERSE_MAX_SPEED: 10,
  /** Rollwiderstand auf Straße (pro Sekunde) */
  ROAD_FRICTION: 1.2,
  /** Zusätzliche Drosselung auf Off-Road */
  OFFROAD_SPEED_FACTOR: 0.55,
  OFFROAD_FRICTION: 4.0,
  GRAVITY: 28,
  /** Basis-Lenkrate (rad/s) bei voller Geschwindigkeit */
  STEER_RATE: 2.2,
  /** Lenkrate bei Stillstand wird runterskaliert */
  STEER_LOW_SPEED_FACTOR: 0.35,
  DRIFT_STEER_RATE: 3.2,
  /** Mindestgeschwindigkeit um Drift zu starten */
  DRIFT_MIN_SPEED: 12,
  /** Sekunden pro Drift-Stufe */
  DRIFT_TIER_TIME: [0.9, 1.6, 2.5],
  DRIFT_BOOST_POWER: [1.25, 1.35, 1.5],
  DRIFT_BOOST_DURATION: [0.6, 1.0, 1.5],
  HOP_VELOCITY: 6,
  KART_RADIUS: 1.1,
  KART_MASS: 1,
  WALL_BOUNCE: 0.35,
  WALL_SPEED_LOSS: 0.5,
  /** Zeitdauern für Treffer */
  STUN_SPIN: 1.1,
  STUN_FLIP: 1.6,
  STUN_SQUASH: 2.5,
  STUN_EXPLODE: 2.0,
  MUSHROOM_BOOST_POWER: 1.55,
  MUSHROOM_BOOST_DURATION: 1.2,
  PAD_BOOST_POWER: 1.5,
  PAD_BOOST_DURATION: 1.4,
  STAR_DURATION: 7,
  STAR_SPEED_FACTOR: 1.3,
  LIGHTNING_SHRINK_DURATION: 5,
  SHRINK_SPEED_FACTOR: 0.6,
  /** Respawn wenn unter dieser Y-Höhe */
  VOID_Y: -20,
} as const;

export const RACE = {
  DEFAULT_LAPS: 3,
  KART_COUNT: 8,
  COUNTDOWN_SECONDS: 3,
  /** Eingabe-Fenster für Startboost (Sekunden vor GO) */
  START_BOOST_WINDOW: 0.45,
  START_BOOST_POWER: 1.35,
  START_BOOST_DURATION: 1.2,
} as const;

export const ITEMS = {
  BOX_RESPAWN_TIME: 4,
  BOX_RADIUS: 1.6,
  ROULETTE_TIME: 2.2,
  SHELL_SPEED: 46,
  RED_SHELL_SPEED: 42,
  SHELL_LIFETIME: 10,
  GREEN_SHELL_BOUNCES: 6,
  BANANA_LIFETIME: 60,
  BOBOMB_FUSE: 2.5,
  BOBOMB_RADIUS: 7,
  PROJECTILE_RADIUS: 0.8,
} as const;

export const CAMERA = {
  FOV: 68,
  NEAR: 0.1,
  FAR: 900,
  /** Abstand hinter dem Kart */
  DISTANCE: 7.5,
  HEIGHT: 3.2,
  LOOK_AHEAD: 6,
  /** Zusatz-FOV bei Boost */
  BOOST_FOV_ADD: 14,
  SMOOTHING: 8,
} as const;

/** Farben pro Drift-Stufe (Funken) */
export const DRIFT_TIER_COLORS = [0x000000, 0x4fc3f7, 0xffa726, 0xba68c8] as const;

export const CHARACTERS: import('./types').CharacterDef[] = [
  { id: 'rocco', name: 'Rocco', color: 0xe53935, accent: 0x1e88e5, skin: 0xffcc99, tagline: 'Der Allrounder', stats: { speed: 0.6, accel: 0.6, handling: 0.6, weight: 0.5 } },
  { id: 'luna', name: 'Luna', color: 0x43a047, accent: 0x1e88e5, skin: 0xffcc99, tagline: 'Sprungkönigin', stats: { speed: 0.55, accel: 0.7, handling: 0.7, weight: 0.4 } },
  { id: 'bella', name: 'Bella', color: 0xf48fb1, accent: 0xfdd835, skin: 0xffe0bd, tagline: 'Elegant & schnell', stats: { speed: 0.65, accel: 0.5, handling: 0.75, weight: 0.45 } },
  { id: 'brutus', name: 'Brutus', color: 0x6d4c41, accent: 0x8bc34a, skin: 0x8d6e63, tagline: 'Schwergewicht', stats: { speed: 0.85, accel: 0.3, handling: 0.35, weight: 0.95 } },
  { id: 'pip', name: 'Pip', color: 0x8bc34a, accent: 0xffffff, skin: 0xffe0bd, tagline: 'Klein & wendig', stats: { speed: 0.4, accel: 0.95, handling: 0.9, weight: 0.15 } },
  { id: 'shelly', name: 'Shelly', color: 0x00acc1, accent: 0xffeb3b, skin: 0x80cbc4, tagline: 'Cool bleiben', stats: { speed: 0.55, accel: 0.65, handling: 0.6, weight: 0.5 } },
  { id: 'ember', name: 'Ember', color: 0xff7043, accent: 0x212121, skin: 0xffab91, tagline: 'Heißblütig', stats: { speed: 0.75, accel: 0.5, handling: 0.5, weight: 0.65 } },
  { id: 'frost', name: 'Frost', color: 0xbbdefb, accent: 0x5c6bc0, skin: 0xe3f2fd, tagline: 'Eiskalt', stats: { speed: 0.7, accel: 0.55, handling: 0.55, weight: 0.6 } },
];

export const TRACKS: import('./types').TrackDef[] = [
  { id: 'sunny-circuit', name: 'Sonnen-Rundkurs', theme: 'meadow', laps: 3, description: 'Sanfte Hügel, weite Kurven, ideal zum Einstieg.' },
  { id: 'dune-drift', name: 'Dünen-Drift', theme: 'desert', laps: 3, description: 'Enge Haarnadeln zwischen Felsen und Sand.' },
  { id: 'frost-peak', name: 'Frostgipfel', theme: 'snow', laps: 3, description: 'Rutschige Passagen und ein großer Sprung.' },
  { id: 'neon-night', name: 'Neon-Nacht', theme: 'night', laps: 3, description: 'Nachtrennen durch eine leuchtende Stadt.' },
];
