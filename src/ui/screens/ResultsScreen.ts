/**
 * Results screen: standings with medals, the player's row highlighted,
 * confetti on a podium finish, "Play again" / "Menu" buttons.
 */
import type { RaceResult } from '../../core/types';
import { el } from '../dom';
import { formatTime, hexColor } from '../format';
import { Screen, createMenuBackground, isConfirmKey, navDirection } from './Screen';

export type ResultsChoice = 'again' | 'menu';

const CONFETTI_COLORS = ['#ffd23f', '#ff3d3d', '#2f80ff', '#46d36b', '#a55bff', '#ff3fd6', '#5bd1ff', '#ffffff'];

export class ResultsScreen extends Screen<ResultsChoice> {
  private buttons: HTMLButtonElement[] = [];
  private index = 0;

  constructor(
    private readonly results: RaceResult[],
    private readonly playerId: string,
  ) {
    super('kr-results');
    this.build();
    this.highlight(0, false);
  }

  private build(): void {
    const root = this.element;
    const sorted = [...this.results].sort((a, b) => a.position - b.position);
    const player = sorted.find((r) => r.kartId === this.playerId || r.isPlayer);
    const playerPos = player?.position ?? sorted.length;

    root.appendChild(createMenuBackground(playerPos <= 3 ? 'warm' : 'night'));
    if (playerPos <= 3) root.appendChild(this.buildConfetti());

    const heading = playerPos === 1 ? 'Victory!' : playerPos <= 3 ? 'Podium!' : 'Finished!';
    root.appendChild(el('h1', `kr-head kr-result-heading${playerPos <= 3 ? ' kr-head--gold' : ''}`, heading));

    const table = el('div', 'kr-results-table');
    sorted.forEach((r, i) => table.appendChild(this.buildRow(r, i)));
    root.appendChild(table);

    const buttons = el('div', 'kr-results-buttons');
    const again = el('button', 'kr-btn kr-btn--yellow', 'Play again');
    const menu = el('button', 'kr-btn kr-btn--ghost', 'Menu');
    again.type = 'button';
    menu.type = 'button';
    this.buttons = [again, menu];
    const choices: ResultsChoice[] = ['again', 'menu'];
    this.buttons.forEach((btn, i) => {
      btn.addEventListener('mouseenter', () => this.highlight(i, true));
      btn.addEventListener('focus', () => this.highlight(i, true));
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.choose(choices[i]);
      });
    });
    buttons.append(again, menu);
    root.appendChild(buttons);
  }

  private buildRow(r: RaceResult, i: number): HTMLElement {
    const isPlayer = r.kartId === this.playerId || r.isPlayer;
    const row = el('div', `kr-result-row${isPlayer ? ' is-player' : ''}`);
    row.style.setProperty('--i', String(i));

    const pos = el('div', 'kr-result-pos');
    if (r.position <= 3) pos.appendChild(el('div', `kr-medal kr-medal--${r.position}`, String(r.position)));
    else pos.textContent = `${r.position}.`;

    const swatch = el('div', 'kr-result-swatch');
    swatch.style.background = hexColor(r.character.color);
    swatch.style.setProperty('--accent', hexColor(r.character.accent));

    const name = el('div', 'kr-result-name', r.character.name);
    if (isPlayer) name.appendChild(el('span', 'kr-you', 'YOU'));

    const time = el('div', 'kr-result-time', Number.isFinite(r.finishTime) && r.finishTime > 0 ? formatTime(r.finishTime) : 'DNF');
    const best = el('div', 'kr-result-time');
    best.appendChild(el('small', undefined, 'Best'));
    best.appendChild(document.createTextNode(formatTime(r.bestLap)));

    row.append(pos, swatch, name, time, best);
    return row;
  }

  private buildConfetti(): HTMLElement {
    const layer = el('div', 'kr-confetti');
    for (let i = 0; i < 70; i++) {
      const piece = el('span');
      piece.style.left = `${(i * 137.5) % 100}%`;
      piece.style.background = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
      piece.style.animationDuration = `${3.5 + ((i * 7) % 10) * 0.35}s`;
      piece.style.animationDelay = `${-((i * 3) % 12) * 0.4}s`;
      piece.style.transform = `rotate(${(i * 53) % 360}deg)`;
      layer.appendChild(piece);
    }
    return layer;
  }

  private highlight(i: number, playSound: boolean): void {
    const next = ((i % this.buttons.length) + this.buttons.length) % this.buttons.length;
    const changed = next !== this.index;
    this.index = next;
    this.buttons.forEach((b, idx) => b.classList.toggle('is-active', idx === next));
    if (changed && playSound) this.emitSelect();
  }

  private choose(value: ResultsChoice): void {
    if (value === 'menu') this.emitBack();
    else this.emitConfirm();
    this.finish(value);
  }

  protected override onMount(): void {
    this.buttons[this.index]?.focus({ preventScroll: true });
  }

  handleKey(event: KeyboardEvent): void {
    if (isConfirmKey(event)) {
      event.preventDefault();
      this.choose(this.index === 0 ? 'again' : 'menu');
      return;
    }
    const dir = navDirection(event);
    if (!dir) return;
    event.preventDefault();
    this.highlight(dir === 'left' || dir === 'up' ? this.index - 1 : this.index + 1, true);
    this.buttons[this.index].focus({ preventScroll: true });
  }
}
