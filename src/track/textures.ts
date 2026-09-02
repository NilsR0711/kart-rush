/**
 * Prozedurale Canvas-Texturen (Asphalt, Randsteine, Schachbrett, Banner,
 * Fenster, Neon-Schriftzüge). Es werden keine externen Assets geladen.
 * Alle Funktionen benötigen eine DOM-Umgebung (document.createElement('canvas')).
 */
import * as THREE from 'three';
import type { TrackTheme } from '../core/types';
import { mulberry32 } from './noise';
import { paletteFor } from './palette';

function hex(c: number): string {
  return `#${c.toString(16).padStart(6, '0')}`;
}

function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('[track] 2D-Canvas-Kontext nicht verfügbar');
  return { canvas, ctx };
}

function finish(canvas: HTMLCanvasElement, anisotropy: number, wrapS: THREE.Wrapping, wrapT: THREE.Wrapping): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = wrapS;
  tex.wrapT = wrapT;
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Asphalt-Kachel: U (0..1) = quer über die Straße, V = entlang (wiederholt).
 * Enthält Seitenlinien und einen unterbrochenen Mittelstreifen.
 */
export function createAsphaltTexture(theme: TrackTheme, anisotropy: number): THREE.CanvasTexture {
  const pal = paletteFor(theme);
  const size = 512;
  const { canvas, ctx } = makeCanvas(size, size);
  const rng = mulberry32(theme.length * 7919 + 17);

  ctx.fillStyle = hex(pal.asphalt);
  ctx.fillRect(0, 0, size, size);

  // Körnung
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  const light = new THREE.Color(pal.asphaltLight);
  const base = new THREE.Color(pal.asphalt);
  for (let i = 0; i < size * size; i++) {
    const n = rng();
    const m = rng();
    const f = n * 0.7 + m * 0.3;
    const r = base.r + (light.r - base.r) * f;
    const g = base.g + (light.g - base.g) * f;
    const b = base.b + (light.b - base.b) * f;
    d[i * 4] = r * 255;
    d[i * 4 + 1] = g * 255;
    d[i * 4 + 2] = b * 255;
    d[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  // Gröbere Flecken (Reparaturen, Reifenspuren)
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = `rgba(0,0,0,${0.04 + rng() * 0.06})`;
    const x = rng() * size;
    const y = rng() * size;
    const w = 20 + rng() * 80;
    const h = 20 + rng() * 120;
    ctx.fillRect(x, y, w, h);
  }
  // Reifenspuren (dunkle Bänder bei ~30 % und 70 %)
  ctx.fillStyle = 'rgba(0,0,0,0.10)';
  ctx.fillRect(size * 0.26, 0, size * 0.08, size);
  ctx.fillRect(size * 0.66, 0, size * 0.08, size);

  // Seitenlinien
  ctx.fillStyle = hex(pal.edgeLine);
  ctx.globalAlpha = 0.9;
  ctx.fillRect(size * 0.03, 0, size * 0.018, size);
  ctx.fillRect(size * 0.952, 0, size * 0.018, size);
  // Mittelstreifen unterbrochen
  ctx.fillStyle = hex(pal.laneLine);
  for (let y = 0; y < size; y += size / 2) {
    ctx.fillRect(size * 0.493, y + size * 0.05, size * 0.014, size * 0.28);
  }
  ctx.globalAlpha = 1;

  const tex = finish(canvas, anisotropy, THREE.ClampToEdgeWrapping, THREE.RepeatWrapping);
  return tex;
}

/** Rot-weißer Randstein (U entlang der Strecke, wiederholt). */
export function createCurbTexture(theme: TrackTheme, anisotropy: number): THREE.CanvasTexture {
  const pal = paletteFor(theme);
  const { canvas, ctx } = makeCanvas(256, 64);
  ctx.fillStyle = hex(pal.curbA);
  ctx.fillRect(0, 0, 128, 64);
  ctx.fillStyle = hex(pal.curbB);
  ctx.fillRect(128, 0, 128, 64);
  // leichte Kante
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.fillRect(0, 56, 256, 8);
  return finish(canvas, anisotropy, THREE.RepeatWrapping, THREE.ClampToEdgeWrapping);
}

/** Schachbrett für die Start-/Ziellinie. */
export function createCheckerTexture(anisotropy: number, cols = 16, rows = 4): THREE.CanvasTexture {
  const cell = 32;
  const { canvas, ctx } = makeCanvas(cols * cell, rows * cell);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#f4f4f4' : '#161616';
      ctx.fillRect(x * cell, y * cell, cell, cell);
    }
  }
  return finish(canvas, anisotropy, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);
}

/** Reifenstapel-/Bandenmuster: dunkle Segmente mit hellen Akzenten. */
export function createBarrierTexture(theme: TrackTheme, anisotropy: number): THREE.CanvasTexture {
  const pal = paletteFor(theme);
  const { canvas, ctx } = makeCanvas(256, 64);
  ctx.fillStyle = hex(pal.barrier);
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = hex(pal.barrierAccent);
  for (let x = 0; x < 256; x += 64) ctx.fillRect(x + 8, 8, 48, 48);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(0, 0, 256, 6);
  ctx.fillRect(0, 58, 256, 6);
  return finish(canvas, anisotropy, THREE.RepeatWrapping, THREE.ClampToEdgeWrapping);
}

