/**
 * Titelbildschirm: animiertes Logo, „Drücke Enter“, Steuerungs-Übersicht.
 */
import { el, svg } from '../dom';
import { kartIcon } from '../icons';
import { CHARACTERS } from '../../core/constants';
import { Screen, createMenuBackground, isConfirmKey } from './Screen';

interface KeyGroupDef {
  label: string;
  keys: string[];
  arrows?: boolean;
}

const CONTROL_GROUPS: KeyGroupDef[] = [
  { label: 'Lenken / Gas', keys: ['▲', '◀', '▼', '▶'], arrows: true },
  { label: 'oder', keys: ['W', 'A', 'S', 'D'], arrows: true },
  { label: 'Drift', keys: ['Shift'] },
  { label: 'Item', keys: ['E'] },
  { label: 'Rückblick', keys: ['R'] },
  { label: 'Pause', keys: ['Esc'] },
  { label: 'Ton', keys: ['M'] },
];

export class TitleScreen extends Screen<void> {
  constructor() {
    super('kr-title');
    this.build();
  }

  private build(): void {
    const root = this.element;
    root.appendChild(createMenuBackground('cool'));

    // Logo
    const logo = el('div', 'kr-logo');
    const word1 = el('span', 'kr-logo-word', 'KART');
    word1.dataset.text = 'KART';
    const word2 = el('span', 'kr-logo-word kr-logo-word--second', 'RUSH');
    word2.dataset.text = 'RUSH';
    logo.append(word1, word2);
    root.appendChild(logo);

    root.appendChild(el('div', 'kr-subtitle', 'Das rasante Rundkurs-Rennen'));

    const press = el('button', 'kr-press', 'Drücke Enter oder klicke');
    press.type = 'button';
    press.addEventListener('click', (e) => {
      e.stopPropagation();
      this.confirm();
    });
    root.appendChild(press);

    // Steuerungs-Übersicht
    const controls = el('div', 'kr-title-controls');
    const panel = el('div', 'kr-panel');
    const keys = el('div', 'kr-keys');
    for (const group of CONTROL_GROUPS) keys.appendChild(this.buildKeyGroup(group));
    panel.appendChild(keys);
    controls.appendChild(panel);
    root.appendChild(controls);

    // Vorbeifahrendes Deko-Kart
    const hero = CHARACTERS[0];
    const kart = el('div', 'kr-title-kart');
    kart.appendChild(svg(kartIcon(hero.color, hero.accent, hero.skin)));
    root.appendChild(kart);

    root.appendChild(el('div', 'kr-version', 'Kart Rush · v0.1'));

    root.addEventListener('click', () => this.confirm());
  }

  private buildKeyGroup(def: KeyGroupDef): HTMLElement {
    const group = el('div', 'kr-key-group');
    const keys = el('div', def.arrows ? 'kr-key--arrows' : 'kr-keys-inline');
    keys.style.display = def.arrows ? 'inline-grid' : 'inline-flex';
    keys.style.gap = 'calc(var(--u) * 0.2)';
    for (const key of def.keys) keys.appendChild(el('span', 'kr-key', key));
    group.append(keys, el('span', undefined, def.label));
    return group;
  }

  private confirm(): void {
    this.emitConfirm();
    this.finish();
  }

  protected override onMount(): void {
    this.element.querySelector<HTMLButtonElement>('.kr-press')?.focus({ preventScroll: true });
  }

  handleKey(event: KeyboardEvent): void {
    if (isConfirmKey(event)) {
      event.preventDefault();
      this.confirm();
    }
  }
}
