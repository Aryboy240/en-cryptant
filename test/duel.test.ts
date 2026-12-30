import { describe, expect, it } from 'vitest';
import { Game, WHITE } from '../src/core/chess.ts';
import { parsePgn, played, toPgn } from '../src/core/pgn.ts';
import { Courier, read } from '../src/core/stego.ts';

const text = (t: string) => ({ type: 'text' as const, text: t });
const rng = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

describe('duel', () => {
  it.each(['white', 'black'] as const)('hides in %s\'s moves only, whatever the opponent does, even after delivery', async (channel) => {
    const r = rng(channel.length * 7), courier = await Courier.for(text('you are playing my secret'), 'club');
    const games = [];
    let game = new Game();
    for (let extra = 0; extra < 6;) {
      const mine = (channel === 'white') === (game.pos.turn === WHITE);
      if (mine) { if (courier.done) extra++; courier.play(game); } else game.play(game.legal[Math.floor(r() * game.legal.length)]!);
      if (game.ending()) { games.push(played(game, '*')); game = new Game(); }
    }
    if (game.moves.length) games.push(played(game, '*'));
    expect(await read(parsePgn(toPgn(games)))).toMatchObject({ found: 'secret', channel, secret: { text: 'you are playing my secret' } });
  });
});
