import '@fontsource-variable/archivo/wdth.css';
import '@fontsource/courier-prime/latin-400.css';
import '@fontsource/courier-prime/latin-700.css';
import './style.css';
import { BLACK, Game, WHITE, from, promotion, to, type Color } from '../core/chess.ts';
import type { Secret } from '../core/envelope.ts';
import type { Style } from '../core/odds.ts';
import { openingName } from '../core/openings.ts';
import { fromLink, parsePgn, played, replay, toLink, toPgn, type PlayedGame } from '../core/pgn.ts';
import { finished, type Ply, type Reading } from '../core/stego.ts';
import { squeeze } from '../core/text.ts';
import { Board } from './board.ts';
import { pieceSvg } from './pieces.ts';
import { postcard, readPostcard } from './postcard.ts';
import { call } from './rpc.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const h = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...kids);
  return el;
};
const TABS = ['hide', 'read', 'duel'] as const;
type Tab = (typeof TABS)[number];
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/* ---------- Playing style and passphrase, shared by Hide and Duel ---------- */

const STYLE_NOTES: Record<Style, string> = {
  casual: 'Makes mistakes. Short games, but a strong player may raise an eyebrow.',
  club: 'Decent moves with the odd slip. A good balance.',
  master: 'The most natural play, and the longest games.',
  chaos: 'Every legal move is equally likely. Fits the most, fools nobody.',
};
const BITS_PER_MOVE: Record<Style, number> = { chaos: 4.8, casual: 3.3, club: 2, master: 1.3 };

function options(form: HTMLElement, first: Style) {
  const host = form.querySelector('[data-options]')!;
  host.append(($('options') as HTMLTemplateElement).content.cloneNode(true));
  const radios = [...host.querySelectorAll<HTMLInputElement>('input[type=radio]')], note = host.querySelector('[data-style-note]')!;
  const get = () => radios.find((r) => r.checked)!.value as Style;
  const update = () => { note.textContent = STYLE_NOTES[get()]; };
  for (const r of radios) { r.name = form.id + '-style'; r.addEventListener('change', update); }
  radios.find((r) => r.value === first)!.checked = true;
  update();
  return { get style() { return get(); }, get passphrase() { return host.querySelector<HTMLInputElement>('input[type=password]')!.value; } };
}
const hideOptions = options($('hide'), 'club'), duelOptions = options($('duel'), 'casual');

/* ---------- The board and the replay underneath it ---------- */

const board = new Board($('board'), (s) => duel?.pick(s));
const seek = $<HTMLInputElement>('seek');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const viewer = {
  games: [] as string[][],
  traces: undefined as Ply[][] | undefined,
  at: 0,
  timer: 0,
  game: new Game(),
  gameIndex: 0,

  get length() { return this.games.reduce((n, g) => n + g.length, 0); },

  load(games: string[][], traces?: Ply[][], autoplay = false) {
    this.stop();
    this.games = games; this.traces = traces;
    seek.max = String(this.length);
    $('controls').hidden = !this.length;
    board.flip(false);
    this.go(autoplay ? 0 : this.length);
    if (autoplay && !calm.matches) this.start(); else this.go(this.length);
  },

  go(at: number) {
    at = Math.max(0, Math.min(this.length, at));
    let index = 0, ply = at;
    while (index < this.games.length - 1 && ply > this.games[index]!.length) ply -= this.games[index++]!.length;
    if (index === this.gameIndex && ply === this.game.moves.length + 1 && at > 0) {
      this.game.play(this.game.pos.parseSan(this.games[index]![ply - 1]!, this.game.legal)!);
    } else this.game = replay((this.games[index] ?? []).slice(0, ply));
    this.gameIndex = index; this.at = at;
    board.show(this.game.pos, this.game.moves.at(-1));
    seek.value = String(at);
    const san = this.game.sans.at(-1);
    $('where').textContent = (this.games.length > 1 ? `Game ${index + 1}/${this.games.length} ` : '') + (san ? `${Math.ceil(ply / 2)}${ply % 2 ? '.' : '...'} ${san}` : 'Start');
    showOdds(ply ? this.traces?.[index]?.[ply - 1] : this.traces?.[index]?.[0], !ply);
  },

  start() {
    if (this.at >= this.length) this.go(0);
    $('play').textContent = 'Pause';
    this.timer = window.setInterval(() => {
      this.go(this.at + 1);
      if (this.at >= this.length) this.stop();
    }, Math.max(110, Math.min(650, 14000 / this.length)));
  },
  stop() { clearInterval(this.timer); this.timer = 0; $('play').textContent = 'Play'; },
};

