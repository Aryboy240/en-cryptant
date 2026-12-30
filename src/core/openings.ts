import { Game, type Move } from './chess.ts';

/** Well-known opening lines. They nudge the odds, so games start like games do. */
export const OPENINGS: [name: string, line: string][] = [
  ['Ruy Lopez', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6'],
  ['Italian Game', 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O O-O'],
  ['Two Knights Defence', 'e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Be7 O-O O-O'],
  ['Scotch Game', 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nxc6 bxc6'],
  ['Four Knights Game', 'e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5 Bb4 O-O O-O'],
  ['Petrov Defence', 'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4 d4 d5'],
  ['Philidor Defence', 'e4 e5 Nf3 d6 d4 exd4 Nxd4 Nf6 Nc3 Be7'],
  ['Vienna Game', 'e4 e5 Nc3 Nf6 Bc4 Nc6 d3 Bc5'],
  ["King's Gambit", 'e4 e5 f4 exf4 Nf3 d6 d4 g5'],
  ['Sicilian Defence: Najdorf', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5'],
  ['Sicilian Defence: Dragon', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7'],
  ['Sicilian Defence: Sveshnikov', 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5 Ndb5 d6'],
  ['Sicilian Defence: Taimanov', 'e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6 Nc3 Qc7'],
  ['Sicilian Defence: Alapin', 'e4 c5 c3 d5 exd5 Qxd5 d4 Nf6'],
  ['Sicilian Defence: Closed', 'e4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7 d3 d6'],
  ['French Defence: Advance', 'e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6'],
  ['French Defence: Winawer', 'e4 e6 d4 d5 Nc3 Bb4 e5 c5 a3 Bxc3+ bxc3 Ne7'],
  ['French Defence: Classical', 'e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7 e5 Nfd7'],
  ['Caro-Kann Defence: Advance', 'e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5'],
  ['Caro-Kann Defence: Classical', 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6'],
  ['Scandinavian Defence', 'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3 c6'],
  ['Pirc Defence', 'e4 d6 d4 Nf6 Nc3 g6 Nf3 Bg7 Be2 O-O'],
  ["Alekhine's Defence", 'e4 Nf6 e5 Nd5 d4 d6 Nf3 Bg4'],
  ["Queen's Gambit Declined", 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 h6'],
  ["Queen's Gambit Accepted", 'd4 d5 c4 dxc4 Nf3 Nf6 e3 e6 Bxc4 c5'],
  ['Slav Defence', 'd4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5'],
  ['Semi-Slav Defence', 'd4 d5 c4 c6 Nf3 Nf6 Nc3 e6 e3 Nbd7'],
  ['London System', 'd4 d5 Bf4 Nf6 e3 c5 c3 Nc6 Nd2 e6 Ngf3 Bd6'],
  ["King's Indian Defence", 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5'],
  ['Grünfeld Defence', 'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3 Bg7'],
  ['Nimzo-Indian Defence', 'd4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3 d5'],
  ["Queen's Indian Defence", 'd4 Nf6 c4 e6 Nf3 b6 g3 Ba6 b3 Bb4+'],
  ['Catalan Opening', 'd4 Nf6 c4 e6 g3 d5 Bg2 Be7 Nf3 O-O'],
  ['Benoni Defence', 'd4 Nf6 c4 c5 d5 e6 Nc3 exd5 cxd5 d6'],
  ['Dutch Defence', 'd4 f5 g3 Nf6 Bg2 e6 Nf3 Be7 O-O O-O'],
  ['English Opening', 'c4 e5 Nc3 Nf6 Nf3 Nc6 g3 d5 cxd5 Nxd5'],
  ['English Opening: Symmetrical', 'c4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7 Nf3 Nf6'],
  ['Réti Opening', 'Nf3 d5 c4 e6 g3 Nf6 Bg2 Be7 O-O O-O'],
  ["King's Indian Attack", 'Nf3 Nf6 g3 g6 Bg2 Bg7 O-O O-O d3 d6'],
];

let book: Map<string, Set<Move>> | undefined;

/** Book moves for a position, or nothing once the game leaves known lines. */
export function bookMoves(key: string): Set<Move> | undefined {
  if (!book) {
    book = new Map();
    for (const [name, line] of OPENINGS) {
      const g = new Game();
      for (const san of line.split(' ')) {
        const k = g.pos.key(), m = g.pos.parseSan(san, g.legal);
        if (m === undefined) throw new Error(`Bad book move ${san} in ${name}`);
        if (!book.has(k)) book.set(k, new Set());
        book.get(k)!.add(m);
        g.play(m);
      }
    }
  }
  return book.get(key);
}

/** The opening whose line the game followed furthest. */
export function openingName(sans: string[]): string | undefined {
  let best = 0, name: string | undefined;
  for (const [n, line] of OPENINGS) {
    const l = line.split(' ');
    let i = 0;
    while (i < l.length && l[i] === sans[i]) i++;
    if (i > best) { best = i; name = n; }
  }
  if (best >= 3) return name;
  return { e4: "King's Pawn Game", d4: "Queen's Pawn Game" }[sans[0] ?? ''];
}
