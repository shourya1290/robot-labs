/**
 * Deterministic seeded PRNG (Mulberry32) with Gaussian sampling.
 * Pure TypeScript, zero DOM dependencies.
 */
export class SeededRng {
  private state: number;

  constructor(seed: number | string = 42) {
    this.state = typeof seed === "string" ? hashSeed(seed) : seed >>> 0;
    if (this.state === 0) this.state = 0x6d2b79f5;
  }

  /** Returns uniform float in [0, 1). */
  next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Returns integer in [min, maxInclusive]. */
  nextInt(min: number, maxInclusive: number): number {
    return min + Math.floor(this.next() * (maxInclusive - min + 1));
  }

  /** Returns float in [min, max). */
  nextRange(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  /** Box-Muller normal sample N(mean, std^2). */
  nextGaussian(mean = 0, std = 1): number {
    if (std <= 0) return mean;
    const u1 = Math.max(1e-12, this.next());
    const u2 = this.next();
    const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    return mean + z * std;
  }

  /** Deterministic Fisher-Yates shuffle copy. */
  shuffled<T>(items: readonly T[]): T[] {
    const out = items.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.nextInt(0, i);
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }
}

export function hashSeed(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0 || 1;
}
