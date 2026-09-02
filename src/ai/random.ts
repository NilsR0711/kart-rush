/**
 * Deterministischer Zufall (mulberry32) plus glattes 1D-Rauschen
 * für KI-Persönlichkeiten.
 */

/** Liefert eine Funktion, die reproduzierbare Zufallszahlen 0..1 erzeugt. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Glattes, periodisches Werte-Rauschen im Bereich -1..1 (Perlin-artig):
 * kosinus-interpolierte Zufallswerte an ganzzahligen Stützstellen.
 */
export class SmoothNoise {
  private readonly table: Float32Array;

  constructor(random: () => number, size = 64) {
    this.table = new Float32Array(size);
    for (let i = 0; i < size; i++) this.table[i] = random() * 2 - 1;
  }

  sample(x: number): number {
    const n = this.table.length;
    const xi = Math.floor(x);
    const f = x - xi;
    const i0 = ((xi % n) + n) % n;
    const i1 = (i0 + 1) % n;
    const s = (1 - Math.cos(f * Math.PI)) * 0.5;
    return this.table[i0] * (1 - s) + this.table[i1] * s;
  }
}
