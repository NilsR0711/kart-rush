/**
 * Item-Slot oben links: runder Rahmen, Item-Icon, Roulette-Animation,
 * Pop beim Ergebnis, kleine Anzahl-Blase.
 */
import type { ItemType } from '../../core/types';
import { el, svg, replayAnimation, toggleClass, setText } from '../dom';
import { ITEM_NAMES, ITEM_ORDER, itemIcon } from '../icons';

const ROLL_INTERVAL_MS = 90;

export class ItemSlot {
  readonly element: HTMLElement;
  private readonly slot: HTMLElement;
  private readonly iconHolder: HTMLElement;
  private readonly countBubble: HTMLElement;
  private readonly countText: Text;
  private readonly nameLabel: HTMLElement;
  private readonly nameText: Text;
  private readonly icons = new Map<ItemType, SVGSVGElement>();

  private shownItem: ItemType | null = null;
  private rolling = false;
  private rollTimer = 0;
  private rollIndex = 0;
  private lastCount = -1;

  constructor() {
    this.element = el('div', 'kr-hud-corner kr-item');
    this.slot = el('div', 'kr-item-slot');
    this.iconHolder = el('div', 'kr-item-icon');
    this.countBubble = el('div', 'kr-item-count');
    this.countText = document.createTextNode('');
    this.countBubble.appendChild(this.countText);
    this.slot.append(this.iconHolder, this.countBubble);
    this.nameLabel = el('div', 'kr-item-name');
    this.nameText = document.createTextNode('');
    this.nameLabel.appendChild(this.nameText);
    this.element.append(this.slot, this.nameLabel);
    for (const type of ITEM_ORDER) this.icons.set(type, svg(itemIcon(type)));
  }

  update(item: ItemType | null, count: number, rolling: boolean): void {
    if (rolling && !this.rolling) this.startRolling();
    else if (!rolling && this.rolling) this.stopRolling();

    if (!this.rolling && item !== this.shownItem) {
      this.showItem(item, true);
    }

    const shownCount = item && count > 1 ? count : 0;
    if (shownCount !== this.lastCount) {
      this.lastCount = shownCount;
      setText(this.countText, shownCount > 0 ? String(shownCount) : '');
      toggleClass(this.countBubble, 'is-visible', shownCount > 0);
    }
  }

  private startRolling(): void {
    this.rolling = true;
    this.slot.classList.add('is-rolling');
    this.slot.classList.remove('has-item');
    this.nameLabel.classList.remove('is-visible');
    this.iconHolder.classList.add('is-rolling', 'is-visible');
    this.iconHolder.classList.remove('kr-anim-pop');
    this.rollTimer = window.setInterval(() => {
      this.rollIndex = (this.rollIndex + 1) % ITEM_ORDER.length;
      this.setIcon(ITEM_ORDER[this.rollIndex]);
    }, ROLL_INTERVAL_MS);
  }

  private stopRolling(): void {
    this.rolling = false;
    window.clearInterval(this.rollTimer);
    this.slot.classList.remove('is-rolling');
    this.iconHolder.classList.remove('is-rolling');
    // Erzwingt, dass das echte Item mit Pop angezeigt wird
    this.shownItem = null;
  }

  private showItem(item: ItemType | null, pop: boolean): void {
    this.shownItem = item;
    if (!item) {
      this.iconHolder.classList.remove('is-visible', 'kr-anim-pop');
      this.slot.classList.remove('has-item');
      this.nameLabel.classList.remove('is-visible');
      return;
    }
    this.setIcon(item);
    this.iconHolder.classList.add('is-visible');
    this.slot.classList.add('has-item');
    setText(this.nameText, ITEM_NAMES[item]);
    this.nameLabel.classList.add('is-visible');
    if (pop) replayAnimation(this.iconHolder, 'kr-anim-pop');
  }

  private setIcon(item: ItemType): void {
    const icon = this.icons.get(item);
    if (!icon) return;
    if (this.iconHolder.firstChild !== icon) this.iconHolder.replaceChildren(icon);
  }

  dispose(): void {
    window.clearInterval(this.rollTimer);
  }
}
