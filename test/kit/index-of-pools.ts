// The outside index the network tests compare with and pick busy coins from.
import * as z from 'zod';
import { EVM, EVM_IDS } from '../../src/chains.ts';
import { sleep } from './servers.ts';

type EvmId = (typeof EVM_IDS)[number];

const number = z.coerce.number().catch(0);
const Pool = z.object({
  attributes: z.object({ name: z.string(), base_token_price_usd: number, reserve_in_usd: number, transactions: z.object({ m5: z.object({ buys: number }) }) }),
  relationships: z.object({ base_token: z.object({ data: z.object({ id: z.string() }) }) }),
}).transform(({ attributes, relationships }) => ({ name: attributes.name, usd: attributes.base_token_price_usd, reserve: attributes.reserve_in_usd, buys: attributes.transactions.m5.buys, coin: relationships.base_token.data.id.split('_').at(-1) ?? '' }));
export type ListedPool = z.infer<typeof Pool>;

// Pools with the most attention right now, on every EVM chain. One request at a time, because the index allows few a minute.
export async function trending(): Promise<Record<EvmId, ListedPool[]>> {
  const lists = {} as Record<EvmId, ListedPool[]>;
  for (const id of EVM_IDS) {
    for (let i = 0; !lists[id]; i++) {
      const response = await fetch(`https://api.geckoterminal.com/api/v2/networks/${EVM[id].index}/trending_pools?page=1`, { headers: { accept: 'application/json' } }).catch(() => null);
      if (response?.ok) lists[id] = z.object({ data: z.array(z.unknown()) }).parse(await response.json()).data.flatMap((row) => Pool.safeParse(row).data ?? []);
      else if (i === 8) throw new Error('the outside index is busy, try again in a minute');
      await sleep(response?.ok ? 1000 : 8000);
    }
  }
  return lists;
}
