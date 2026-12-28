// Finds a coin's pool on an EVM chain and turns contract state or a trade event into a dollar price.
import { type AbiFunction, type AbiParameter, type AbiParameterToPrimitiveType, type Address, decodeAbiParameters, decodeFunctionResult, encodeFunctionData, type EncodeFunctionDataParameters, type Hex, hexToString, multicall3Abi, numberToHex, parseAbiItem, parseAbiParameters, size, slice, toEventSelector, toFunctionSelector, zeroAddress } from 'viem';
import * as z from 'zod';
import { Refusal } from './format.ts';
import { type Ask, type Call, must } from './net.ts';

const MULTICALL = '0xca11bde05977b3631167028862be2a173976ca11';
const DEAD = '0x000000000000000000000000000000000000dead';
const MIN_LIQUIDITY_USD = 1000;
const PLENTY_USD = 100_000; // with this much in a pool, no other pool sets the price
const ENOUGH_TRADES = 6;

type Kind = 'v2' | 'v3' | 'algebra' | 'v4' | 'infinity';

// Which contract prices a pool. `at` is the pool's own address, or its id inside a shared manager contract.
interface Source { kind: Kind; at: Hex; flip: boolean; decimals: number; quoteDecimals: number } // flip: the coin is the second of the pool's two tokens

// Plain data, so it can be saved with the coin.
export interface EvmPool extends Source {
  tokens: Address[];
  quote: 'usd' | 'native' | EvmPool; // what the coin trades against: dollars, the chain's own coin, or a token with a pool of its own
}
export interface EvmFacts { supply: number; quoteUsd: number }

type Factory = { at: Address } & ({ type: 'v2' | 'stable' | 'algebra' } | { type: 'fee' | 'spacing'; sizes: number[] });

export interface EvmChain {
  name: string;
  index: string; // the chain's name in the list of pools
  wrapped: Address;
  stables: Record<Address, number>; // dollar coins and their decimals
  usd: Source; // a deep pool that prices the chain's own coin in dollars
  factories: Factory[]; // exchanges that can be asked directly for a coin's pool
  v4?: { manager: Address; view: Address; positions: Address };
  infinity?: Address;
  infinityVault?: Address;
  calls: string[]; // free public endpoints, best first
  live: string[];
  reach: { url: string; spans: number[] }; // an endpoint that searches further back for trades, and how many blocks to try
}

const lower = <T extends string>(text: T) => text.toLowerCase() as T;

// ---------- what servers answer ----------

const HexData = z.templateLiteral(['0x', z.string()]);
const Log = z.object({ address: HexData, topics: z.array(HexData), data: HexData, removed: z.boolean().optional() });
const Transfers = z.array(z.object({ topics: z.array(HexData), transactionHash: HexData }));
const Receipt = z.object({ logs: z.array(Log) });
const Listing = z.object({ data: z.array(z.unknown()).default([]) }); // rows are checked one by one, so an odd pool does not hide the others
const ListedToken = z.object({ data: z.object({ id: z.string() }) }).transform(({ data }) => lower(data.id.slice(data.id.lastIndexOf('_') + 1) as Address)); // the id is the chain and the address
const ListedPool = z.object({ attributes: z.object({ address: HexData }), relationships: z.object({ base_token: ListedToken, quote_token: ListedToken }) });

// ---------- contract functions and events ----------

