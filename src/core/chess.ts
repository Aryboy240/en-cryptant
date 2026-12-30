/**
 * A small, dependency-free chess rules engine on a 0x88 board.
 *
 * Everything in here is integer-only and deterministic. That matters more than
 * usual: the sender and the receiver must agree on every move list and every
 * score, on any machine, or the hidden message falls apart.
 */

export const WHITE = 0;
export const BLACK = 1;
export type Color = 0 | 1;

export const P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6;
/** Black pieces are the white codes plus this flag. */
export const BLACK_FLAG = 8;

const LETTERS = ' PNBRQK';
const EP = 1, CASTLE = 2, DOUBLE = 3;

/** A move packed in an int: from | to << 7 | promotion << 14 | flag << 17 */
export type Move = number;
export const from = (m: Move) => m & 127;
export const to = (m: Move) => (m >> 7) & 127;
export const promotion = (m: Move) => (m >> 14) & 7;
const flag = (m: Move) => m >> 17;
const pack = (f: number, t: number, promo = 0, fl = 0): Move => f | (t << 7) | (promo << 14) | (fl << 17);

export const squareName = (s: number) => 'abcdefgh'[s & 7]! + ((s >> 4) + 1);
export const parseSquare = (s: string) => s.charCodeAt(0) - 97 + ((s.charCodeAt(1) - 49) << 4);

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const KNIGHT = [31, 33, 14, 18, -31, -33, -14, -18];
const DIAG = [15, 17, -15, -17];
const LINE = [1, -1, 16, -16];
const ALL = [...DIAG, ...LINE];

/** Castling rights lost when a piece leaves or lands on a square. */
const RIGHTS = new Uint8Array(128).fill(15);
RIGHTS[0x04] = 12; RIGHTS[0x07] = 14; RIGHTS[0x00] = 13;
RIGHTS[0x74] = 3; RIGHTS[0x77] = 11; RIGHTS[0x70] = 7;

export const VALUE = [0, 100, 320, 330, 500, 900, 0];

/*
 * Piece-square tables from Tomasz Michniewski's "Simplified Evaluation
 * Function", written from white's side with rank 8 on top.
 */
