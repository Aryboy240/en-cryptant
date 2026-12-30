import { BLACK, Game, WHITE, type Color } from './chess.ts';
import { Hider, Reader, toBytes } from './coder.ts';
import { WrongPassphrase, bitSource, inspect, open, seal, type Envelope, type Secret } from './envelope.ts';
import { STYLES, losses, odds, type Style } from './odds.ts';
import { played, type PlayedGame, type Result } from './pgn.ts';

export type Channel = 'both' | 'white' | 'black';
const CHANNELS: Channel[] = ['both', 'white', 'black'];
const carries = (c: Channel, turn: Color) => c === 'both' || (c === 'white') === (turn === WHITE);

/** One slice of the 0-1 line that the needle can land in. */
export interface Slice { san: string; share: number; chosen: boolean }
export interface Ply {
  san: string;
  /** Slices in legal-move order, so they line up with the needle. */
  slices: Slice[];
  needle: number;
  /** Message bits this move is worth: -log2 of its share. */
  bits: number;
  /** How much of the message a reader could have by now, 0 to 1. */
  delivered: number;
}

/**
 * Carries one sealed message, a move at a time. Ask it to choose whenever it is
 * the carrier's turn. It never minds what the other side plays.
 */
export class Courier {
  readonly total: number;
  private hider: Hider;
  private style: Style;

  constructor(sealed: Uint8Array, style: Style) {
    this.total = sealed.length * 8;
    this.style = style;
    this.hider = new Hider(bitSource(sealed));
  }

  static async for(secret: Secret, style: Style, passphrase = '', nonce?: number) {
    return new Courier(await seal(secret, passphrase, nonce), style);
  }

  get delivered() { return Math.min(1, this.hider.settled / this.total); }
  get done() { return this.hider.settled >= this.total; }

  play(game: Game): Ply {
    const weights = odds(this.style, game.legal.length, this.style === 'chaos' ? undefined : losses(game));
    const total = weights.reduce((a, b) => a + b, 0), needle = this.hider.needle;
    const i = this.hider.choose(weights), legal = game.legal;
    const slices = legal.map((m, k) => ({ san: game.pos.san(m, legal), share: weights[k]! / total, chosen: k === i }));
    game.play(legal[i]!);
    return { san: slices[i]!.san, slices, needle, bits: -Math.log2(slices[i]!.share), delivered: this.delivered };
  }
}

export interface Hidden { games: PlayedGame[]; plies: Ply[][]; bytes: number }
export interface HideOptions { style?: Style; passphrase?: string; nonce?: number; onProgress?: (delivered: number) => void }

const HOPELESS = 700, LONG = 240;

/** Turns a secret into one or more complete-looking games. */
export async function hide(secret: Secret, { style = 'club', passphrase = '', nonce, onProgress }: HideOptions = {}): Promise<Hidden> {
  const sealed = await seal(secret, passphrase, nonce), courier = new Courier(sealed, style);
  const games: PlayedGame[] = [], plies: Ply[][] = [];
  while (!courier.done) {
    const game = new Game(), trace: Ply[] = [], hopeless = [0, 0];
    let result: Result | undefined;
    while (!courier.done && !result) {
      trace.push(courier.play(game));
      result = finished(game);
      if (result || style === 'chaos') continue;
      // Real players resign lost games and agree draws. Ending early costs nothing.
      const side = game.pos.turn;
      hopeless[side] = game.pos.evaluate() < -HOPELESS ? hopeless[side]! + 1 : 0;
      if (hopeless[side]! >= 3) result = side === WHITE ? '0-1' : '1-0';
      else if (game.moves.length >= LONG) result = '1/2-1/2';
    }
    games.push(played(game, result ?? adjudicate(game)));
    plies.push(trace);
    onProgress?.(courier.delivered);
  }
  return { games, plies, bytes: sealed.length };
}

export function finished(game: Game): Result | undefined {
  const end = game.ending();
  if (!end) return undefined;
  return end !== 'checkmate' ? '1/2-1/2' : game.pos.turn === WHITE ? '0-1' : '1-0';
}

function adjudicate(game: Game): Result {
  const white = game.pos.evaluate() * (game.pos.turn === BLACK ? -1 : 1);
  return Math.abs(white) < 250 ? '1/2-1/2' : white > 0 ? '1-0' : '0-1';
}

export type Reading =
  | { found: 'secret'; secret: Secret; style: Style; channel: Channel; locked: boolean }
  /** Something shaped exactly like a locked message. `tried` means the passphrase given didn't fit. */
  | { found: 'locked'; tried: boolean }
  | { found: 'nothing'; bits: number; noise: Uint8Array };

/**
 * Reads a message back out of finished games. Nothing needs to be known about
 * how it was hidden: every style and channel is tried until one checks out.
 */
export async function read(games: Game[], passphrase = '', onProgress?: (done: number) => void): Promise<Reading> {
  const plies = games.reduce((n, g) => n + g.moves.length, 0);
  let maybeLocked = false, tried = false, last: Reader | undefined;

  for (const styles of [STYLES.slice(0, 1), STYLES.slice(1)]) {
    const attempts = styles.flatMap((style) => CHANNELS.map((channel) => ({ style, channel, reader: new Reader(), before: 0 })));
    let seen = 0;
    for (const source of games) {
      const g = new Game();
      for (const m of source.moves) {
        const i = g.legal.indexOf(m), loss = styles[0] === 'chaos' ? undefined : losses(g);
        const weights = Object.fromEntries(styles.map((s) => [s, odds(s, g.legal.length, loss)]));
        for (const a of attempts) {
          if (!carries(a.channel, g.pos.turn)) continue;
          a.before = a.reader.settled;
          a.reader.see(weights[a.style]!, i);
        }
        g.play(m);
        if (loss && ++seen % 10 === 0) onProgress?.(seen / plies);
      }
    }
    last = attempts.find((a) => a.style === 'club' && a.channel === 'both')?.reader ?? last;

    const candidates = attempts.flatMap((a) => {
      const env = inspect(toBytes(a.reader.bits));
      // A hider stops on the very move that completes the message, which rules out almost everything else.
      return env ? [{ ...a, env, exact: env.bits > a.before }] : [];
    }).sort((a, b) => Number(b.exact) - Number(a.exact));

    for (const c of candidates) {
      if (c.env.locked && !passphrase) { maybeLocked ||= c.exact; continue; }
      const secret = await attempt(c.env, passphrase);
      if (secret === 'refused') { if (c.exact) maybeLocked = tried = true; continue; }
      if (secret) return { found: 'secret', secret, style: c.style, channel: c.channel, locked: c.env.locked };
    }
  }
  if (maybeLocked) return { found: 'locked', tried };
  return { found: 'nothing', bits: last!.bits.length, noise: toBytes(last!.bits) };
}

async function attempt(env: Envelope, passphrase: string): Promise<Secret | undefined | 'refused'> {
  try { return await open(env, passphrase); } catch (e) { if (e instanceof WrongPassphrase) return 'refused'; throw e; }
}
