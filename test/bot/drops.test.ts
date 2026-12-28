import { describe, expect, test } from 'vitest';
import { scenario } from '../kit/scenario.ts';
import { sleep } from '../kit/servers.ts';
import { COIN } from '../kit/solana.ts';

describe('lost connections and restarts', async () => {
  const { solana, bot, live } = await scenario();

  test('both live connections come back', async () => {
    await bot.say(`${COIN} 60k`);
    await live();
    await sleep(3500);
    solana.dropLive();
    await sleep(20);
    expect(await bot.until(() => solana.live === 2)).toBe(true);
  });

  test('a hit while disconnected still rings', async () => {
    solana.refuseLive = true;
    solana.dropLive();
    solana.trade(130);
    await bot.waitHit(0, 15_000);
    await bot.rang();
  });

  test('carries on by itself after a restart', async () => {
    solana.refuseLive = false;
    solana.trade(100);
    await bot.say('60k');
    await sleep(1500);
    await bot.stop();
    await sleep(1500);
    solana.slot++;
    await bot.start();
    expect(await bot.until(() => solana.live === 2, 90_000)).toBe(true);
    expect(await bot.say('status')).toMatch(/reaches \$60K/);
  });

  test('and still rings', async () => {
    const from = bot.sent.length;
    await sleep(300);
    solana.trade(140);
    await bot.waitHit(from, 3000);
  });
});
