// Finds a coin's pool on an EVM chain and turns contract state or a trade event into a dollar price.
import { Refusal } from './format.mjs';

const MULTICALL = '0xca11bde05977b3631167028862be2a173976ca11';
const ZERO = '0x' + '0'.repeat(40), DEAD = '0x000000000000000000000000000000000000dead';
const MIN_LIQUIDITY_USD = 1000;
const PLENTY_USD = 100_000; // with this much in a pool, no other pool sets the price
const ENOUGH_TRADES = 6;
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

// Function ids, each named after the contract function it calls.
const FN = {
  symbol: '0x95d89b41', decimals: '0x313ce567', totalSupply: '0x18160ddd', balanceOf: '0x70a08231',
  token0: '0x0dfe1681', token1: '0xd21220a7', liquidity: '0x1a686502', stable: '0x22be3de1',
  getReserves: '0x0902f1ac', slot0: '0x3850c7bd', globalState: '0xe76c01e4',
  getSlot0: '0xc815641c', getLiquidity: '0xfa6793d5', poolKeys: '0x86b6be7d', poolIdToPoolKey: '0x0e2d484a',
  getPair: '0xe6a43905', poolByFee: '0x1698ee82', poolBySpacing: '0x28af8d0b', poolByStable: '0x79bc57d5', poolByPair: '0xd9a641e1',
};

const hex = (n) => BigInt(n).toString(16).padStart(64, '0');
const pad = (address) => address.slice(2).toLowerCase().padStart(64, '0');
const num = (word) => (word ? BigInt('0x' + word) : 0n);
const addressOf = (word) => '0x' + word.slice(24);
const words = (data) => (data ?? '').replace(/^0x/, '').match(/.{64}/g) ?? [];

// Every pool boils down to one ratio: how much raw token1 one raw token0 costs.
const fromSqrt = (sqrt) => (Number(sqrt) / 2 ** 96) ** 2;
const fromReserves = (r0, r1) => Number(r1) / Number(r0);

// Trade events that carry the new price. All concentrated pools put it in the third data word.
const EVENTS = {
  '0x1c411e9a96e071241c2f21f7726b17ae89e3cab4c78be50e062b03a9fffbbad1': (w) => fromReserves(num(w[0]), num(w[1])), // Sync, Uniswap V2 and its copies
  '0xcf2aa50876cdfbb541206f89af0ee78d44a2abf8d328e37fa4917f982149848a': (w) => fromReserves(num(w[0]), num(w[1])), // Sync, Aerodrome
  '0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67': (w) => fromSqrt(num(w[2])), // Swap, Uniswap V3 and its copies
  '0x19b47279256b2a23a1665c810c8d55a1758940ee09377d4f8d26497a3577dc83': (w) => fromSqrt(num(w[2])), // Swap, PancakeSwap V3
  '0x121cb44ee54098b1a04743c487e7460d8dd429b27f88b1f4d4767396e1a59f79': (w) => fromSqrt(num(w[2])), // Swap, Algebra
  '0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f': (w) => fromSqrt(num(w[2])), // Swap, Uniswap V4
  '0x04206ad2b7c0f463bff3dd4f33c5735b0f2957a351e4f79763a4fa9e775dd237': (w) => fromSqrt(num(w[2])), // Swap, PancakeSwap Infinity
};

// How to read each kind of pool. `at` is the pool's own address, or its id inside a shared manager contract.
const KINDS = {
  v2: { read: (p) => [p.at, FN.getReserves], ratio: (w) => fromReserves(num(w[0]), num(w[1])) },
  v3: { read: (p) => [p.at, FN.slot0], ratio: (w) => fromSqrt(num(w[0])) },
  algebra: { read: (p) => [p.at, FN.globalState], ratio: (w) => fromSqrt(num(w[0])) },
  v4: { read: (p, chain) => [chain.v4.view, FN.getSlot0 + p.at.slice(2)], ratio: (w) => fromSqrt(num(w[0])), manager: (chain) => chain.v4.manager },
  infinity: { read: (p, chain) => [chain.infinity, FN.getSlot0 + p.at.slice(2)], ratio: (w) => fromSqrt(num(w[0])), manager: (chain) => chain.infinity },
};

