/**
 * How convincing are the games? Hides random messages in every style, has
 * Stockfish mark every move, and does the same to real games for comparison.
 *
 *   npm run benchmark                 (40 games a style)
 *   npm run benchmark -- 100 human.pgn
 */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { cpus } from 'node:os';
import type { Game } from '../src/core/chess.ts';
import { parsePgn, replay } from '../src/core/pgn.ts';
import { STYLES } from '../src/core/odds.ts';
import { hide } from '../src/core/stego.ts';

const NODES = 20000, WARMUP = 8, LAST = 60;
const count = Number(process.argv[2] ?? 40), human = process.argv[3];
const wanted = process.env.STYLES?.split(",") ?? STYLES;

function engine() {
  const path = fileURLToPath(new URL('../node_modules/stockfish/bin/stockfish-19-lite-single.js', import.meta.url));
  const p = spawn(process.execPath, [path], { stdio: ['pipe', 'pipe', 'inherit'] });
  let line: (s: string) => void = () => {};
  createInterface({ input: p.stdout }).on('line', (l) => line(l));
  const evaluate = (moves: string[]) => new Promise<{ cp: number; best: string }>((done) => {
    let cp = 0;
    line = (l) => {
      const m = / score (cp|mate) (-?\d+)/.exec(l);
      if (m) cp = m[1] === 'cp' ? Number(m[2]) : Number(m[2]) > 0 ? 1000 : -1000;
      if (l.startsWith('bestmove')) done({ cp: Math.max(-1000, Math.min(1000, cp)), best: l.split(' ')[1]! });
    };
    p.stdin.write(`position startpos moves ${moves.join(' ')}\ngo nodes ${NODES}\n`);
  });
  return { evaluate, stop: () => p.kill() };
}

interface Marks { loss: number; blunders: number; best: number; moves: number }
async function mark(e: ReturnType<typeof engine>, g: Game): Promise<Marks> {
  const ucis = g.moves.map((m) => g.pos.uci(m)).slice(0, LAST), out = { loss: 0, blunders: 0, best: 0, moves: 0 };
  let now = await e.evaluate(ucis.slice(0, WARMUP));
  for (let i = WARMUP; i < ucis.length; i++) {
    if (i === g.moves.length - 1 && g.ending()) break;
    const next = await e.evaluate(ucis.slice(0, i + 1));
    // Skip positions that are already decided, where any move is as good as another.
    if (Math.abs(now.cp) < 600) {
      const loss = Math.max(0, now.cp + next.cp);
      out.moves++; out.loss += Math.min(loss, 600); if (loss >= 200) out.blunders++; if (now.best === ucis[i]) out.best++;
    }
    now = next;
  }
  return out;
}

const rows: [string, Game[], number][] = [];
let seed = 1;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;

for (const style of STYLES.filter((s) => wanted.includes(s))) {
  const games: Game[] = [];
  let bits = 0, plies = 0;
  for (let i = 0; i < count; i++) {
    const data = Uint8Array.from({ length: 24 }, () => random() * 256);
    const h = await hide({ type: 'file', name: '', data }, { style, nonce: Math.floor(random() * 256) });
    bits += h.bytes * 8; plies += h.plies.flat().length;
    games.push(replay(h.games[0]!.sans));
  }
  rows.push([style, games, bits / plies]);
}
if (human) rows.push(['real people', parsePgn(readFileSync(human, 'utf8')).slice(0, count), 0]);

const jobs = rows.flatMap(([name, games]) => games.map((g) => ({ name, g })));
const totals = new Map<string, Marks>();
await Promise.all(Array.from({ length: Math.max(1, Math.floor(cpus().length / 4)) }, async () => {
  const e = engine();
  for (let job = jobs.pop(); job; job = jobs.pop()) {
    const m = await mark(e, job.g), t = totals.get(job.name) ?? { loss: 0, blunders: 0, best: 0, moves: 0 };
    totals.set(job.name, { loss: t.loss + m.loss, blunders: t.blunders + m.blunders, best: t.best + m.best, moves: t.moves + m.moves });
  }
  e.stop();
}));

console.log('| Style | Bits per move | Average centipawn loss | Blunders | Matches Stockfish |\n|---|---|---|---|---|');
for (const [name, , rate] of rows) {
  const t = totals.get(name)!;
  console.log(`| ${name} | ${rate ? rate.toFixed(1) : '-'} | ${(t.loss / t.moves).toFixed(0)} | ${((100 * t.blunders) / t.moves).toFixed(1)}% | ${((100 * t.best) / t.moves).toFixed(0)}% |`);
}
console.error(`${[...totals.values()].reduce((n, t) => n + t.moves, 0)} moves marked`);
process.exit(0);