const FN = {
  symbol: parseAbiItem('function symbol() view returns (string)'),
  decimals: parseAbiItem('function decimals() view returns (uint8)'),
  totalSupply: parseAbiItem('function totalSupply() view returns (uint256)'),
  balanceOf: parseAbiItem('function balanceOf(address owner) view returns (uint256)'),
  token0: parseAbiItem('function token0() view returns (address)'),
  token1: parseAbiItem('function token1() view returns (address)'),
  liquidity: parseAbiItem('function liquidity() view returns (uint128)'),
  stable: parseAbiItem('function stable() view returns (bool)'),
  getReserves: parseAbiItem('function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)'),
  slot0: parseAbiItem('function slot0() view returns (uint160 sqrtPriceX96, int24 tick)'),
  globalState: parseAbiItem('function globalState() view returns (uint160 sqrtPriceX96, int24 tick)'), // Algebra
  getSlot0: parseAbiItem('function getSlot0(bytes32 id) view returns (uint160 sqrtPriceX96, int24 tick)'), // Uniswap V4 and PancakeSwap Infinity
  getLiquidity: parseAbiItem('function getLiquidity(bytes32 id) view returns (uint128)'),
  poolKeys: parseAbiItem('function poolKeys(bytes25 id) view returns (address currency0, address currency1)'), // Uniswap V4
  poolIdToPoolKey: parseAbiItem('function poolIdToPoolKey(bytes32 id) view returns (address currency0, address currency1)'), // PancakeSwap Infinity
  getPair: parseAbiItem('function getPair(address a, address b) view returns (address)'),
  poolByFee: parseAbiItem('function getPool(address a, address b, uint24 fee) view returns (address)'),
  poolBySpacing: parseAbiItem('function getPool(address a, address b, int24 tickSpacing) view returns (address)'),
  poolByStable: parseAbiItem('function getPool(address a, address b, bool stable) view returns (address)'),
  poolByPair: parseAbiItem('function poolByPair(address a, address b) view returns (address)'),
};

interface Question { to: Address; data: Hex }
type Args<P extends readonly AbiParameter[]> = { [I in keyof P]: P[I] extends AbiParameter ? AbiParameterToPrimitiveType<P[I]> : never };
const ask = <const P extends readonly AbiParameter[]>(to: Address, fn: AbiFunction & { inputs: P }, ...args: Args<P>): Question =>
  ({ to, data: args.length ? encodeFunctionData({ abi: [fn], args } as EncodeFunctionDataParameters) : toFunctionSelector(fn) });

const UINT = parseAbiParameters('uint256'), ADDRESS = parseAbiParameters('address'), TOKENS = parseAbiParameters('address, address');
const RESERVES = parseAbiParameters('uint256 reserve0, uint256 reserve1');
const SWAP = parseAbiParameters('int256 amount0, int256 amount1, uint160 sqrtPriceX96'); // how the data of every Swap event below starts

type Answer = Hex | null; // null: the call failed or returned nothing
const uint = (data: Answer | undefined) => (data ? decodeAbiParameters(UINT, data)[0] : 0n);
const address = (data: Hex) => lower(decodeAbiParameters(ADDRESS, data)[0]);
const topicAddress = (topic: Hex) => slice(topic, 12);

// Every pool boils down to one ratio: how much raw token1 one raw token0 costs.
const fromSqrt = (sqrt: bigint) => (Number(sqrt) / 2 ** 96) ** 2;
const fromReserves = (data: Hex) => { const [r0, r1] = decodeAbiParameters(RESERVES, data); return Number(r1) / Number(r0); };
const fromState = (data: Hex) => fromSqrt(uint(data)); // the root of the price always comes first
const fromSwap = (data: Hex) => fromSqrt(decodeAbiParameters(SWAP, data)[2]);

const TRANSFER = toEventSelector('Transfer(address,address,uint256)');

// Trade events that carry the new price.
const EVENTS = new Map<Hex, (data: Hex) => number>([
  [toEventSelector('Sync(uint112,uint112)'), fromReserves], // Uniswap V2 and its copies
  [toEventSelector('Sync(uint256,uint256)'), fromReserves], // Aerodrome
  [toEventSelector('Swap(address,address,int256,int256,uint160,uint128,int24)'), fromSwap], // Uniswap V3 and its copies
  [toEventSelector('Swap(address,address,int256,int256,uint160,uint128,int24,uint128,uint128)'), fromSwap], // PancakeSwap V3
  [toEventSelector('Swap(address,address,int256,int256,uint160,uint128,int24,uint24,uint24)'), fromSwap], // Algebra
  [toEventSelector('Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)'), fromSwap], // Uniswap V4
  [toEventSelector('Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24,uint16)'), fromSwap], // PancakeSwap Infinity
]);

