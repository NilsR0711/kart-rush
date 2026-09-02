import { ordinal } from './format';
/**
 * UIManager – zentrale Fassade für alle DOM-Overlays (Menüs, HUD, Pause, Ergebnisse).
 * Wird vom Orchestrator gesteuert; reagiert selbst auf `race:lap` und `race:finish`.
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
  /** Container über dem WebGL-Canvas */
  readonly container: HTMLElement;

  private readonly hud: Hud;
  private readonly loading = new LoadingOverlay();
  private activeScreen: Screen<unknown> | null = null;
  private readonly unsubscribe: Array<() => void> = [];
  private disposed = false;

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (!this.activeScreen || this.activeScreen.isSettled) return;
    // Browser-Standardverhalten für Leertaste/Pfeile unterdrücken (Scrollen)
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

  /** Titelbildschirm – aufgelöst bei Enter oder Klick. */
  showTitle(): Promise<void> {
    return this.open(new TitleScreen());
  }

  /** Charakterauswahl (8 Karten) */
  showCharacterSelect(chars: CharacterDef[]): Promise<CharacterDef> {
    return this.open(new CharacterSelect(chars));
  }

  /** Streckenauswahl (4 Karten) */
  showTrackSelect(tracks: TrackDef[]): Promise<TrackDef> {
    return this.open(new TrackSelect(tracks));
  }

  /** Pausemenü – Escape entspricht „Weiter“. */
  showPause(): Promise<PauseChoice> {
    return this.open(new PauseScreen());
  }

  /** Ergebnisbildschirm nach dem Rennen. */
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

  /** Jeden Frame aufrufen – aktualisiert nur geänderte DOM-Knoten. */
  updateHud(data: HudData): void {
    this.hud.update(data);
  }

  /** Streckenpunkte (0..1) einmalig setzen. */
  setMinimapTrack(points: MinimapPoint[]): void {
    this.hud.setMinimapTrack(points);
  }

  /** Countdown-Ziffer 3/2/1, 0 = „LOS!“ */
  showCountdown(value: number): void {
    this.hud.showCountdown(value);
  }

  /** Banner-Nachricht im HUD */
  notify(text: string, kind: BannerKind = 'info'): void {
    this.hud.notify(text, kind);
  }

  // ---------------------------------------------------------------------

  private open<T>(screen: Screen<T>): Promise<T> {
    if (this.disposed) return Promise.reject(new Error('UIManager wurde bereits entsorgt'));
    // Ein noch offener Screen wird ersetzt (z. B. Pause → Ergebnisse)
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
