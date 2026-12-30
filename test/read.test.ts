import { describe, expect, it } from 'vitest';
import { Game } from '../src/core/chess.ts';
import { STYLES, losses, odds } from '../src/core/odds.ts';
import { parsePgn } from '../src/core/pgn.ts';
import { read } from '../src/core/stego.ts';

const rng = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

describe('reading ordinary games', () => {
  const opera = '1. e4 e5 2. Nf3 d6 3. d4 Bg4 {a comment} 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 (8. Bxf7+ Qxf7) c6 9. Bg5 $1 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. 0-0-0 Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+!! Nxb8 17. Rd8# 1-0';
  it('finds nothing in Morphy\'s Opera Game', async () => {
    const [g] = parsePgn(opera);
    expect(g!.ending()).toBe('checkmate');
    expect((await read([g!])).found).toBe('nothing');
  });
  it('explains illegal moves', () => {
    expect(() => parsePgn('1. e4 e5 2. Ke3')).toThrow(/Ke3.*2\./);
    expect(() => parsePgn('good evening')).toThrow();
  });
});

describe('odds are frozen', () => {
  // If this fails, games hidden with an older version can no longer be read.
  it('matches the recorded fingerprint', () => {
    const r = rng(99);
    let h = 0, g = new Game();
    for (let i = 0; i < 250; i++) {
      const loss = losses(g);
      for (const s of STYLES) for (const w of odds(s, g.legal.length, loss)) h = (Math.imul(h, 31) + w) | 0;
      g.play(g.legal[Math.floor(r() * g.legal.length)]!);
      if (g.ending()) g = new Game();
    }
    expect(h).toMatchInlineSnapshot(`-2135184275`);
  });
});
