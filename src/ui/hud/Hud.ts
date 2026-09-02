/**
 * Renn-HUD: Position, Runde/Zeiten, Item-Slot, Tacho, Drift, Minimap,
 * Falsche-Richtung-Warnung, Banner und Countdown.
 * `update()` wird jeden Frame gerufen – DOM wird nur bei Änderungen berührt.
 */
import type { HudData } from '../../core/types';
import { el, svg, setText, toggleClass, replayAnimation } from '../dom';
import { formatTime } from '../format';
import { TURN_ICON } from '../icons';
import { Speedometer } from './Speedometer';
import { Minimap, type MinimapPoint } from './Minimap';
import { ItemSlot } from './ItemSlot';
import { DriftIndicator } from './DriftIndicator';

export type BannerKind = 'lap' | 'finalLap' | 'info';

const COUNTDOWN_VISIBLE_MS = 950;
const BANNER_MS: Readonly<Record<BannerKind, number>> = { lap: 2200, finalLap: 2600, info: 2200 };

export class Hud {
  readonly element: HTMLElement;

  private readonly speedometer = new Speedometer();
  private readonly minimap = new Minimap();
  private readonly itemSlot = new ItemSlot();
  private readonly drift = new DriftIndicator();

  private readonly posBlock: HTMLElement;
  private readonly posNum: HTMLElement;
  private readonly posNumText: Text;
  private readonly posTotalText: Text;
  private readonly lapLabel: HTMLElement;
  private readonly lapText: Text;
  private readonly totalTimeText: Text;
  private readonly lapTimeText: Text;
  private readonly bestTimeText: Text;
  private readonly wrongWay: HTMLElement;
  private readonly bannerLayer: HTMLElement;
  private readonly countdown: HTMLElement;

  private last = {
    position: -1,
    totalKarts: -1,
    lap: -1,
    totalLaps: -1,
    raceTimeMs: -1,
    lapTimeMs: -1,
    bestTimeMs: -1,
    wrongWay: false,
  };
  private bannerTimer = 0;
  private countdownTimer = 0;
  private lastTotalLaps = 3;

  constructor() {
    this.element = el('div', 'kr-hud');

    // Position unten links
    this.posBlock = el('div', 'kr-hud-corner kr-pos');
    this.posNum = el('div', 'kr-pos-num');
    this.posNumText = document.createTextNode('');
    this.posNum.appendChild(this.posNumText);
    const posTotal = el('div', 'kr-pos-total');
    this.posTotalText = document.createTextNode('');
    posTotal.appendChild(this.posTotalText);
    this.posBlock.append(this.posNum, posTotal);

    // Runde + Zeiten oben rechts
    const laps = el('div', 'kr-hud-corner kr-laps');
    this.lapLabel = el('div', 'kr-lap-label');
    this.lapText = document.createTextNode('');
    this.lapLabel.appendChild(this.lapText);
    const times = el('dl', 'kr-panel kr-times');
    this.totalTimeText = this.addTimeRow(times, 'Zeit', '');
    this.lapTimeText = this.addTimeRow(times, 'Runde', '');
    this.bestTimeText = this.addTimeRow(times, 'Beste', 'kr-time--best');
    laps.append(this.lapLabel, times);

    // Falsche Richtung
    this.wrongWay = el('div', 'kr-wrongway');
    this.wrongWay.append(svg(TURN_ICON), el('span', undefined, 'Falsche Richtung!'));

    this.bannerLayer = el('div', 'kr-banner-layer');
    this.countdown = el('div', 'kr-countdown');

    this.element.append(
      this.itemSlot.element,
      laps,
      this.posBlock,
      this.minimap.element,
      this.drift.element,
      this.speedometer.element,
      this.wrongWay,
      this.bannerLayer,
      this.countdown,
    );
  }

  private addTimeRow(list: HTMLElement, label: string, className: string): Text {
    list.appendChild(el('dt', undefined, label));
    const dd = el('dd', className);
    const text = document.createTextNode('--:--.---');
    dd.appendChild(text);
    list.appendChild(dd);
    return text;
  }

