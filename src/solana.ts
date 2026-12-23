// Small Solana helpers with no dependencies: base58, program-derived addresses, account decoding.
import { createHash } from 'node:crypto';

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export function b58encode(bytes: Uint8Array): string {
  let n = BigInt(`0x${Buffer.from(bytes).toString('hex') || '0'}`), out = '';
  while (n > 0n) { out = ALPHABET.charAt(Number(n % 58n)) + out; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; out = `1${out}`; }
  return out;
}

export function b58decode(text: string): Buffer {
  let n = 0n;
  for (const c of text) {
    const i = ALPHABET.indexOf(c);
    if (i < 0) throw new Error('not a Solana address');
    n = n * 58n + BigInt(i);
  }
  const hex = n === 0n ? '' : n.toString(16), zeros = text.length - text.replace(/^1+/, '').length;
  return Buffer.concat([Buffer.alloc(zeros), Buffer.from(hex.padStart(hex.length + (hex.length % 2), '0'), 'hex')]);
}

export function isAddress(text: string): boolean {
  try { return b58decode(text).length === 32; } catch { return false; }
}

// ed25519 check: a program-derived address must NOT be a valid curve point.
const P = 2n ** 255n - 19n;
const mod = (a: bigint) => ((a % P) + P) % P;
function pow(base: bigint, exp: bigint): bigint {
  let result = 1n;
  base = mod(base);
  while (exp > 0n) { if (exp & 1n) result = mod(result * base); base = mod(base * base); exp >>= 1n; }
  return result;
}
const EDWARDS_D = mod(-121665n * pow(121666n, P - 2n));

function onCurve(bytes: Buffer): boolean {
  const y = BigInt(`0x${Buffer.from(bytes).reverse().toString('hex')}`) & (2n ** 255n - 1n); // the top bit is a sign, not part of y
  if (y >= P) return false;
  const y2 = mod(y * y);
  const x2 = mod((y2 - 1n) * pow(EDWARDS_D * y2 + 1n, P - 2n));
  return x2 === 0n || pow(x2, (P - 1n) / 2n) === 1n;
}

export function pda(seeds: (string | Uint8Array)[], programId: string): string {
  const program = b58decode(programId);
  for (let bump = 255; bump >= 0; bump--) {
    const hash = createHash('sha256')
      .update(Buffer.concat([...seeds.map((seed) => Buffer.from(seed)), Buffer.from([bump]), program, Buffer.from('ProgramDerivedAddress')]))
      .digest();
    if (!onCurve(hash)) return b58encode(hash);
  }
  throw new Error('no program address found');
}

export const u64 = (buf: Buffer, at: number) => buf.readBigUInt64LE(at);
export const u128 = (buf: Buffer, at: number) => buf.readBigUInt64LE(at) + (buf.readBigUInt64LE(at + 8) << 64n);
export const i128 = (buf: Buffer, at: number) => buf.readBigUInt64LE(at) + (buf.readBigInt64LE(at + 8) << 64n);
export const key = (buf: Buffer, at: number) => b58encode(buf.subarray(at, at + 32));
