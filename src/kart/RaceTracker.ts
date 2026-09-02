/**
 * RaceTracker – position calculation, lap counting, race finish.
 *
 * Reads only `kart.state` and emits race:lap / race:finish / race:allFinished.
 * After the player crosses the finish line, AI karts are scored with
 * estimated times after a timeout so the result isn't kept waiting.
 */
import * as THREE from 'three';
import { events } from '../core/events';
import type { IKart, KartInput, RaceResult, Track } from '../core/types';
import { Kart } from './Kart';
import { PHYSICS } from '../core/constants';
import { clamp } from './KartPhysics';

/** Seconds after the player's finish until the remaining karts are estimated. */
const AI_FINISH_TIMEOUT = 8;

interface KartRecord {
  kart: IKart;
  /** Highest lap reported so far (prevents duplicate events on reset) */
  reportedLap: number;
}

export class RaceTracker {
  readonly totalLaps: number;
  private readonly records: KartRecord[];
  private readonly sorted: IKart[];
  private readonly track: Track;
  private playerFinishedAt = -1;
  private elapsed = 0;
  private allFinished = false;
  private finishCounter = 0;

  constructor(karts: IKart[], track: Track, totalLaps: number) {
    this.track = track;
    this.totalLaps = Math.max(1, Math.floor(totalLaps));
    this.records = karts.map((kart) => ({ kart, reportedLap: kart.state.lap }));
    this.sorted = karts.slice();
  }

  /** Has the race fully finished (race:allFinished has fired)? */
  get isFinished(): boolean {
    return this.allFinished;
  }

  update(dt: number): void {
    if (this.allFinished) return;
    if (!(dt > 0)) dt = 0;
    this.elapsed += dt;

    // Laps & finish
    for (const rec of this.records) {
      const s = rec.kart.state;
      if (s.finished) continue;
      if (s.lap > rec.reportedLap) {
        rec.reportedLap = s.lap;
        const lapTime = s.lapTimes.length > 0 ? s.lapTimes[s.lapTimes.length - 1] : 0;
        if (s.lap > this.totalLaps) {
          this.finishKart(rec.kart, s.raceTime);
        } else {
          events.emit('race:lap', { kartId: s.id, lap: s.lap, lapTime, isPlayer: s.isPlayer });
        }
      }
    }

    // Timeout after player finishes → estimate AI
    if (this.playerFinishedAt >= 0 && this.elapsed - this.playerFinishedAt >= AI_FINISH_TIMEOUT) {
      this.estimateRemaining();
    }

    this.sortKarts();

    if (!this.allFinished && this.records.every((r) => r.kart.state.finished)) {
      this.allFinished = true;
      events.emit('race:allFinished', { results: this.getResults() });
    }
  }

  /** Karts by current race position (1 = first). */
  getKartsByPosition(): IKart[] {
    return this.sorted;
  }

  getResults(): RaceResult[] {
    const results: RaceResult[] = [];
    for (const kart of this.sorted) {
      const s = kart.state;
      let best = 0;
      for (const lt of s.lapTimes) if (lt > 0 && (best === 0 || lt < best)) best = lt;
      results.push({
        kartId: s.id,
        character: s.character,
        position: s.racePosition,
        finishTime: s.finished ? s.finishTime : Number.POSITIVE_INFINITY,
        bestLap: best,
        isPlayer: s.isPlayer,
      });
    }
    return results;
  }

  // ---------------------------------------------------------------------------

  private finishKart(kart: IKart, time: number): void {
    const s = kart.state;
    if (s.finished) return;
    s.finished = true;
    s.finishTime = time;
    this.finishCounter += 1;
    if (s.isPlayer && this.playerFinishedAt < 0) this.playerFinishedAt = this.elapsed;
    this.sortKarts();
    events.emit('race:finish', { kartId: s.id, position: s.racePosition, time, isPlayer: s.isPlayer });
  }

  /** Score still-racing karts with an estimated time based on remaining distance and pace. */
  private estimateRemaining(): void {
    const pending = this.records.filter((r) => !r.kart.state.finished);
    if (pending.length === 0) return;
    // Score in progress order so placement stays consistent
    pending.sort((a, b) => b.kart.state.totalProgress - a.kart.state.totalProgress);
    for (const rec of pending) {
      const s = rec.kart.state;
      const remainingLaps = Math.max(0, this.totalLaps - s.totalProgress);
      const remainingDist = remainingLaps * Math.max(1, this.track.length);
      const cruise = rec.kart instanceof Kart ? rec.kart.baseMaxSpeed * 0.9 : PHYSICS.BASE_MAX_SPEED * 0.9;
      const avg = clamp(Math.max(Math.abs(s.speed), cruise), 8, 60);
      const eta = s.raceTime + remainingDist / avg;
      this.finishKart(rec.kart, eta + 0.001 * this.finishCounter);
    }
  }

  private sortKarts(): void {
    this.sorted.sort((a, b) => {
      const sa = a.state;
      const sb = b.state;
      if (sa.finished && sb.finished) return sa.finishTime - sb.finishTime;
      if (sa.finished) return -1;
      if (sb.finished) return 1;
      return sb.totalProgress - sa.totalProgress;
    });
    for (let i = 0; i < this.sorted.length; i++) this.sorted[i].state.racePosition = i + 1;
  }
}

// -----------------------------------------------------------------------------
// Autopilot
// -----------------------------------------------------------------------------

const _target = new THREE.Vector3();
const _toTarget = new THREE.Vector3();
const _autoInput: KartInput = { throttle: 0, steer: 0, drift: false, useItem: false, itemBackward: false, lookBack: false };

/**
 * Simple autopilot: follows the center line with lookahead.
 * Meant for the player's kart after finishing (or as a fallback).
 * The result object is reused – copy it if needed.
 */
export function getAutopilotInput(kart: IKart, track: Track): KartInput {
  const s = kart.state;
  const length = Math.max(1, track.length);
  const speed = Math.max(0, s.speed);
  // Lookahead grows with speed: 10 m + 0.45 s of travel
  const lookAhead = 10 + speed * 0.45;
  const t = (s.trackT + lookAhead / length) % 1;
  const sample = track.sample(t);
  _target.copy(sample.position);
  _toTarget.subVectors(_target, s.position);
  _toTarget.y = 0;
  const dist = _toTarget.length();
  let steer = 0;
  if (dist > 1e-3) {
    _toTarget.multiplyScalar(1 / dist);
    // Kart's right vector: (-fz, 0, fx)
    const rx = -s.forward.z;
    const rz = s.forward.x;
    const side = _toTarget.x * rx + _toTarget.z * rz;
    const ahead = _toTarget.x * s.forward.x + _toTarget.z * s.forward.z;
    steer = clamp(side * 2.6, -1, 1);
    // Target is behind us → steer fully
    if (ahead < 0) steer = side >= 0 ? 1 : -1;
  }
  _autoInput.steer = steer;
  // Ease off the gas slightly in tight turns
  _autoInput.throttle = s.wrongWay ? 0.5 : 1 - 0.35 * Math.abs(steer) * Math.abs(steer);
  _autoInput.drift = false;
  _autoInput.useItem = false;
  _autoInput.itemBackward = false;
  _autoInput.lookBack = false;
  return _autoInput;
}
