// Finds a Solana coin's pool and turns raw account bytes into a dollar price.
import * as z from 'zod';
import { Refusal } from './format.ts';
import { type Ask, Busy, type Call, must } from './net.ts';
import { b58decode, i128, key, pda, u64, u128 } from './solana.ts';

const PUMP = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P';
const PUMPSWAP = 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA';
const METADATA = 'metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s';
const RECENT_TRADES = 10;
const TOKEN_PROGRAMS = ['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'];

const WSOL = 'So11111111111111111111111111111111111111112';
const STABLES = ['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', 'USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB']; // USDC, USDT, USD1
const isQuote = (mint: string) => mint === WSOL || STABLES.includes(mint);
const quoteDecimals = (mint: string) => (mint === WSOL ? 9 : 6);

// Deep SOL/USDC pool, used live to convert SOL prices into dollars.
export const SOL_USD_POOL = 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE';
const SOL_USD_ROOT = 65; // where that pool keeps the root of its price
const MIN_LIQUIDITY_USD = 1000;

// Byte offsets inside each program's pool account. `sqrt` marks concentrated pools, whose price
// is one field on the pool itself; the others are priced as quote vault / base vault.
interface Layout { mints: [number, number]; vaults: [number, number]; sqrt?: number; virtualQuote?: number; size?: number }
const POOLS: Record<string, Layout> = {
  [PUMPSWAP]: { mints: [43, 75], vaults: [139, 171], virtualQuote: 245 },
  '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8': { mints: [400, 432], vaults: [336, 368], size: 752 }, // Raydium V4
  CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C: { mints: [168, 200], vaults: [72, 104] }, // Raydium CPMM
  CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK: { mints: [73, 105], vaults: [137, 169], sqrt: 253 }, // Raydium CLMM
  whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc: { mints: [101, 181], vaults: [133, 213], sqrt: SOL_USD_ROOT }, // Orca Whirlpool
};

// Plain data, so it can be saved with the coin.
export interface SolanaPool {
  program: string;
  mint: string;
  quote: string;
  base: number; // which side of the pool the coin is on, 0 or 1
  quoteVault?: string; // where the pool keeps its money. A pump.fun curve has none
  accounts: string[]; // the ones whose bytes give the price
}
interface Bytes { slot: number; buffer: Buffer }
export interface SolanaFacts { supply: number; decimals: number; solUsd: number; latest: Bytes[] }

// ---------- what servers answer ----------

const BASE64 = { encoding: 'base64', commitment: 'processed' };
const Account = z.object({ owner: z.string(), data: z.tuple([z.string(), z.string()]) });
type Account = z.infer<typeof Account>;
const Context = z.object({ slot: z.number() });
const Accounts = z.object({ context: Context, value: z.array(Account.nullable()) });
const Update = z.object({ context: Context, value: Account });
const Signatures = z.array(z.object({ signature: z.string(), err: z.unknown() }));
const Keys = z.array(z.string()).default([]);
const Transaction = z.object({
  transaction: z.object({ message: z.object({ accountKeys: Keys }) }),
  meta: z.object({ loadedAddresses: z.object({ writable: Keys, readonly: Keys }).nullish() }).nullish(),
});

const bytes = (account: Account) => Buffer.from(account.data[0], 'base64');
const vaultAmount = (buf: Buffer) => Number(u64(buf, 64));

function sqrtPrice(buf: Buffer, at: number, decimals0: number, decimals1: number): number {
  const root = Number(u128(buf, at)) / 2 ** 64;
  return root * root * 10 ** (decimals0 - decimals1);
}

function solPrice(account: Account | null | undefined): number {
  if (!account) throw new Error('the price of SOL is missing');
  return sqrtPrice(bytes(account), SOL_USD_ROOT, 9, 6);
}

