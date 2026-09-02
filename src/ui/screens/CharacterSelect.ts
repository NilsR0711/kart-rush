/**
 * Charakterauswahl: 4×2-Raster mit Stat-Balken und großer Vorschau rechts.
 */
import type { CharacterDef } from '../../core/types';
import { el, svg } from '../dom';
import { hexColor, shade } from '../format';
import { kartIcon } from '../icons';
import { Screen, createMenuBackground, isConfirmKey, navDirection } from './Screen';

const COLUMNS = 4;

interface StatRow {
  key: keyof CharacterDef['stats'];
  label: string;
  modifier: string;
}

const STAT_ROWS: StatRow[] = [
  { key: 'speed', label: 'Speed', modifier: 'speed' },
  { key: 'accel', label: 'Beschl.', modifier: 'accel' },
  { key: 'handling', label: 'Handling', modifier: 'handling' },
  { key: 'weight', label: 'Gewicht', modifier: 'weight' },
];

export class CharacterSelect extends Screen<CharacterDef> {
  private cards: HTMLButtonElement[] = [];
  private index = 0;
  private previewArt!: HTMLElement;
  private previewName!: HTMLElement;
  private previewTag!: HTMLElement;

  constructor(private readonly chars: CharacterDef[]) {
    super('kr-select kr-char-select');
    this.build();
    this.select(0, false);
  }

  private build(): void {
    const root = this.element;
    root.appendChild(createMenuBackground('warm'));

    const header = el('div', 'kr-select-header');
    header.append(
      el('h1', 'kr-head kr-head--md', 'Wähle deinen Fahrer'),
      el('span', 'kr-select-hint', 'Pfeile / WASD wählen · Enter bestätigt'),
    );
    root.appendChild(header);

    const body = el('div', 'kr-select-body');

    const grid = el('div', 'kr-char-grid');
    this.chars.forEach((c, i) => {
      const card = this.buildCard(c, i);
      this.cards.push(card);
      grid.appendChild(card);
    });
    body.appendChild(grid);

    const preview = el('div', 'kr-panel kr-preview');
    this.previewArt = el('div', 'kr-preview-art');
    this.previewName = el('div', 'kr-head kr-head--gold kr-preview-name');
    this.previewTag = el('div', 'kr-preview-tag');
    const confirmBtn = el('button', 'kr-btn kr-btn--yellow', 'Auswählen');
    confirmBtn.type = 'button';
    confirmBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.confirm();
    });
    preview.append(this.previewArt, this.previewName, this.previewTag, confirmBtn);
    body.appendChild(preview);

    root.appendChild(body);
  }

  private buildCard(c: CharacterDef, i: number): HTMLButtonElement {
    const card = el('button', 'kr-card kr-char-card');
    card.type = 'button';
    card.style.setProperty('--i', String(i));

    const art = el('div', 'kr-card-art');
    art.style.background = `linear-gradient(160deg, ${shade(c.color, 0.35)}, ${hexColor(c.color)} 60%, ${shade(c.color, -0.25)})`;
    art.appendChild(svg(kartIcon(c.color, c.accent, c.skin)));

    const body = el('div', 'kr-card-body');
    const name = el('div', 'kr-card-name', c.name);
    name.style.color = shade(c.color, -0.35);
    body.append(name, el('div', 'kr-card-tag', c.tagline));

    const stats = el('div', 'kr-stats');
    for (const row of STAT_ROWS) {
      stats.appendChild(el('span', undefined, row.label));
      const bar = el('div', 'kr-stat-bar');
      const fill = el('div', `kr-stat-fill kr-stat-fill--${row.modifier}`);
      fill.style.width = `${Math.round(c.stats[row.key] * 100)}%`;
      bar.appendChild(fill);
      stats.appendChild(bar);
    }
    body.appendChild(stats);

    card.append(art, body);
    card.addEventListener('mouseenter', () => this.select(i, true));
    card.addEventListener('focus', () => this.select(i, true));
    card.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.index === i) this.confirm();
      else this.select(i, true);
    });
    return card;
  }

  private select(i: number, playSound: boolean): void {
    const next = ((i % this.chars.length) + this.chars.length) % this.chars.length;
    const changed = next !== this.index || !this.cards[next].classList.contains('is-selected');
    this.index = next;
    this.cards.forEach((card, idx) => card.classList.toggle('is-selected', idx === next));
    if (!changed) return;

    const c = this.chars[next];
    this.previewArt.replaceChildren();
    const ring = el('div', 'kr-preview-ring');
    ring.style.background = `radial-gradient(circle, ${shade(c.color, 0.4)}, rgba(255,255,255,0.05) 70%)`;
    this.previewArt.append(ring, svg(kartIcon(c.color, c.accent, c.skin)));
    this.previewName.textContent = c.name;
    this.previewName.style.animation = 'none';
    void this.previewName.offsetWidth;
    this.previewName.style.animation = '';
    this.previewTag.textContent = c.tagline;
    if (playSound) this.emitSelect();
  }

  private confirm(): void {
    this.emitConfirm();
    this.finish(this.chars[this.index]);
  }

  protected override onMount(): void {
    this.cards[this.index]?.focus({ preventScroll: true });
  }

  handleKey(event: KeyboardEvent): void {
    if (isConfirmKey(event)) {
      event.preventDefault();
      this.confirm();
      return;
    }
    const dir = navDirection(event);
    if (!dir) return;
    event.preventDefault();
    let next = this.index;
    switch (dir) {
      case 'left':
        next = this.index - 1;
        break;
      case 'right':
        next = this.index + 1;
        break;
      case 'up':
        next = this.index - COLUMNS;
        break;
      case 'down':
        next = this.index + COLUMNS;
        break;
    }
    this.select(next, true);
    this.cards[this.index].focus({ preventScroll: true });
  }
}