// How to read each kind of pool. manager: the contract that holds every pool of that kind.
const KINDS: Record<Kind, { read(pool: Source, chain: EvmChain): Question; ratio(data: Hex): number; manager?(chain: EvmChain): Address | undefined }> = {
  v2: { read: (pool) => ask(pool.at, FN.getReserves), ratio: fromReserves },
  v3: { read: (pool) => ask(pool.at, FN.slot0), ratio: fromState },
  algebra: { read: (pool) => ask(pool.at, FN.globalState), ratio: fromState },
  v4: { read: (pool, chain) => ask(chain.v4?.view ?? zeroAddress, FN.getSlot0, pool.at), ratio: fromState, manager: (chain) => chain.v4?.manager },
  infinity: { read: (pool, chain) => ask(chain.infinity ?? zeroAddress, FN.getSlot0, pool.at), ratio: fromState, manager: (chain) => chain.infinity },
};

// Many questions in one request, all answered from the same block.
async function multicall(questions: Question[], rpc: Call): Promise<Answer[]> {
  if (!questions.length) return [];
  const calls = questions.map(({ to, data }) => ({ target: to, allowFailure: true, callData: data }));
  const data = encodeFunctionData({ abi: multicall3Abi, functionName: 'aggregate3', args: [calls] });
  const answer = await must(rpc(HexData, 'eth_call', [{ to: MULTICALL, data }, 'latest']));
  return decodeFunctionResult({ abi: multicall3Abi, functionName: 'aggregate3', data: answer }).map(({ success, returnData }) => (success && size(returnData) ? returnData : null));
}

function text(data: Answer): string | null {
  if (!data) return null;
  try {
    const found = size(data) > 64 ? decodeFunctionResult({ abi: [FN.symbol], data }) : hexToString(slice(data, 0, 32)); // old tokens return 32 plain bytes
    return found.replaceAll('\0', '') || null;
  } catch { return null; }
}

const isStable = (chain: EvmChain, token: Address) => token in chain.stables;
const isQuote = (chain: EvmChain, token: Address) => token === zeroAddress || token === chain.wrapped || isStable(chain, token);

// Dollars per whole coin, from the pool's ratio. `quoteUsd` is what one whole quote token is worth.
const priceFrom = (pool: Source, ratio: number, quoteUsd: number) => (pool.flip ? 1 / ratio : ratio) * 10 ** (pool.decimals - pool.quoteDecimals) * quoteUsd;
function priceOf(pool: Source, state: Answer | undefined, quoteUsd: number) {
  if (!state) throw new Error('a pool did not answer');
  return priceFrom(pool, KINDS[pool.kind].ratio(state), quoteUsd);
}

// ---------- finding a pool ----------

// A pool that may hold the coin. seen: the coin moved through it in its latest trades.
interface Candidate { at: Hex; tokens?: Address[] | undefined; seen?: boolean | undefined }
interface Identified { kind: Kind; at: Hex; tokens: Address[]; flip: boolean; quote: Address; ratio: number; state: Hex; liquidity: bigint; seen: boolean }
interface Ranked { usd: number; seen: boolean; pool: EvmPool }

// Pools at the addresses the exchanges themselves publish.
function factoryCalls(chain: EvmChain, coin: Address, quotes: Address[]): Question[] {
  return quotes.flatMap((quote) => chain.factories.flatMap((factory) => {
    switch (factory.type) {
      case 'v2': return [ask(factory.at, FN.getPair, coin, quote)];
      case 'fee': return factory.sizes.map((fee) => ask(factory.at, FN.poolByFee, coin, quote, fee));
      case 'spacing': return factory.sizes.map((spacing) => ask(factory.at, FN.poolBySpacing, coin, quote, spacing));
      case 'stable': return [ask(factory.at, FN.poolByStable, coin, quote, false)];
      case 'algebra': return [ask(factory.at, FN.poolByPair, coin, quote)];
    }
  }));
}

