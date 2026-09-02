/**
 * Kleine DOM-Hilfsfunktionen – halten die Screens lesbar.
 */

/** Erzeugt ein Element mit optionaler Klasse und Textinhalt. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Parst einen SVG-String zu einem SVG-Element. */
export function svg(markup: string): SVGSVGElement {
  const tpl = document.createElement('template');
  tpl.innerHTML = markup.trim();
  const node = tpl.content.firstElementChild;
  if (!(node instanceof SVGSVGElement)) {
    throw new Error('svg(): Markup enthält kein <svg>-Element');
  }
  return node;
}

/** Setzt Textinhalt nur, wenn er sich geändert hat (vermeidet Layout-Arbeit). */
export function setText(node: Text, value: string): void {
  if (node.data !== value) node.data = value;
}

/** Klasse abhängig von einem Booleschen Wert setzen. */
export function toggleClass(node: Element, className: string, on: boolean): void {
  if (node.classList.contains(className) !== on) node.classList.toggle(className, on);
}

/** Startet eine CSS-Animation neu, indem die Klasse entfernt und wieder gesetzt wird. */
export function replayAnimation(node: HTMLElement, className: string): void {
  node.classList.remove(className);
  // Reflow erzwingen, damit die Animation neu startet
  void node.offsetWidth;
  node.classList.add(className);
}

export const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Promise, die nach `ms` Millisekunden aufgelöst wird. */
export const wait = (ms: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms));
