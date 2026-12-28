import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { EVM } from '../../src/chains.ts';
import { type EvmPool, findCoin, isHere, priceAfter, readCoins, subscriptions } from '../../src/evm.ts';
import { Nodes } from '../../src/net.ts';
import { type BaseMarket, baseMarket, factory, PAIR, SYNC, TOSHI, WETH, word } from '../kit/evm.ts';

let base: BaseMarket, call: Nodes['call'], listed: unknown[];
const chain = { ...EVM.base, reach: { ...EVM.base.reach, spans: [] } };
const real = globalThis.fetch;

beforeEach(async () => {
  base = await baseMarket();
  call = new Nodes('Base', { calls: [base.url], live: [] }).call;
  listed = [];
  vi.stubGlobal('fetch', (url: string, options?: RequestInit) => (url.includes('geckoterminal') ? Promise.resolve(Response.json({ data: listed })) : real(url, options)));
});
afterEach(() => { vi.unstubAllGlobals(); base.close(); });

const id = (address: string) => ({ data: { id: `base_${address}` } });
const row = (at: string, a: string, b: string) => ({ attributes: { address: at }, relationships: { base_token: id(a), quote_token: id(b) } });
async function price() {
  const found = await findCoin(chain, TOSHI, call);
  if (!found) throw new Error('not found');
  const [now] = await readCoins(chain, [found], call);
  return { ...found.pool, cap: Math.round((now?.price ?? 0) * (now?.supply ?? 0)) };
}
// A root price where one TOSHI (18 decimals) costs `ratio` of the other token, both counted in their smallest unit.
const root = (ratio: number) => word(BigInt(Math.round(Math.sqrt(ratio) * 2 ** 52)) << 44n);

test('prices a pool that keeps reserves', async () => {
  expect(await price()).toMatchObject({ kind: 'v2', at: PAIR, quote: 'native', flip: false, cap: 50_000 });
});

test('prices a concentrated pool against a dollar coin', async () => {
  const usdc = Object.keys(EVM.base.stables)[0] ?? '', pool = `0x${'66'.repeat(20)}`;
  base.contracts[factory('fee')] = { '1698ee82': (input) => (input.includes(usdc.slice(2)) && input.endsWith(word(3000)) ? word(pool) : word(0)) };
  base.contracts[pool] = { '0dfe1681': word(TOSHI), d21220a7: word(usdc), '3850c7bd': root(1e-4 / 1e12) + word(0), '1a686502': word(10n ** 24n) };
  base.contracts[usdc] = { '70a08231': word(500_000n * 10n ** 6n) };
  expect(await price()).toMatchObject({ kind: 'v3', at: pool, quote: 'usd', cap: 100_000 });
});

test('prices a Uniswap V4 pool, which lives inside a shared contract', async () => {
  const { v4 } = EVM.base, pool = `0x${'77'.repeat(32)}`, native = `0x${'0'.repeat(40)}`;
  listed = [row(pool, TOSHI, native)];
  base.contracts[v4.view] = { c815641c: (input) => (input === pool.slice(2) ? root(5e7) + word(0) : ''), fa6793d5: word(10n ** 24n) }; // one ETH buys 50 million
  expect(await price()).toMatchObject({ kind: 'v4', at: pool, tokens: [native, TOSHI], quote: 'native', flip: true, cap: 50_000 });
});

test('follows a coin that trades against another token to that token\'s own pool', async () => {
  const stock = `0x${'99'.repeat(20)}`, pool = `0x${'88'.repeat(20)}`, stockPool = `0x${'89'.repeat(20)}`;
  base.contracts[factory('v2')] = { e6a43905: (input) => (input.includes(stock.slice(2)) && input.includes(WETH.slice(2)) ? word(stockPool) : word(0)) };
  base.contracts[stock] = { '313ce567': word(18), '70a08231': word(1000n * 10n ** 18n) };
  base.contracts[stockPool] = { '0dfe1681': word(WETH), d21220a7: word(stock), '0902f1ac': word(100n * 10n ** 18n) + word(1000n * 10n ** 18n) }; // 0.1 ETH, so $250 each
  base.contracts[pool] = { '0dfe1681': word(TOSHI), d21220a7: word(stock), '0902f1ac': word(5n * 10n ** 26n) + word(1000n * 10n ** 18n) };
  listed = [row(pool, TOSHI, stock)];
  const found = await price();
  expect(found).toMatchObject({ at: pool, quote: { at: stockPool, quote: 'native', flip: true }, cap: 500_000 });
});