  show(): void {
    this.element.classList.add('is-visible');
  }

  hide(): void {
    this.element.classList.remove('is-visible');
  }

  get totalLaps(): number {
    return this.lastTotalLaps;
  }

  setMinimapTrack(points: MinimapPoint[]): void {
    this.minimap.setTrack(points);
  }

  update(data: HudData): void {
    const last = this.last;
    this.lastTotalLaps = data.totalLaps;

    if (data.position !== last.position) {
      last.position = data.position;
      setText(this.posNumText, `${Math.max(1, data.position)}.`);
      this.posBlock.className = `kr-hud-corner kr-pos kr-pos--${Math.min(4, Math.max(1, data.position))}`;
      replayAnimation(this.posNum, 'kr-anim-pop');
    }
    if (data.totalKarts !== last.totalKarts) {
      last.totalKarts = data.totalKarts;
      setText(this.posTotalText, `/${data.totalKarts}`);
    }
    if (data.lap !== last.lap || data.totalLaps !== last.totalLaps) {
      last.lap = data.lap;
      last.totalLaps = data.totalLaps;
      setText(this.lapText, `Runde ${Math.min(Math.max(1, data.lap), data.totalLaps)}/${data.totalLaps}`);
      replayAnimation(this.lapLabel, 'kr-anim-pop');
    }

    // Zeiten nur bei Millisekunden-Änderung schreiben
    const raceMs = Math.floor(data.raceTime * 1000);
    if (raceMs !== last.raceTimeMs) {
      last.raceTimeMs = raceMs;
      setText(this.totalTimeText, formatTime(data.raceTime));
    }
    const lapMs = Math.floor(data.currentLapTime * 1000);
    if (lapMs !== last.lapTimeMs) {
      last.lapTimeMs = lapMs;
      setText(this.lapTimeText, formatTime(data.currentLapTime));
    }
    const bestMs = data.bestLapTime > 0 && Number.isFinite(data.bestLapTime) ? Math.floor(data.bestLapTime * 1000) : -2;
    if (bestMs !== last.bestTimeMs) {
      last.bestTimeMs = bestMs;
      setText(this.bestTimeText, bestMs >= 0 ? formatTime(data.bestLapTime) : '--:--.---');
    }

    if (data.wrongWay !== last.wrongWay) {
      last.wrongWay = data.wrongWay;
      toggleClass(this.wrongWay, 'is-visible', data.wrongWay);
    }

    this.speedometer.update(data.speedKmh, data.boostActive);
    this.itemSlot.update(data.item, data.itemCount, data.itemRolling);
    this.drift.update(data.driftTier);
    this.minimap.update(data.minimapKarts);
  }

  /** Große Countdown-Ziffer (3/2/1) bzw. „LOS!“ bei 0 */
  showCountdown(value: number): void {
    window.clearTimeout(this.countdownTimer);
    const isGo = value <= 0;
    this.countdown.textContent = isGo ? 'LOS!' : String(value);
    this.countdown.className = `kr-countdown kr-countdown--${isGo ? 'go' : Math.min(3, value)}`;
    replayAnimation(this.countdown, 'is-visible');
    this.countdownTimer = window.setTimeout(() => this.countdown.classList.remove('is-visible'), COUNTDOWN_VISIBLE_MS);
  }

  /** Banner-Nachricht (Runde, letzte Runde, Info) */
  notify(text: string, kind: BannerKind = 'info'): void {
    window.clearTimeout(this.bannerTimer);
    this.bannerLayer.replaceChildren();
    const banner = el('div', `kr-banner kr-banner--${kind}`, text);
    if (kind === 'finalLap') banner.appendChild(el('div', 'kr-banner-stripe'));
    this.bannerLayer.appendChild(banner);
    this.bannerTimer = window.setTimeout(() => banner.remove(), BANNER_MS[kind]);
  }

  dispose(): void {
    window.clearTimeout(this.bannerTimer);
    window.clearTimeout(this.countdownTimer);
    this.itemSlot.dispose();
    this.element.remove();
  }
}
