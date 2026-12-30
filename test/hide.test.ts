import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { fromLink, parsePgn, toLink, toPgn } from '../src/core/pgn.ts';
import { hide, read } from '../src/core/stego.ts';

const text = (t: string) => ({ type: 'text' as const, text: t });
const rng = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

describe('hide and read', () => {
  it('reads every nonce', async () => {
    for (let nonce = 0; nonce < 256; nonce += 5) {
      const { games } = await hide(text('nonce ' + nonce), { style: 'chaos', nonce });
      expect(await read(parsePgn(toPgn(games)))).toMatchObject({ found: 'secret', secret: { text: 'nonce ' + nonce } });
    }
  });

  it('carries binary files over several games', async () => {
    const r = rng(5), data = Uint8Array.from({ length: 700 }, () => r() * 256);
    const { games } = await hide({ type: 'file', name: 'cat.png', data }, { style: 'chaos' });
    expect(games.length).toBeGreaterThan(1);
    expect(await read(parsePgn(toPgn(games)))).toMatchObject({ found: 'secret', secret: { type: 'file', name: 'cat.png', data } });
  });

  it('locks with a passphrase', async () => {
    const { games } = await hide(text('for your eyes only'), { passphrase: 'knight', nonce: 9 });
    const g = parsePgn(toPgn(games));
    expect(await read(g, 'knight')).toMatchObject({ found: 'secret', locked: true, secret: { text: 'for your eyes only' } });
    expect(await read(g, 'bishop')).toEqual({ found: 'locked', tried: true });
    expect(await read(g)).toEqual({ found: 'locked', tried: false });
  });

  it('survives share links', async () => {
    const { games } = await hide(text('via link '.repeat(20)), { style: 'chaos' });
    expect(await read(fromLink(toLink(games)))).toMatchObject({ found: 'secret' });
  });

  it('makes games another chess library accepts, and survives its rewrite', async () => {
    const { games } = await hide(text('second opinion'), { style: 'master' });
    const other = new Chess();
    other.loadPgn(toPgn(games));
    expect(other.history()).toEqual(games[0]!.sans);
    const stripped = new Chess();
    for (const m of other.history()) stripped.move(m);
    expect(await read(parsePgn(stripped.pgn()))).toMatchObject({ found: 'secret', secret: { text: 'second opinion' } });
  });
});