const TABLES: number[][] = [
  [],
  [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30,
    -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30,
    -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10,
    -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10,
    -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
  [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10,
    -5, 0, 5, 5, 5, 5, 0, -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10,
    -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
  [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10,
    20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
];
const KING_ENDGAME = [-50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30, -30, -10, 20, 30, 30, 20, -10, -30,
  -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30,
  -30, -30, 0, 0, 0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50];

/** SCORE[piece << 7 | square]: material plus placement, positive for white. */
const SCORE = new Int32Array(16 * 128);
const KING_EG = new Int32Array(2 * 128);
for (let s = 0; s < 128; s++) {
  if (s & 0x88) continue;
  const white = (7 - (s >> 4)) * 8 + (s & 7), black = (s >> 4) * 8 + (s & 7);
  for (let p = P; p <= K; p++) {
    SCORE[(p << 7) | s] = VALUE[p]! + TABLES[p]![white]!;
    SCORE[((p | BLACK_FLAG) << 7) | s] = -(VALUE[p]! + TABLES[p]![black]!);
  }
  KING_EG[s] = KING_ENDGAME[white]!;
  KING_EG[128 + s] = -KING_ENDGAME[black]!;
}

interface Undo { move: Move; captured: number; castling: number; ep: number; half: number; score: number; pieces: number }

export class Position {
  board = new Uint8Array(128);
  turn: Color = WHITE;
  /** Bits: 1 white short, 2 white long, 4 black short, 8 black long. */
  castling = 0;
  ep = -1;
  half = 0;
  full = 1;
  kings: [number, number] = [0, 0];
  private score = 0;
  /** Non-pawn material on the board, used to spot endgames. */
  private pieces = 0;
  private stack: Undo[] = [];

  constructor(fen = START_FEN) {
    const [rows, turn, castling, ep, half, full] = fen.split(' ');
    rows!.split('/').forEach((row, i) => {
      let s = (7 - i) << 4;
      for (const c of row) {
        if (c >= '1' && c <= '8') { s += Number(c); continue; }
        const type = LETTERS.indexOf(c.toUpperCase());
        const piece = c === c.toUpperCase() ? type : type | BLACK_FLAG;
        this.board[s] = piece;
        this.score += SCORE[(piece << 7) | s]!;
        if (type === K) this.kings[piece >> 3] = s;
        else if (type !== P) this.pieces += VALUE[type]!;
        s++;
      }
    });
    this.turn = turn === 'b' ? BLACK : WHITE;
    for (const c of castling ?? '-') this.castling |= { K: 1, Q: 2, k: 4, q: 8 }[c] ?? 0;
    this.ep = ep && ep !== '-' ? parseSquare(ep) : -1;
    this.half = Number(half ?? 0);
    this.full = Number(full ?? 1);
  }

  fen(): string {
    const rows: string[] = [];
    for (let r = 7; r >= 0; r--) {
      let row = '', gap = 0;
      for (let f = 0; f < 8; f++) {
        const p = this.board[(r << 4) | f]!;
        if (!p) { gap++; continue; }
        if (gap) { row += gap; gap = 0; }
        row += p & BLACK_FLAG ? LETTERS[p & 7]!.toLowerCase() : LETTERS[p];
      }
      rows.push(row + (gap || ''));
    }
    const rights = 'KQkq'.split('').filter((_, i) => this.castling & (1 << i)).join('') || '-';
    return `${rows.join('/')} ${this.turn ? 'b' : 'w'} ${rights} ${this.ep < 0 ? '-' : squareName(this.ep)} ${this.half} ${this.full}`;
  }

  /** Identity for repetition checks: ignores clocks and en passant squares nobody can use. */
  key(): string {
    let s = '';
    for (let i = 0; i < 120; i += 8) for (const end = i + 8; i < end; i++) s += String.fromCharCode(65 + this.board[i]!);
    let ep = '';
    if (this.ep >= 0 && this.legalMoves().some((m) => flag(m) === EP)) ep = squareName(this.ep);
    return s + this.turn + this.castling + ep;
  }

  attacked(s: number, by: Color): boolean {
    const b = this.board, side = by << 3;
    const back = by === WHITE ? -16 : 16;
    if (!((s + back - 1) & 0x88) && b[s + back - 1] === (P | side)) return true;
    if (!((s + back + 1) & 0x88) && b[s + back + 1] === (P | side)) return true;
    for (const d of KNIGHT) if (!((s + d) & 0x88) && b[s + d] === (N | side)) return true;
    for (let i = 0; i < 8; i++) {
      const d = ALL[i]!, slider = i < 4 ? B : R;
      for (let t = s + d, first = true; !(t & 0x88); t += d, first = false) {
        const p = b[t]!;
        if (!p) continue;
        if (p >> 3 === by) {
          const type = p & 7;
          if (type === Q || type === slider || (first && type === K)) return true;
        }
        break;
      }
    }
    return false;
  }

  inCheck(c: Color = this.turn): boolean {
    return this.attacked(this.kings[c], (c ^ 1) as Color);
  }

  /** Moves that obey piece movement but may leave the king in check. */
  pseudoMoves(capturesOnly = false): Move[] {
    const out: Move[] = [], b = this.board, us = this.turn;
    for (let s = 0; s < 120; s++) {
      if (s & 0x88) { s += 7; continue; }
      const p = b[s]!;
      if (!p || p >> 3 !== us) continue;
      const type = p & 7;
      if (type === P) {
        const up = us === WHITE ? 16 : -16, last = us === WHITE ? 7 : 0, home = us === WHITE ? 1 : 6;
        const add = (t: number, fl = 0) => {
          if (t >> 4 === last) for (const promo of [Q, R, B, N]) out.push(pack(s, t, promo));
          else out.push(pack(s, t, 0, fl));
        };
        const t = s + up;
        if (!b[t] && (!capturesOnly || t >> 4 === last)) {
          add(t);
          if (!capturesOnly && s >> 4 === home && !b[t + up]) out.push(pack(s, t + up, 0, DOUBLE));
        }
        for (const d of [up - 1, up + 1]) {
          const c = s + d;
          if (c & 0x88) continue;
          if (b[c] && b[c]! >> 3 !== us) add(c);
          else if (c === this.ep) add(c, EP);
        }
        continue;
      }
      const steps = type === N ? KNIGHT : type === B ? DIAG : type === R ? LINE : ALL;
      for (const d of steps) {
        for (let t = s + d; !(t & 0x88); t += d) {
          const q = b[t]!;
          if (q) { if (q >> 3 !== us) out.push(pack(s, t)); break; }
          if (!capturesOnly) out.push(pack(s, t));
          if (type === N || type === K) break;
        }
      }
      if (type === K && !capturesOnly) {
        const rights = us === WHITE ? this.castling & 3 : this.castling >> 2;
        const them = (us ^ 1) as Color;
        if (rights && !this.attacked(s, them)) {
          if (rights & 1 && !b[s + 1] && !b[s + 2] && !this.attacked(s + 1, them)) out.push(pack(s, s + 2, 0, CASTLE));
          if (rights & 2 && !b[s - 1] && !b[s - 2] && !b[s - 3] && !this.attacked(s - 1, them)) out.push(pack(s, s - 2, 0, CASTLE));
        }
      }
    }
    return out;
  }

  /** All legal moves in a fixed order: by from-square, to-square, then promotion. */
  legalMoves(): Move[] {
    const us = this.turn;
    return this.pseudoMoves().filter((m) => {
      this.make(m);
      const ok = !this.inCheck(us);
      this.undo();
      return ok;
    }).sort((a, b) => from(a) - from(b) || to(a) - to(b) || promotion(a) - promotion(b));
  }

  private put(s: number, p: number) { this.board[s] = p; this.score += SCORE[(p << 7) | s]!; }
  private clear(s: number) { this.score -= SCORE[(this.board[s]! << 7) | s]!; this.board[s] = 0; }

  make(m: Move) {
    const f = from(m), t = to(m), fl = flag(m), us = this.turn, piece = this.board[f]!;
    const hit = fl === EP ? t + (us === WHITE ? -16 : 16) : t;
    const captured = this.board[hit]!;
    this.stack.push({ move: m, captured, castling: this.castling, ep: this.ep, half: this.half, score: this.score, pieces: this.pieces });
    if (captured) { this.clear(hit); if ((captured & 7) !== P) this.pieces -= VALUE[captured & 7]!; }
    this.clear(f);
    const promo = promotion(m);
    this.put(t, promo ? promo | (us << 3) : piece);
    if (promo) this.pieces += VALUE[promo]!;
    if (fl === CASTLE) {
      const rook = t > f ? f + 3 : f - 4;
      const r = this.board[rook]!;
      this.clear(rook);
      this.put((f + t) >> 1, r);
    }
    if ((piece & 7) === K) this.kings[us] = t;
    this.castling &= RIGHTS[f]! & RIGHTS[t]!;
    this.ep = fl === DOUBLE ? (f + t) >> 1 : -1;
    this.half = captured || (piece & 7) === P ? 0 : this.half + 1;
    if (us === BLACK) this.full++;
    this.turn = (us ^ 1) as Color;
  }

  undo() {
    const u = this.stack.pop()!, m = u.move, f = from(m), t = to(m), fl = flag(m);
    this.turn = (this.turn ^ 1) as Color;
    const us = this.turn;
    if (us === BLACK) this.full--;
    const piece = promotion(m) ? P | (us << 3) : this.board[t]!;
    this.board[t] = 0;
    this.board[f] = piece;
    if (u.captured) this.board[fl === EP ? t + (us === WHITE ? -16 : 16) : t] = u.captured;
    if (fl === CASTLE) {
      const rook = t > f ? f + 3 : f - 4, mid = (f + t) >> 1;
      this.board[rook] = this.board[mid]!;
      this.board[mid] = 0;
    }
    if ((piece & 7) === K) this.kings[us] = f;
    this.castling = u.castling; this.ep = u.ep; this.half = u.half; this.score = u.score; this.pieces = u.pieces;
  }

  /** Static evaluation in centipawns from the side to move's point of view. */
  evaluate(): number {
    let s = this.score;
    if (this.pieces <= 2600) {
      const [w, b] = this.kings;
      s += KING_EG[w]! - SCORE[(K << 7) | w]! + KING_EG[128 + b]! - SCORE[((K | BLACK_FLAG) << 7) | b]!;
    }
    return this.turn === WHITE ? s : -s;
  }

  isCapture(m: Move) { return this.board[to(m)] !== 0 || flag(m) === EP; }

  insufficientMaterial(): boolean {
    let minors = 0;
    for (let s = 0; s < 120; s++) {
      if (s & 0x88) { s += 7; continue; }
      const type = this.board[s]! & 7;
      if (type === P || type === R || type === Q) return false;
      if (type === N || type === B) minors++;
    }
    return minors < 2;
  }

  san(m: Move, legal = this.legalMoves()): string {
    const f = from(m), t = to(m), type = this.board[f]! & 7;
    let s: string;
    if (flag(m) === CASTLE) s = t > f ? 'O-O' : 'O-O-O';
    else {
      const x = this.isCapture(m) ? 'x' : '';
      if (type === P) s = (x ? 'abcdefgh'[f & 7] + x : '') + squareName(t);
      else {
        const rivals = legal.filter((o) => o !== m && to(o) === t && this.board[from(o)] === this.board[f]);
        let tag = '';
        if (rivals.length) {
          const file = rivals.some((o) => (from(o) & 7) === (f & 7)), rank = rivals.some((o) => from(o) >> 4 === f >> 4);
          tag = !file ? squareName(f)[0]! : !rank ? squareName(f)[1]! : squareName(f);
        }
        s = LETTERS[type] + tag + x + squareName(t);
      }
      if (promotion(m)) s += '=' + LETTERS[promotion(m)];
    }
    this.make(m);
    if (this.inCheck()) s += this.legalMoves().length ? '+' : '#';
    this.undo();
    return s;
  }

  /** Reads SAN leniently: check marks, "0-0", "e8Q" and extra disambiguation are all fine. */
  parseSan(text: string, legal = this.legalMoves()): Move | undefined {
    const s = text.replace(/[+#!?]+$/g, '').replace(/0/g, 'O');
    if (s === 'O-O' || s === 'O-O-O') {
      return legal.find((m) => flag(m) === CASTLE && to(m) > from(m) === (s === 'O-O'));
    }
    const g = /^([NBRQK])?([a-h])?([1-8])?x?([a-h][1-8])=?([NBRQ])?$/.exec(s);
    if (!g) return undefined;
    const type = g[1] ? LETTERS.indexOf(g[1]) : P, target = parseSquare(g[4]!), promo = g[5] ? LETTERS.indexOf(g[5]) : 0;
    const hits = legal.filter((m) => to(m) === target && (this.board[from(m)]! & 7) === type && promotion(m) === promo
      && (!g[2] || squareName(from(m))[0] === g[2]) && (!g[3] || squareName(from(m))[1] === g[3]));
    return hits.length === 1 ? hits[0] : undefined;
  }

  uci(m: Move): string {
    return squareName(from(m)) + squareName(to(m)) + (promotion(m) ? LETTERS[promotion(m)]!.toLowerCase() : '');
  }
}

export type Ending = 'checkmate' | 'stalemate' | 'fifty-move rule' | 'threefold repetition' | 'insufficient material';

/** A game in progress: a position plus the history needed for draws and notation. */
export class Game {
  pos = new Position();
  moves: Move[] = [];
  sans: string[] = [];
  private seen = new Map<string, number>([[this.pos.key(), 1]]);
  legal: Move[] = this.pos.legalMoves();

  play(m: Move) {
    this.sans.push(this.pos.san(m, this.legal));
    this.pos.make(m);
    this.moves.push(m);
    const k = this.pos.key();
    this.seen.set(k, (this.seen.get(k) ?? 0) + 1);
    this.legal = this.pos.legalMoves();
  }

  /** How often a position has already appeared in this game. */
  timesSeen(key: string) { return this.seen.get(key) ?? 0; }

  ending(): Ending | undefined {
    if (!this.legal.length) return this.pos.inCheck() ? 'checkmate' : 'stalemate';
    if (this.pos.insufficientMaterial()) return 'insufficient material';
    if (this.pos.half >= 100) return 'fifty-move rule';
    if (this.timesSeen(this.pos.key()) >= 3) return 'threefold repetition';
    return undefined;
  }
}