function decodePool(address: string, account: Account): SolanaPool | null {
  const layout = POOLS[account.owner];
  if (!layout) return null;
  const buf = bytes(account);
  if (layout.size && buf.length !== layout.size) return null;
  const [first, second] = [key(buf, layout.mints[0]), key(buf, layout.mints[1])];
  const base = isQuote(first) ? 1 : 0, [mint, quote] = base ? [second, first] : [first, second];
  if (!isQuote(quote) || isQuote(mint)) return null;
  const baseVault = key(buf, layout.vaults[base]), quoteVault = key(buf, layout.vaults[base ? 0 : 1]);
  const accounts = layout.sqrt ? [address] : layout.virtualQuote ? [baseVault, quoteVault, address] : [baseVault, quoteVault];
  return { program: account.owner, mint, quote, base, quoteVault, accounts };
}

const graduated = (curve: Buffer) => curve[48] === 1;

function decodeCurve(address: string, account: Account | null | undefined, mint: string): SolanaPool | null {
  if (account?.owner !== PUMP) return null;
  const buf = bytes(account);
  if (graduated(buf)) return null;
  const rawQuote = buf.length >= 115 ? key(buf, 83) : '1'.repeat(32);
  const quote = /^1+$/.test(rawQuote) ? WSOL : rawQuote;
  return isQuote(quote) ? { program: PUMP, mint, quote, base: 0, accounts: [address] } : null;
}

// Price in quote tokens per coin.
function quotePrice({ program, quote, base }: SolanaPool, [a, b, c]: Buffer[], decimals: number): number {
  const layout = POOLS[program], places = quoteDecimals(quote);
  if (!a) return NaN;
  if (program === PUMP) return (Number(u64(a, 16)) / 10 ** places) / (Number(u64(a, 8)) / 10 ** decimals);
  if (layout?.sqrt) return base === 0 ? sqrtPrice(a, layout.sqrt, decimals, places) : 1 / sqrtPrice(a, layout.sqrt, places, decimals);
  if (!b) return NaN;
  // PumpSwap prices trades on the vault balance plus a signed number kept on the pool account, up to
  // 14% of the vault when measured. Older pools end before that field and mean zero.
  const virtual = c && layout?.virtualQuote && c.length >= layout.virtualQuote + 16 ? Number(i128(c, layout.virtualQuote)) : 0;
  return ((vaultAmount(b) + virtual) / 10 ** places) / (vaultAmount(a) / 10 ** decimals);
}

// Waits out a rate limit once instead of failing the search. Solana prices come from one company, so there is no other server to ask.
const patient = (rpc: Call): Call => async (...question) => {
  try {
    return await rpc(...question);
  } catch (error) {
    if (!(error instanceof Busy)) throw error;
    await new Promise((done) => setTimeout(done, error.retryAfter * 1000));
    return rpc(...question);
  }
};

async function getAccounts(keys: string[], rpc: Call) {
  const chunks: Promise<z.infer<typeof Accounts>>[] = [];
  for (let i = 0; i < keys.length; i += 100) chunks.push(must(rpc(Accounts, 'getMultipleAccounts', [keys.slice(i, i + 100), BASE64])));
  const answers = await Promise.all(chunks);
  return { accounts: answers.flatMap((answer) => answer.value), slot: answers[0]?.context.slot ?? 0 };
}

