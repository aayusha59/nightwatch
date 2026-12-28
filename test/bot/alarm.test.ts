import { describe, expect, test } from 'vitest';
import { scenario } from '../kit/scenario.ts';
import { sleep } from '../kit/servers.ts';
import { COIN } from '../kit/solana.ts';

describe('one alarm on one coin', async () => {
  const { solana, bot, live } = await scenario();
  const lags: number[] = []; // from a trade to the alert being sent, in ms

  test('reads the right name and market cap', async () => {
    expect(await bot.say(COIN)).toMatch(/WIF.*Solana[^]*\$50K/);
  });

  test('sets a target above', async () => {
    expect(await bot.say('60k')).toMatch(/🟢.*WIF[^]*reaches \$60K \(\+20%\)/);
  });

  test('stays quiet just under the target', async () => {
    await live();
    solana.trade(119);
    await sleep(700);
    expect(bot.hits()).toHaveLength(0);
  });

  test('fires on the first trade over the target', async () => {
    const at = solana.trade(121), hit = await bot.waitHit(0, 5000);
    lags.push(hit.at - at);
    expect(hit.text).toBe('MCAP HIT\nWIF on Solana is at $60.5K. Your target was $60K.');
  });

  test('a wrong confirm address does nothing', async () => {
    expect((await bot.rang('wrong')).status).toBe(404);
    expect(await bot.say('status')).toMatch(/ringing/);
  });

  test('sends one alert only once the phone confirms', async () => {
    await bot.rang();
    await sleep(12_000);
    expect(bot.hits()).toHaveLength(1);
  });

  test('the alarm is off afterwards and keeps its target', async () => {
    expect(await bot.say('status')).toMatch(/🔴[^]*Alarm off\. Target \$60K/);
  });

  test('works above and below the price, 8 more times in a row', async () => {
    for (let i = 0; i < 8; i++) {
      const up = i % 2 === 1;
      solana.trade(100);
      await bot.say(up ? '60k' : '40k');
      await live();
      const from = bot.sent.length, at = solana.trade(up ? 125 : 75);
      lags.push((await bot.waitHit(from, 5000)).at - at);
      await bot.rang();
      await sleep(150);
    }
  });

  test('every alert goes out within a second of the trade', () => {
    console.log(`trade to alert sent: ${lags.map((lag) => Math.round(lag)).join(', ')} ms`);
    expect(lags).toHaveLength(9);
    expect(Math.max(...lags)).toBeLessThan(1000);
  });
});
