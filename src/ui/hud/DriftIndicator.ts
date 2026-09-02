/**
 * Drift indicator next to the speedometer: three pips + sparks in the tier color.
 */
import { DRIFT_TIER_COLORS } from '../../core/constants';
import { el, toggleClass } from '../dom';
import { hexColor } from '../format';

const TIER_LABELS = ['', 'Mini-Turbo', 'Super-Turbo', 'Ultra-Turbo'];

export class DriftIndicator {
  readonly element: HTMLElement;
  private readonly pips: HTMLElement[] = [];
  private readonly label: HTMLElement;
  private lastTier = -1;

  constructor() {
    this.element = el('div', 'kr-drift');
    const sparks = el('div', 'kr-drift-sparks');
    for (let i = 0; i < 6; i++) sparks.appendChild(el('span', 'kr-drift-spark'));
    const pips = el('div', 'kr-drift-pips');
    for (let i = 0; i < 3; i++) {
      const pip = el('div', 'kr-drift-pip');
      this.pips.push(pip);
      pips.appendChild(pip);
    }
    this.label = el('div', 'kr-drift-label');
    this.element.append(sparks, pips, this.label);
  }

  update(tier: number): void {
    const t = Math.max(0, Math.min(3, Math.floor(tier)));
    if (t === this.lastTier) return;
    this.lastTier = t;
    const color = hexColor(DRIFT_TIER_COLORS[t] ?? DRIFT_TIER_COLORS[1]);
    this.element.style.setProperty('--drift-color', color);
    this.pips.forEach((pip, i) => toggleClass(pip, 'is-on', i < t));
    this.label.textContent = TIER_LABELS[t];
    toggleClass(this.element, 'is-visible', t > 0);
    toggleClass(this.element, 'is-charged', t > 0);
  }
}
