import { describe, expect, it } from 'vitest';
import { STYLES } from '../src/core/odds.ts';
import { parsePgn, toPgn } from '../src/core/pgn.ts';
import { hide, read } from '../src/core/stego.ts';

const text = (t: string) => ({ type: 'text' as const, text: t });

describe('every style', () => {
  const messages = ['hello world!', '', 'The eagle has landed 🦅', 'Longer: ' + 'the quick brown fox jumps over the lazy dog. '.repeat(6)];
  for (const style of STYLES) {
    it.each(messages)(`${style}: %j`, async (m) => {
      const { games } = await hide(text(m), { style, nonce: 42 });
      const back = await read(parsePgn(toPgn(games)));
      expect(back).toMatchObject({ found: 'secret', secret: { text: m }, style, channel: 'both', locked: false });
    });
  }
});