async function multicall(calls, rpc) {
  if (!calls.length) return [];
  const tuples = calls.map(([to, data]) => {
    const body = data.slice(2), size = body.length / 2;
    return pad(to) + hex(1) + hex(96) + hex(size) + body.padEnd(Math.ceil(size / 32) * 64, '0');
  });
  let at = calls.length * 32;
  const offsets = tuples.map((t) => { const here = hex(at); at += t.length / 2; return here; });
  const data = '0x82ad56cb' + hex(32) + hex(calls.length) + offsets.join('') + tuples.join('');
  const out = (await rpc('eth_call', [{ to: MULTICALL, data }, 'latest'])).slice(2);
  const word = (byte) => Number(num(out.slice(byte * 2, byte * 2 + 64)));
  return calls.map((_, i) => {
    const tuple = 64 + word(64 + i * 32), body = tuple + word(tuple + 32), size = word(body);
    return word(tuple) && size ? out.slice((body + 32) * 2, (body + 32 + size) * 2) : null; // null: the call failed or returned nothing
  });
}

function text(data) {
  if (!data) return null;
  const w = words(data), raw = w.length > 2 ? data.slice(128, 128 + Number(num(w[1])) * 2) : w[0]; // old tokens return 32 plain bytes
  return Buffer.from(raw, 'hex').toString('utf8').replace(/\0/g, '') || null;
}

const isQuote = (chain, token) => token === ZERO || token === chain.wrapped || token in chain.stables;
const quoteDecimals = (chain, token) => chain.stables[token] ?? 18;

// Dollars per whole coin, from the pool's ratio. `quoteUsd` is what one whole quote token is worth.
const priceFrom = (pool, ratio, quoteUsd) => (pool.flip ? 1 / ratio : ratio) * 10 ** (pool.decimals - pool.quoteDecimals) * quoteUsd;

// ---------- finding a pool ----------

// Pools at the addresses the exchanges themselves publish.
function factoryCalls(chain, coin, quotes) {
  const pair = (quote) => pad(coin) + pad(quote);
  return quotes.filter((q) => q !== ZERO).flatMap((q) => chain.factories.flatMap(({ at, type, sizes = [] }) => ({
    v2: () => [[at, FN.getPair + pair(q)]],
    fee: () => sizes.map((s) => [at, FN.poolByFee + pair(q) + hex(s)]),
    spacing: () => sizes.map((s) => [at, FN.poolBySpacing + pair(q) + hex(s)]),
    stable: () => [[at, FN.poolByStable + pair(q) + hex(0)]],
    algebra: () => [[at, FN.poolByPair + pair(q)]],
  })[type]()));
}

// Looks at the last few blocks first, then further back only for a quiet coin.
async function recentTransfers(chain, coin, rpc, thorough) {
  const head = Number(await rpc('eth_blockNumber', [])), hexed = (n) => '0x' + Math.max(0, n).toString(16);
  const search = (from, to, urls) => rpc('eth_getLogs', [{ address: coin, topics: [TRANSFER], fromBlock: hexed(from), toBlock: hexed(to) }], urls).then((logs) => logs.filter((l) => l.topics.length === 3).slice(-400), () => []);
  const step = (i) => search(head - i * 100 - 99, head - i * 100);
  let logs = await step(0);
  for (const span of chain.reach.spans) if (logs.length < ENOUGH_TRADES) logs = [...logs, ...await search(head - span, head, [chain.reach.url])];
  if (thorough && logs.length < ENOUGH_TRADES) logs = [...logs, ...(await Promise.all([1, 2, 3, 4, 5].map(step))).flat()];
  return logs;
}

// Contracts the coin moved through in its latest trades, and the ids of any V4-style pools those trades used.
async function recentPools(chain, coin, rpc, thorough) {
  const logs = await recentTransfers(chain, coin, rpc, thorough), count = {}, shared = new Set();
  const managers = [chain.v4?.manager, chain.infinity, chain.infinityVault].filter(Boolean);
  for (const { topics, transactionHash } of logs) for (const side of [topics[1], topics[2]]) {
    const party = addressOf(side.slice(2));
    if (managers.includes(party)) shared.add(transactionHash); else count[party] = (count[party] ?? 0) + 1;
  }
  const busiest = Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([at]) => ({ at, seen: true }));
  const receipts = await Promise.all([...shared].slice(0, 3).map((hash) => rpc('eth_getTransactionReceipt', [hash]).catch(() => null)));
  return [...busiest, ...receipts.flatMap((receipt) => sharedPools(receipt?.logs ?? [], coin, managers))];
}

