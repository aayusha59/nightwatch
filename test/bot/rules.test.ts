import { describe, expect, test } from 'vitest';
import { scenario } from '../kit/scenario.ts';
import { sleep } from '../kit/servers.ts';
import { COIN, NOT_A_COIN } from '../kit/solana.ts';

describe('who may use the bot, tests, and retries', async () => {
  const { solana, bot, live } = await scenario({ pastedTwice: true });

  test('refuses a wrong Telegram secret', async () => {
    expect((await bot.post('test', { secret: 'wrong' })).status).toBe(404);
  });

  test('ignores strangers', async () => {
    await bot.post('test', { chat: 7 });
    await sleep(500);
    expect(bot.sent).toHaveLength(0);
  });

  test('asks for a coin first', async () => {
    expect(await bot.say('5m')).toMatch(/address first/);
    expect(await bot.say('hello')).toMatch(/Paste a coin/);
  });

  test('adding liquidity does not ring', async () => {
    await bot.say(`${COIN} 40k`);
    await live();
    await solana.addLiquidity(() => sleep(600));
    expect(bot.hits()).toHaveLength(0);
  });

  test('a mistyped coin changes nothing', async () => {
    const answer = await bot.say(NOT_A_COIN);
    expect(answer).toMatch(/no coin at that address/);
    expect(answer).toMatch(/1 alarm is on/);
    expect(await bot.say('status')).toMatch(/falls to \$40K/);
  });

  test('a test waits, then retries on schedule until the phone confirms', async () => {
    const from = bot.sent.length, asked = performance.now(), { lookups } = solana;
    await bot.say('test');
    await sleep(20_000);
    const rings = bot.hits(from), gaps = rings.slice(1).map((ring, i) => (ring.at - (rings[i]?.at ?? 0)) / 1000);
    expect(rings).toHaveLength(3);
    expect((rings[0]?.at ?? 0) - asked).toBeGreaterThan(1900);
    for (const gap of gaps) { expect(gap).toBeGreaterThan(7.5); expect(gap).toBeLessThan(10); }
    await bot.rang();
    await sleep(1500);
    expect(solana.lookups).toBe(lookups);
  });

  test('reports how long the phone took', () => {
    expect(bot.screen().text).toMatch(/rang 1\d\.\d seconds after the first alert \(alerts sent: 3\)/);
  });

  test('the real alarm stays on through a test', async () => {
    expect(await bot.say('status')).toMatch(/falls to \$40K/);
  });

  test('a longer test waits, and an old confirmation does not cancel it', async () => {
    expect(await bot.say('test 10')).toMatch(/10 minutes/);
    await bot.rang();
    await sleep(300);
    expect(await bot.say('status')).toMatch(/A test will ring/);
  });

  test('a real hit rings while a test is waiting', async () => {
    const from = bot.sent.length;
    solana.trade(150);
    const { text } = await bot.waitHit(from, 3000);
    expect(text).toMatch(/WIF/);
    expect(text).not.toMatch(/test/);
  });

  test('stop ends the ringing', async () => {
    expect(await bot.say('stop')).toMatch(/Stopped/);
    const from = bot.sent.length;
    await sleep(9000);
    expect(bot.hits(from)).toHaveLength(0);
  });

  test('stop turns alarms off and disconnects', async () => {
    await bot.say('30k');
    await live();
    expect(await bot.say('stop')).toMatch(/Every alarm is off/);
    expect(await bot.until(() => solana.live === 0)).toBe(true);
  });
});
