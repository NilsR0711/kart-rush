/**
 * Item roulette: weight table (rubber-banding like in Mario Kart)
 * and display names for the items.
 */
import type { ItemType } from '../core/types';

/** Display names for the HUD / roulette. */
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

/** All item types in a fixed order (e.g. for the roulette display). */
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
 * A row of the weight table. `maxRank` is the normalized race position
 * (0 = first, 1 = last) up to which this row applies. Rows are sorted
 * in ascending order; the first matching row is used.
 */
export interface ItemWeightRow {
  maxRank: number;
  weights: Record<ItemType, number>;
}

/**
 * Weighting by race position:
 *  - Lead:            defensive (banana, green shell), rarely mushroom
 *  - Upper midfield:   red shell, mushroom, bob-omb
 *  - Lower midfield:   red shell, triple mushroom, bob-omb, occasionally star
 *  - Last place:       triple mushroom, star, lightning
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

/** Normalized position 0..1 (0 = first, 1 = last). */
export function normalizedRank(racePosition: number, kartCount: number): number {
  if (kartCount <= 1) return 0;
  const pos = Math.min(Math.max(racePosition, 1), kartCount);
  return (pos - 1) / (kartCount - 1);
}

/** Returns the matching table row for the normalized position. */
export function weightsForRank(rank: number): Record<ItemType, number> {
  for (const row of ITEM_WEIGHT_TABLE) {
    if (rank <= row.maxRank + 1e-6) return row.weights;
  }
  return ITEM_WEIGHT_TABLE[ITEM_WEIGHT_TABLE.length - 1].weights;
}

/**
 * Rolls an item based on the race position.
 * @param racePosition 1-based position
 * @param kartCount    Number of karts in the race
 * @param random       Random function 0..1 (e.g. Math.random or seeded)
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

/** Number of charges an item receives when picked up. */
export function chargesForItem(item: ItemType): number {
  return item === 'tripleMushroom' ? 3 : 1;
}
