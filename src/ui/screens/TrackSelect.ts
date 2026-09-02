/**
 * Streckenauswahl: vier Karten mit Themen-Verlauf, Szene, Beschreibung und Rundenzahl.
 */
import type { TrackDef, TrackTheme } from '../../core/types';
import { el, svg } from '../dom';
import { FLAG_ICON, trackScene } from '../icons';
import { Screen, createMenuBackground, isConfirmKey, navDirection } from './Screen';

const THEME_LABELS: Readonly<Record<TrackTheme, string>> = {
  meadow: 'Wiese',
  desert: 'Wüste',
  snow: 'Schnee',
  night: 'Nacht',
};

export class TrackSelect extends Screen<TrackDef> {
  private cards: HTMLButtonElement[] = [];
  private index = 0;

  constructor(private readonly tracks: TrackDef[]) {
    super('kr-select kr-track-select');
    this.build();
    this.select(0, false);
  }

  private build(): void {
    const root = this.element;
    root.appendChild(createMenuBackground('cool'));

    const header = el('div', 'kr-select-header');
    header.append(
      el('h1', 'kr-head kr-head--md', 'Wähle die Strecke'),
      el('span', 'kr-select-hint', '◀ ▶ wählen · Enter startet das Rennen'),
    );
    root.appendChild(header);

    const row = el('div', 'kr-track-row');
    this.tracks.forEach((t, i) => {
      const card = this.buildCard(t, i);
      this.cards.push(card);
      row.appendChild(card);
    });
    root.appendChild(row);

    const footer = el('div', 'kr-select-footer');
    const go = el('button', 'kr-btn kr-btn--green', 'Rennen starten');
    go.type = 'button';
    go.addEventListener('click', (e) => {
      e.stopPropagation();
      this.confirm();
    });
    footer.appendChild(go);
    root.appendChild(footer);
  }

  private buildCard(t: TrackDef, i: number): HTMLButtonElement {
    const card = el('button', 'kr-card kr-track-card');
    card.type = 'button';
    card.style.setProperty('--i', String(i));

    const art = el('div', `kr-card-art kr-card-art--${t.theme}`);
    art.appendChild(svg(trackScene(t.theme)));

    const body = el('div', 'kr-card-body');
    body.append(el('div', 'kr-card-name', t.name), el('div', 'kr-track-desc', t.description));
    const meta = el('div', 'kr-track-meta');
    const laps = el('span', 'kr-pill');
    laps.appendChild(svg(FLAG_ICON));
    laps.querySelector('svg')!.style.width = 'calc(var(--u) * 1.4)';
    laps.appendChild(el('span', undefined, `${t.laps} Runden`));
    meta.append(laps, el('span', undefined, THEME_LABELS[t.theme]));
    body.appendChild(meta);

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
    const next = ((i % this.tracks.length) + this.tracks.length) % this.tracks.length;
    const changed = next !== this.index || !this.cards[next].classList.contains('is-selected');
    this.index = next;
    this.cards.forEach((card, idx) => card.classList.toggle('is-selected', idx === next));
    if (changed && playSound) this.emitSelect();
  }

  private confirm(): void {
    this.emitConfirm();
    this.finish(this.tracks[this.index]);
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
    if (dir === 'left' || dir === 'up') this.select(this.index - 1, true);
    else this.select(this.index + 1, true);
    this.cards[this.index].focus({ preventScroll: true });
  }
}
