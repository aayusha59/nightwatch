import { describe, expect, test } from 'vitest';
import { scenario } from '../kit/scenario.ts';
import { sleep } from '../kit/servers.ts';
import { COIN } from '../kit/solana.ts';

describe('alarms that turn themselves off', async () => {
  const { solana, bot, live } = await scenario();
  const expired = async (from: number) => {
    const note = () => bot.sent.slice(from).find((message) => /expired/.test(message.text));
    await bot.until(() => note() !== undefined, 25_000);
    return note();
  };
  let from = 0;

  test('hours alone need an alarm to act on', async () => {
    await bot.say(COIN);
    expect(await bot.say('8h')).toMatch(/nothing to expire/);
  });

  test('sets a target with an expiry', async () => {
    expect(await bot.say(`${COIN} 60k 8h`)).toMatch(/reaches \$60K.*\nTurns off in 8h/);
  });

  test('hours alone change the time and keep the target', async () => {
    expect(await bot.say('1.5 hours')).toMatch(/\$60K.*\nTurns off in 1h 30m/);
  });

  test('zero hours changes nothing', async () => {
    expect(await bot.say('60k 0h')).toMatch(/Paste a coin/);
    expect(await bot.say('status')).toMatch(/1h 30m/);
  });

  test('a new target keeps the expiry', async () => {
    expect(await bot.say('70k')).toMatch(/\$70K.*\nTurns off in 1h 30m/);
  });

  test('still rings before it expires', async () => {
    await bot.say('60k');
    await live();
    from = bot.sent.length;
    solana.trade(125);
    await bot.waitHit(from, 3000);
    await bot.rang();
    await sleep(300);
  });

  test('an alarm set again after ringing does not expire', async () => {
    solana.trade(100);
    expect(await bot.say('60k')).not.toMatch(/Turns off/);
  });

  test('turns itself off on time, quietly, and disconnects', async () => {
    from = bot.sent.length;
    await bot.say('60k 0.002h');
    const note = await expired(from);
    await sleep(300);
    expect(note?.text).toMatch(/did not reach \$60K/);
    expect(note?.silent).toBe(true);
    expect(await bot.until(() => solana.live === 0)).toBe(true);
  });

  test('a hit after that does not ring', async () => {
    solana.trade(130);
    await sleep(1500);
    expect(bot.hits(from)).toHaveLength(0);
    expect(await bot.say('status')).toMatch(/Alarm off/);
  });

  test('expires without ringing if the bot was down at the time', async () => {
    solana.trade(100);
    from = bot.sent.length;
    await bot.say('60k 0.003h');
    await bot.stop();
    await sleep(11_500);
    solana.trade(130);
    await bot.start();
    expect(await expired(from)).toBeDefined();
    expect(bot.hits(from)).toHaveLength(0);
  });
});