// Launchpads often skip registering a V4 pool's two tokens, so match the amounts of the trade to the tokens that moved.
function sharedPools(logs, coin, managers) {
  const moved = logs.filter((l) => l.topics[0] === TRANSFER && l.topics.length === 3 && [l.topics[1], l.topics[2]].some((t) => managers.includes(addressOf(t.slice(2)))))
    .map((l) => ({ token: l.address.toLowerCase(), amount: Number(num(l.data.slice(2, 66))) }));
  const tokenOf = (amount) => moved.find((m) => Math.abs(m.amount - amount) <= amount * 0.02)?.token;
  return logs.filter((l) => managers.includes(l.address.toLowerCase()) && l.topics.length > 1 && EVENTS[l.topics[0]]).map((l) => {
    const [a, b] = words(l.data).slice(0, 2).map((w) => Math.abs(Number(BigInt.asIntN(256, num(w)))));
    const [first, second] = [tokenOf(a), tokenOf(b)];
    const tokens = second === coin && first !== coin ? [first ?? ZERO, coin] : first === coin && second ? [coin, second] : null; // the chain's own coin has no transfer and always sorts first
    return { at: l.topics[1], tokens, seen: true };
  });
}

// An index of pools, used only to learn where a quiet coin trades. The price always comes from the chain.
async function listedPools(chain, coin) {
  let response;
  for (const wait of [0, 1200, 2500]) {
    await new Promise((done) => setTimeout(done, wait));
    response = await fetch(`https://api.geckoterminal.com/api/v2/networks/${chain.index}/tokens/${coin}/pools?page=1`, { headers: { accept: 'application/json', 'user-agent': 'pool-lookup' }, signal: AbortSignal.timeout(4000) });
    if (response.status !== 429) break;
  }
  if (!response.ok) return [];
  const { data = [] } = await response.json();
  const token = (p, side) => p.relationships[side].data.id.split('_').pop().toLowerCase();
  return data.slice(0, 10).map((p) => ({ at: p.attributes.address.toLowerCase(), tokens: [token(p, 'base_token'), token(p, 'quote_token')].sort() }));
}

// Asks the chain what each candidate really is. Anything that is not a pool holding this coin drops out.
async function identify(chain, coin, candidates, rpc) {
  const merged = {};
  for (const c of candidates) merged[c.at] = { at: c.at, tokens: c.tokens ?? merged[c.at]?.tokens, seen: c.seen ?? merged[c.at]?.seen };
  const pools = Object.values(merged).filter(({ at }) => at !== coin && !/^0x0*$/.test(at));
  const single = pools.filter(({ at }) => at.length === 42), shared = pools.filter(({ at }) => at.length === 66);
  const asked = ['token0', 'token1', 'slot0', 'globalState', 'getReserves', 'liquidity', 'stable'];
  const one = [], two = [];
  for (const { at } of single) for (const f of asked) one.push([at, FN[f]]);
  for (const { at } of shared) {
    if (chain.v4) two.push([chain.v4.positions, FN.poolKeys + at.slice(2, 52).padEnd(64, '0')], [chain.v4.view, FN.getSlot0 + at.slice(2)], [chain.v4.view, FN.getLiquidity + at.slice(2)]);
    if (chain.infinity) two.push([chain.infinity, FN.poolIdToPoolKey + at.slice(2)], [chain.infinity, FN.getSlot0 + at.slice(2)], [chain.infinity, FN.getLiquidity + at.slice(2)]);
  }
  const answers = await multicall([...one, ...two], rpc), out = [];
  const add = (kind, at, tokens, state, liquidity) => {
    if (!tokens.includes(coin)) return;
    const flip = tokens[1] === coin, quote = tokens[flip ? 0 : 1], ratio = KINDS[kind].ratio(words(state));
    if (Number.isFinite(ratio) && ratio > 0) out.push({ kind, at, tokens, flip, quote, ratio, state, liquidity, seen: merged[at].seen ?? false });
  };
  single.forEach(({ at }, i) => {
    const a = Object.fromEntries(asked.map((f, j) => [f, answers[i * asked.length + j]]));
    if (!a.token0 || !a.token1 || num(a.stable) === 1n) return;
    const kind = a.slot0 ? 'v3' : a.globalState ? 'algebra' : a.getReserves ? 'v2' : null;
    if (kind && (kind === 'v2' || num(a.liquidity) > 0n)) add(kind, at, [addressOf(a.token0), addressOf(a.token1)], a.slot0 ?? a.globalState ?? a.getReserves, num(a.liquidity));
  });
  let at = one.length;
  for (const pool of shared) for (const kind of ['v4', 'infinity']) {
    if (!chain[kind]) continue;
    const [key, state, liquidity] = answers.slice(at, at += 3), w = words(key), registered = num(w[1]) ? [addressOf(w[0]), addressOf(w[1])] : null;
    if (state && num(liquidity) > 0n && (registered ?? pool.tokens)) add(kind, pool.at, registered ?? pool.tokens, state, num(liquidity));
  }
  return out;
}