test('an odd pool in the outside list does not hide the others', async () => {
  const better = `0x${'aa'.repeat(20)}`;
  base.contracts[better] = { ...base.pair, '0902f1ac': word(5n * 10n ** 26n) + word(40n * 10n ** 18n) };
  listed = [{ attributes: { address: PAIR }, relationships: { base_token: id(TOSHI), quote_tokens: { data: [id(WETH).data] } } }, row(better, TOSHI, WETH)];
  expect(await price()).toMatchObject({ at: better, cap: 200_000 });
});

test('refuses a pool too small to trust, and the chain\'s own coin', async () => {
  base.set(0.1);
  await expect(findCoin(chain, TOSHI, call)).rejects.toThrow(/holds only \$250/);
  base.contracts[WETH] = { '313ce567': word(18), '18160ddd': word(1) };
  await expect(findCoin(chain, WETH, call)).rejects.toThrow(/chain's own coin/);
});

test('tells whether an address is on this chain', async () => {
  expect(await isHere(TOSHI, call)).toBe(true);
  expect(await isHere(PAIR, call)).toBe(true);
  expect(await isHere(`0x${'33'.repeat(20)}`, call)).toBe(false);
});

// ---------- live trades ----------

const POOL: EvmPool = { kind: 'v3', at: PAIR, tokens: [TOSHI, WETH], flip: false, decimals: 18, quoteDecimals: 18, quote: 'native' };
const facts = { supply: 1e9, quoteUsd: 2500 };
const swap = word(-5n) + word(7n) + root(2e-8) + word(1) + word(0); // two amounts, the root of the price, and more

test.each([
  ['Uniswap V2', SYNC, word(5n * 10n ** 26n) + word(10n ** 19n)],
  ['Aerodrome', '0xcf2aa50876cdfbb541206f89af0ee78d44a2abf8d328e37fa4917f982149848a', word(5n * 10n ** 26n) + word(10n ** 19n)],
  ['Uniswap V3', '0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67', swap],
  ['PancakeSwap V3', '0x19b47279256b2a23a1665c810c8d55a1758940ee09377d4f8d26497a3577dc83', swap],
  ['Algebra', '0x121cb44ee54098b1a04743c487e7460d8dd429b27f88b1f4d4767396e1a59f79', swap],
  ['Uniswap V4', '0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f', swap],
  ['PancakeSwap Infinity', '0x04206ad2b7c0f463bff3dd4f33c5735b0f2957a351e4f79763a4fa9e775dd237', swap],
])('reads the new price from a %s trade', (_name, topic, words) => {
  const log = { address: PAIR, topics: [topic], data: `0x${words}` };
  expect(priceAfter(POOL, facts, log)).toBeCloseTo(5e-5, 12);
  expect(priceAfter(POOL, facts, { ...log, removed: true })).toBeNull();
  expect(subscriptions(EVM.base, POOL)[0]?.params[1]).toMatchObject({ address: PAIR, topics: [expect.arrayContaining([topic])] });
});

test('ignores an event that carries no price', () => {
  expect(priceAfter(POOL, facts, { address: PAIR, topics: [`0x${'12'.repeat(32)}`], data: '0x' })).toBeNull();
  expect(priceAfter(POOL, facts, { address: PAIR, topics: [SYNC], data: `0x${word(0)}${word(0)}` })).toBeNull();
});