// Looks at the last few blocks first, then further back only for a quiet coin.
async function recentTransfers(chain: EvmChain, coin: Address, rpc: Call, thorough: boolean) {
  const head = Number(await must(rpc(HexData, 'eth_blockNumber'))), block = (n: number) => numberToHex(Math.max(0, n));
  const search = async (from: number, to: number, urls?: string[]) => {
    const logs = await rpc(Transfers, 'eth_getLogs', [{ address: coin, topics: [TRANSFER], fromBlock: block(from), toBlock: block(to) }], urls).catch(() => null);
    return (logs ?? []).filter((log) => log.topics.length === 3).slice(-400);
  };
  const step = (i: number) => search(head - i * 100 - 99, head - i * 100);
  let logs = await step(0);
  for (const span of chain.reach.spans) if (logs.length < ENOUGH_TRADES) logs = [...logs, ...await search(head - span, head, [chain.reach.url])];
  if (thorough && logs.length < ENOUGH_TRADES) logs = [...logs, ...(await Promise.all([1, 2, 3, 4, 5].map(step))).flat()];
  return logs;
}

// Contracts the coin moved through in its latest trades, and the ids of any V4-style pools those trades used.
async function recentPools(chain: EvmChain, coin: Address, rpc: Call, thorough: boolean): Promise<Candidate[]> {
  const logs = await recentTransfers(chain, coin, rpc, thorough), count = new Map<Address, number>(), shared = new Set<Hex>();
  const managers = [chain.v4?.manager, chain.infinity, chain.infinityVault].filter((at) => at !== undefined);
  for (const { topics, transactionHash } of logs) for (const side of topics.slice(1)) {
    const party = topicAddress(side);
    if (managers.includes(party)) shared.add(transactionHash); else count.set(party, (count.get(party) ?? 0) + 1);
  }
  const busiest = [...count].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([at]) => ({ at, seen: true }));
  const receipts = await Promise.all([...shared].slice(0, 3).map((hash) => rpc(Receipt, 'eth_getTransactionReceipt', [hash]).catch(() => null)));
  return [...busiest, ...receipts.flatMap((receipt) => sharedPools(receipt?.logs ?? [], coin, managers))];
}

// Launchpads often skip registering a V4 pool's two tokens, so match the amounts of the trade to the tokens that moved.
function sharedPools(logs: z.infer<typeof Log>[], coin: Address, managers: Address[]): Candidate[] {
  const moved = logs.filter((log) => log.topics[0] === TRANSFER && log.topics.length === 3 && log.topics.slice(1).some((topic) => managers.includes(topicAddress(topic))))
    .map((log) => ({ token: lower(log.address), amount: Number(uint(log.data)) }));
  const tokenOf = (amount: number) => moved.find((m) => Math.abs(m.amount - amount) <= amount * 0.02)?.token;
  return logs.flatMap((log) => {
    const [event, id] = log.topics;
    if (!event || !id || !EVENTS.has(event) || !managers.includes(lower(log.address))) return [];
    const [amount0, amount1] = decodeAbiParameters(SWAP, log.data);
    const first = tokenOf(Math.abs(Number(amount0))), second = tokenOf(Math.abs(Number(amount1)));
    const tokens = second === coin && first !== coin ? [first ?? zeroAddress, coin] : first === coin && second ? [coin, second] : undefined; // the chain's own coin has no transfer and always sorts first
    return [{ at: id, tokens, seen: true }];
  });
}

// An index of pools, used only to learn where a quiet coin trades. The price always comes from the chain.
async function listedPools(chain: EvmChain, coin: Address): Promise<Candidate[]> {
  for (const wait of [0, 1200, 2500]) {
    await new Promise((done) => setTimeout(done, wait));
    const response = await fetch(`https://api.geckoterminal.com/api/v2/networks/${chain.index}/tokens/${coin}/pools?page=1`, { headers: { accept: 'application/json', 'user-agent': 'pool-lookup' }, signal: AbortSignal.timeout(4000) });
    if (response.status === 429) continue;
    if (!response.ok) return [];
    return Listing.parse(await response.json()).data.slice(0, 10).flatMap((row) => {
      const { data: pool } = ListedPool.safeParse(row);
      return pool ? [{ at: lower(pool.attributes.address), tokens: [pool.relationships.base_token, pool.relationships.quote_token].sort() }] : [];
    });
  }
  return [];
}

