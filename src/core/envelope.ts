/**
 * What actually goes onto the board:
 *
 *   nonce (1 byte) | whitened( varint(length * 2 + locked) | body )
 *   open body:   kind (1) | content | CRC-16 (2)
 *   locked body: salt (8) | AES-256-GCM( kind | content ) with an 8-byte tag
 *
 * The nonce scrambles everything after it, so the same message can be told as
 * 256 different games and short messages don't all share an opening.
 */
import { toBits } from './coder.ts';
import { squeeze, unsqueeze } from './text.ts';

export type Secret = { type: 'text'; text: string } | { type: 'file'; name: string; data: Uint8Array };

const KIND = { text: 0, squeezed: 1, deflated: 2, file: 3, deflatedFile: 4 } as const;
const ITERATIONS = 600_000;
const SALT = 8, TAG = 8;
export const MAX_BYTES = 64 * 1024;

export class WrongPassphrase extends Error {}

/** A small deterministic bit source (xorshift32) for whitening and padding. */
export function noise(seed: number): () => number {
  let x = Math.imul(seed + 1, 0x9e3779b1) | 0 || 1;
  return () => {
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    return (x >>> 9) & 255;
  };
}

function crc16(bytes: Uint8Array): number {
  let c = 0xffff;
  for (const b of bytes) {
    c ^= b << 8;
    for (let i = 0; i < 8; i++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff;
  }
  return c;
}

const join = (...parts: ArrayLike<number>[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) { out.set(p, i); i += p.length; }
  return out;
};

async function pump(data: Uint8Array, through: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(through as ReadableWritablePair<Uint8Array, Uint8Array>);
  const reader = stream.getReader(), chunks: Uint8Array[] = [];
  for (let size = 0; ;) {
    const { done, value } = await reader.read();
    if (done) return join(...chunks);
    if ((size += value.length) > MAX_BYTES * 16) throw new Error('Too big');
    chunks.push(value);
  }
}
const deflate = (d: Uint8Array) => pump(d, new CompressionStream('deflate-raw'));
const inflate = (d: Uint8Array) => pump(d, new DecompressionStream('deflate-raw'));

async function lockKey(passphrase: string, salt: Uint8Array) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: ITERATIONS }, base, 384));
  const key = await crypto.subtle.importKey('raw', bits.subarray(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  // Key and IV both come from a fresh salt, so no pair is ever reused.
  return { key, algorithm: { name: 'AES-GCM', iv: bits.subarray(32, 44), tagLength: TAG * 8 } };
}

async function pack(secret: Secret): Promise<Uint8Array> {
  const shortest = (options: Uint8Array[]) => options.reduce((a, b) => (b.length < a.length ? b : a));
  if (secret.type === 'text') {
    const raw = new TextEncoder().encode(secret.text);
    const options = [join([KIND.text], raw), join([KIND.deflated], await deflate(raw))];
    if (raw.length <= 4096) options.push(join([KIND.squeezed], squeeze(raw)));
    return shortest(options);
  }
  const name = new TextEncoder().encode(secret.name.slice(-60));
  const raw = join([name.length], name, secret.data);
  return shortest([join([KIND.file], raw), join([KIND.deflatedFile], await deflate(raw))]);
}

async function unpack(body: Uint8Array): Promise<Secret> {
  const kind = body[0], data = body.subarray(1);
  const text = (d: Uint8Array): Secret => ({ type: 'text', text: new TextDecoder('utf-8', { fatal: true }).decode(d) });
  if (kind === KIND.text) return text(data);
  if (kind === KIND.squeezed) return text(unsqueeze(data));
  if (kind === KIND.deflated) return text(await inflate(data));
  if (kind === KIND.file || kind === KIND.deflatedFile) {
    const raw = kind === KIND.file ? data : await inflate(data), n = raw[0]!;
    return { type: 'file', name: new TextDecoder().decode(raw.subarray(1, 1 + n)), data: raw.slice(1 + n) };
  }
  throw new Error('Unknown kind');
}

export async function seal(secret: Secret, passphrase = '', nonce = crypto.getRandomValues(new Uint8Array(1))[0]!): Promise<Uint8Array> {
  const content = await pack(secret);
  let body: Uint8Array;
  if (passphrase) {
    const salt = crypto.getRandomValues(new Uint8Array(SALT));
    const { key, algorithm } = await lockKey(passphrase, salt);
    body = join(salt, new Uint8Array(await crypto.subtle.encrypt(algorithm, key, content as BufferSource)));
  } else {
    const c = crc16(content);
    body = join(content, [c >> 8, c & 255]);
  }
  if (body.length > MAX_BYTES) throw new Error(`Too big: ${MAX_BYTES / 1024} KB is the limit after compression.`);
  const head: number[] = [];
  let n = body.length * 2 + (passphrase ? 1 : 0);
  for (; n > 127; n = Math.floor(n / 128)) head.push((n & 127) | 128);
  head.push(n);
  const mask = noise(nonce);
  return join([nonce], join(head, body).map((b) => b ^ mask()));
}

export interface Envelope { bits: number; locked: boolean; body: Uint8Array }

/** Reads the outside of an envelope. Returns nothing if the bits can't hold what it claims. */
export function inspect(bytes: Uint8Array): Envelope | undefined {
  if (bytes.length < 5) return undefined;
  const mask = noise(bytes[0]!), plain = bytes.slice(1).map((b) => b ^ mask());
  let n = 0, i = 0;
  for (let scale = 1; ; scale *= 128) {
    if (i > 2 || i >= plain.length) return undefined;
    const b = plain[i++]!;
    n += (b & 127) * scale;
    if (b < 128) { if (i > 1 && b === 0) return undefined; break; }
  }
  const locked = n % 2 === 1, length = n >> 1;
  if (length < (locked ? SALT + TAG + 1 : 3) || i + length > plain.length) return undefined;
  return { bits: (1 + i + length) * 8, locked, body: plain.slice(i, i + length) };
}

/** Opens an envelope, or returns nothing if an unlocked one fails its checksum. */
export async function open(env: Envelope, passphrase = ''): Promise<Secret | undefined> {
  if (!env.locked) {
    const content = env.body.subarray(0, -2), c = crc16(content);
    if (env.body.at(-2) !== c >> 8 || env.body.at(-1) !== (c & 255)) return undefined;
    try { return await unpack(content); } catch { return undefined; }
  }
  const { key, algorithm } = await lockKey(passphrase, env.body.subarray(0, SALT));
  let content: ArrayBuffer;
  try { content = await crypto.subtle.decrypt(algorithm, key, env.body.slice(SALT) as BufferSource); } catch { throw new WrongPassphrase(); }
  return unpack(new Uint8Array(content));
}

/** The envelope as an endless supply of bits, with noise after the end. */
export function bitSource(sealed: Uint8Array): () => number {
  const bits = toBits(sealed), pad = noise(sealed.reduce((a, b) => (a * 31 + b) >>> 0, 7));
  let i = 0;
  return () => bits[i++] ?? pad() & 1;
}
