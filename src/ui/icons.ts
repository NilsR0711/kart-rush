/**
 * Inline-SVG-Icons für Items, Karts, Streckenszenen und UI-Symbole.
 * Alle Grafiken sind handgezeichnet (keine externen Assets).
 */
import type { ItemType, TrackTheme } from '../core/types';
import { hexColor, shade } from './format';

/** Feste Reihenfolge der Items – wird u. a. für die Roulette-Animation genutzt. */
export const ITEM_ORDER: readonly ItemType[] = [
  'banana',
  'greenShell',
  'redShell',
  'mushroom',
  'tripleMushroom',
  'star',
  'lightning',
  'bobomb',
] as const;

/** Deutsche Anzeigenamen der Items */
export const ITEM_NAMES: Readonly<Record<ItemType, string>> = {
  banana: 'Banana',
  greenShell: 'Green Shell',
  redShell: 'Red Shell',
  mushroom: 'Mushroom',
  tripleMushroom: 'Triple Mushroom',
  star: 'Star',
  lightning: 'Lightning',
  bobomb: 'Bob-omb',
};

const OUTLINE = '#1c1640';

const wrap = (inner: string): string =>
  `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${inner}</svg>`;

function mushroom(cx: number, cy: number, r: number, cap = '#ff3d3d'): string {
  return `
    <ellipse cx="${cx}" cy="${cy + r * 0.55}" rx="${r * 0.62}" ry="${r * 0.55}" fill="#fff1d6" stroke="${OUTLINE}" stroke-width="3"/>
    <circle cx="${cx - r * 0.22}" cy="${cy + r * 0.55}" r="${r * 0.12}" fill="${OUTLINE}"/>
    <circle cx="${cx + r * 0.22}" cy="${cy + r * 0.55}" r="${r * 0.12}" fill="${OUTLINE}"/>
    <path d="M ${cx - r} ${cy + r * 0.15} A ${r} ${r} 0 0 1 ${cx + r} ${cy + r * 0.15} Q ${cx + r} ${cy + r * 0.4} ${cx + r * 0.85} ${cy + r * 0.4} L ${cx - r * 0.85} ${cy + r * 0.4} Q ${cx - r} ${cy + r * 0.4} ${cx - r} ${cy + r * 0.15} Z" fill="${cap}" stroke="${OUTLINE}" stroke-width="3" stroke-linejoin="round"/>
    <circle cx="${cx - r * 0.45}" cy="${cy - r * 0.05}" r="${r * 0.2}" fill="#fff"/>
    <circle cx="${cx + r * 0.35}" cy="${cy - r * 0.35}" r="${r * 0.22}" fill="#fff"/>
    <circle cx="${cx + r * 0.55}" cy="${cy + r * 0.15}" r="${r * 0.14}" fill="#fff"/>
  `;
}

function shell(color: string, dark: string): string {
  return wrap(`
    <ellipse cx="32" cy="46" rx="24" ry="9" fill="#fff5d6" stroke="${OUTLINE}" stroke-width="3"/>
    <path d="M 10 40 A 22 22 0 0 1 54 40 Z" fill="${color}" stroke="${OUTLINE}" stroke-width="3" stroke-linejoin="round"/>
    <path d="M 20 24 L 32 18 L 44 24 L 40 38 L 24 38 Z" fill="none" stroke="${dark}" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M 32 18 L 32 8 M 20 24 L 12 22 M 44 24 L 52 22 M 24 38 L 16 40 M 40 38 L 48 40" stroke="${dark}" stroke-width="2.5" stroke-linecap="round"/>
    <ellipse cx="24" cy="26" rx="4" ry="2.5" fill="#fff" opacity="0.5"/>
  `);
}