// Asks the chain what each candidate really is. Anything that is not a pool holding this coin drops out.
async function identify(chain: EvmChain, coin: Address, candidates: Candidate[], rpc: Call): Promise<Identified[]> {
  const merged = new Map<Hex, Candidate>();
  for (const { at, tokens, seen } of candidates) merged.set(at, { at, tokens: tokens ?? merged.get(at)?.tokens, seen: seen ?? merged.get(at)?.seen });
  const pools = [...merged.values()].filter(({ at }) => at !== coin && !/^0x0*$/.test(at));
  const single = pools.filter(({ at }) => size(at) === 20), shared = pools.filter(({ at }) => size(at) === 32);
  const asked = [FN.token0, FN.token1, FN.slot0, FN.globalState, FN.getReserves, FN.liquidity, FN.stable];
  const { v4, infinity } = chain;
  const sharedCalls = ({ at }: Candidate): [Kind, Question[]][] => [
    ...(v4 ? [['v4', [ask(v4.positions, FN.poolKeys, slice(at, 0, 25)), ask(v4.view, FN.getSlot0, at), ask(v4.view, FN.getLiquidity, at)]] satisfies [Kind, Question[]]] : []),
    ...(infinity ? [['infinity', [ask(infinity, FN.poolIdToPoolKey, at), ask(infinity, FN.getSlot0, at), ask(infinity, FN.getLiquidity, at)]] satisfies [Kind, Question[]]] : []),
  ];
  const sharedAsked = shared.flatMap((pool) => sharedCalls(pool).map(([kind, questions]) => ({ pool, kind, questions })));
  const answers = await multicall([...single.flatMap(({ at }) => asked.map((fn) => ask(at, fn))), ...sharedAsked.flatMap(({ questions }) => questions)], rpc);

  const out: Identified[] = [];
  const add = (kind: Kind, { at, seen = false }: Candidate, tokens: Address[], state: Hex, liquidity: bigint) => {
    const flip = tokens[1] === coin, quote = tokens[flip ? 0 : 1], ratio = KINDS[kind].ratio(state);
    if (quote && tokens.includes(coin) && Number.isFinite(ratio) && ratio > 0) out.push({ kind, at, tokens, flip, quote, ratio, state, liquidity, seen });
  };
  let at = 0;
  for (const pool of single) {
    const [token0, token1, slot0, globalState, reserves, liquid, stable] = answers.slice(at, at += asked.length);
    if (!token0 || !token1 || uint(stable) === 1n) continue;
    const tokens = [address(token0), address(token1)], liquidity = uint(liquid);
    if (slot0) { if (liquidity > 0n) add('v3', pool, tokens, slot0, liquidity); }
    else if (globalState) { if (liquidity > 0n) add('algebra', pool, tokens, globalState, liquidity); }
    else if (reserves) add('v2', pool, tokens, reserves, liquidity);
  }
  for (const { pool, kind } of sharedAsked) {
    const [key, state, liquid] = answers.slice(at, at += 3), liquidity = uint(liquid);
    const registered = key ? decodeAbiParameters(TOKENS, key).map(lower) : [];
    const tokens = registered[1] && registered[1] !== zeroAddress ? registered : pool.tokens;
    if (state && liquidity > 0n && tokens) add(kind, pool, tokens, state, liquidity);
  }
  return out;
}

// How many dollars of the quote token stand behind the price. A narrow position looks deeper than the money in it, so cap it.
function depthUsd(pool: Identified, balance: Answer | undefined, quoteDecimals: number, quoteUsd: number): number {
  const root = Math.sqrt(pool.ratio), inRange = pool.flip ? Number(pool.liquidity) / root : Number(pool.liquidity) * root;
  const raw = pool.kind === 'v2' ? Number(decodeAbiParameters(RESERVES, pool.state)[pool.flip ? 0 : 1]) : KINDS[pool.kind].manager ? inRange : Math.min(inRange, Number(uint(balance)) * 20); // a manager's balance belongs to all of its pools
  return raw / 10 ** quoteDecimals * quoteUsd;
}

