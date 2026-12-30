/**
 * Turns a chess position into odds for every legal move.
 *
 * Good moves get wide slices, blunders get slivers, and nothing gets zero, so
 * any legal game can be read back. Only integers are used: Math.exp is allowed
 * to differ between browsers, and one differing slice would corrupt a message.
 */
import { VALUE, promotion, to, type Game, type Move, type Position } from './chess.ts';
import { bookMoves } from './openings.ts';

export const STYLES = ['chaos', 'casual', 'club', 'master'] as const;
export type Style = (typeof STYLES)[number];

/** How fast odds fade per centipawn lost, as a fraction of 65536: exp(-1/T). */
const FADE = { casual: 63918 /* T=40 */, club: 59299 /* T=10 */, master: 53656 /* T=5 */ };
const TOP = 4096;
/** Moves this much worse than the best are all equally terrible. */
const CAP = 300;
const BOOK_BONUS = 100;
const MATE = 20000;
/** Replies searched after each candidate move, before settling captures. */
const DEPTH = 2;

const CURVES = Object.fromEntries(Object.entries(FADE).map(([style, r]) => {
  const curve = [TOP];
  // Extra precision in the running value stops rounding from piling up.
  let w = TOP * 65536;
  for (let i = 1; i <= CAP; i++) { w = Math.floor((w * r) / 65536); curve.push(Math.max(1, Math.floor(w / 65536))); }
  return [style, curve];
})) as Record<Exclude<Style, 'chaos'>, number[]>;

const captureOrder = (p: Position, m: Move) => VALUE[p.board[to(m)]! & 7]! * 16 + promotion(m) * 1000 - VALUE[p.board[m & 127]! & 7]!;

/** Follows captures until things calm down, so half-finished trades aren't misjudged. */
function settle(p: Position, alpha: number, beta: number, depth: number): number {
  const stand = p.evaluate();
  if (stand >= beta || depth === 0) return stand >= beta ? beta : Math.max(alpha, stand);
  if (stand > alpha) alpha = stand;
  const us = p.turn;
  const moves = p.pseudoMoves(true).map((m) => [captureOrder(p, m), m] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, m] of moves) {
    p.make(m);
    const s = p.inCheck(us) ? -Infinity : -settle(p, -beta, -alpha, depth - 1);
    p.undo();
    if (s >= beta) return beta;
    if (s > alpha) alpha = s;
  }
  return alpha;
}

function search(p: Position, depth: number, alpha: number, beta: number): number {
  if (depth === 0) return settle(p, alpha, beta, 6);
  const us = p.turn;
  const moves = p.pseudoMoves().map((m) => [captureOrder(p, m), m] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  let any = false;
  for (const [, m] of moves) {
    p.make(m);
    if (p.inCheck(us)) { p.undo(); continue; }
    any = true;
    const s = -search(p, depth - 1, -beta, -alpha);
    p.undo();
    if (s >= beta) return beta;
    if (s > alpha) alpha = s;
  }
  if (!any) return Math.min(beta, Math.max(alpha, p.inCheck() ? -MATE : 0));
  return alpha;
}

/** How many centipawns each legal move gives up against the best one, 0 to CAP. */
export function losses(game: Game): number[] {
  const p = game.pos, book = bookMoves(p.key());
  let best = -Infinity;
  const scores = new Array<number>(game.legal.length);
  // Promising moves first: a high early score lets the hopeless ones be cut short. It can't change the result.
  const quick = game.legal.map((m) => { p.make(m); const s = -settle(p, -MATE, MATE, 2); p.undo(); return s; });
  const order = quick.map((_, i) => i).sort((a, b) => quick[b]! - quick[a]! || a - b);
  for (const i of order) {
    const m = game.legal[i]!;
    p.make(m);
    let s: number;
    if (game.timesSeen(p.key())) s = 0;
    else {
      const floor = best === -Infinity ? -MATE * 2 : best - CAP - BOOK_BONUS;
      s = -search(p, DEPTH, -MATE * 2, -floor);
    }
    p.undo();
    if (book?.has(m)) s += BOOK_BONUS;
    if (s > best) best = s;
    scores[i] = s;
  }
  return scores.map((s) => Math.min(CAP, best - s));
}

/** Slice widths for each move in `game.legal`, given `losses` (unused for chaos). */
export function odds(style: Style, count: number, loss: number[] | undefined): number[] {
  if (style === 'chaos') return new Array<number>(count).fill(1);
  const curve = CURVES[style];
  return loss!.map((l) => curve[l]!);
}
