/**
 * Halbkreis-Tacho als SVG: Bogen mit Verlauf, Zeiger, km/h-Ziffern.
 * Bei Boost glüht der Bogen orange.
 */
import { el, svg, setText, toggleClass, clamp } from '../dom';

/** Skalenende der Anzeige in km/h */
const GAUGE_MAX_KMH = 180;
const ARC_PATH = 'M 20 100 A 80 80 0 0 1 180 100';
const ARC_LENGTH = Math.PI * 80;

export class Speedometer {
  readonly element: HTMLElement;
  private readonly fill: SVGPathElement;
  private readonly needle: SVGGElement;
  private readonly valueText: Text;
  private lastKmh = -1;
  private lastFraction = -1;
  private lastBoost = false;

  constructor() {
    this.element = el('div', 'kr-hud-corner kr-speedo');
    let ticks = '';
    for (let i = 0; i <= 9; i++) {
      const angle = Math.PI - (i / 9) * Math.PI;
      const major = i % 3 === 0;
      const r1 = major ? 60 : 64;
      const x1 = 100 + Math.cos(angle) * r1;
      const y1 = 100 - Math.sin(angle) * r1;
      const x2 = 100 + Math.cos(angle) * 70;
      const y2 = 100 - Math.sin(angle) * 70;
      ticks += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`;
    }
    const graphic = svg(`<svg viewBox="0 0 200 130" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id="kr-speedo-grad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#46d36b"/>
          <stop offset="55%" stop-color="#ffd23f"/>
          <stop offset="100%" stop-color="#ff3d3d"/>
        </linearGradient>
      </defs>
      <path class="kr-speedo-glow" d="${ARC_PATH}"/>
      <path class="kr-speedo-track" d="${ARC_PATH}"/>
      <path class="kr-speedo-fill" d="${ARC_PATH}" stroke-dasharray="${ARC_LENGTH.toFixed(2)}" stroke-dashoffset="${ARC_LENGTH.toFixed(2)}"/>
      <g class="kr-speedo-ticks">${ticks}</g>
      <g class="kr-speedo-needle"><path d="M 100 108 L 94 100 L 100 34 L 106 100 Z"/></g>
      <circle class="kr-speedo-hub" cx="100" cy="100" r="9"/>
      <text class="kr-speedo-value" x="100" y="94">0</text>
      <text class="kr-speedo-unit" x="100" y="124">km/h</text>
    </svg>`);
    this.element.appendChild(graphic);
    this.fill = graphic.querySelector<SVGPathElement>('.kr-speedo-fill')!;
    this.needle = graphic.querySelector<SVGGElement>('.kr-speedo-needle')!;
    const value = graphic.querySelector<SVGTextElement>('.kr-speedo-value')!;
    value.textContent = '';
    this.valueText = document.createTextNode('0');
    value.appendChild(this.valueText);
    this.needle.style.transform = 'rotate(-90deg)';
  }

  update(kmh: number, boost: boolean): void {
    const rounded = Math.max(0, Math.round(kmh));
    if (rounded !== this.lastKmh) {
      this.lastKmh = rounded;
      setText(this.valueText, String(rounded));
    }
    // Zeiger und Bogen in 1/200-Schritten aktualisieren, feiner ist nicht sichtbar
    const fraction = Math.round(clamp(kmh / GAUGE_MAX_KMH, 0, 1) * 200) / 200;
    if (fraction !== this.lastFraction) {
      this.lastFraction = fraction;
      this.fill.style.strokeDashoffset = (ARC_LENGTH * (1 - fraction)).toFixed(2);
      this.needle.style.transform = `rotate(${(-90 + fraction * 180).toFixed(1)}deg)`;
    }
    if (boost !== this.lastBoost) {
      this.lastBoost = boost;
      toggleClass(this.element, 'is-boost', boost);
    }
  }
}