// A pool the coin just traded in beats a somewhat bigger one that may have gone stale.
const weight = (ranked: Ranked) => ranked.usd * (ranked.seen ? 10 : 1);
const strongest = (ranked: Ranked[]): Ranked | null => ranked.sort((a, b) => weight(b) - weight(a))[0] ?? null;

async function bestPool(chain: EvmChain, coin: Address, decimals: number, rpc: Call, hops: number, current: Candidate[] = []): Promise<Ranked | null> {
  const quotes = [chain.wrapped, ...Object.keys(chain.stables) as Address[]].filter((quote) => quote !== coin);
  const [official, recent, listed] = await Promise.all([
    multicall(factoryCalls(chain, coin, quotes), rpc).then((found) => found.flatMap((data) => (uint(data) && data ? [{ at: address(data) }] : []))),
    recentPools(chain, coin, rpc, hops > 0).catch(() => []),
    listedPools(chain, coin).catch(() => []),
  ]);
  const pools = await identify(chain, coin, [...current, ...official, ...recent, ...listed], rpc);
  const balanceOf = (pool: Identified) => ask(pool.quote === zeroAddress ? chain.wrapped : pool.quote, FN.balanceOf, slice(pool.at, 0, 20));
  const rank = (pool: Identified, quote: EvmPool['quote'], quoteDecimals: number, balance: Answer | undefined, quoteUsd: number): Ranked => {
    const { kind, at, tokens, flip, seen } = pool;
    return { usd: depthUsd(pool, balance, quoteDecimals, quoteUsd), seen, pool: { kind, at, tokens, flip, decimals, quoteDecimals, quote } };
  };

  const known = pools.filter((pool) => isQuote(chain, pool.quote));
  const [native, ...balances] = await multicall([KINDS[chain.usd.kind].read(chain.usd, chain), ...known.map(balanceOf)], rpc);
  const nativeUsd = priceOf(chain.usd, native, 1);
  const ranked = known.map((pool, i) => {
    const stable = isStable(chain, pool.quote);
    return rank(pool, stable ? 'usd' : 'native', chain.stables[pool.quote] ?? 18, balances[i], stable ? 1 : nativeUsd);
  });
  const first = strongest(ranked);
  if ((first && first.usd >= PLENTY_USD) || !hops) return first;

  // Some coins mainly trade against another token, such as a stock token. Price that token through its own pool.
  const others = pools.filter((pool) => !isQuote(chain, pool.quote)).sort((a, b) => Number(b.seen) - Number(a.seen) || Number(b.liquidity) - Number(a.liquidity)).slice(0, 2);
  let unpriced = false;
  for (const pool of others) {
    const [places] = await multicall([ask(pool.quote, FN.decimals)], rpc), quoteDecimals = Number(uint(places));
    const quote = await bestPool(chain, pool.quote, quoteDecimals, rpc, hops - 1);
    if (!quote || !(quote.usd >= MIN_LIQUIDITY_USD)) { unpriced ||= pool.seen; continue; }
    unpriced = false;
    const [balance, ...state] = await multicall([balanceOf(pool), ...stateCalls(chain, quote.pool)], rpc);
    ranked.push(rank(pool, quote.pool, quoteDecimals, balance, usdOf(chain, quote.pool, state)));
    break; // one is enough, and a second search could pass Cloudflare's limit of 50 requests
  }
  const best = strongest(ranked);
  if (unpriced && !best?.seen) throw new Refusal(`That coin trades against another token on ${chain.name} that I cannot price, so I would show you a wrong market cap.`);
  return best;
}

// Whether an address is a coin or a pool on the chain that rpc asks. One request, so every chain can be asked at once.
export async function isHere(at: Address, rpc: Call): Promise<boolean> {
  const answers = await multicall([ask(at, FN.decimals), ask(at, FN.token0)], rpc);
  return answers.some(Boolean);
}