function showOdds(ply?: Ply, waiting = false) {
  $('odds').hidden = !ply;
  if (!ply) return;
  let left = 0;
  $('slices').replaceChildren(...ply.slices.map((s) => {
    const el = h('span', { title: `${s.san}: ${(s.share * 100).toFixed(1)}%`, className: s.chosen && !waiting ? 'chosen' : '' }, s.share > 0.09 ? s.san : '');
    el.style.left = `${left * 100}%`;
    el.style.width = `${s.share * 100}%`;
    left += s.share;
    return el;
  }));
  $('needle').style.left = `${ply.needle * 100}%`;
  const share = ply.slices.find((s) => s.chosen)!.share;
  const percent = share < 0.01 ? 'under 1%' : `${Math.round(share * 100)}%`;
  const worth = ply.bits < 0.05 ? 'almost nothing' : `${ply.bits.toFixed(1)} bits`;
  $('odds-text').textContent = waiting ? 'The message points at a move' : `The message landed on ${ply.san}, ${share > 0.985 ? "the only sensible move, so it says almost nothing" : `a ${percent} pick worth ${worth}`}`;
  const done = waiting ? 0 : ply.delivered;
  $('delivery-bar').style.width = `${done * 100}%`;
  $('delivery-text').textContent = done >= 1 ? 'Message delivered' : `${Math.floor(done * 100)}% of the message delivered`;
}

$('play').addEventListener('click', () => (viewer.timer ? viewer.stop() : viewer.start()));
$('back').addEventListener('click', () => { viewer.stop(); viewer.go(viewer.at - 1); });
$('forward').addEventListener('click', () => { viewer.stop(); viewer.go(viewer.at + 1); });
seek.addEventListener('input', () => { viewer.stop(); viewer.go(Number(seek.value)); });

/* ---------- Results ---------- */

const result = $('result');
function show(...kids: (Node | string)[]) { result.replaceChildren(...kids); result.hidden = !kids.length; }
const fail = (e: unknown) => show(h('p', { className: 'error' }, e instanceof Error ? e.message : String(e)));

function busy(text: string) {
  const bar = h('progress', { max: 1 });
  show(h('p', {}, text), bar);
  return (n: number) => { bar.value = n; };
}

