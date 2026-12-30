/**
 * Arithmetic coding, run backwards.
 *
 * Normally an arithmetic encoder turns likely symbols into few bits. Here the
 * roles are swapped: `Hider` feeds message bits to the *decoder*, which hands
 * back moves that look sampled from the odds. `Reader` is the *encoder*: give
 * it the moves and the message bits fall out.
 *
 * Integer coder after Witten, Neal & Cleary (1987).
 */
const FULL = 2 ** 32, HALF = 2 ** 31, QUARTER = 2 ** 30;

class Interval {
  low = 0;
  high = FULL - 1;
  /** Bits that are owed but whose value isn't settled yet. */
  pending = 0;
  /** Bits a reader can be certain of so far. */
  settled = 0;

  protected narrow(weights: number[], i: number) {
    let before = 0, total = 0;
    for (let k = 0; k < weights.length; k++) { if (k < i) before += weights[k]!; total += weights[k]!; }
    const range = this.high - this.low + 1, base = this.low;
    this.low = base + Math.floor((range * before) / total);
    this.high = base + Math.floor((range * (before + weights[i]!)) / total) - 1;
    for (;;) {
      if (this.high < HALF) this.settle(0);
      else if (this.low >= HALF) { this.settle(1); this.shift(HALF); }
      else if (this.low >= QUARTER && this.high < HALF + QUARTER) { this.pending++; this.shift(QUARTER); }
      else break;
      this.low *= 2;
      this.high = this.high * 2 + 1;
      this.next();
    }
  }

  protected settle(_bit: number) { this.settled += 1 + this.pending; this.pending = 0; }
  protected shift(by: number) { this.low -= by; this.high -= by; }
  protected next() {}
}

export class Hider extends Interval {
  private value = 0;
  private bit: () => number;

  /** `bit` must never run out: supply padding after the message. */
  constructor(bit: () => number) {
    super();
    this.bit = bit;
    for (let i = 0; i < 32; i++) this.value = this.value * 2 + bit();
  }

  /** Where the message currently points, from 0 to 1. The move whose slice it lands in is played. */
  get needle() { return (this.value - this.low) / (this.high - this.low + 1); }

  choose(weights: number[]): number {
    let total = 0;
    for (const w of weights) total += w;
    const range = this.high - this.low + 1;
    let before = 0, i = 0;
    for (; i < weights.length - 1; i++) {
      before += weights[i]!;
      if (this.value < this.low + Math.floor((range * before) / total)) break;
    }
    this.narrow(weights, i);
    return i;
  }

  protected override shift(by: number) { super.shift(by); this.value -= by; }
  protected override next() { this.value = this.value * 2 + this.bit(); }
}

export class Reader extends Interval {
  bits: number[] = [];

  see(weights: number[], i: number) { this.narrow(weights, i); }

  protected override settle(bit: number) {
    this.bits.push(bit);
    for (; this.pending > 0; this.pending--) { this.bits.push(1 - bit); this.settled++; }
    this.settled++;
  }

  /** Enough extra bits to pin down everything seen so far. */
  finish(): number[] {
    this.pending++;
    this.settle(this.low < QUARTER ? 0 : 1);
    return this.bits;
  }
}

export const toBits = (bytes: Uint8Array) => Array.from(bytes, (b) => [7, 6, 5, 4, 3, 2, 1, 0].map((i) => (b >> i) & 1)).flat();

export function toBytes(bits: number[]): Uint8Array {
  const out = new Uint8Array(bits.length >> 3);
  for (let i = 0; i < out.length * 8; i++) out[i >> 3] = (out[i >> 3]! << 1) | bits[i]!;
  return out;
}