// Finds pools through the coin's latest trades. Searching a whole exchange is refused by Helius.
// unread: how many of those trades did not arrive, so the search may have missed a pool.
async function searchPools(mint: string, rpc: Call): Promise<{ pools: SolanaPool[]; unread: number }> {
  const recent = await must(rpc(Signatures, 'getSignaturesForAddress', [mint, { limit: 40, commitment: 'confirmed' }]));
  const trades = recent.filter((trade) => !trade.err).slice(0, RECENT_TRADES);
  const seen = new Set([WSOL, ...STABLES].map((quote) => pumpSwapAddress(mint, quote)));
  let unread = 0;
  for (let i = 0; i < trades.length; i += 5) {
    if (i) await new Promise((done) => setTimeout(done, 700)); // stays under Helius's free 10 requests a second
    const found = await Promise.all(trades.slice(i, i + 5).map(({ signature }) =>
      rpc(Transaction, 'getTransaction', [signature, { encoding: 'json', commitment: 'confirmed', maxSupportedTransactionVersion: 1 }]).catch(() => null)));
    for (const tx of found) {
      if (!tx) { unread++; continue; }
      const { writable = [], readonly = [] } = tx.meta?.loadedAddresses ?? {};
      for (const k of [...tx.transaction.message.accountKeys, ...writable, ...readonly]) seen.add(k);
    }
  }
  if (trades.length && unread === trades.length) throw new Error('the Solana feed is busy');
  const keys = [...seen], { accounts } = await getAccounts(keys, rpc);
  const pools = keys.flatMap((k, i) => {
    const account = accounts[i], pool = account && decodePool(k, account);
    return pool && pool.mint === mint ? [pool] : [];
  });
  return { pools, unread };
}

// Where a coin's main PumpSwap pool lives after it leaves pump.fun.
function pumpSwapAddress(mint: string, quote: string): string {
  const authority = pda(['pool-authority', b58decode(mint)], PUMP);
  return pda(['pool', Buffer.from([0, 0]), b58decode(authority), b58decode(mint), b58decode(quote)], PUMPSWAP);
}

// The pool with the most money in it.
async function deepest(pools: SolanaPool[], rpc: Call): Promise<{ pool: SolanaPool; usd: number } | null> {
  const banked = pools.flatMap((pool) => (pool.quoteVault ? [{ pool, vault: pool.quoteVault }] : []));
  const { accounts: [sol, ...vaults] } = await getAccounts([SOL_USD_POOL, ...banked.map(({ vault }) => vault)], rpc);
  const solUsd = solPrice(sol);
  let best: { pool: SolanaPool; usd: number } | null = null;
  banked.forEach(({ pool }, i) => {
    const vault = vaults[i], usd = vault ? vaultAmount(bytes(vault)) / 10 ** quoteDecimals(pool.quote) * (pool.quote === WSOL ? solUsd : 1) : 0;
    if (!best || usd > best.usd) best = { pool, usd };
  });
  return best;
}

// The ticker, from the coin's metadata account or, for newer coins, from the coin itself. Null if it has neither.
function symbolOf(mint: Account, metadata: Account | null | undefined): string | null {
  const string = (buf: Buffer, at: number) => { const end = at + 4 + buf.readUInt32LE(at); return { text: buf.toString('utf8', at + 4, end).replaceAll('\0', '').trim(), end }; };
  try {
    if (metadata) { const buf = bytes(metadata); return string(buf, string(buf, 65).end).text || null; }
    const buf = bytes(mint);
    for (let at = 166; at + 4 <= buf.length;) {
      const type = buf.readUInt16LE(at), size = buf.readUInt16LE(at + 2);
      if (type === 19) return string(buf, string(buf, at + 68).end).text || null;
      if (type === 0) break;
      at += 4 + size;
    }
  } catch {}
  return null;
}