function button(label: string, run: () => unknown, className = 'quiet') {
  const b = h('button', { type: 'button', className }, label);
  b.addEventListener('click', async () => {
    try {
      const said = await run();
      if (typeof said === 'string') { b.textContent = said; setTimeout(() => { b.textContent = label; }, 1800); }
    } catch (e) { b.after(h('p', { className: 'error' }, e instanceof Error ? e.message : String(e))); }
  });
  return b;
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function shareButtons(games: PlayedGame[]) {
  const pgn = toPgn(games), link = `${location.origin}${location.pathname}#g=${toLink(games)}`;
  const copy = (text: string) => async () => { await navigator.clipboard.writeText(text); return 'Copied'; };
  const row = h('div', { className: 'buttons' },
    button('Copy PGN', copy(pgn)),
    button('Save PGN', () => download(new Blob([pgn], { type: 'application/x-chess-pgn' }), 'game.pgn')),
    button('Save postcard', async () => {
      const last = games.at(-1)!;
      const moves = last.sans.map((s, i) => (i % 2 ? s : `${i / 2 + 1}.${s}`)).join(' ') + (last.result === '*' ? '' : ' ' + last.result);
      download(await postcard(replay(last.sans).pos, moves, pgn), 'postcard.png');
    }));
  // Past this, chat apps start cutting links short.
  if (link.length < 4000) row.children[0]!.after(button('Copy link', copy(link)));
  return row;
}

const moveCount = (games: PlayedGame[]) => plural(Math.ceil(games.reduce((n, g) => n + g.sans.length, 0) / 2), 'move');

/* ---------- Hide ---------- */

const message = $<HTMLTextAreaElement>('message'), file = $<HTMLInputElement>('file');
const hidden = new TextEncoder();

/** Moves needed to carry some text, near enough. */
function movesFor(text: string, style: Style, locked: boolean) {
  const raw = hidden.encode(text), size = raw.length > 3000 ? raw.length : Math.min(squeeze(raw).length, raw.length);
  return Math.round(((size + 5 + (locked ? 14 : 0)) * 8) / BITS_PER_MOVE[style]);
}

function estimate() {
  const f = file.files?.[0], { style, passphrase } = hideOptions;
  $('file-name').replaceChildren(...(f ? [f.name + ' ', button('Remove', () => { file.value = ''; estimate(); }, 'link')] : []));
  message.disabled = !!f;
  if (!f && !message.value) { $('estimate').textContent = ''; return; }
  // Both sides carry the message, so a full move is two of these.
  const moves = Math.round((f ? (f.size * 8) / BITS_PER_MOVE[style] : movesFor(message.value, style, !!passphrase)) / 2);
  $('estimate').textContent = `Roughly ${plural(moves, 'move')}` + (moves > 2000 ? '. That\'s a lot of chess: Chaos is much faster for files.' : '');
}
let typing = 0;
$('hide').addEventListener('input', () => { clearTimeout(typing); typing = window.setTimeout(estimate, 120); });

$('hide').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = file.files?.[0];
  if (!f && !message.value) { message.focus(); return fail('Write a message first.'); }
  const go = (e.target as HTMLElement).querySelector<HTMLButtonElement>('.go')!;
  go.disabled = true;
  try {
    const { style, passphrase } = hideOptions;
    if (f && f.size > (style === 'chaos' ? 64 : 8) * 1024) throw new Error(style === 'chaos' ? 'Files can be up to 64 KB.' : 'Files over 8 KB only fit in the Chaos style.');
    const secret: Secret = f ? { type: 'file', name: f.name, data: new Uint8Array(await f.arrayBuffer()) } : { type: 'text', text: message.value };
    const out = await call('hide', [secret, style, passphrase], busy('Playing out your message...'));
    // Never hand over a game that hasn't been read back successfully.
    const check = await call('read', [out.games.map((g) => g.sans), passphrase], busy('Checking it reads back...'));
    if (check.found !== 'secret' || !sameSecret(check.secret, secret)) throw new Error("That game didn't read back correctly, so it hasn't been kept. Try again.");
    viewer.load(out.games.map((g) => g.sans), out.plies, true);
    const opening = openingName(out.games[0]!.sans);
    show(
      h('h2', {}, out.games.length > 1 ? `Hidden in ${out.games.length} games` : 'Hidden'),
      h('p', {}, `${moveCount(out.games)}${opening ? `. Opening: ${opening}` : ''}. Checked: it reads back perfectly.`),
      shareButtons(out.games),
      h('p', { className: 'note' }, passphrase ? 'They\'ll need your passphrase to read it.' : 'Anyone who tries this site on it can read it. Add a passphrase to lock it.'),
    );
  } catch (err) { fail(err); } finally { go.disabled = false; }
});

function sameSecret(a: Secret, b: Secret) {
  if (a.type === 'text') return b.type === 'text' && a.text === b.text;
  return b.type === 'file' && a.data.length === b.data.length && a.data.every((x, i) => x === b.data[i]);
}

/* ---------- Read ---------- */

