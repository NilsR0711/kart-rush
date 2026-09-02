/**
 * UI-/Audio-Vorschau ohne 3D-Spiel: spielt alle Bildschirme mit Fake-Daten durch.
 * Aufruf: `npx vite` → http://localhost:5173/ui-preview.html
 *
 * Tasten im HUD: Esc = Pause, F = Rennen sofort beenden, M = Ton an/aus,
 * B = Boost, D = Drift-Stufe, I = Item-Roulette, W = falsche Richtung, H = Treffer.
 */
import * as THREE from 'three';
import { CHARACTERS, TRACKS, RACE } from '../core/constants';
import { events } from '../core/events';
import type { CharacterDef, HudData, ItemType, RaceResult, TrackDef } from '../core/types';
import { UIManager } from './UIManager';
import { AudioManager } from '../audio/AudioManager';
import { ITEM_ORDER } from './icons';
import { wait } from './dom';

const root = document.getElementById('app');
if (!root) throw new Error('#app fehlt');

// Platzhalter-Szene hinter dem HUD
const scene = document.createElement('div');
scene.className = 'fake-scene';
scene.innerHTML = '<div class="sun"></div><div class="lines"></div>';
root.appendChild(scene);

const ui = new UIManager(root);
const audio = new AudioManager();
const PLAYER_ID = 'player';
audio.setPlayerKartId(PLAYER_ID);

window.addEventListener('keydown', (e) => {
  if (e.key === 'm' || e.key === 'M') audio.toggleMute();
});

// Streckenform für die Minimap (abgerundete, leicht organische Schleife)
function trackPoints(): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const r = 0.36 + 0.07 * Math.sin(2 * a + 0.6) + 0.03 * Math.cos(3 * a);
    pts.push({ x: 0.5 + Math.cos(a) * r * 1.05, y: 0.5 + Math.sin(a) * r });
  }
  return pts;
}
const TRACK_POINTS = trackPoints();

function pointAt(t: number): { x: number; y: number } {
  const n = TRACK_POINTS.length;
  const f = ((t % 1) + 1) % 1;
  const i = Math.floor(f * n);
  const frac = f * n - i;
  const a = TRACK_POINTS[i % n];
  const b = TRACK_POINTS[(i + 1) % n];
  return { x: a.x + (b.x - a.x) * frac, y: a.y + (b.y - a.y) * frac };
}

interface FakeKart {
  id: string;
  character: CharacterDef;
  progress: number;
  speed: number;
  isPlayer: boolean;
  finishTime: number;
  bestLap: number;
}

type RaceOutcome = 'finished' | 'restart' | 'quit';

async function countdown(): Promise<void> {
  for (let v: number = RACE.COUNTDOWN_SECONDS; v >= 0; v--) {
    events.emit('race:countdown', { value: v });
    ui.showCountdown(v);
    await wait(v === 0 ? 700 : 1000);
  }
  events.emit('race:start', {});
}