// How many dollars of the quote token stand behind the price. A narrow position looks deeper than the money in it, so cap it.
function depthUsd(pool, balance, quoteDecimals, quoteUsd) {
  const root = Math.sqrt(pool.ratio), inRange = pool.flip ? Number(pool.liquidity) / root : Number(pool.liquidity) * root;
  const raw = pool.kind === 'v2' ? Number(num(words(pool.state)[pool.flip ? 0 : 1])) : balance === null ? inRange : Math.min(inRange, Number(balance) * 20);
  return raw / 10 ** quoteDecimals * quoteUsd;
}

// A pool the coin just traded in beats a somewhat bigger one that may have gone stale.
const weight = (p) => p.usd * (p.seen ? 10 : 1);
const strongest = (ranked) => ranked.sort((a, b) => weight(b) - weight(a))[0] ?? null;

async function bestPool(chain, coin, decimals, rpc, hops, current = []) {
  const quotes = [chain.wrapped, ...Object.keys(chain.stables)].filter((q) => q !== coin);
  const [official, recent, listed] = await Promise.all([
    multicall(factoryCalls(chain, coin, quotes), rpc).then((found) => found.filter((d) => d && num(d)).map((d) => ({ at: addressOf(d) }))),
    recentPools(chain, coin, rpc, hops > 0).catch(() => []),
    listedPools(chain, coin).catch(() => []),
  ]);
  const pools = await identify(chain, coin, [...current, ...official, ...recent, ...listed], rpc);
  const known = pools.filter((p) => isQuote(chain, p.quote));
  const [native, ...balances] = await multicall([KINDS[chain.usd.kind].read(chain.usd, chain), ...known.map((p) => [p.quote === ZERO ? chain.wrapped : p.quote, FN.balanceOf + pad(p.at.slice(0, 42))])], rpc);
  const nativeUsd = priceFrom(chain.usd, KINDS[chain.usd.kind].ratio(words(native)), 1);
  const ranked = known.map((p, i) => {
    const stable = p.quote in chain.stables, d = quoteDecimals(chain, p.quote);
    const usd = depthUsd(p, KINDS[p.kind].manager ? null : num(balances[i]), d, stable ? 1 : nativeUsd);
    return { usd, seen: p.seen, pool: { kind: p.kind, at: p.at, tokens: p.tokens, flip: p.flip, decimals, quoteDecimals: d, quote: stable ? 'usd' : 'native' } };
  });
  if (strongest(ranked)?.usd >= PLENTY_USD || !hops) return strongest(ranked);

  // Some coins mainly trade against another token, such as a stock token. Price that token through its own pool.
  const others = pools.filter((p) => !isQuote(chain, p.quote)).sort((a, b) => b.seen - a.seen || Number(b.liquidity) - Number(a.liquidity)).slice(0, 2);
  let unpriced = false;
  for (const p of others) {
    const [size] = await multicall([[p.quote, FN.decimals]], rpc), d = Number(num(size));
    const quote = await bestPool(chain, p.quote, d, rpc, hops - 1);
    if (!(quote?.usd >= MIN_LIQUIDITY_USD)) { unpriced ||= p.seen; continue; }
    unpriced = false;
    const [balance, ...state] = await multicall([[p.quote, FN.balanceOf + pad(p.at.slice(0, 42))], ...stateCalls(chain, quote.pool)], rpc);
    const quoteUsd = usdOf(chain, quote.pool, state);
    ranked.push({ usd: depthUsd(p, KINDS[p.kind].manager ? null : num(balance), d, quoteUsd), seen: p.seen, pool: { kind: p.kind, at: p.at, tokens: p.tokens, flip: p.flip, decimals, quoteDecimals: d, quote: quote.pool } });
    break; // one is enough, and a second search could pass Cloudflare's limit of 50 requests
  }
  const best = strongest(ranked);
  if (unpriced && !best?.seen) throw new Refusal(`That coin trades against another token on ${chain.name} that I cannot price, so I would show you a wrong market cap.`);
  return best;
}

