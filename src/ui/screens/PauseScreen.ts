/**
 * Pausemenü: abgedunkelter Hintergrund, drei Optionen, Escape = Weiter.
 */
import { el } from '../dom';
import { Screen, isBackKey, isConfirmKey, navDirection } from './Screen';

export type PauseChoice = 'resume' | 'restart' | 'quit';

interface PauseOption {
  value: PauseChoice;
  label: string;
  className: string;
}

const OPTIONS: PauseOption[] = [
  { value: 'resume', label: 'Resume', className: 'kr-btn--green' },
  { value: 'restart', label: 'Restart', className: '' },
  { value: 'quit', label: 'Quit to menu', className: 'kr-btn--red' },
];

export class PauseScreen extends Screen<PauseChoice> {
  private buttons: HTMLButtonElement[] = [];
  private index = 0;

  constructor() {
    super('kr-pause');
    this.build();
    this.highlight(0, false);
  }

  private build(): void {
    const panel = el('div', 'kr-panel');
    panel.appendChild(el('h1', 'kr-head kr-head--lg kr-head--gold', 'Pause'));
    OPTIONS.forEach((opt, i) => {
      const btn = el('button', `kr-btn ${opt.className}`, opt.label);
      btn.type = 'button';
      btn.addEventListener('mouseenter', () => this.highlight(i, true));
      btn.addEventListener('focus', () => this.highlight(i, true));
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.choose(opt.value);
      });
      this.buttons.push(btn);
      panel.appendChild(btn);
    });
    panel.appendChild(el('div', 'kr-pause-hint', 'Esc = resume · ▲▼ select · Enter confirms'));
    this.element.appendChild(panel);
  }

  private highlight(i: number, playSound: boolean): void {
    const next = ((i % OPTIONS.length) + OPTIONS.length) % OPTIONS.length;
    const changed = next !== this.index;
    this.index = next;
    this.buttons.forEach((b, idx) => b.classList.toggle('is-active', idx === next));
    if (changed && playSound) this.emitSelect();
  }

  private choose(value: PauseChoice): void {
    if (value === 'resume') this.emitBack();
    else this.emitConfirm();
    this.finish(value);
  }

  protected override onMount(): void {
    this.buttons[this.index]?.focus({ preventScroll: true });
  }

  handleKey(event: KeyboardEvent): void {
    if (isBackKey(event)) {
      event.preventDefault();
      this.choose('resume');
      return;
    }
    if (isConfirmKey(event)) {
      event.preventDefault();
      this.choose(OPTIONS[this.index].value);
      return;
    }
    const dir = navDirection(event);
    if (!dir) return;
    event.preventDefault();
    this.highlight(dir === 'up' || dir === 'left' ? this.index - 1 : this.index + 1, true);
    this.buttons[this.index].focus({ preventScroll: true });
  }
}
