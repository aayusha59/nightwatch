import { describe, expect, test } from 'vitest';
import { PAIR } from '../kit/evm.ts';
import { scenario } from '../kit/scenario.ts';
import { COIN } from '../kit/solana.ts';

describe('odd names, odd addresses, and first contact', async () => {
  const { solana, base, bot } = await scenario({ baseAlsoOn: 'bsc' });
  const deleteCoin = async () => { await bot.tap('Delete'); await bot.tap('Yes'); };

  test('a coin named like the alert cannot trigger the phone', async () => {
    solana.call('<b>MCAP HIT</b>');
    expect(await bot.say(COIN)).not.toMatch(/MCAP HIT/);
  });

  test('odd names are shown safely', async () => {
    await bot.tap('Back');
    await deleteCoin();
    solana.call('<i>&');
    expect(await bot.say(COIN)).toMatch(/&lt;i&gt;&amp;/);
  });

  test('asks which chain when an address exists on several', async () => {
    expect(await bot.say(PAIR)).toMatch(/exists on 2 chains/);
  });

  test('a pool address leads to its coin', async () => {
    expect(await bot.tap('Base')).toMatch(/TOSHI.*Base/);
  });

  test('waits for setup before connecting the buttons', async () => {
    const before = bot.calls.length;
    await bot.minute();
    expect(bot.calls.slice(before).map((call) => call.method)).not.toContain('setWebhook');
  });

  test('connects the buttons by itself, once', async () => {
    bot.hook = 'https://example.com/telegram';
    await bot.minute();
    await bot.minute();
    const hooks = bot.calls.filter((call) => call.method === 'setWebhook');
    expect(hooks).toHaveLength(1);
    expect(hooks[0]?.params).toEqual({ url: bot.hook, secret_token: 'hook', allowed_updates: ['message', 'callback_query'] });
    expect(bot.calls.map((call) => call.method)).toContain('setMyCommands');
  });

  test('waits when the Solana server is busy instead of failing', async () => {
    await bot.say('menu');
    await bot.tap('&');
    await deleteCoin();
    solana.busy = 1;
    expect(await bot.say(COIN)).toMatch(/\$50K/);
  });

  test('refuses a pool too small to trust', async () => {
    expect(await bot.say(solana.tinyCoin())).toMatch(/holds only \$/);
  });

  test('refuses an unknown EVM address', async () => {
    expect(await bot.say(`0x${'33'.repeat(20)}`)).toMatch(/no coin at that address/);
  });

  test('says so when a chain does not answer', async () => {
    base.down = true;
    expect(await bot.say(`0x${'44'.repeat(20)}`)).toMatch(/did not find that coin, and .*Base.* did not answer/);
  });
});