// Whether an address is a coin or a pool on this chain. One request, so every chain can be asked at once.
export async function isHere(chain, address, rpc) {
  const [decimals, token0] = await multicall([[address, FN.decimals], [address, FN.token0]], rpc);
  return !!(decimals || token0);
}

// Accepts a coin address or a pool address. Null when it is neither on this chain.
// known: the pool in use, so that a search that misses it cannot settle for a worse one.
export async function findCoin(chain, coin, rpc, known) {
  const [symbol, size, supply, token0, token1] = await multicall([[coin, FN.symbol], [coin, FN.decimals], [coin, FN.totalSupply], [coin, FN.token0], [coin, FN.token1]], rpc);
  if (token0 && token1) return findCoin(chain, [token0, token1].map(addressOf).find((t) => !isQuote(chain, t)) ?? addressOf(token0), rpc);
  if (!size || !supply) return null;
  if (isQuote(chain, coin)) throw new Refusal('That is a dollar coin or the chain\'s own coin. Send me the memecoin\'s address.');
  const best = await bestPool(chain, coin, Number(num(size)), rpc, 1, known ? [{ at: known.at, tokens: known.tokens }] : []);
  if (!best) throw new Refusal(`I found no pool for that coin on ${chain.name}. If it is still on a launch page, send it again once it trades on an exchange.`);
  if (best.usd < MIN_LIQUIDITY_USD) throw new Refusal(`The biggest pool I found for that coin on ${chain.name} holds only $${Math.round(best.usd)}. That is too small to give a true price, so I will not use it.`);
  return { address: coin, symbol: text(symbol), pool: best.pool, usd: best.usd };
}

// ---------- reading prices ----------

// The calls that price one pool, following a quote token to its own pool when it has one.
const stateCalls = (chain, pool) => [KINDS[pool.kind].read(pool, chain), ...(pool.quote === 'native' ? [KINDS[chain.usd.kind].read(chain.usd, chain)] : pool.quote === 'usd' ? [] : stateCalls(chain, pool.quote))];

function quoteUsdOf(chain, pool, answers) {
  if (pool.quote === 'usd') return 1;
  if (pool.quote === 'native') return priceFrom(chain.usd, KINDS[chain.usd.kind].ratio(words(answers[0])), 1);
  return usdOf(chain, pool.quote, answers);
}
const usdOf = (chain, pool, [state, ...rest]) => priceFrom(pool, KINDS[pool.kind].ratio(words(state)), quoteUsdOf(chain, pool, rest));

// Prices many coins from one block with one request. Null where a coin cannot be read.
export async function readCoins(chain, coins, rpc) {
  const groups = coins.map(({ address, pool }) => [[address, FN.totalSupply], [address, FN.balanceOf + pad(DEAD)], [address, FN.balanceOf + pad(ZERO)], ...stateCalls(chain, pool)]);
  const answers = await multicall(groups.flat(), rpc);
  let at = 0;
  return coins.map(({ pool }, i) => {
    const [total, dead, zero, ...state] = answers.slice(at, at += groups[i].length);
    if (!total || state.includes(null)) return null;
    const supply = Number(num(total) - num(dead) - num(zero)) / 10 ** pool.decimals, quoteUsd = quoteUsdOf(chain, pool, state.slice(1));
    return { supply, quoteUsd, price: priceFrom(pool, KINDS[pool.kind].ratio(words(state[0])), quoteUsd) };
  });
}

// ---------- live trades ----------

export function subscriptions(chain, pool) {
  const manager = KINDS[pool.kind].manager?.(chain);
  return [{ method: 'eth_subscribe', params: ['logs', manager ? { address: manager, topics: [Object.keys(EVENTS), pool.at] } : { address: pool.at, topics: [Object.keys(EVENTS)] }] }];
}

// The price right after a trade, or null if the event was undone or carries no price.
export function priceAfter(pool, facts, log) {
  if (log.removed || !facts) return null;
  const ratio = EVENTS[log.topics[0]]?.(words(log.data));
  return Number.isFinite(ratio) && ratio > 0 ? priceFrom(pool, ratio, facts.quoteUsd) : null;
}
