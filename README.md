# En Cryptant

Hide a message in a game of chess that looks like real chess. Or play against your own secret, with your opponent's moves spelling it out.

**[Try it in your browser](https://aryboy240.github.io/en-cryptant/)**

![A message hidden in a chess game, with the odds for the current move shown under the board](docs/hide.png)

In 1943, US and Canadian censors [started targeting postal chess](https://www.vice.com/en/article/the-spy-who-checkmated-me-why-postal-chess-was-banned-during-wartime), blotting out the boards on servicemen's cards in case the moves were code. This is what they were worried about.

## What it does

- **Hide** a message or a small file in one or more games. Export it as a PGN, a link, or a postcard.
- **Read** it back from the moves alone. There's nothing to configure: every style is tried until a checksum fits.
- **Duel**: write a secret, then play against it. The message chooses your opponent's moves, whatever you play, and the finished game carries it.
- **Lock** it with a passphrase if you like (AES-256-GCM, with a key from PBKDF2).

Everything runs in your browser. Nothing is uploaded.

| Duel | Read |
|---|---|
| ![Playing against a secret](docs/duel.png) | ![Censor bars sliding off a recovered message](docs/read.png) |

## How it works

The usual way to store data in chess is to number the legal moves and let the next few bits pick one. It works, but the games are nonsense: queens get hung on move three because the bits said so.

Here, a small chess engine scores every legal move first. Each move gets a slice of a line, with wide slices for good moves and slivers for blunders. The message is treated as one long number pointing somewhere on that line, and whichever slice it lands in is played. The reader's engine draws the same slices, sees which move was played, and recovers the number.

That's [arithmetic coding](https://en.wikipedia.org/wiki/Arithmetic_coding) run backwards: hiding a message is *decompressing* it into chess, and reading it is compressing the chess again. No bits are lost to rounding down to a power of two, and the moves come out looking as if they were sampled from the engine's own preferences.

A few details that make it work:

- **Every machine must agree exactly.** One different slice corrupts everything after it, so the engine and the coder use only integer results. `Math.exp` can differ between browsers, so the odds come from an integer table instead. A test pins the odds, so an accidental change can't make old games unreadable.
- **Every legal move gets a slice**, even terrible ones. That's what makes duels work: the reader skips your moves and reads only your opponent's.
- **Short text is squeezed first** by a small predictive model that has already "read" a page of everyday English. It uses the same arithmetic coder. Ordinary messages shrink to about half, so games are shorter.
- **The reader knows when it's right.** A game stops on the exact move that completes the message, which rules out nearly every wrong guess before the checksum is even looked at.

## Does it look like real chess?

I had Stockfish mark about 4,000 moves: 20 games in each style, and 20 real games from a Lichess rapid arena for players rated up to 1700.

| Style | Bits per move | Average centipawn loss | Blunders | Matches Stockfish's choice |
|---|---|---|---|---|
| Chaos (all moves equally likely) | 4.8 | 408 | 77.2% | 2% |
| Casual | 3.3 | 127 | 23.5% | 17% |
| Club | 2.0 | 75 | 10.4% | 26% |
| Master | 1.3 | 50 | 6.5% | 32% |
| **Real people** | - | **67** | **8.9%** | **34%** |

So "club" and "master" make mistakes about as often as real players do. The style names are only labels, not ratings, and this is a small sample. A move here means one side's move, and the first eight of each game aren't marked.

**It isn't undetectable.** Matching the average quality of human play isn't the same as playing like a human, and anyone with this code can test a game for a message. With a passphrase they can't read it, but they may guess that something is there. Use it for fun.

<details>
<summary>Run the benchmark yourself</summary>

```sh
npm install --no-save stockfish
npm run benchmark -- 20 human-games.pgn
```

Any PGN file works as the comparison.
</details>

## Postcards

![A chess postcard with an airmail border, a stamp and typed moves](docs/postcard.png)

The game is also tucked inside the PNG file itself, so you can open a postcard in the Read tab to get the message out. Apps that resize pictures strip that out, but the moves are still printed on the card.

## Running it

You'll need Node 24 or newer.

```sh
git clone https://github.com/Aryboy240/en-cryptant
cd en-cryptant
npm install
npm run dev     # the site
npm test        # the tests
```

There's a command-line version too:

```sh
node src/cli.ts hide "Meet me at midnight" --out game.pgn
node src/cli.ts read game.pgn
node src/cli.ts hide --file cat.png --style chaos --passphrase "old bridge" --out cat.pgn
```

## What's inside

It's written in TypeScript with no runtime dependencies apart from two fonts. The rules engine, search, coder and text model are all in [`src/core`](src/core):

| File | What it does |
|---|---|
| [`chess.ts`](src/core/chess.ts) | Rules, move generation and notation. Checked against published [perft](https://www.chessprogramming.org/Perft_Results) counts and chess.js |
| [`odds.ts`](src/core/odds.ts) | Search and evaluation, turned into a slice for each move |
| [`coder.ts`](src/core/coder.ts) | The arithmetic coder, both ways round |
| [`text.ts`](src/core/text.ts) | The short-text squeezer |
| [`envelope.ts`](src/core/envelope.ts) | Message format, checksum and encryption |
| [`stego.ts`](src/core/stego.ts) | Puts it together: hide, read and duel |

## Credits

Inspired by a short video about storing data as chess games, which used the power-of-two method. For a different take on realistic games, built on the Maia neural network, see [StegMate](https://github.com/mattc-dev/steg-mate). Piece-square tables are from Tomasz Michniewski's [Simplified Evaluation Function](https://www.chessprogramming.org/Simplified_Evaluation_Function).

MIT licensed.
