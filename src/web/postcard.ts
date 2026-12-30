/** Draws a finished game as an airmail chess card. The PGN rides along inside the PNG. */
import type { Position } from '../core/chess.ts';
import { SHAPES } from './pieces.ts';

const INK = '#16233f', RED = '#c5322b', BLUE = '#27559f', PAPER = '#dbe8ef', WHITE = '#fbfdfd';
const KEYWORD = 'Chess game';

export async function postcard(pos: Position, moves: string, pgn: string): Promise<Blob> {
  await Promise.all(['700 40px "Courier Prime"', '400 22px "Courier Prime"', '800 60px "Archivo Variable"'].map((f) => document.fonts.load(f)));
  const c = document.createElement('canvas');
  c.width = 1500; c.height = 1000;
  const g = c.getContext('2d')!;
  // Airmail edge
  g.fillStyle = WHITE; g.fillRect(0, 0, 1500, 1000);
  for (let x = -1000, i = 0; x < 2600; x += 45, i++) {
    if (i % 2) continue;
    g.fillStyle = i % 4 ? RED : BLUE;
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 45, 0); g.lineTo(x + 45 - 1000, 1000); g.lineTo(x - 1000, 1000); g.fill();
  }
  g.fillStyle = PAPER; g.fillRect(26, 26, 1448, 948);

  const left = 90, top = 130, size = 92;
  g.fillStyle = WHITE; g.fillRect(left, top, size * 8, size * 8);
  g.strokeStyle = INK;
  for (let i = 0; i < 64; i++) {
    const col = i & 7, row = i >> 3, x = left + col * size, y = top + row * size;
    if ((col + row) & 1) {
      g.save(); g.beginPath(); g.rect(x, y, size, size); g.clip();
      g.lineWidth = 1.6; g.globalAlpha = 0.6; g.beginPath();
      for (let d = 0; d < size * 2; d += 8) { g.moveTo(x + d, y); g.lineTo(x + d - size, y + size); }
      g.stroke(); g.restore();
    }
    const p = pos.board[((7 - row) << 4) | col]!;
    if (!p) continue;
    g.save(); g.translate(x + 2, y + 2); g.scale(size / 47, size / 47);
    const { body, mark } = SHAPES[p & 7]!, path = new Path2D(body);
    g.lineJoin = g.lineCap = 'round';
    g.strokeStyle = WHITE; g.lineWidth = 6; g.stroke(path);
    g.fillStyle = p & 8 ? INK : WHITE; g.fill(path);
    g.strokeStyle = INK; g.lineWidth = 1.8; g.stroke(path);
    if (mark) { g.strokeStyle = p & 8 ? WHITE : INK; g.stroke(new Path2D(mark)); }
    g.restore();
  }
  g.lineWidth = 4; g.strokeRect(left - 2, top - 2, size * 8 + 4, size * 8 + 4);

  g.fillStyle = INK;
  g.font = '800 40px "Archivo Variable"'; g.fillText('CHESS BY POST', left - 5, 96);
  g.fillRect(880, 90, 3, 820);

  // Stamp
  g.fillStyle = WHITE; g.fillRect(1290, 80, 140, 170);
  g.fillStyle = RED; g.fillRect(1301, 91, 118, 148);
  g.save(); g.translate(1306, 100); g.scale(2.4, 2.4); g.fillStyle = WHITE; g.fill(new Path2D(SHAPES[2]!.body)); g.restore();
  // Postmark
  g.save(); g.globalAlpha = 0.75; g.strokeStyle = g.fillStyle = INK; g.lineWidth = 4;
  g.translate(1220, 190); g.rotate(-0.12);
  for (const r of [78, 52]) { g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke(); }
  g.textAlign = 'center'; g.font = '700 21px "Courier Prime"';
  g.fillText(new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }).toUpperCase(), 0, -2);
  g.fillText(String(new Date().getFullYear()), 0, 22);
  for (let i = -2; i < 3; i++) { g.beginPath(); for (let x = 80; x < 230; x += 4) g.lineTo(x, i * 20 + Math.sin(x / 12) * 5); g.stroke(); }
  g.restore();

  // Moves, typed
  g.fillStyle = INK;
  const words = moves.split(' ');
  let font = 30, lines: string[] = [];
  for (; font >= 13; font--) {
    g.font = `400 ${font}px "Courier Prime"`;
    lines = [];
    let line = '';
    for (const w of words) {
      if (g.measureText(line + w).width > 515) { lines.push(line); line = ''; }
      line += w + ' ';
    }
    lines.push(line);
    if (lines.length * font * 1.5 < 600) break;
  }
  lines.slice(0, Math.floor(600 / (font * 1.5))).forEach((l, i) => g.fillText(l.trim(), 915, 330 + i * font * 1.5));

  const blob = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("Couldn't draw the postcard."))), 'image/png'));
  return addText(new Uint8Array(await blob.arrayBuffer()), pgn);
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = (d: Uint8Array) => { let c = -1; for (const b of d) c = CRC[(c ^ b) & 255]! ^ (c >>> 8); return ~c >>> 0; };

function addText(png: Uint8Array, text: string): Blob {
  const data = new TextEncoder().encode(`tEXt${KEYWORD}\0${text.replace(/[^\n\x20-\x7e]/g, '')}`);
  const head = new DataView(new ArrayBuffer(4)), tail = new DataView(new ArrayBuffer(4));
  head.setUint32(0, data.length - 4); tail.setUint32(0, crc32(data));
  // Straight after the signature and IHDR, which are always 33 bytes.
  return new Blob([png.slice(0, 33), head.buffer, data, tail.buffer, png.slice(33)], { type: 'image/png' });
}

/** Finds the PGN inside a postcard made by `postcard`. */
export function readPostcard(png: Uint8Array): string | undefined {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength), latin = new TextDecoder('latin1');
  for (let i = 8; i + 12 <= png.length;) {
    const n = view.getUint32(i), type = latin.decode(png.subarray(i + 4, i + 8)), body = latin.decode(png.subarray(i + 8, i + 8 + n));
    if (type === 'tEXt' && body.startsWith(KEYWORD + '\0')) return body.slice(KEYWORD.length + 1);
    i += n + 12;
  }
  return undefined;
}
