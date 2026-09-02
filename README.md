# Kart Rush

A Mario Kart-style racing game running entirely in the browser, built with **Three.js** and **TypeScript**.
Every model, texture, track, particle effect and sound is generated procedurally – no external assets are loaded.

![Race on Sunny Circuit](docs/screenshots/20-race-action.png)

## Screenshots

| | |
|---|---|
| ![Title screen](docs/screenshots/01-title.png) | ![Character select](docs/screenshots/02-character-select.png) |
| ![Track select](docs/screenshots/03-track-select.png) | ![Results](docs/screenshots/30-results.png) |
| ![Sunny Circuit](docs/screenshots/10-sunny-circuit.png) | ![Dune Drift](docs/screenshots/11-dune-drift.png) |
| ![Frost Peak](docs/screenshots/12-frost-peak.png) | ![Neon Night](docs/screenshots/13-neon-night.png) |

## Features

- 8 drivers with individual stats (speed, acceleration, handling, weight) and unique kart models
- 4 hand-crafted tracks with their own themes: Sunny Circuit, Dune Drift, Frost Peak, Neon Night
- Arcade driving physics with hop, drift and three-tier mini-turbo, boost pads, off-road, jumps and walls
- 8 items: banana, green and red shell, mushroom, triple mushroom, star, lightning, bob-omb – with position-based distribution
- 7 AI opponents with racing line, drifts, item usage, obstacle avoidance and rubber-banding
- Particle effects (drift sparks, boost flames, dust, explosions, confetti), bloom and speed blur
- Complete UI: title, character and track selection, countdown, HUD with speedometer, minimap, item roulette, pause, results
- Procedural music per track and a dynamic engine sound via WebAudio
- Keyboard and gamepad controls

## Controls

| Action | Keyboard | Gamepad |
|---|---|---|
| Accelerate / brake | W / S or ↑ / ↓ | RT / LT |
| Steer | A / D or ← / → | Left stick |
| Drift / hop | Shift or Space | A / RB |
| Use item | E, Ctrl or X | X / LB |
| Throw item backwards | Item + S / ↓ | Item + stick down |
| Look back | R or C | Y |
| Pause | Esc or P | Start |
| Mute | M | – |

## Development

```bash
npm install
npm run dev
```

Production build:

```bash
npm run build
npm run preview
```

## Architecture

```
src/
  core/      Contracts (types.ts), event bus, constants, input, game loop
  kart/      Driving physics, drift, collisions, lap and position tracking
  track/     Track construction (spline road, terrain, decoration, sky, lighting)
  items/     Item boxes, projectiles, hazards
  ai/        AI drivers
  ui/        DOM overlay: menus, HUD, minimap, results
  audio/     Procedural music and sound effects (WebAudio)
  vfx/       Kart models, particles, camera, post-processing
```

The subsystems communicate through the typed event bus in `src/core/events.ts` and the interfaces in `src/core/types.ts`.

## License

[MIT](LICENSE)
