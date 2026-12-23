import { expect, test } from 'vitest';
import { b58decode, b58encode, isAddress, pda } from '../../src/solana.ts';

const FARTCOIN = '9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump', METADATA = 'metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s';

test('base58 goes both ways and keeps leading zeros', () => {
  expect(b58encode(b58decode(FARTCOIN))).toBe(FARTCOIN);
  expect(b58decode('1'.repeat(32))).toEqual(Buffer.alloc(32));
  expect(b58encode(Buffer.alloc(32))).toBe('1'.repeat(32));
  expect(() => b58decode('0OIl')).toThrow('not a Solana address');
});

test('tells an address from other text', () => {
  expect(isAddress(FARTCOIN)).toBe(true);
  expect(isAddress(FARTCOIN.slice(4))).toBe(false);
  expect(isAddress('hello')).toBe(false);
});

test('derives the account that really holds the coin\'s name on chain', () => {
  expect(pda(['metadata', b58decode(METADATA), b58decode(FARTCOIN)], METADATA)).toBe('9XQ1xyaxP4ALeRbzj9Rm9KByCuwcLjf5yJ4nbyKLxG5u');
});