// Accepts a coin address or a pool address. Null when it is neither on this chain.
// known: the pool in use, so that a search that misses it cannot settle for a worse one.
export async function findCoin(chain: EvmChain, coin: Address, rpc: Call, known?: EvmPool | null): Promise<{ address: Address; symbol: string | null; pool: EvmPool; usd: number } | null> {
  const [symbol = null, places, supply, token0, token1] = await multicall([ask(coin, FN.symbol), ask(coin, FN.decimals), ask(coin, FN.totalSupply), ask(coin, FN.token0), ask(coin, FN.token1)], rpc);
  if (token0 && token1) return findCoin(chain, [token0, token1].map(address).find((token) => !isQuote(chain, token)) ?? address(token0), rpc);
  if (!places || !supply) return null;
  if (isQuote(chain, coin)) throw new Refusal('That is a dollar coin or the chain\'s own coin. Send me the memecoin\'s address.');
  const best = await bestPool(chain, coin, Number(uint(places)), rpc, 1, known ? [{ at: known.at, tokens: known.tokens }] : []);
  if (!best) throw new Refusal(`I found no pool for that coin on ${chain.name}. If it is still on a launch page, send it again once it trades on an exchange.`);
  if (best.usd < MIN_LIQUIDITY_USD) throw new Refusal(`The biggest pool I found for that coin on ${chain.name} holds only $${Math.round(best.usd)}. That is too small to give a true price, so I will not use it.`);
  return { address: coin, symbol: text(symbol), pool: best.pool, usd: best.usd };
}

// ---------- reading prices ----------

// The calls that price one pool, following a quote token to its own pool when it has one.
function stateCalls(chain: EvmChain, pool: EvmPool): Question[] {
  const own = KINDS[pool.kind].read(pool, chain);
  if (pool.quote === 'usd') return [own];
  if (pool.quote === 'native') return [own, KINDS[chain.usd.kind].read(chain.usd, chain)];
  return [own, ...stateCalls(chain, pool.quote)];
}

function quoteUsdOf(chain: EvmChain, pool: EvmPool, answers: Answer[]): number {
  if (pool.quote === 'usd') return 1;
  if (pool.quote === 'native') return priceOf(chain.usd, answers[0], 1);
  return usdOf(chain, pool.quote, answers);
}
const usdOf = (chain: EvmChain, pool: EvmPool, [state, ...rest]: Answer[]): number => priceOf(pool, state, quoteUsdOf(chain, pool, rest));

// Prices many coins from one block with one request. Null where a coin cannot be read.
export async function readCoins(chain: EvmChain, coins: { address: Address; pool: EvmPool }[], rpc: Call): Promise<(EvmFacts & { price: number } | null)[]> {
  const groups = coins.map(({ address, pool }) => [ask(address, FN.totalSupply), ask(address, FN.balanceOf, DEAD), ask(address, FN.balanceOf, zeroAddress), ...stateCalls(chain, pool)]);
  const answers = await multicall(groups.flat(), rpc);
  let at = 0;
  return coins.map(({ pool }, i) => {
    const [total, dead, zero, ...state] = answers.slice(at, at += groups[i]?.length ?? 0);
    if (!total || state.includes(null)) return null;
    const supply = Number(uint(total) - uint(dead) - uint(zero)) / 10 ** pool.decimals, quoteUsd = quoteUsdOf(chain, pool, state.slice(1));
    return { supply, quoteUsd, price: priceOf(pool, state[0], quoteUsd) };
  });
}

// ---------- live trades ----------

export function subscriptions(chain: EvmChain, pool: EvmPool): Ask[] {
  const manager = KINDS[pool.kind].manager?.(chain), events = [...EVENTS.keys()];
  return [{ method: 'eth_subscribe', params: ['logs', manager ? { address: manager, topics: [events, pool.at] } : { address: pool.at, topics: [events] }] }];
}

// The price right after a trade, or null if the event was undone or carries no price.
export function priceAfter(pool: EvmPool, facts: EvmFacts, update: unknown): number | null {
  const { removed, topics: [event], data } = Log.parse(update);
  const ratio = removed || !event ? undefined : EVENTS.get(event)?.(data);
  return ratio !== undefined && Number.isFinite(ratio) && ratio > 0 ? priceFrom(pool, ratio, facts.quoteUsd) : null;
}