/** Großes Banner (Torbogen) mit Titel und Untertitel. */
export function createBannerTexture(title: string, subtitle: string, colorA: number, colorB: number, anisotropy: number): THREE.CanvasTexture {
  const w = 1024;
  const h = 256;
  const { canvas, ctx } = makeCanvas(w, h);
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, hex(colorA));
  grad.addColorStop(1, hex(colorB));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  // Schachbrett-Kanten
  for (let x = 0; x < w; x += 32) {
    ctx.fillStyle = (x / 32) % 2 === 0 ? '#ffffff' : '#111111';
    ctx.fillRect(x, 0, 32, 20);
    ctx.fillRect(x, h - 20, 32, 20);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.font = 'bold 120px Arial, Helvetica, sans-serif';
  ctx.fillText(title, w / 2 + 6, h / 2 - 14);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(title, w / 2, h / 2 - 20);
  ctx.font = 'bold 44px Arial, Helvetica, sans-serif';
  ctx.fillStyle = '#fff4c2';
  ctx.fillText(subtitle, w / 2, h / 2 + 72);
  return finish(canvas, anisotropy, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);
}

/** Werbebanner mit Text auf farbigem Grund. */
export function createAdTexture(text: string, bg: number, fg: number, anisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
  const { canvas, ctx } = makeCanvas(w, h);
  ctx.fillStyle = hex(bg);
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = hex(fg);
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, w - 12, h - 12);
  ctx.fillStyle = hex(fg);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 72px Arial, Helvetica, sans-serif';
  ctx.fillText(text, w / 2, h / 2 + 4);
  return finish(canvas, anisotropy, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);
}

/**
 * Fenster-Textur für Hochhäuser: Grundfarbe + Emissive-Map (zufällig erleuchtete Fenster).
 */
export function createWindowTextures(seed: number, anisotropy: number): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
  const w = 128;
  const h = 256;
  const rng = mulberry32(seed);
  const base = makeCanvas(w, h);
  const emis = makeCanvas(w, h);
  base.ctx.fillStyle = '#1b1d28';
  base.ctx.fillRect(0, 0, w, h);
  emis.ctx.fillStyle = '#000000';
  emis.ctx.fillRect(0, 0, w, h);
  const cols = 6;
  const rows = 16;
  const cw = w / cols;
  const ch = h / rows;
  const warm = ['#ffd58a', '#ffe9b8', '#9fd8ff', '#ff9ad1', '#c8ffef'];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const px = x * cw + 3;
      const py = y * ch + 3;
      base.ctx.fillStyle = '#2b2f40';
      base.ctx.fillRect(px, py, cw - 6, ch - 6);
      if (rng() < 0.55) {
        const c = warm[Math.floor(rng() * warm.length)];
        emis.ctx.fillStyle = c;
        emis.ctx.globalAlpha = 0.6 + rng() * 0.4;
        emis.ctx.fillRect(px, py, cw - 6, ch - 6);
        emis.ctx.globalAlpha = 1;
      }
    }
  }
  return {
    map: finish(base.canvas, anisotropy, THREE.RepeatWrapping, THREE.RepeatWrapping),
    emissive: finish(emis.canvas, anisotropy, THREE.RepeatWrapping, THREE.RepeatWrapping),
  };
}

/** Leuchtender Neon-Schriftzug (transparenter Hintergrund). */
export function createNeonTextTexture(text: string, color: number, anisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
  const { canvas, ctx } = makeCanvas(w, h);
  ctx.clearRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 84px Arial, Helvetica, sans-serif';
  ctx.shadowColor = hex(color);
  ctx.shadowBlur = 28;
  ctx.fillStyle = hex(color);
  ctx.fillText(text, w / 2, h / 2 + 4);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 76px Arial, Helvetica, sans-serif';
  ctx.fillText(text, w / 2, h / 2 + 4);
  return finish(canvas, anisotropy, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);
}

/** Sammelobjekt aller Texturen einer Strecke (für sauberes dispose). */
export interface TrackTextures {
  asphalt: THREE.CanvasTexture;
  curb: THREE.CanvasTexture;
  checker: THREE.CanvasTexture;
  barrier: THREE.CanvasTexture;
  banner: THREE.CanvasTexture;
  all: THREE.Texture[];
}

export function createTrackTextures(theme: TrackTheme, trackName: string, anisotropy: number): TrackTextures {
  const pal = paletteFor(theme);
  const asphalt = createAsphaltTexture(theme, anisotropy);
  const curb = createCurbTexture(theme, anisotropy);
  const checker = createCheckerTexture(anisotropy);
  const barrier = createBarrierTexture(theme, anisotropy);
  const banner = createBannerTexture('KART RUSH', trackName.toUpperCase(), pal.curbA, pal.skyTop, anisotropy);
  return { asphalt, curb, checker, barrier, banner, all: [asphalt, curb, checker, barrier, banner] };
}
