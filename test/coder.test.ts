import { describe, expect, it } from 'vitest';
import { Hider, Reader } from '../src/core/coder.ts';
import { squeeze, unsqueeze } from '../src/core/text.ts';

const rng = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

describe('coder', () => {
  it('gives back the exact bits for any odds', () => {
    const r = rng(3);
    for (let round = 0; round < 300; round++) {
      const bits = Array.from({ length: 200 }, () => (r() < 0.5 ? 0 : 1));
      let i = 0;
      const hider = new Hider(() => bits[i++] ?? 0), reader = new Reader();
      while (hider.settled < 150) {
        const w = Array.from({ length: 1 + Math.floor(r() * 60) }, () => 1 + Math.floor(r() ** 8 * 4095));
        reader.see(w, hider.choose(w));
        expect(reader.settled).toBe(hider.settled);
      }
      expect(reader.bits.slice(0, 150)).toEqual(bits.slice(0, 150));
    }
  });

  it('plays moves about as often as their odds say', () => {
    const r = rng(11), hider = new Hider(() => (r() < 0.5 ? 0 : 1)), hits = [0, 0, 0];
    for (let i = 0; i < 30000; i++) hits[hider.choose([70, 25, 5])]!++;
    expect(hits[0]! / 30000).toBeCloseTo(0.7, 1);
    expect(hits[2]! / 30000).toBeCloseTo(0.05, 1);
  });
});

describe('text squeezer', () => {
  it.each(['', 'a', 'hello world!', 'Meet me at the old bridge at midnight.', 'ひらがな 🎉 é', '\0\u0001\uffff', 'x'.repeat(3000)])('round-trips %j', (s) => {
    const raw = new TextEncoder().encode(s);
    expect(unsqueeze(squeeze(raw))).toEqual(raw);
  });
  it('makes ordinary messages much shorter', () => {
    const s = 'Meet me at the station at half past nine tomorrow.';
    expect(squeeze(new TextEncoder().encode(s)).length).toBeLessThan(s.length * 0.55);
  });
});