function runRace(character: CharacterDef, track: TrackDef): Promise<RaceOutcome> {
  return new Promise<RaceOutcome>((resolve) => {
    const karts: FakeKart[] = [];
    const others = CHARACTERS.filter((c) => c.id !== character.id);
    karts.push({ id: PLAYER_ID, character, progress: 0, speed: 0, isPlayer: true, finishTime: 0, bestLap: 0 });
    others.forEach((c, i) => karts.push({ id: c.id, character: c, progress: -0.004 * (i + 1), speed: 0, isPlayer: false, finishTime: 0, bestLap: 0 }));
    const player = karts[0];

    const totalLaps = track.laps;
    const maxSpeed = 36;
    let raceTime = 0;
    let lapStart = 0;
    let lap = 1;
    let bestLap = 0;
    let boostUntil = 0;
    let driftTier = 0;
    let driftUntil = 0;
    let wrongWayUntil = 0;
    let item: ItemType | null = null;
    let itemCount = 0;
    let rollingUntil = 0;
    let nextItemAt = 5;
    let paused = false;
    let done = false;
    let last = performance.now();
    let raf = 0;

    const finishRace = (): void => {
      done = true;
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
      // Übrige Karts mit plausiblen Zeiten auffüllen
      const results: RaceResult[] = karts
        .map((k) => ({ ...k, finishTime: k.finishTime || raceTime + (1 - (k.progress % 1)) * 25 + Math.random() * 8 }))
        .sort((a, b) => a.finishTime - b.finishTime)
        .map((k, i) => ({ kartId: k.id, character: k.character, position: i + 1, finishTime: k.finishTime, bestLap: k.bestLap || 28 + Math.random() * 6, isPlayer: k.isPlayer }));
      const mine = results.find((r) => r.isPlayer)!;
      events.emit('race:finish', { kartId: PLAYER_ID, position: mine.position, time: mine.finishTime, isPlayer: true });
      pendingResults = results;
      window.setTimeout(() => resolve('finished'), 2200);
    };

    const onKey = (e: KeyboardEvent): void => {
      if (paused || done) return;
      switch (e.key) {
        case 'Escape':
          paused = true;
          audio.setEngineActive(false);
          void ui.showPause().then((choice) => {
            paused = false;
            last = performance.now();
            if (choice === 'resume') return;
            done = true;
            cancelAnimationFrame(raf);
            window.removeEventListener('keydown', onKey);
            resolve(choice);
          });
          break;
        case 'f':
        case 'F':
          player.finishTime = raceTime;
          player.bestLap = bestLap || raceTime;
          finishRace();
          break;
        case 'b':
        case 'B':
          boostUntil = raceTime + 1.3;
          events.emit('kart:boost', { kartId: PLAYER_ID, power: 1.5, duration: 1.3, source: 'mushroom' });
          break;
        case 'd':
        case 'D':
          driftTier = Math.min(3, driftTier + 1);
          driftUntil = raceTime + 1.5;
          events.emit('kart:driftTier', { kartId: PLAYER_ID, tier: driftTier });
          break;
        case 'i':
        case 'I':
          if (!item && rollingUntil < raceTime) startRoll();
          break;
        case 'w':
        case 'W':
          wrongWayUntil = raceTime + 2;
          break;
        case 'h':
        case 'H':
          events.emit('kart:hit', { kartId: PLAYER_ID, kind: 'spin', position: new THREE.Vector3() });
          break;
        case 'e':
        case 'E':
          if (item) useItem();
          break;
      }
    };

    const startRoll = (): void => {
      rollingUntil = raceTime + 2.2;
      events.emit('item:pickup', { kartId: PLAYER_ID, position: new THREE.Vector3() });
    };

    const useItem = (): void => {
      if (!item) return;
      events.emit('item:use', { kartId: PLAYER_ID, item, position: new THREE.Vector3() });
      if (item === 'mushroom' || item === 'tripleMushroom') boostUntil = raceTime + 1.2;
      if (item === 'bobomb') window.setTimeout(() => events.emit('item:explode', { position: new THREE.Vector3(), radius: 7 }), 2500);
      itemCount--;
      if (itemCount <= 0) {
        item = null;
        nextItemAt = raceTime + 4 + Math.random() * 4;
      }
    };

    window.addEventListener('keydown', onKey);

    const frame = (now: number): void => {
      if (done) return;
      raf = requestAnimationFrame(frame);
      if (paused) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      raceTime += dt;

      // Spieler: Geschwindigkeit wellt leicht, Boost erhöht
      const boost = raceTime < boostUntil;
      const target = maxSpeed * (0.82 + 0.18 * Math.sin(raceTime * 0.7)) * (boost ? 1.45 : 1);
      player.speed += (target - player.speed) * Math.min(1, dt * (boost ? 6 : 1.6));
      player.progress += (player.speed / 900) * dt;

      // KI-Karts
      karts.forEach((k, i) => {
        if (k.isPlayer) return;
        const tgt = maxSpeed * (0.78 + 0.16 * Math.sin(raceTime * 0.5 + i));
        k.speed += (tgt - k.speed) * Math.min(1, dt * 1.4);
        k.progress += (k.speed / 900) * dt;
      });

      // Runden
      const newLap = Math.floor(player.progress) + 1;
      if (newLap > lap) {
        const lapTime = raceTime - lapStart;
        lapStart = raceTime;
        bestLap = bestLap > 0 ? Math.min(bestLap, lapTime) : lapTime;
        lap = newLap;
        if (lap > totalLaps) {
          player.finishTime = raceTime;
          player.bestLap = bestLap;
          finishRace();
          return;
        }
        events.emit('race:lap', { kartId: PLAYER_ID, lap, lapTime, isPlayer: true });
        if (lap === totalLaps) audio.setFinalLap(true);
      }

      // Items automatisch
      if (!item && rollingUntil < raceTime && raceTime > nextItemAt && rollingUntil === 0) startRoll();
      if (rollingUntil > 0 && raceTime >= rollingUntil) {
        rollingUntil = 0;
        item = ITEM_ORDER[Math.floor(Math.random() * ITEM_ORDER.length)];
        itemCount = item === 'tripleMushroom' ? 3 : 1;
        events.emit('item:rollEnd', { kartId: PLAYER_ID, item });
        nextItemAt = raceTime + 3;
      }
      if (item && raceTime > nextItemAt) {
        useItem();
        nextItemAt = raceTime + 1.2;
      }

      // Drift-Stufe automatisch zurücksetzen
      if (driftTier > 0 && raceTime > driftUntil) {
        events.emit('kart:boost', { kartId: PLAYER_ID, power: 1.3, duration: 0.8, source: 'drift' });
        boostUntil = raceTime + 0.8;
        driftTier = 0;
      }

      const sorted = [...karts].sort((a, b) => b.progress - a.progress);
      const position = sorted.indexOf(player) + 1;

      const hud: HudData = {
        speedKmh: player.speed * 3.6,
        lap: Math.min(lap, totalLaps),
        totalLaps,
        position,
        totalKarts: karts.length,
        raceTime,
        currentLapTime: raceTime - lapStart,
        bestLapTime: bestLap,
        item,
        itemCount,
        itemRolling: rollingUntil > 0,
        driftTier,
        boostActive: boost,
        wrongWay: raceTime < wrongWayUntil,
        minimapKarts: karts.map((k) => ({ ...pointAt(k.progress), color: k.character.color, isPlayer: k.isPlayer })),
      };
      ui.updateHud(hud);
      audio.update(dt, {
        speed: player.speed,
        maxSpeed,
        boostActive: boost,
        isDrifting: driftTier > 0,
        driftTier,
        surface: raceTime % 20 > 17 ? 'offroad' : 'road',
        isGrounded: true,
      });
    };
    raf = requestAnimationFrame(frame);
  });
}

let pendingResults: RaceResult[] = [];

async function main(): Promise<void> {
  for (;;) {
    audio.setMusic('menu');
    await ui.showTitle();
    await audio.init();
    const character = await ui.showCharacterSelect(CHARACTERS);
    const track = await ui.showTrackSelect(TRACKS);

    let again = true;
    while (again) {
      ui.showLoading(`Loading ${track.name} …`);
      audio.setMusic(null);
      await wait(1400);
      ui.hideLoading();
      audio.setFinalLap(false);
      audio.setMusic(track.theme);
      ui.setMinimapTrack(TRACK_POINTS);
      ui.showHud();
      await countdown();
      const outcome = await runRace(character, track);
      ui.hideHud();
      audio.setFinalLap(false);
      if (outcome === 'finished') {
        audio.setMusic('results');
        const choice = await ui.showResults(pendingResults, PLAYER_ID);
        again = choice === 'again';
      } else {
        again = outcome === 'restart';
      }
    }
  }
}

void main();
