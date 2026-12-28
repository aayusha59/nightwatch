import { describe, expect, test } from 'vitest';
import { PAIR, SYNC, TOSHI, word } from '../kit/evm.ts';
import { scenario } from '../kit/scenario.ts';
import { sleep } from '../kit/servers.ts';
import { COIN } from '../kit/solana.ts';

describe('two coins on two chains', async () => {
  const { solana, base, bot, live, baseLive } = await scenario();
  let from = 0;

  test('finds an EVM coin and its chain by address', async () => {
    expect(await bot.say(TOSHI.toUpperCase().replace('0X', '0x'))).toMatch(/TOSHI.*Base[^]*\$50K/);
  });

  test('watches both, one of them added by link', async () => {
    await bot.say('60k');
    await bot.say(`https://pump.fun/coin/${COIN} 60k 5h`);
    await live();
    await baseLive();
    const both = await bot.say('status');
    expect(both).toMatch(/2 on/);
    expect(both).toMatch(/TOSHI[^]*WIF[^]*Turns off in 5h/);
  });

  test('stays quiet just under the target', async () => {
    base.trade(11.9);
    await sleep(600);
    expect(bot.hits()).toHaveLength(0);
  });

  test('an EVM trade over the target rings', async () => {
    base.trade(12.1);
    expect((await bot.waitHit(0, 3000)).text).toMatch(/TOSHI on Base is at \$60\.5K/);
  });

  test('a second hit while ringing alerts at once and lists both', async () => {
    from = bot.sent.length;
    const at = solana.trade(121), hit = await bot.waitHit(from, 3000);
    expect(hit.text).toMatch(/TOSHI[^]*WIF/);
    expect(hit.at - at).toBeLessThan(1000);
    await bot.rang();
  });

  test('one chain failing does not stop the other', async () => {
    base.set(10);
    solana.trade(100);
    await sleep(300);
    for (const text of [COIN, '60k', TOSHI, '60k']) await bot.say(text);
    await live();
    await baseLive();
    base.down = true;
    base.dropLive();
    from = bot.sent.length;
    solana.trade(121);
    expect((await bot.waitHit(from, 3000)).text).toMatch(/WIF/);
    await bot.rang();
  });

  test('says which coin lost its price', async () => {
    expect(await bot.until(() => bot.sent.slice(from).some((message) => /lost the live price of TOSHI/.test(message.text)), 40_000)).toBe(true);
  });

  test('and marks its price as old', async () => {
    expect(await bot.until(async () => /old\. I cannot reach/.test(await bot.say('status')), 25_000)).toBe(true);
  });

  test('rings if the target was passed in the meantime', async () => {
    base.down = false;
    base.set(13);
    expect((await bot.waitHit(bot.sent.length, 25_000)).text).toMatch(/TOSHI/);
    await bot.rang();
  });

  test('a trade the chain undid does not ring', async () => {
    base.set(10);
    await bot.say(TOSHI);
    await bot.say('60k');
    await baseLive();
    await sleep(500);
    from = bot.sent.length;
    base.announce({ address: PAIR, removed: true, topics: [SYNC], data: `0x${word(10n ** 26n)}${word(10n ** 26n)}` });
    await sleep(600);
    expect(bot.hits(from)).toHaveLength(0);
  });
});