const pgn = $<HTMLTextAreaElement>('pgn'), readPass = $<HTMLInputElement>('read-pass');
const SAMPLES: Record<string, string> = {
  opera: '1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0',
  immortal: '1. e4 e5 2. f4 exf4 3. Bc4 Qh4+ 4. Kf1 b5 5. Bxb5 Nf6 6. Nf3 Qh6 7. d3 Nh5 8. Nh4 Qg5 9. Nf5 c6 10. g4 Nf6 11. Rg1 cxb5 12. h4 Qg6 13. h5 Qg5 14. Qf3 Ng8 15. Bxf4 Qf6 16. Nc3 Bc5 17. Nd5 Qxb2 18. Bd6 Bxg1 19. e5 Qxa1+ 20. Ke2 Na6 21. Nxg7+ Kd8 22. Qf6+ Nxf6 23. Be7# 1-0',
  planted: '1. Nf3 Nf6 2. g3 g6 3. Bg2 Bg7 4. O-O O-O 5. d3 d6 6. Nbd2 e5 7. Re1 Nc6 8. Nc4 Be6 9. e4 b5 10. Ne3 b4 11. Nc4 Rc8 12. b3 Re8 13. d4 exd4 14. Bb2 Bxc4 15. bxc4 Nxe4 16. Bxd4 f5 17. Bxg7 Kxg7 18. Qd5 Qd7 19. Qb5 Nc3 20. Qa6 Rb8 21. Rxe8 Qxe8 22. Nd2 Ne2+ 23. Kf1 Ned4 24. Re1 Qd7 25. Bxc6 Nxc6 26. Qa4 Rf8 27. Kg1 Rd8 28. Qb3 Kh8 29. Rd1 Qf7 30. Nf3 Qd7 31. Nd2 g5 32. Qb2+ Kg8 33. Qf6 g4 34. Qg5+ Kf8 35. Nb3 Qc8 36. Qf6+ Kg8 37. Re1 Ne5 38. Qg5+ Kh8 39. Qf6+ Kg8 40. Qg5+ Ng6 41. Nd4 Rf8 42. Rd1 a6 43. Rb1 c5 44. Nb3 Qe6 45. Nd2 a5 46. Kg2 f4 47. gxf4 a4 48. Rd1 Rf6 49. Ne4 Qxe4+ 50. Kg1 Qxc2 51. Qxf6 Qxd1+ 52. Kg2 Qf3+ 53. Kg1 Qxf4 54. Qe6+ Kf8 55. Kg2 b3 56. axb3 axb3 57. Qc8+ Kf7 58. Qb7+ Ke6 59. Qxb3 h6 60. Qe3+ Qxe3 61. fxe3 Ne5 62. Kg3 Kf5 63. Kf2 Nxc4 64. h3 gxh3 65. Kf3 d5 66. Kg3 h2 0-1',
};
for (const b of document.querySelectorAll<HTMLElement>('[data-sample]')) {
  b.addEventListener('click', () => { pgn.value = SAMPLES[b.dataset.sample!]!; readPass.value = ''; $<HTMLFormElement>('read').requestSubmit(); });
}

async function openFile(f: File) {
  const bytes = new Uint8Array(await f.arrayBuffer()), isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
  const text = isPng ? readPostcard(bytes) : new TextDecoder().decode(bytes);
  if (!text) return fail("There's no game inside that picture. Apps that resize or convert pictures strip it out, so ask for the original file or the PGN.");
  pgn.value = text;
  $<HTMLFormElement>('read').requestSubmit();
}
$<HTMLInputElement>('pgn-file').addEventListener('change', (e) => { const input = e.target as HTMLInputElement, f = input.files?.[0]; input.value = ''; if (f) void openFile(f); });
pgn.addEventListener('dragover', (e) => e.preventDefault());
pgn.addEventListener('drop', (e) => { const f = e.dataTransfer?.files[0]; if (f) { e.preventDefault(); void openFile(f); } });

$('read').addEventListener('submit', async (e) => {
  e.preventDefault();
  const go = (e.target as HTMLElement).querySelector<HTMLButtonElement>('.go')!;
  go.disabled = true;
  try {
    const games = parsePgn(pgn.value).map((g) => g.sans);
    viewer.load(games);
    showReading(await call('read', [games, readPass.value], busy('Reading between the moves...')));
  } catch (err) { fail(err); } finally { go.disabled = false; }
});

