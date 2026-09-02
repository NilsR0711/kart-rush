import { ordinal } from './format';
/**
 * UIManager – central facade for all DOM overlays (menus, HUD, pause, results).
 * Controlled by the orchestrator; reacts on its own to `race:lap` and `race:finish`.
 */
import type { CharacterDef, HudData, RaceResult, TrackDef } from '../core/types';
import { events } from '../core/events';
import { el } from './dom';
import { injectStyles } from './styles';
import { Hud, type BannerKind } from './hud/Hud';
import type { MinimapPoint } from './hud/Minimap';
import type { Screen } from './screens/Screen';
import { TitleScreen } from './screens/TitleScreen';
import { CharacterSelect } from './screens/CharacterSelect';
import { TrackSelect } from './screens/TrackSelect';
import { LoadingOverlay } from './screens/LoadingOverlay';
import { PauseScreen, type PauseChoice } from './screens/PauseScreen';
import { ResultsScreen, type ResultsChoice } from './screens/ResultsScreen';

export class UIManager {
  /** Container above the WebGL canvas */
  readonly container: HTMLElement;

  private readonly hud: Hud;
  private readonly loading = new LoadingOverlay();
  private activeScreen: Screen<unknown> | null = null;
  private readonly unsubscribe: Array<() => void> = [];
  private disposed = false;

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (!this.activeScreen || this.activeScreen.isSettled) return;
    // Suppress the browser's default behavior for space/arrow keys (scrolling)
    this.activeScreen.handleKey(event);
  };

  constructor(root: HTMLElement) {
    injectStyles();
    this.container = el('div', 'kr-ui');
    root.appendChild(this.container);

    this.hud = new Hud();
    this.container.appendChild(this.hud.element);

    window.addEventListener('keydown', this.onKeyDown);

    this.unsubscribe.push(
      events.on('race:lap', ({ isPlayer, lap }) => {
        if (!isPlayer) return;
        const total = this.hud.totalLaps;
        if (lap >= total) this.hud.notify('Final lap!', 'finalLap');
        else if (lap > 1) this.hud.notify(`Lap ${lap}`, 'lap');
      }),
      events.on('race:finish', ({ isPlayer, position }) => {
        if (!isPlayer) return;
        this.hud.notify(position === 1 ? 'Finished! 1st place!' : `Finished! ${ordinal(position)} place`, 'finalLap');
      }),
    );
  }

  // ---------------------------------------------------------------------
  // Screens
  // ---------------------------------------------------------------------

  /** Title screen – resolved on Enter or click. */
  showTitle(): Promise<void> {
    return this.open(new TitleScreen());
  }

  /** Character select (8 cards) */
  showCharacterSelect(chars: CharacterDef[]): Promise<CharacterDef> {
    return this.open(new CharacterSelect(chars));
  }

  /** Track select (4 cards) */
  showTrackSelect(tracks: TrackDef[]): Promise<TrackDef> {
    return this.open(new TrackSelect(tracks));
  }

  /** Pause menu – Escape acts as "Resume". */
  showPause(): Promise<PauseChoice> {
    return this.open(new PauseScreen());
  }

  /** Results screen after the race. */
  showResults(results: RaceResult[], playerId: string): Promise<ResultsChoice> {
    this.hud.hide();
    return this.open(new ResultsScreen(results, playerId));
  }

  showLoading(text: string): void {
    this.loading.show(this.container, text);
  }

  hideLoading(): void {
    this.loading.hide();
  }

  // ---------------------------------------------------------------------
  // HUD
  // ---------------------------------------------------------------------

  showHud(): void {
    this.hud.show();
  }

  hideHud(): void {
    this.hud.hide();
  }

  /** Call every frame – only updates changed DOM nodes. */
  updateHud(data: HudData): void {
    this.hud.update(data);
  }

  /** Set track points (0..1) once. */
  setMinimapTrack(points: MinimapPoint[]): void {
    this.hud.setMinimapTrack(points);
  }

  /** Countdown digit 3/2/1, 0 = "GO!" */
  showCountdown(value: number): void {
    this.hud.showCountdown(value);
  }

  /** Banner message in the HUD */
  notify(text: string, kind: BannerKind = 'info'): void {
    this.hud.notify(text, kind);
  }

  // ---------------------------------------------------------------------

  private open<T>(screen: Screen<T>): Promise<T> {
    if (this.disposed) return Promise.reject(new Error('UIManager has already been disposed'));
    // A still-open screen gets replaced (e.g. Pause → Results)
    if (this.activeScreen && !this.activeScreen.isSettled) this.activeScreen.dispose();
    this.activeScreen = screen as Screen<unknown>;
    return screen.mount(this.container).finally(() => {
      if (this.activeScreen === screen) this.activeScreen = null;
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener('keydown', this.onKeyDown);
    for (const off of this.unsubscribe) off();
    this.activeScreen?.dispose();
    this.activeScreen = null;
    this.loading.dispose();
    this.hud.dispose();
    this.container.remove();
  }
}
