import { describe, expect, test } from 'vitest';
import { factory, PAIR, SYNC, TOSHI, WETH, word } from '../kit/evm.ts';
import { scenario } from '../kit/scenario.ts';
import { sleep } from '../kit/servers.ts';

describe('a coin with two pools', async () => {
  const { base, bot, baseLive } = await scenario({ env: { SEARCH_MS: 2000 } });
  const OTHER = `0x${'55'.repeat(20)}`;
  const second = (eths: number, coins: number) => { base.contracts[OTHER] = { ...base.pair, '0902f1ac': word(BigInt(coins) * 10n ** 18n) + word(BigInt(eths * 1000) * 10n ** 15n) }; };

  test('picks the pool with the most money, not the first one', async () => {
    second(1, 10e6);
    base.contracts[factory('stable')] = { '79bc57d5': (pair) => (pair.includes(WETH.slice(2)) ? word(OTHER) : word(0)) };
    expect(await bot.say(`${TOSHI} 900k`)).toMatch(/\$50K/);
  });

  test('looks again later and stays with the better pool', async () => {
    await baseLive();
    const { calls } = base;
    await sleep(6000);
    expect(base.calls).toBeGreaterThan(calls + 4);
    for (const ask of base.asks) expect(ask.address).toBe(PAIR);
  });

  test('follows the money when it moves to another pool', async () => {
    base.pair['0902f1ac'] = word(5n * 10n ** 24n) + word(10n ** 17n);
    second(100, 5e9);
    expect(await bot.until(() => base.asks.length === 2 && base.asks.every((ask) => ask.address === OTHER), 25_000)).toBe(true);
  });

  test('and rings there', async () => {
    const from = bot.sent.length;
    base.announce({ address: OTHER, topics: [SYNC], data: `0x${word(5n * 10n ** 26n)}${word(200n * 10n ** 18n)}` });
    expect((await bot.waitHit(from, 3000)).text).toMatch(/TOSHI on Base is at \$1M/);
  });
});