// Accepts a coin address or a pool address. Null if the address is not on Solana.
// known: the pool in use, so that a search that misses it cannot settle for a worse one.
export async function findCoin(address: string, call: Call, known?: SolanaPool | null): Promise<{ address: string; symbol: string | null; pool: SolanaPool } | null> {
  const rpc = patient(call);
  if (isQuote(address)) throw new Refusal('That is SOL or a dollar coin. Send me the memecoin\'s address.');
  const curveAddress = pda(['bonding-curve', b58decode(address)], PUMP), metadataAddress = pda(['metadata', b58decode(METADATA), b58decode(address)], METADATA);
  const { accounts: [account, curve, metadata] } = await getAccounts([address, curveAddress, metadataAddress], rpc);
  if (!account) return null;

  if (!TOKEN_PROGRAMS.includes(account.owner)) {
    const pool = decodePool(address, account);
    if (!pool) throw new Refusal('That is not a coin or a pool I can read. I can read pump.fun, PumpSwap, Raydium and Orca, paired with SOL or a dollar coin.');
    return findCoin(pool.mint, call);
  }
  const symbol = symbolOf(account, metadata), live = decodeCurve(curveAddress, curve, address);
  if (live) return { address, symbol, pool: live };
  const { pools: candidates, unread } = await searchPools(address, rpc);
  if (known?.quoteVault && !candidates.some((pool) => pool.quoteVault === known.quoteVault)) candidates.push(known);
  const best = candidates.length ? await deepest(candidates, rpc) : null;
  if (!best && unread) throw new Error('the Solana feed is busy');
  if (!best) throw new Refusal('I found no pump.fun, PumpSwap, Raydium or Orca pool for that coin.');
  if (best.usd < MIN_LIQUIDITY_USD) throw new Refusal(`The biggest pool I found for that coin holds only $${Math.round(best.usd)}. That is too small to give a true price, so I will not use it.`);
  return { address, symbol, pool: best.pool };
}

// ---------- reading prices ----------

// Dollars per coin from the newest bytes of every account. Null until they all come from the same
// block, or adding liquidity would look like a price jump.
function priceNow(pool: SolanaPool, { latest, decimals, solUsd }: SolanaFacts): number | null {
  if (latest.some((account) => account.slot !== latest[0]?.slot)) return null;
  const buffers = latest.map((account) => account.buffer);
  if (pool.program === PUMP && buffers[0] && graduated(buffers[0])) return null;
  const usd = quotePrice(pool, buffers, decimals) * (pool.quote === WSOL ? solUsd : 1);
  return Number.isFinite(usd) && usd > 0 ? usd : null;
}

// Prices many coins from one block with one request. Null where a coin has to be found again.
export async function readCoins(coins: { address: string; pool: SolanaPool }[], rpc: Call): Promise<(SolanaFacts & { price: number } | null)[]> {
  const { accounts: [sol, ...accounts], slot } = await getAccounts([SOL_USD_POOL, ...coins.flatMap(({ address, pool }) => [address, ...pool.accounts])], rpc);
  const solUsd = solPrice(sol);
  let at = 0;
  return coins.map(({ pool }) => {
    const group = accounts.slice(at, at += 1 + pool.accounts.length).filter((account) => account !== null);
    const [mint, ...buffers] = group.map(bytes);
    if (!mint || buffers.length < pool.accounts.length) return null;
    const decimals = mint.readUInt8(44);
    const facts = { decimals, solUsd, supply: Number(u64(mint, 36)) / 10 ** decimals, latest: buffers.map((buffer) => ({ slot, buffer })) };
    const price = priceNow(pool, facts);
    return price ? { ...facts, price } : null;
  });
}

// ---------- live trades ----------

export const subscriptions = (pool: SolanaPool): Ask[] => pool.accounts.map((address) => ({ method: 'accountSubscribe', params: [address, BASE64] }));

// Keeps account bytes from a live update that are newer than the ones just read.
export function newer(old: SolanaFacts | null | undefined, facts: SolanaFacts): SolanaFacts {
  const latest = facts.latest.map((account, i) => { const before = old?.latest[i]; return before && before.slot > account.slot ? before : account; });
  return { ...facts, latest };
}

// The price after one watched account changed, or null while the others have not caught up.
export function priceAfter(pool: SolanaPool, facts: SolanaFacts, i: number, update: unknown): number | null {
  const { context: { slot }, value } = Update.parse(update), before = facts.latest[i];
  if (!before || before.slot > slot) return null;
  facts.latest[i] = { slot, buffer: bytes(value) };
  return priceNow(pool, facts);
}
