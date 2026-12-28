import { describe, expect, test } from 'vitest';
import type { Message } from '../kit/bot.ts';
import { TOSHI } from '../kit/evm.ts';
import { scenario } from '../kit/scenario.ts';
import { sleep } from '../kit/servers.ts';
import { COIN } from '../kit/solana.ts';

describe('the button menu', async () => {
  const { solana, bot, live } = await scenario();
  const labels = () => bot.screen().buttons.map((button) => button.text).join(' | ');
  let count = 0, stale: Message;

  test('start opens the menu, and Add coin asks for an address', async () => {
    await bot.say('/start');
    expect(bot.screen().text).toMatch(/no coins yet/);
    expect(await bot.tap('Add coin')).toMatch(/address, or a link/);
  });

  test('a preset sets the target and turns the alarm on', async () => {
    await bot.say(COIN);
    count = bot.sent.length;
    expect(await bot.tap('+25%')).toMatch(/reaches \$62\.5K \(\+25%\)/);
  });

  test('expiry can be set and removed', async () => {
    await bot.tap('Expiry');
    expect(await bot.tap('8h')).toMatch(/Turns off in 8h/);
    await bot.tap('Expiry');
    expect(await bot.tap('Never')).not.toMatch(/Turns off/);
  });

  test('edit changes the target', async () => {
    await bot.tap('Edit target');
    expect(await bot.tap('-50%')).toMatch(/falls to \$25K \(-50%\)/);
  });

  test('turn off keeps the target and disconnects', async () => {
    expect(await bot.tap('Turn off')).toMatch(/🔴[^]*Alarm off\. Target \$25K/);
    expect(await bot.until(() => solana.live === 0)).toBe(true);
  });

  test('turn on uses it again', async () => {
    expect(await bot.tap('Turn on')).toMatch(/🟢[^]*falls to \$25K/);
  });

  test('taps edit the same message instead of sending new ones', () => {
    expect(bot.sent).toHaveLength(count);
  });

  test('the menu lists every coin with its switch', async () => {
    await bot.say(`${TOSHI} 60k`);
    expect(await bot.say('menu')).toMatch(/2 on/);
    expect(labels()).toContain('🟢 WIF | Turn off | 🟢 TOSHI | Turn off | ➕ Add coin');
  });

  test('a typed target asks which coin when it is not clear', async () => {
    expect(await bot.say('70k 3h')).toMatch(/Which coin/);
    expect(await bot.tap('TOSHI')).toMatch(/TOSHI[^]*\$70K[^]*Turns off in 3h/);
  });

  test('a typed target goes to the coin on screen', async () => {
    await bot.say('menu');
    await bot.tap('TOSHI');
    expect(await bot.say('80k')).toMatch(/TOSHI[^]*\$80K/);
  });

  test('all off asks first', async () => {
    await bot.say('menu');
    stale = { ...bot.screen() };
    await bot.tap('All off');
    expect(await bot.say('menu')).toMatch(/2 on/);
    await bot.tap('All off');
    expect(await bot.tap('Yes')).toMatch(/0 on/);
  });

  test('delete asks first, then removes the coin', async () => {
    await bot.tap('WIF', stale);
    await bot.say('menu');
    await bot.tap('TOSHI');
    await bot.tap('Delete');
    expect(await bot.tap('Yes')).toMatch(/TOSHI is deleted/);
    expect(await bot.say('menu')).not.toMatch(/TOSHI/);
  });

  test('an old button for a deleted coin does no harm', async () => {
    expect(await bot.tap('TOSHI', stale)).toMatch(/was deleted/);
  });

  test('the switch on the list stays on the list, and the same tap twice does no harm', async () => {
    await bot.say('menu');
    const copy = { ...bot.screen() };
    await bot.tap('Turn on', copy);
    expect(await bot.tap('Turn on', copy)).toMatch(/Your coins[^]*1 on/);
  });

  test('ignores taps from strangers', async () => {
    const calls = bot.calls.length;
    await bot.tap('Turn off', bot.screen(), 7);
    await sleep(300);
    expect(bot.calls).toHaveLength(calls);
  });

  test('the alert has a stop button that keeps what happened', async () => {
    await live();
    const from = bot.sent.length;
    solana.trade(40);
    const after = await bot.tap('Stop ringing', await bot.waitHit(from, 3000));
    await sleep(9000);
    expect(after).toMatch(/Stopped[^]*WIF on Solana is at \$20K/);
    expect(bot.hits(from)).toHaveLength(0);
  });

  test('a waiting test can be cancelled', async () => {
    await bot.say('menu');
    await bot.tap('Test alarm');
    await bot.say('menu');
    await bot.tap('Cancel the test');
    const from = bot.sent.length;
    await sleep(3000);
    expect(bot.hits(from)).toHaveLength(0);
  });

  test('every button fits Telegram\'s limit and every tap is answered', () => {
    expect(bot.badButtons).toEqual([]);
    expect(bot.calls.filter((call) => call.method === 'answerCallbackQuery').length).toBeGreaterThan(15);
  });
});
