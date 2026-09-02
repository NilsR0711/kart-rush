/**
 * Loading screen: spinning wheel, text and a running progress bar.
 */
import { el, svg } from '../dom';
import { WHEEL_ICON } from '../icons';

export class LoadingOverlay {
  readonly element: HTMLElement;
  private readonly textNode: Text;
  private hideTimer = 0;

  constructor() {
    this.element = el('div', 'kr-screen kr-loading');
    const wheel = el('div', 'kr-loading-wheel');
    wheel.appendChild(svg(WHEEL_ICON));
    const text = el('div', 'kr-head kr-head--sm kr-loading-text');
    this.textNode = document.createTextNode('');
    text.appendChild(this.textNode);
    this.element.append(wheel, text, el('div', 'kr-loading-bar'));
  }

  show(parent: HTMLElement, text: string): void {
    window.clearTimeout(this.hideTimer);
    this.textNode.data = text;
    this.element.classList.remove('kr-screen--exit');
    if (!this.element.isConnected) parent.appendChild(this.element);
  }

  hide(): void {
    if (!this.element.isConnected) return;
    this.element.classList.add('kr-screen--exit');
    this.hideTimer = window.setTimeout(() => this.element.remove(), 320);
  }

  dispose(): void {
    window.clearTimeout(this.hideTimer);
    this.element.remove();
  }
}
