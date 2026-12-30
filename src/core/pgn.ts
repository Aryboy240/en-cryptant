import { Game } from './chess.ts';
import { openingName } from './openings.ts';

export type Result = '1-0' | '0-1' | '1/2-1/2' | '*';
export interface PlayedGame { sans: string[]; ucis: string[]; result: Result }

export class PgnError extends Error {}

export function toPgn(games: PlayedGame[], date = new Date()): string {
  const day = date.toISOString().slice(0, 10).replace(/-/g, '.');
  return games.map((g, i) => {
    const tags: Record<string, string> = { Event: 'Correspondence game', Site: '?', Date: day, Round: String(i + 1), White: 'White', Black: 'Black', Result: g.result };
    const name = openingName(g.sans);
    if (name) tags.Opening = name;
    const words = g.sans.map((s, j) => (j % 2 ? s : `${j / 2 + 1}. ${s}`)).join(' ').split(' ').concat(g.result);
    let line = '', body = '';
    for (const w of words) {
      if (line.length + w.length > 78) { body += line.trimEnd() + '\n'; line = ''; }
      line += w + ' ';
    }
    return Object.entries(tags).map(([k, v]) => `[${k} "${v}"]`).join('\n') + '\n\n' + body + line.trimEnd() + '\n';
  }).join('\n');
}

/** Replays moves given as SAN or UCI, so both PGNs and share links land in the same place. */
export function replay(moves: string[], label = 'game'): Game {
  const g = new Game();
  moves.forEach((text, i) => {
    const m = /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(text)
      ? g.legal.find((x) => g.pos.uci(x) === text)
      : g.pos.parseSan(text, g.legal);
    if (m === undefined) throw new PgnError(`${label}: "${text}" isn't a legal move at ${Math.floor(i / 2) + 1}${i % 2 ? '...' : '.'}`);
    g.play(m);
  });
  return g;
}

/** Reads one or more games. Comments, variations, clocks and headers are ignored. */
export function parsePgn(pgn: string): Game[] {
  const clean = pgn.replace(/^\uFEFF/, '');
  if (/^\s*\[(SetUp\s+"1"|Variant\s+"(?!Standard|From))/im.test(clean)) throw new PgnError('Only standard games from the normal starting position can be read.');
  const tokens = clean.replace(/^%.*$/gm, ' ').match(/\{[^}]*\}|;[^\n]*|^\s*\[\w+\s+"(?:[^"\\]|\\.)*"\s*\]|\(|\)|[^\s(){};]+/gm) ?? [];
  const games: string[][] = [];
  let moves: string[] = [], depth = 0;
  const flush = () => { if (moves.length) games.push(moves); moves = []; depth = 0; };
  for (const raw of tokens) {
    const t = raw.trim();
    if (t[0] === '{' || t[0] === ';') continue;
    if (t[0] === '[') { flush(); continue; }
    if (t === '(') { depth++; continue; }
    if (t === ')') { depth = Math.max(0, depth - 1); continue; }
    if (depth) continue;
    if (/^(1-0|0-1|1\/2-1\/2|½-½|\*)$/.test(t)) { flush(); continue; }
    const san = t.replace(/^\d+\.*/, '').replace(/^\.+/, '');
    // A bare "0-0" loses its first zero to the move-number rule, so check for it first.
    const move = /^0-0/.test(t) ? t : san;
    if (!move || move[0] === '$' || /^[!?]+$/.test(move) || move === 'e.p.') continue;
    moves.push(move);
  }
  flush();
  if (!games.length) throw new PgnError("There aren't any chess moves in there.");
  return games.map((m, i) => replay(m, games.length > 1 ? `Game ${i + 1}` : 'This game'));
}

/** Moves as one compact string for share links. Promotions are upper case to stay unambiguous. */
export const toLink = (games: { ucis: string[] }[]) => games.map((g) => g.ucis.map((u) => u.slice(0, 4) + u.slice(4).toUpperCase()).join('')).join('~');

export function fromLink(link: string): Game[] {
  return link.split('~').map((part, i) => {
    const moves = part.match(/[a-h][1-8][a-h][1-8][QRBN]?/g) ?? [];
    if (!moves.length || moves.join('') !== part) throw new PgnError('That link looks damaged.');
    return replay(moves.map((m) => m.toLowerCase()), `Game ${i + 1}`);
  });
}

export const played = (g: Game, result: Result): PlayedGame => ({
  sans: g.sans, result,
  ucis: g.moves.map((m) => g.pos.uci(m)),
});