/** Icon-Markup für einen Item-Typ (64×64 ViewBox). */
export function itemIcon(type: ItemType): string {
  switch (type) {
    case 'banana':
      return wrap(`
        <path d="M 14 20 C 8 34 18 52 40 54 C 48 55 54 52 56 48 C 44 50 26 44 20 26 C 19 22 17 19 14 20 Z" fill="#ffd23f" stroke="${OUTLINE}" stroke-width="3" stroke-linejoin="round"/>
        <path d="M 14 20 L 11 14 C 10 12 13 11 15 13 L 17 19 Z" fill="#8d6e3a" stroke="${OUTLINE}" stroke-width="2.5" stroke-linejoin="round"/>
        <path d="M 22 30 C 26 42 36 48 50 50" fill="none" stroke="#f7a51c" stroke-width="3" stroke-linecap="round"/>
        <circle cx="52" cy="50" r="3" fill="#5a3b12"/>
      `);
    case 'greenShell':
      return shell('#3ddc5a', '#1c8a33');
    case 'redShell':
      return shell('#ff3d3d', '#a11414');
    case 'mushroom':
      return wrap(mushroom(32, 28, 22));
    case 'tripleMushroom':
      return wrap(`${mushroom(20, 34, 13)}${mushroom(44, 34, 13)}${mushroom(32, 18, 13)}`);
    case 'star':
      return wrap(`
        <path d="M 32 4 L 39.5 23 L 60 24 L 44 37 L 49.5 57 L 32 45.5 L 14.5 57 L 20 37 L 4 24 L 24.5 23 Z" fill="#ffd23f" stroke="${OUTLINE}" stroke-width="3" stroke-linejoin="round"/>
        <ellipse cx="26" cy="31" rx="2.5" ry="4" fill="${OUTLINE}"/>
        <ellipse cx="38" cy="31" rx="2.5" ry="4" fill="${OUTLINE}"/>
        <path d="M 22 14 L 26 20" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity="0.7"/>
      `);
    case 'lightning':
      return wrap(`
        <path d="M 36 4 L 14 36 L 30 36 L 24 60 L 50 26 L 34 26 Z" fill="#ffe94d" stroke="${OUTLINE}" stroke-width="3" stroke-linejoin="round"/>
        <path d="M 33 12 L 22 30" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity="0.8"/>
      `);
    case 'bobomb':
      return wrap(`
        <circle cx="32" cy="38" r="20" fill="#2b2b3d" stroke="${OUTLINE}" stroke-width="3"/>
        <ellipse cx="24" cy="30" rx="6" ry="4" fill="#fff" opacity="0.35"/>
        <rect x="26" y="12" width="12" height="8" rx="2" fill="#c9c9d6" stroke="${OUTLINE}" stroke-width="2.5"/>
        <path d="M 32 12 C 32 6 40 6 42 2" fill="none" stroke="#8d6e3a" stroke-width="3" stroke-linecap="round"/>
        <path d="M 42 2 L 46 -1 M 42 2 L 47 4 M 42 2 L 44 7" stroke="#ff8a1a" stroke-width="3" stroke-linecap="round"/>
        <circle cx="42" cy="2" r="3" fill="#ffd23f"/>
        <circle cx="25" cy="40" r="3" fill="#fff"/>
        <circle cx="39" cy="40" r="3" fill="#fff"/>
        <ellipse cx="20" cy="58" rx="8" ry="4" fill="#f5a623" stroke="${OUTLINE}" stroke-width="2.5"/>
        <ellipse cx="44" cy="58" rx="8" ry="4" fill="#f5a623" stroke="${OUTLINE}" stroke-width="2.5"/>
      `);
  }
}

/** Kleines Seitenansicht-Kart in Charakterfarben (Auswahl-Karten). */
export function kartIcon(color: number, accent: number, skin: number): string {
  const body = hexColor(color);
  const bodyDark = shade(color, -0.3);
  const acc = hexColor(accent);
  const face = hexColor(skin);
  return `<svg viewBox="0 0 120 80" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <ellipse cx="60" cy="72" rx="46" ry="6" fill="rgba(0,0,0,0.25)"/>
    <circle cx="70" cy="30" r="11" fill="${face}" stroke="${OUTLINE}" stroke-width="3"/>
    <path d="M 57 28 A 13 13 0 0 1 83 28 L 83 32 L 57 32 Z" fill="${acc}" stroke="${OUTLINE}" stroke-width="3" stroke-linejoin="round"/>
    <circle cx="74" cy="33" r="1.8" fill="${OUTLINE}"/>
    <path d="M 20 52 L 26 40 L 60 36 L 96 40 L 106 52 L 104 60 L 22 60 Z" fill="${body}" stroke="${OUTLINE}" stroke-width="3" stroke-linejoin="round"/>
    <path d="M 26 40 L 60 36 L 96 40 L 92 46 L 30 46 Z" fill="${bodyDark}"/>
    <rect x="50" y="42" width="30" height="8" rx="3" fill="${acc}" stroke="${OUTLINE}" stroke-width="2"/>
    <path d="M 60 38 L 62 30 L 66 30" fill="none" stroke="${OUTLINE}" stroke-width="3" stroke-linecap="round"/>
    <circle cx="34" cy="60" r="11" fill="#2b2b3d" stroke="${OUTLINE}" stroke-width="3"/>
    <circle cx="34" cy="60" r="5" fill="#c9c9d6"/>
    <circle cx="90" cy="60" r="11" fill="#2b2b3d" stroke="${OUTLINE}" stroke-width="3"/>
    <circle cx="90" cy="60" r="5" fill="#c9c9d6"/>
    <path d="M 14 54 L 4 54" stroke="${acc}" stroke-width="4" stroke-linecap="round"/>
  </svg>`;
}

