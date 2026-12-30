import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { Game, Position } from '../src/core/chess.ts';

function perft(p: Position, depth: number): number {
  const moves = p.legalMoves();
  if (depth === 1) return moves.length;
  let n = 0;
  for (const m of moves) { p.make(m); n += perft(p, depth - 1); p.undo(); }
  return n;
}

// Published node counts: https://www.chessprogramming.org/Perft_Results
describe('move generator matches published perft counts', () => {
  it.each([
    ['start position', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 4, 197281],
    ['Kiwipete', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 3, 97862],
    ['position 3', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 5, 674624],
    ['position 4', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 4, 422333],
    ['position 5', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 3, 62379],
  ])('%s', (_name, fen, depth, nodes) => {
    expect(perft(new Position(fen), depth)).toBe(nodes);
  });
});

describe('agrees with chess.js on random games', () => {
  it('has the same legal moves, notation and endings', () => {
    let seed = 7;
    const rand = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let g = 0; g < 25; g++) {
      const ours = new Game(), theirs = new Chess();
      while (!ours.ending() && ours.moves.length < 200) {
        const sans = ours.legal.map((m) => ours.pos.san(m, ours.legal));
        expect([...sans].sort()).toEqual(theirs.moves().sort());
        const i = rand(sans.length);
        expect(ours.pos.parseSan(sans[i]!)).toBe(ours.legal[i]);
        ours.play(ours.legal[i]!);
        theirs.move(sans[i]!);
      }
      expect(ours.ending() === 'checkmate').toBe(theirs.isCheckmate());
      expect(ours.ending() === 'stalemate').toBe(theirs.isStalemate());
    }
  });

  it('restores every field on undo', () => {
    const p = new Position('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
    const fen = p.fen(), score = p.evaluate();
    for (const m of p.legalMoves()) { p.make(m); p.undo(); expect(p.fen()).toBe(fen); expect(p.evaluate()).toBe(score); }
  });
});
