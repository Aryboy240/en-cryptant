/**
 * Squeezes short text, where deflate usually makes things bigger.
 *
 * It predicts each byte from the previous three, after reading a page of
 * everyday English, and hands the odds to the same arithmetic coder that hides
 * messages in chess moves. Fewer bits means shorter games.
 */
import { Hider, Reader, toBits, toBytes } from './coder.ts';

const PRIMER = `hello world! hey, how are you? i'm good thanks, and you? are you free tonight? let's meet at the station at 7pm.
see you there. see you tomorrow. what time is it? it's nearly half past nine. thank you so much. thanks for the message!
happy birthday! i hope you have a great day. merry christmas and a happy new year. good morning. good night. good luck!
The password is the name of the first street. The key is under the mat. Meet me at the old bridge at midnight, come alone.
Don't tell anyone about this. They are watching the house. Send the money before Friday. The secret is in the last place you would look.
I love you. I miss you. Will you marry me? Yes. No. Maybe. OK, I'll be there in ten minutes. I don't know what you think about that.
This is a secret message. If you can read this, you have found the hidden message. Well done! Nobody will ever know that it was here.
We have to go to the shop and get some more milk. Where did you put it? It was on the table with the other things from work.
I think that there will be a lot of people who want to come with us this time, but we should not wait for them any longer than that.
Knight takes queen. Check. Checkmate in three moves. Your move. The game is over. Attack at dawn. The eagle has landed. Trust no one.
Could you please call me when you get this? I was going to say something, but it can wait until the weekend. https://www. .com .co.uk http://
Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April June July August September October November December
0123456789 10 12 15 20 25 30 50 100 1000 2025 2026 2027 `.replace(/\n/g, ' ');

const EOF = 256;
const WEIGHTS = [1, 6, 40, 160];

class Model {
  private counts = WEIGHTS.map(() => new Map<number, Map<number, number>>());
  private history = 0;

  constructor() {
    for (const b of new TextEncoder().encode(PRIMER)) this.learn(b);
    this.history = 0x20;
  }

  learn(b: number) {
    this.counts.forEach((table, order) => {
      const ctx = this.history & (2 ** (8 * order) - 1);
      let row = table.get(ctx);
      if (!row) table.set(ctx, (row = new Map()));
      row.set(b, Math.min(60, (row.get(b) ?? 0) + 1));
    });
    this.history = ((this.history << 8) | b) & 0xffffff;
  }

  odds(): number[] {
    const w = new Array<number>(257).fill(1);
    w[EOF] = 12;
    this.counts.forEach((table, order) => {
      const row = table.get(this.history & (2 ** (8 * order) - 1));
      if (row) for (const [b, n] of row) w[b]! += n * WEIGHTS[order]!;
    });
    return w;
  }
}

export function squeeze(bytes: Uint8Array): Uint8Array {
  const model = new Model(), coder = new Reader();
  for (const b of bytes) { coder.see(model.odds(), b); model.learn(b); }
  coder.see(model.odds(), EOF);
  const bits = coder.finish();
  while (bits.length % 8) bits.push(0);
  return toBytes(bits);
}

export function unsqueeze(bytes: Uint8Array, limit = 1 << 20): Uint8Array {
  const bits = toBits(bytes), model = new Model(), out: number[] = [];
  let i = 0;
  const coder = new Hider(() => bits[i++] ?? 0);
  while (out.length < limit) {
    const b = coder.choose(model.odds());
    if (b === EOF) return new Uint8Array(out);
    out.push(b);
    model.learn(b);
  }
  throw new Error('Text never ended');
}
