/**
 * Minimap auf Canvas: Strecke als dicker, abgerundeter Pfad mit Schein,
 * Ziellinie markiert, Karts als farbige Punkte (Spieler größer mit weißem Rand).
 * Die Strecke wird einmalig in einen Offscreen-Canvas gezeichnet.
 */
import type { HudData } from '../../core/types';
import { el } from '../dom';
import { hexColor } from '../format';

export interface MinimapPoint {
  x: number;
  y: number;
}

type KartMarker = HudData['minimapKarts'][number];

const SIZE = 256;
const PADDING = 26;

export class Minimap {
  readonly element: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly trackLayer: HTMLCanvasElement;
  private readonly dpr: number;
  private hasTrack = false;
  private lastKarts: KartMarker[] = [];

  constructor() {
    this.element = el('div', 'kr-hud-corner kr-minimap');
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas = document.createElement('canvas');
    this.canvas.width = SIZE * this.dpr;
    this.canvas.height = SIZE * this.dpr;
    this.element.appendChild(this.canvas);
    this.trackLayer = document.createElement('canvas');
    this.trackLayer.width = this.canvas.width;
    this.trackLayer.height = this.canvas.height;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Minimap: 2D-Kontext nicht verfügbar');
    this.ctx = ctx;
  }

  /** Streckenpunkte (0..1) setzen – zeichnet die statische Ebene neu. */
  setTrack(points: MinimapPoint[]): void {
    const ctx = this.trackLayer.getContext('2d');
    if (!ctx || points.length < 2) return;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, SIZE, SIZE);

    const path = new Path2D();
    points.forEach((p, i) => {
      const { x, y } = this.toCanvas(p);
      if (i === 0) path.moveTo(x, y);
      else path.lineTo(x, y);
    });
    path.closePath();

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Schein
    ctx.shadowColor = 'rgba(91, 209, 255, 0.9)';
    ctx.shadowBlur = 14;
    ctx.strokeStyle = 'rgba(91, 209, 255, 0.35)';
    ctx.lineWidth = 22;
    ctx.stroke(path);
    ctx.shadowBlur = 0;

    // Outline + Straße + Mittellinie
    ctx.strokeStyle = '#1c1640';
    ctx.lineWidth = 18;
    ctx.stroke(path);
    ctx.strokeStyle = '#e9edf5';
    ctx.lineWidth = 12;
    ctx.stroke(path);
    ctx.strokeStyle = 'rgba(28, 22, 64, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 6]);
    ctx.stroke(path);
    ctx.setLineDash([]);

    // Ziellinie: kariertes Band senkrecht zur Fahrtrichtung am ersten Punkt
    const a = this.toCanvas(points[0]);
    const b = this.toCanvas(points[1]);
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(angle);
    const cells = 4;
    const cell = 16 / cells;
    for (let i = 0; i < cells; i++) {
      for (let j = 0; j < 2; j++) {
        ctx.fillStyle = (i + j) % 2 === 0 ? '#1c1640' : '#ffffff';
        ctx.fillRect(-4 + j * 4, -8 + i * cell, 4, cell);
      }
    }
    ctx.strokeStyle = '#1c1640';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-4, -8, 8, 16);
    ctx.restore();

    this.hasTrack = true;
    this.redraw();
  }

  /** Kart-Marker aktualisieren – zeichnet nur, wenn sich etwas bewegt hat. */
  update(karts: KartMarker[]): void {
    if (!this.hasTrack) return;
    if (!this.markersChanged(karts)) return;
    this.lastKarts = karts.map((k) => ({ ...k }));
    this.redraw();
  }

  private markersChanged(karts: KartMarker[]): boolean {
    if (karts.length !== this.lastKarts.length) return true;
    for (let i = 0; i < karts.length; i++) {
      const a = karts[i];
      const b = this.lastKarts[i];
      if (Math.abs(a.x - b.x) > 0.002 || Math.abs(a.y - b.y) > 0.002 || a.color !== b.color || a.isPlayer !== b.isPlayer) return true;
    }
    return false;
  }

  private redraw(): void {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.drawImage(this.trackLayer, 0, 0);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // KI-Karts zuerst, Spieler zuletzt (liegt oben)
    const sorted = [...this.lastKarts].sort((a, b) => Number(a.isPlayer) - Number(b.isPlayer));
    for (const k of sorted) {
      const { x, y } = this.toCanvas(k);
      const r = k.isPlayer ? 9 : 5.5;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = hexColor(k.color);
      ctx.fill();
      ctx.lineWidth = k.isPlayer ? 3 : 2;
      ctx.strokeStyle = k.isPlayer ? '#ffffff' : '#1c1640';
      ctx.stroke();
      if (k.isPlayer) {
        ctx.beginPath();
        ctx.arc(x, y, r + 3, 0, Math.PI * 2);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#1c1640';
        ctx.stroke();
      }
    }
  }

  private toCanvas(p: MinimapPoint): { x: number; y: number } {
    const span = SIZE - PADDING * 2;
    return { x: PADDING + p.x * span, y: PADDING + p.y * span };
  }
}
