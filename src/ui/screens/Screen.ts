/**
 * Basisklasse für alle Vollbild-Screens (Titel, Auswahl, Pause, Ergebnisse).
 * Ein Screen ist ein DOM-Overlay, das genau einmal ein Ergebnis liefert.
 */
import { el } from '../dom';
import { events } from '../../core/events';

const EXIT_ANIMATION_MS = 320;

export abstract class Screen<T> {
  readonly element: HTMLElement;
  /** Wird aufgelöst, sobald der Nutzer eine Entscheidung getroffen hat. */
  readonly result: Promise<T>;

  private resolveResult: ((value: T) => void) | null = null;
  private settled = false;
  private removeTimer = 0;

  protected constructor(className: string) {
    this.element = el('div', `kr-screen ${className}`);
    this.result = new Promise<T>((resolve) => {
      this.resolveResult = resolve;
    });
  }

  /** Hängt den Screen in den Container und liefert das Ergebnis-Promise. */
  mount(parent: HTMLElement): Promise<T> {
    parent.appendChild(this.element);
    this.onMount();
    return this.result;
  }

  /** Tastatureingaben werden vom UIManager an den aktiven Screen delegiert. */
  abstract handleKey(event: KeyboardEvent): void;

  /** Hook nach dem Einhängen (z. B. Fokus setzen). */
  protected onMount(): void {}

  /** Beendet den Screen mit einem Ergebnis, spielt die Ausblend-Animation. */
  protected finish(value: T): void {
    if (this.settled) return;
    this.settled = true;
    this.element.classList.add('kr-screen--exit');
    this.removeTimer = window.setTimeout(() => this.element.remove(), EXIT_ANIMATION_MS);
    this.resolveResult?.(value);
  }

  /** Sofort entfernen (ohne Animation) – z. B. bei dispose() des UIManagers. */
  dispose(): void {
    window.clearTimeout(this.removeTimer);
    this.element.remove();
  }

  get isSettled(): boolean {
    return this.settled;
  }

  /** Hilfsfunktionen für Audio-Feedback bei Navigation */
  protected emitSelect(): void {
    events.emit('ui:select', {});
  }
  protected emitConfirm(): void {
    events.emit('ui:confirm', {});
  }
  protected emitBack(): void {
    events.emit('ui:back', {});
  }
}

/** Erzeugt den animierten Menü-Hintergrund mit schwebenden Blasen. */
export function createMenuBackground(variant: 'cool' | 'warm' | 'night' = 'cool'): HTMLElement {
  const bg = el('div', `kr-bg${variant === 'cool' ? '' : ` kr-bg--${variant}`}`);
  for (let i = 0; i < 9; i++) {
    const bubble = el('div', 'kr-bg-bubble');
    const size = 4 + ((i * 7) % 9);
    bubble.style.width = `calc(var(--u) * ${size})`;
    bubble.style.height = `calc(var(--u) * ${size})`;
    bubble.style.left = `${(i * 11.5 + 3) % 100}%`;
    bubble.style.top = `${(i * 23 + 10) % 80}%`;
    bubble.style.animationDelay = `${-i * 1.3}s`;
    bubble.style.animationDuration = `${7 + (i % 4) * 1.5}s`;
    bg.appendChild(bubble);
  }
  return bg;
}

/** Erkennt Navigations-Tasten (Pfeile + WASD) und liefert die Richtung. */
export function navDirection(event: KeyboardEvent): 'left' | 'right' | 'up' | 'down' | null {
  switch (event.key) {
    case 'ArrowLeft':
    case 'a':
    case 'A':
      return 'left';
    case 'ArrowRight':
    case 'd':
    case 'D':
      return 'right';
    case 'ArrowUp':
    case 'w':
    case 'W':
      return 'up';
    case 'ArrowDown':
    case 's':
    case 'S':
      return 'down';
    default:
      return null;
  }
}

export const isConfirmKey = (event: KeyboardEvent): boolean => event.key === 'Enter' || event.key === ' ';
export const isBackKey = (event: KeyboardEvent): boolean => event.key === 'Escape';
