/**
 * Small DOM helper functions – keep the screens readable.
 */

/** Creates an element with an optional class and text content. */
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

/** Parses an SVG string into an SVG element. */
export function svg(markup: string): SVGSVGElement {
  const tpl = document.createElement('template');
  tpl.innerHTML = markup.trim();
  const node = tpl.content.firstElementChild;
  if (!(node instanceof SVGSVGElement)) {
    throw new Error('svg(): markup does not contain an <svg> element');
  }
  return node;
}

/** Sets text content only if it has changed (avoids layout work). */
export function setText(node: Text, value: string): void {
  if (node.data !== value) node.data = value;
}

/** Sets a class depending on a boolean value. */
export function toggleClass(node: Element, className: string, on: boolean): void {
  if (node.classList.contains(className) !== on) node.classList.toggle(className, on);
}

/** Restarts a CSS animation by removing the class and re-adding it. */
export function replayAnimation(node: HTMLElement, className: string): void {
  node.classList.remove(className);
  // Force a reflow so the animation restarts
  void node.offsetWidth;
  node.classList.add(className);
}

export const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Promise that resolves after `ms` milliseconds. */
export const wait = (ms: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms));
