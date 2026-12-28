import { describe, expect, test } from 'vitest';
import { scenario } from '../kit/scenario.ts';
import { sleep } from '../kit/servers.ts';
import { COIN, POOL } from '../kit/solana.ts';

describe('a pump.fun coin that moves to an exchange', async () => {
  const { solana, bot, live } = await scenario({ curve: true });

  test('prices a coin on the pump.fun curve', async () => {
    expect(await bot.say(`${COIN} 60k`)).toMatch(/\$10K/);
  });

  test('follows the coin to its new pool', async () => {
    await live();
    solana.graduate();
    await sleep(3000);
    solana.openPool(100);
    solana.slot++;
    expect(await bot.until(async () => /\$50K/.test(await bot.say('status')), 45_000)).toBe(true);
  });

  test('and rings there', async () => {
    await bot.until(() => solana.watching.has(POOL));
    await sleep(400);
    const from = bot.sent.length;
    solana.trade(125);
    await bot.waitHit(from, 3000);
  });
});
