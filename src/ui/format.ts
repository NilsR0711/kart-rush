/**
 * Formatting helpers for the UI (times, placements, colors).
 */

/**
 * Formats seconds as `mm:ss.mmm`.
 * Invalid values (NaN, Infinity, negative) yield `--:--.---`.
 */
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--.---';
  const totalMs = Math.floor(seconds * 1000 + 0.5);
  const minutes = Math.floor(totalMs / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${pad(minutes, 2)}:${pad(secs, 2)}.${pad(ms, 3)}`;
}

/** Short form without milliseconds: `m:ss` */
export function formatTimeShort(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '-:--';
  const total = Math.floor(seconds);
  return `${Math.floor(total / 60)}:${pad(total % 60, 2)}`;
}

/** English ordinal: 1 → "1st", 2 → "2nd", 11 → "11th" */
export function ordinal(position: number): string {
  const n = Math.max(1, Math.floor(position));
  const mod100 = n % 100;
  const suffix = mod100 >= 11 && mod100 <= 13 ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th';
  return `${n}${suffix}`;
}

/** Three-byte color value (0xRRGGBB) → CSS hex string */
export function hexColor(color: number): string {
  return `#${(color & 0xffffff).toString(16).padStart(6, '0')}`;
}

/** Brightness 0..1 of a 0xRRGGBB color (for contrast decisions) */
export function luminance(color: number): number {
  const r = ((color >> 16) & 0xff) / 255;
  const g = ((color >> 8) & 0xff) / 255;
  const b = (color & 0xff) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Lighten / darken a color by `amount` (-1..1) */
export function shade(color: number, amount: number): string {
  const ch = (c: number): number => {
    const v = amount >= 0 ? c + (255 - c) * amount : c * (1 + amount);
    return Math.max(0, Math.min(255, Math.round(v)));
  };
  const r = ch((color >> 16) & 0xff);
  const g = ch((color >> 8) & 0xff);
  const b = ch(color & 0xff);
  return `rgb(${r}, ${g}, ${b})`;
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}