function showReading(r: Reading) {
  if (r.found === 'locked') {
    show(h('h2', {}, r.tried ? "That passphrase doesn't fit" : 'This looks locked'),
      h('p', {}, r.tried ? 'Check the spelling and capitals, then look again.' : 'The game is shaped like a message with a passphrase. If you have it, type it above and look again. A few innocent games look like this by chance.'));
    readPass.focus();
    return;
  }
  if (r.found === 'nothing') {
    const hex = Array.from(r.noise.slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join(' ');
    show(h('div', { className: 'stamp' }, 'Passed by censor'),
      h('p', {}, `Nothing hidden here. Its moves only spell out ${r.bits} bits of noise (${hex}${r.noise.length > 12 ? '...' : ''}).`),
      h('p', { className: 'note' }, 'If someone told you there is a message, make sure you have every game and every move, and the passphrase if there was one.'));
    return;
  }
  const where = r.channel === 'both' ? 'every move' : `${r.channel === 'white' ? 'White' : 'Black'}'s moves`;
  const about = h('p', { className: 'note' }, `Found in ${where}, played in the ${r.style} style${r.locked ? ', and unlocked with your passphrase' : ''}.`);
  const { secret } = r;
  if (secret.type === 'file') {
    show(h('h2', {}, 'There was a file inside'), h('p', {}, `${secret.name || 'Unnamed file'}, ${secret.data.length.toLocaleString('en-GB')} bytes`),
      h('div', { className: 'buttons' }, button('Save the file', () => download(new Blob([secret.data as BlobPart]), secret.name || 'secret.bin'))), about);
    return;
  }
  const letter = h('blockquote', { className: 'letter' });
  secret.text.split(/(\s+)/).forEach((w, i) => {
    if (!w.trim()) return letter.append(w);
    const s = h('span', { className: 'censored' }, w);
    s.style.animationDelay = `${Math.min(400 + i * 45, 2500)}ms`;
    letter.append(s);
  });
  show(h('h2', {}, 'There was a message inside'), letter, about);
}

/* ---------- Duel ---------- */

interface Duel { pick(square: number): void; stop(): void }
let duel: Duel | undefined;

function estimateDuel() {
  const box = $<HTMLTextAreaElement>('duel-message'), n = movesFor(box.value || box.placeholder, duelOptions.style, !!duelOptions.passphrase);
  $('duel-estimate').textContent = `Your opponent needs about ${plural(n, 'move')} to say that${n > 45 ? ', so expect more than one game' : ''}.`;
}
$('duel').addEventListener('input', estimateDuel);
estimateDuel();

function startDuel(me: Color, passphrase: string): Duel {
  let game = new Game(), done = false, selected: number | undefined, delivered = 0, over = false, stopped = false;
  const finishedGames: PlayedGame[] = [];
  const all = () => [...finishedGames, ...(game.moves.length ? [played(game, finished(game) ?? '*')] : [])];
  board.flip(me === BLACK);
  viewer.stop();
  $('controls').hidden = true;
  showOdds();
  document.body.classList.add('dueling');

  const status = (text: string) => {
    const end = finished(game), kids: Node[] = [];
    if (end && !over) { over = true; }
    if (done) {
      kids.push(h('div', { className: 'stamp ok' }, 'Delivered'),
        h('p', {}, end ? 'The game is over and the whole secret is in it.' : 'The whole secret is in the game now. Keep playing if you like: it stays readable.'),
        shareButtons(all()),
        h('div', { className: 'buttons' }, button('Read it back', () => {
          const games = all();
          stop();
          pgn.value = toPgn(games); readPass.value = passphrase;
          openTab('read');
          $<HTMLFormElement>('read').requestSubmit();
        })));
    } else if (end) {
      kids.push(h('p', {}, 'That game is over, but the secret needs more moves.'),
        button('Play the next game', () => { finishedGames.push(played(game, end)); game = new Game(); over = false; board.show(game.pos); next(); }, 'go'));
    }
    const verdict = end ? (end === '1/2-1/2' ? `Drawn: ${game.ending()}.` : (end === '1-0') === (me === WHITE) ? 'Checkmate. You beat your own secret!' : 'Checkmate. Your secret beat you!') : text;
    const bar = h('div', { className: 'delivery' }, h('span'));
    (bar.firstChild as HTMLElement).style.width = `${delivered * 100}%`;
    show(h('h2', {}, verdict), bar, h('p', { className: 'note' }, `${Math.floor(delivered * 100)}% of the secret delivered`), ...kids,
      h('p', { className: 'moves' }, game.sans.map((s, i) => (i % 2 ? s : `${i / 2 + 1}. ${s}`)).join(' ')),
      h('div', { className: 'buttons' }, button('Stop playing', stop)));
  };

  const next = async () => {
    board.mark();
    selected = undefined;
    const mine = game.pos.turn === me && !finished(game);
    board.playable = mine;
    if (finished(game)) return status('');
    if (mine) return status(game.pos.inCheck() ? "You're in check" : 'Your move');
    status('Your secret is thinking...');
    try {
      const [r] = await Promise.all([call('reply', [game.moves.map((m) => game.pos.uci(m))]), new Promise((ok) => setTimeout(ok, 450))]);
      if (stopped) return;
      const m = game.legal.find((x) => game.pos.uci(x) === r.uci)!;
      game.play(m);
      board.show(game.pos, m);
      delivered = r.ply.delivered; done = r.done;
      showOdds(r.ply);
      await next();
    } catch (e) { fail(e); }
  };

  const stop = () => {
    stopped = true; duel = undefined;
    board.playable = false; board.mark(); board.flip(false);
    document.body.classList.remove('dueling');
    $('controls').hidden = !viewer.length;
    viewer.go(viewer.at);
    show();
  };

  board.show(game.pos);
  void next();
  return {
    stop,
    async pick(s) {
      const piece = game.pos.board[s]!;
      const options = selected === undefined ? [] : game.legal.filter((m) => from(m) === selected && to(m) === s);
      if (!options.length) {
        const own = piece && piece >> 3 === me && s !== selected;
        selected = own ? s : undefined;
        return board.mark(selected, own ? game.legal.filter((m) => from(m) === s).map(to) : []);
      }
      const move = options.length > 1 ? await choosePromotion(options, me) : options[0]!;
      if (move === undefined || stopped) return;
      game.play(move);
      board.show(game.pos, move);
      void next();
    },
  };
}

function choosePromotion(moves: number[], me: Color): Promise<number | undefined> {
  const dialog = $<HTMLDialogElement>('promote');
  return new Promise((resolve) => {
    dialog.replaceChildren(...moves.map((m) => {
      const b = h('button', { type: 'button', ariaLabel: ['', '', 'knight', 'bishop', 'rook', 'queen'][promotion(m)], innerHTML: pieceSvg(promotion(m) | (me << 3)) });
      b.addEventListener('click', () => { resolve(m); dialog.close(); });
      return b;
    }));
    dialog.onclose = () => resolve(undefined);
    dialog.showModal();
  });
}

$('duel').addEventListener('submit', async (e) => {
  e.preventDefault();
  const box = $<HTMLTextAreaElement>('duel-message'), text = box.value || box.placeholder;
  const side = new FormData(e.target as HTMLFormElement).get('side') === 'white' ? WHITE : BLACK;
  try {
    await call('duel', [{ type: 'text', text }, duelOptions.style, duelOptions.passphrase]);
    duel = startDuel(side, duelOptions.passphrase);
  } catch (err) { fail(err); }
});

/* ---------- Tabs and share links ---------- */

function openTab(tab: Tab) {
  duel?.stop();
  for (const t of TABS) {
    $(t).hidden = t !== tab;
    const b = $('tab-' + t);
    b.ariaSelected = String(t === tab);
    b.tabIndex = t === tab ? 0 : -1;
  }
  show();
}
TABS.forEach((t, i) => {
  $('tab-' + t).addEventListener('click', () => openTab(t));
  $('tab-' + t).addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const next = TABS[(i + step + TABS.length) % TABS.length]!;
    openTab(next);
    $('tab-' + next).focus();
  });
});

function openLink() {
  const link = /^#g=(.+)$/.exec(location.hash)?.[1];
  if (!link) return false;
  openTab('read');
  try {
    const games = fromLink(link);
    pgn.value = toPgn(games.map((g) => played(g, finished(g) ?? '*')));
    viewer.load(games.map((g) => g.sans), undefined, true);
    show(h('h2', {}, 'Someone sent you a game'), h('p', {}, 'It might be just a game. Press "Look for a message" to find out.'));
  } catch (e) { fail(e); }
  return true;
}
addEventListener('hashchange', openLink);

if (!openLink()) {
  openTab('hide');
  viewer.load([parsePgn(SAMPLES.opera!)[0]!.sans.slice(0, 32)]);
}
