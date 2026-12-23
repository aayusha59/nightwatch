import { expect, test } from 'vitest';
import { findCoin } from '../../src/market.ts';
import type { Call } from '../../src/net.ts';

const FARTCOIN = '9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump';
const mint = { owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', data: [Buffer.alloc(82).toString('base64'), 'base64'] };

// A coin with two trades and no pool. refused: how many of the trades the server will not show.
const server = (refused: number): Call => async (shape, method, [first] = []) => {
  if (method === 'getSignaturesForAddress') return shape.parse(['a', 'b'].map((signature) => ({ signature, err: null })));
  if (method === 'getMultipleAccounts' && Array.isArray(first)) return shape.parse({ context: { slot: 1 }, value: first.map((address) => (address === FARTCOIN ? mint : null)) });
  if (refused-- > 0) throw new Error('refused');
  return shape.parse({ transaction: { message: { accountKeys: [FARTCOIN] } } });
};

test('says that a coin has no pool only after reading all of its trades', async () => {
  await expect(findCoin(FARTCOIN, server(0))).rejects.toThrow('I found no pump.fun');
  await expect(findCoin(FARTCOIN, server(1))).rejects.toThrow('the Solana feed is busy');
  await expect(findCoin(FARTCOIN, server(2))).rejects.toThrow('the Solana feed is busy');
});
