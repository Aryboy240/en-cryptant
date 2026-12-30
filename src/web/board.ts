import { from, squareName, to, type Move, type Position } from '../core/chess.ts';
import { pieceSvg } from './pieces.ts';

const NAMES = ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];

/** A printed-diagram chessboard. Squares call `onPick` while `playable` is on. */
export class Board {
  readonly el = document.createElement('div');
  private squares = new Map<number, HTMLButtonElement>();
  private pieces = new Map<number, HTMLElement>();
  private layer = document.createElement('div');
  private flipped = false;

  private onPick?: (square: number) => void;

  constructor(host: HTMLElement, onPick?: (square: number) => void) {
    this.onPick = onPick;
    this.el.className = 'board';
    this.layer.className = 'pieces';
    host.append(this.el);
    this.build();
  }

  private live = false;
  /** Turns clicking on or off. */
  set playable(on: boolean) { this.live = on; for (const b of this.squares.values()) b.disabled = !on; }

  private build() {
    this.el.replaceChildren();
    this.squares.clear();
    for (let i = 0; i < 64; i++) {
      const row = i >> 3, col = i & 7;
      const s = this.flipped ? (row << 4) | (7 - col) : ((7 - row) << 4) | col;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = ((s >> 4) + s) & 1 ? 'sq' : 'sq hatch';
      const label = (className: string, text: string) => b.append(Object.assign(document.createElement('i'), { className, textContent: text }));
      if (col === 0) label('rank', squareName(s)[1]!);
      if (row === 7) label('file', squareName(s)[0]!);
      b.disabled = !this.live;
      b.addEventListener('click', () => this.onPick?.(s));
      this.squares.set(s, b);
      this.el.append(b);
    }
    this.el.append(this.layer);
  }

  flip(flipped: boolean) {
    if (flipped === this.flipped) return;
    this.flipped = flipped;
    this.build();
    for (const [s, el] of this.pieces) this.place(el, s);
  }

  private place(el: HTMLElement, s: number) {
    const col = this.flipped ? 7 - (s & 7) : s & 7, row = this.flipped ? s >> 4 : 7 - (s >> 4);
    el.style.transform = `translate(${col * 100}%, ${row * 100}%)`;
  }

  /** Shows a position. Give it the move that led there to slide the piece. */
  show(pos: Position, last?: Move) {
    if (last !== undefined) {
      const el = this.pieces.get(from(last));
      if (el && pos.board[to(last)]) {
        this.pieces.get(to(last))?.remove();
        this.pieces.delete(from(last));
        this.pieces.set(to(last), el);
        this.place(el, to(last));
      }
    }
    for (const [s, b] of this.squares) {
      const p = pos.board[s]!;
      let el = this.pieces.get(s);
      if (el && el.dataset.piece !== String(p)) { el.remove(); this.pieces.delete(s); el = undefined; }
      if (p && !el) {
        el = document.createElement('div');
        el.dataset.piece = String(p);
        el.innerHTML = pieceSvg(p);
        this.place(el, s);
        this.layer.append(el);
        this.pieces.set(s, el);
      }
      b.classList.toggle('last', last !== undefined && (s === from(last) || s === to(last)));
      b.ariaLabel = squareName(s) + (p ? `, ${p & 8 ? 'black' : 'white'} ${NAMES[p & 7]}` : '');
    }
  }

  mark(selected?: number, targets: number[] = []) {
    for (const [s, b] of this.squares) {
      b.classList.toggle('selected', s === selected);
      b.classList.toggle('target', targets.includes(s));
    }
  }
}