/** Kleine Landschaftsszene je Strecken-Thema (für die Streckenauswahl). */
export function trackScene(theme: TrackTheme): string {
  const open = `<svg viewBox="0 0 200 110" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice" aria-hidden="true">`;
  const close = `</svg>`;
  const road = (d: string): string =>
    `<path d="${d}" fill="none" stroke="#3a3a4a" stroke-width="18" stroke-linecap="round"/>
     <path d="${d}" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="8 8" opacity="0.8"/>`;
  switch (theme) {
    case 'meadow':
      return `${open}
        <circle cx="160" cy="24" r="16" fill="#fff4a3"/>
        <circle cx="160" cy="24" r="24" fill="#fff4a3" opacity="0.3"/>
        <ellipse cx="50" cy="30" rx="22" ry="10" fill="#fff" opacity="0.9"/>
        <ellipse cx="66" cy="26" rx="14" ry="9" fill="#fff" opacity="0.9"/>
        <path d="M -10 70 Q 50 30 110 70 T 230 70 L 230 120 L -10 120 Z" fill="#7bd15e"/>
        <path d="M -10 90 Q 60 60 130 90 T 230 90 L 230 120 L -10 120 Z" fill="#4faa3f"/>
        ${road('M -10 100 C 40 60 100 120 210 80')}
        <circle cx="30" cy="62" r="7" fill="#2e8b3a"/><rect x="28" y="66" width="4" height="10" fill="#6d4c41"/>
        <circle cx="175" cy="52" r="8" fill="#2e8b3a"/><rect x="173" y="58" width="4" height="10" fill="#6d4c41"/>
      ${close}`;
    case 'desert':
      return `${open}
        <circle cx="150" cy="30" r="18" fill="#ffe08a"/>
        <path d="M 30 80 L 70 30 L 110 80 Z" fill="#c9954a"/>
        <path d="M 70 30 L 110 80 L 70 80 Z" fill="#a8783a"/>
        <path d="M -10 75 Q 60 55 120 80 T 230 70 L 230 120 L -10 120 Z" fill="#f2c56b"/>
        <path d="M -10 95 Q 50 80 130 100 T 230 92 L 230 120 L -10 120 Z" fill="#e0a94f"/>
        ${road('M -10 105 C 50 70 90 110 210 85')}
        <path d="M 160 70 L 160 50 M 152 60 L 152 54 L 160 58 M 168 62 L 168 56 L 160 60" stroke="#3f8f3a" stroke-width="5" stroke-linecap="round"/>
      ${close}`;
    case 'snow':
      return `${open}
        <path d="M -10 80 L 40 20 L 90 80 Z" fill="#dbeeff"/>
        <path d="M 40 20 L 90 80 L 40 80 Z" fill="#b7d6f2"/>
        <path d="M 40 20 L 52 36 L 28 36 Z" fill="#fff"/>
        <path d="M 90 80 L 140 30 L 190 80 Z" fill="#cfe6ff"/>
        <path d="M 140 30 L 150 44 L 130 44 Z" fill="#fff"/>
        <path d="M -10 85 Q 80 65 230 85 L 230 120 L -10 120 Z" fill="#f4faff"/>
        ${road('M -10 100 C 60 75 120 115 210 90')}
        <g fill="#fff" opacity="0.9"><circle cx="30" cy="20" r="2"/><circle cx="110" cy="14" r="1.6"/><circle cx="170" cy="22" r="2.2"/><circle cx="70" cy="50" r="1.6"/><circle cx="185" cy="55" r="1.8"/></g>
        <path d="M 165 70 L 165 55 M 165 55 L 172 65 M 165 55 L 158 65" stroke="#2c7a4c" stroke-width="4" stroke-linecap="round"/>
      ${close}`;
    case 'night':
      return `${open}
        <circle cx="40" cy="26" r="12" fill="#fff8d6"/>
        <circle cx="46" cy="22" r="10" fill="#3a1470"/>
        <g fill="#fff"><circle cx="90" cy="14" r="1.5"/><circle cx="130" cy="24" r="1.2"/><circle cx="170" cy="12" r="1.8"/><circle cx="110" cy="40" r="1"/></g>
        <g stroke="#1c1640" stroke-width="2">
          <rect x="60" y="40" width="20" height="50" fill="#4a1f8f"/>
          <rect x="84" y="28" width="16" height="62" fill="#5b2bb0"/>
          <rect x="104" y="48" width="26" height="42" fill="#3d1780"/>
          <rect x="134" y="34" width="18" height="56" fill="#5b2bb0"/>
          <rect x="156" y="52" width="22" height="38" fill="#4a1f8f"/>
        </g>
        <g fill="#ff3fd6"><rect x="64" y="46" width="4" height="4"/><rect x="72" y="56" width="4" height="4"/><rect x="88" y="36" width="4" height="4"/><rect x="92" y="50" width="4" height="4"/><rect x="110" y="56" width="4" height="4"/><rect x="120" y="66" width="4" height="4"/><rect x="138" y="42" width="4" height="4"/><rect x="144" y="60" width="4" height="4"/><rect x="162" y="60" width="4" height="4"/></g>
        <g fill="#5bd1ff"><rect x="68" y="66" width="4" height="4"/><rect x="96" y="70" width="4" height="4"/><rect x="118" y="52" width="4" height="4"/><rect x="140" y="76" width="4" height="4"/><rect x="170" y="70" width="4" height="4"/></g>
        ${road('M -10 105 C 50 80 120 120 210 92')}
        <path d="M -10 105 C 50 80 120 120 210 92" fill="none" stroke="#ff3fd6" stroke-width="22" opacity="0.18"/>
      ${close}`;
  }
}

