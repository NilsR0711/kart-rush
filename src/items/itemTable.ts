/**
 * Item-Roulette: Gewichtungstabelle (Rubber-Banding wie in Mario Kart)
 * und deutsche Anzeigenamen der Items.
 */
import type { ItemType } from '../core/types';

/** Deutsche Namen für HUD / Roulette. */
export const ITEM_LABELS: Record<ItemType, string> = {
  banana: 'Banana',
  greenShell: 'Green Shell',
  redShell: 'Red Shell',
  mushroom: 'Mushroom',
  tripleMushroom: 'Triple Mushroom',
  star: 'Star',
  lightning: 'Lightning',
  bobomb: 'Bob-omb',
};

/** Alle Item-Typen in fester Reihenfolge (z. B. für die Roulette-Anzeige). */
export const ALL_ITEMS: readonly ItemType[] = [
  'banana',
  'greenShell',
  'redShell',
  'mushroom',
  'tripleMushroom',
  'star',
  'lightning',
  'bobomb',
];

/**
 * Eine Zeile der Gewichtungstabelle. `maxRank` ist die normierte Rennposition
 * (0 = Erster, 1 = Letzter), bis zu der diese Zeile gilt. Die Zeilen sind
 * aufsteigend sortiert; die erste passende Zeile wird verwendet.
 */
export interface ItemWeightRow {
  maxRank: number;
  weights: Record<ItemType, number>;
}

/**
 * Gewichtung nach Rennposition:
 *  - Spitze:      defensiv (Banane, Grüner Panzer), selten Pilz
 *  - vorderes Mittelfeld: Roter Panzer, Pilz, Bob-omb
 *  - hinteres Mittelfeld: Roter Panzer, Triple-Pilz, Bob-omb, gelegentlich Stern
 *  - Schlusslicht: Triple-Pilz, Stern, Blitz
 */
export const ITEM_WEIGHT_TABLE: readonly ItemWeightRow[] = [
  {
    maxRank: 0.0,
    weights: { banana: 40, greenShell: 35, redShell: 0, mushroom: 10, tripleMushroom: 0, star: 0, lightning: 0, bobomb: 15 },
  },
  {
    maxRank: 0.3,
    weights: { banana: 22, greenShell: 25, redShell: 25, mushroom: 15, tripleMushroom: 0, star: 0, lightning: 0, bobomb: 13 },
  },
  {
    maxRank: 0.6,
    weights: { banana: 6, greenShell: 12, redShell: 30, mushroom: 20, tripleMushroom: 12, star: 2, lightning: 0, bobomb: 18 },
  },
  {
    maxRank: 0.85,
    weights: { banana: 0, greenShell: 4, redShell: 22, mushroom: 10, tripleMushroom: 30, star: 12, lightning: 6, bobomb: 16 },
  },
  {
    maxRank: 1.0,
    weights: { banana: 0, greenShell: 0, redShell: 10, mushroom: 0, tripleMushroom: 35, star: 25, lightning: 22, bobomb: 8 },
  },
];

/** Normierte Position 0..1 (0 = Erster, 1 = Letzter). */
export function normalizedRank(racePosition: number, kartCount: number): number {
  if (kartCount <= 1) return 0;
  const pos = Math.min(Math.max(racePosition, 1), kartCount);
  return (pos - 1) / (kartCount - 1);
}

/** Liefert die passende Tabellenzeile zur normierten Position. */
export function weightsForRank(rank: number): Record<ItemType, number> {
  for (const row of ITEM_WEIGHT_TABLE) {
    if (rank <= row.maxRank + 1e-6) return row.weights;
  }
  return ITEM_WEIGHT_TABLE[ITEM_WEIGHT_TABLE.length - 1].weights;
}

/**
 * Würfelt ein Item anhand der Rennposition.
 * @param racePosition 1-basierte Position
 * @param kartCount    Anzahl Karts im Rennen
 * @param random       Zufallsfunktion 0..1 (z. B. Math.random oder seeded)
 */
export function rollItem(racePosition: number, kartCount: number, random: () => number = Math.random): ItemType {
  const weights = weightsForRank(normalizedRank(racePosition, kartCount));
  let total = 0;
  for (const item of ALL_ITEMS) total += weights[item];
  let r = random() * total;
  for (const item of ALL_ITEMS) {
    r -= weights[item];
    if (r < 0) return item;
  }
  return ALL_ITEMS[0];
}

/** Anzahl Ladungen, die ein Item beim Erhalt bekommt. */
export function chargesForItem(item: ItemType): number {
  return item === 'tripleMushroom' ? 3 : 1;
}
