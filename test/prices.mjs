// Prices coins that are trading right now on each EVM chain and compares them with an outside index.
// The bot may refuse a coin, but it must never show a wrong market cap. Usage: node test/prices.mjs [chain]
import { EVM } from '../src/chains.mjs';
import { findCoin, priceAfter, readCoins, subscriptions } from '../src/evm.mjs';
import { showUsd } from '../src/format.mjs';
import { results, sleep } from './kit.mjs';

const COINS = 5;
const tally = results('prices');
const get = (path) => fetch(`https://api.geckoterminal.com/api/v2${path}`, { headers: { accept: 'application/json' } }).then((r) => (r.ok ? r.json() : null), () => null);

async function check1(id) {
  const chain = EVM[id];
  const rpc = async (method, params, urls = chain.calls) => {
    let why;
    for (let i = 0; i < urls.length * 2; i++) {
      try {
        const { result, error } = await fetch(urls[i % urls.length], { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(7000) }).then((r) => r.json());
        if (result !== undefined && result !== null) return result;
        why = error?.message;
      } catch (error) { why = error.message; }
      await sleep(250);
    }
    throw new Error(why);
  };
  let listed;
  for (let i = 0; i < 4 && !listed; i++) { listed = await get(`/networks/${chain.index}/trending_pools?page=1`); if (!listed) await sleep(6000); }
  if (!listed) return console.log(`SKIP  prices: ${chain.name}, the outside index is busy`);
  const known = [chain.wrapped, ...Object.keys(chain.stables)], seen = new Set();
  const pools = listed.data.filter((p) => { const coin = p.relationships.base_token.data.id.split('_').pop().toLowerCase(); return !known.includes(coin) && !seen.has(coin) && seen.add(coin) && +p.attributes.reserve_in_usd > 20_000; }).slice(0, COINS);
  let priced = 0, trades = 0; const wrong = [], refused = [];
  for (const p of pools) {
    const address = p.relationships.base_token.data.id.split('_').pop().toLowerCase(), outside = +p.attributes.base_token_price_usd;
    try {
      const { symbol, pool } = await findCoin(chain, address, rpc), [now] = await readCoins(chain, [{ address, pool }], rpc);
      if (Math.abs(now.price / outside - 1) < 0.2) priced++; else wrong.push(`${symbol} ${showUsd(now.price * now.supply)}, ${(now.price / outside).toFixed(2)}x the index`);
      // The newest live trade event has to say the same as the pool itself.
      const head = Number(await rpc('eth_blockNumber')), logs = await rpc('eth_getLogs', [{ ...subscriptions(chain, pool)[0].params[1], fromBlock: '0x' + (head - 90).toString(16), toBlock: '0x' + head.toString(16) }]).catch(() => []);
      const last = logs.length && priceAfter(pool, now, logs.at(-1)), [after] = last ? await readCoins(chain, [{ address, pool }], rpc) : [];
      if (last && Math.min(...[now, after].map((s) => Math.abs(last / s.price - 1))) < 0.05) trades++; else if (last) wrong.push(`${symbol} ${pool.kind} trade event says ${(last / now.price).toFixed(2)}x`);
    } catch (error) { refused.push(`${p.attributes.name}: ${error.message}`); }
  }
  tally.check(wrong.length === 0 && priced > 0, `${chain.name}, no wrong prices`, [`${priced} of ${pools.length} priced, ${trades} live trades agree`, ...wrong, ...refused].join('; '));
}

await Promise.all((process.argv[2] ? [process.argv[2]] : Object.keys(EVM)).map(check1));
process.exit(tally.failed ? 1 : 0);
