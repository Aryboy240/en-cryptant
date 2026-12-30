#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { STYLES, type Style } from './core/odds.ts';
import { parsePgn, toPgn } from './core/pgn.ts';
import { hide, read } from './core/stego.ts';

const HELP = `Hide messages in chess games.

  hide "message"          print a game (PGN) carrying the message
  hide --file cat.png     carry a file instead
  read game.pgn           get the message back ("-" reads standard input)

  --style <name>          ${STYLES.join(', ')} (default: club)
  --passphrase <words>    lock or unlock, or set EN_CRYPTANT_PASSPHRASE
  --out <path>            write the game, or the hidden file, here`;

async function main() {
  const { values, positionals: [command, input] } = parseArgs({
    allowPositionals: true,
    options: {
      style: { type: 'string', default: 'club' }, passphrase: { type: 'string' },
      file: { type: 'string' }, out: { type: 'string' }, help: { type: 'boolean', short: 'h' },
    },
  });
  const passphrase = values.passphrase ?? process.env.EN_CRYPTANT_PASSPHRASE ?? '';

  if (command === 'hide' && !values.help && (input !== undefined || values.file)) {
    if (!STYLES.includes(values.style as Style)) throw new Error(`No style called "${values.style}". Pick from: ${STYLES.join(', ')}`);
    const { games, plies } = await hide(
      values.file ? { type: 'file', name: basename(values.file), data: new Uint8Array(readFileSync(values.file)) } : { type: 'text', text: input! },
      { style: values.style as Style, passphrase },
    );
    const pgn = toPgn(games);
    if (values.out) writeFileSync(values.out, pgn);
    else process.stdout.write(pgn);
    console.error(`${games.length} game(s), ${Math.ceil(plies.flat().length / 2)} moves`);
    return;
  }

  if (command === 'read' && !values.help && input) {
    const r = await read(parsePgn(readFileSync(input === '-' ? 0 : input, 'utf8')), passphrase);
    if (r.found === 'nothing') throw new Error('Nothing hidden here, or it needs a passphrase.');
    if (r.found === 'locked') throw new Error(r.tried ? "That passphrase doesn't fit." : 'This looks locked. Add --passphrase.');
    if (r.secret.type === 'text') console.log(r.secret.text);
    else if (values.out) { writeFileSync(values.out, r.secret.data); console.error(`Saved ${r.secret.data.length} bytes to ${values.out}`); }
    else throw new Error(`There's a file inside (${JSON.stringify(r.secret.name)}). Choose where to save it with --out.`);
    return;
  }

  console.log(HELP);
  if (!values.help) process.exitCode = 1;
}

main().catch((e: Error) => { console.error(e.message); process.exitCode = 1; });
