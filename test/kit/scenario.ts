// One bot with its own fake chains. The tests of a file run in order and share it, like one evening of using the bot.
import { afterAll, beforeAll, onTestFailed, beforeEach } from 'vitest';
import { EVM_IDS } from '../../src/chains.ts';
import { runBot } from './bot.ts';
import { baseMarket, fakeEvm } from './evm.ts';
import { sleep } from './servers.ts';
import { solanaMarket } from './solana.ts';

interface Options { curve?: boolean; pastedTwice?: boolean; baseAlsoOn?: 'bsc'; env?: Record<string, number> }

export async function scenario({ curve = false, pastedTwice = false, baseAlsoOn, env = {} }: Options = {}) {
  const solana = await solanaMarket({ curve }), base = await baseMarket(), nothing = await fakeEvm();
  const servers = Object.fromEntries(EVM_IDS.map((id) => [`RPC_${id.toUpperCase()}`, id === 'base' || id === baseAlsoOn ? base.url : nothing.url]));
  const bot = await runBot(pastedTwice ? solana.url + solana.url : solana.url, { ...servers, OUTAGE_MS: 15_000, ...env });

  beforeAll(bot.start);
  afterAll(async () => { await bot.close(); for (const chain of [solana, base, nothing]) chain.close(); });
  beforeEach(() => {
    onTestFailed(() => console.log(`the Worker's errors:\n${bot.log().split('\n').filter((line) => /error|fail/i.test(line)).slice(-8).join('\n')}\nlast screen: ${bot.sent.at(-1)?.text}`));
  });

  // Waits until both live connections to a chain are up.
  const live = async () => { await bot.until(() => solana.live === 2 && solana.watching.size > 0, 10_000); await sleep(400); };
  const baseLive = () => bot.until(() => base.live === 2);
  return { solana, base, bot, live, baseLive };
}
