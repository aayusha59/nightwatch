// Prices coins that are trading right now on each EVM chain and compares them with an outside index.
// The bot may refuse a coin, but it must never show a wrong market cap.
import type { Address } from 'viem';
import { beforeAll, describe, expect, test } from 'vitest';
import * as z from 'zod';
import { EVM, EVM_IDS } from '../../src/chains.ts';
import { findCoin, priceAfter, readCoins, subscriptions } from '../../src/evm.ts';
import { showUsd } from '../../src/format.ts';
import { type Call, Nodes, reason } from '../../src/net.ts';
import { trending } from '../kit/index-of-pools.ts';
import { sleep } from '../kit/servers.ts';

const COINS = 5;
const away = (a: number, b: number) => Math.abs(a / b - 1);

// Many coins one after another is more than the free servers like, so ask twice.
const patient = (nodes: Nodes): Call => async (...question) => {
  try { return await nodes.call(...question); } catch { await sleep(2500); return nodes.call(...question); }
};

describe.concurrent('no wrong prices', () => {
  let lists: Awaited<ReturnType<typeof trending>>;
  beforeAll(async () => { lists = await trending(); });

  test.each(EVM_IDS)('%s', async (id) => {
    const chain = EVM[id], rpc = patient(new Nodes(chain.name, chain));
    const seen = new Set<string>([chain.wrapped, ...Object.keys(chain.stables)]);
    const pools = lists[id].filter(({ coin, reserve }) => !seen.has(coin) && seen.add(coin) && reserve > 20_000).slice(0, COINS);

    let priced = 0, trades = 0;
    const wrong: string[] = [], refused: string[] = [];
    for (const listing of pools) {
      try {
        const found = await findCoin(chain, listing.coin.toLowerCase() as Address, rpc), [now] = found ? await readCoins(chain, [found], rpc) : [];
        if (!found || !now) throw new Error('not found');
        if (away(now.price, listing.usd) < 0.2) priced++; else wrong.push(`${found.symbol} ${showUsd(now.price * now.supply)}, ${(now.price / listing.usd).toFixed(2)}x the index`);

        // The newest live trade event has to say the same as the pool itself.
        const head = Number(await rpc(z.string(), 'eth_blockNumber')), filter = z.object({}).loose().parse(subscriptions(chain, found.pool)[0]?.params[1]);
        const logs = await rpc(z.array(z.unknown()), 'eth_getLogs', [{ ...filter, fromBlock: `0x${(head - 90).toString(16)}`, toBlock: `0x${head.toString(16)}` }]).catch(() => null);
        const last = logs?.length ? priceAfter(found.pool, now, logs.at(-1)) : null;
        if (last === null) continue;
        const [after] = await readCoins(chain, [found], rpc);
        if (Math.min(away(last, now.price), away(last, after?.price ?? now.price)) < 0.05) trades++; else wrong.push(`${found.symbol} ${found.pool.kind} trade event says ${(last / now.price).toFixed(2)}x`);
      } catch (error) { refused.push(`${listing.name}: ${reason(error)}`); }
    }
    console.log(`${chain.name}: ${priced} of ${pools.length} priced, ${trades} live trades agree${refused.length ? `\nrefused: ${refused.join('; ')}` : ''}`);
    expect(wrong).toEqual([]);
    expect(priced).toBeGreaterThan(0);
  });
});