/** Zahnrad-/Reifen-Symbol für den Ladebildschirm */
export const WHEEL_ICON = `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <circle cx="32" cy="32" r="28" fill="#2b2b3d" stroke="${OUTLINE}" stroke-width="3"/>
  <circle cx="32" cy="32" r="14" fill="#c9c9d6" stroke="${OUTLINE}" stroke-width="3"/>
  <g stroke="#3f3f55" stroke-width="6" stroke-linecap="round">
    <path d="M 32 6 L 32 16"/><path d="M 32 48 L 32 58"/><path d="M 6 32 L 16 32"/><path d="M 48 32 L 58 32"/>
    <path d="M 13.6 13.6 L 20.7 20.7"/><path d="M 43.3 43.3 L 50.4 50.4"/><path d="M 13.6 50.4 L 20.7 43.3"/><path d="M 43.3 20.7 L 50.4 13.6"/>
  </g>
  <circle cx="32" cy="32" r="5" fill="#ffd23f" stroke="${OUTLINE}" stroke-width="2"/>
</svg>`;

/** Pfeil für „Falsche Richtung“ */
export const TURN_ICON = `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <path d="M 46 14 A 18 18 0 1 0 50 40" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round"/>
  <path d="M 36 8 L 52 16 L 40 28 Z" fill="#fff"/>
</svg>`;

/** Kleines Flaggen-Symbol (Ziel) */
export const FLAG_ICON = `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <rect x="10" y="6" width="5" height="54" rx="2" fill="#fff"/>
  <g>
    <rect x="15" y="8" width="40" height="28" fill="#fff"/>
    <rect x="15" y="8" width="10" height="7" fill="#1c1640"/><rect x="35" y="8" width="10" height="7" fill="#1c1640"/>
    <rect x="25" y="15" width="10" height="7" fill="#1c1640"/><rect x="45" y="15" width="10" height="7" fill="#1c1640"/>
    <rect x="15" y="22" width="10" height="7" fill="#1c1640"/><rect x="35" y="22" width="10" height="7" fill="#1c1640"/>
    <rect x="25" y="29" width="10" height="7" fill="#1c1640"/><rect x="45" y="29" width="10" height="7" fill="#1c1640"/>
  </g>
</svg>`;
