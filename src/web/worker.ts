import { Game } from '../core/chess.ts';
import type { Secret } from '../core/envelope.ts';
import type { Style } from '../core/odds.ts';
import { replay } from '../core/pgn.ts';
import { Courier, hide, read } from '../core/stego.ts';

let courier: Courier | undefined;

const ops = {
  hide: (secret: Secret, style: Style, passphrase: string, onProgress: (n: number) => void) => hide(secret, { style, passphrase, onProgress }),
  read: (games: string[][], passphrase: string, onProgress: (n: number) => void) => read(games.map((g) => replay(g)), passphrase, onProgress),
  duel: async (secret: Secret, style: Style, passphrase: string) => { courier = await Courier.for(secret, style, passphrase); },
  reply: async (ucis: string[]) => {
    const game: Game = replay(ucis);
    const ply = courier!.play(game);
    return { uci: game.pos.uci(game.moves.at(-1)!), ply, done: courier!.done };
  },
};
export type Ops = typeof ops;

self.addEventListener('message', async ({ data: { id, op, args } }) => {
  try {
    const fn = ops[op as keyof Ops] as (...a: unknown[]) => Promise<unknown>;
    self.postMessage({ id, value: await fn(...args, (n: number) => self.postMessage({ id, progress: n })) });
  } catch (e) {
    self.postMessage({ id, error: e instanceof Error ? e.message : String(e) });
  }
});
