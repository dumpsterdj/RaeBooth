/** Deterministic integer hashing so every animated effect is a pure function of (time, cell, seed). */

export function hash32(a: number): number {
  let h = a | 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}

export function hash2(a: number, b: number): number {
  return hash32(Math.imul(a | 0, 0x27d4eb2d) ^ hash32(b));
}

export function hash3(a: number, b: number, c: number): number {
  return hash32(Math.imul(a | 0, 0x27d4eb2d) ^ hash2(b, c));
}

/** Uniform float in [0, 1). */
export function rand1(a: number): number {
  return hash32(a) / 4294967296;
}

export function rand2(a: number, b: number): number {
  return hash2(a, b) / 4294967296;
}

export function rand3(a: number, b: number, c: number): number {
  return hash3(a, b, c) / 4294967296;
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}
