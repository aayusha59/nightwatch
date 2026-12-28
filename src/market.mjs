// Finds a Solana coin's pool and turns raw account bytes into a dollar price.
import { Refusal } from './format.mjs';
import { b58decode, i128, key, pda, u64, u128 } from './solana.mjs';

const PUMP = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P';
const PUMPSWAP = 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA';
const METADATA = 'metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s';
const RECENT_TRADES = 10;
const TOKEN_PROGRAMS = ['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'];

const WSOL = 'So11111111111111111111111111111111111111112';
const STABLES = ['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', 'USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB']; // USDC, USDT, USD1
const isQuote = (mint) => mint === WSOL || STABLES.includes(mint);
const quoteDecimals = (mint) => (mint === WSOL ? 9 : 6);

// Deep SOL/USDC pool, used live to convert SOL prices into dollars.
export const SOL_USD_POOL = 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE';
const MIN_LIQUIDITY_USD = 1000;

// Byte offsets inside each program's pool account. `sqrt` marks concentrated pools, whose price
// is one field on the pool itself; the others are priced as quote vault / base vault.
const POOLS = {
  [PUMPSWAP]: { mints: [43, 75], vaults: [139, 171], virtualQuote: 245 },
  '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8': { mints: [400, 432], vaults: [336, 368], size: 752 }, // Raydium V4
  CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C: { mints: [168, 200], vaults: [72, 104] }, // Raydium CPMM
  CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK: { mints: [73, 105], vaults: [137, 169], sqrt: 253 }, // Raydium CLMM
  whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc: { mints: [101, 181], vaults: [133, 213], sqrt: 65 }, // Orca Whirlpool
};

const BASE64 = { encoding: 'base64', commitment: 'processed' };
const bytes = (account) => Buffer.from(account.data[0], 'base64');
const vaultAmount = (buf) => Number(u64(buf, 64));

function sqrtPrice(buf, at, decimals0, decimals1) {
  const root = Number(u128(buf, at)) / 2 ** 64;
  return root * root * 10 ** (decimals0 - decimals1);
}

// A pool is plain data, so it can be saved with the coin:
//   { program, mint, quote, base, quoteVault, accounts }
// base = which side of the pool the coin is on, accounts = the ones whose bytes give the price.
function decodePool(address, account) {
  const layout = POOLS[account.owner];
  if (!layout) return null;
  const buf = bytes(account);
  if (layout.size && buf.length !== layout.size) return null;
  const mints = layout.mints.map((at) => key(buf, at));
  const base = isQuote(mints[0]) ? 1 : 0;
  const [mint, quote] = [mints[base], mints[1 - base]];
  if (!isQuote(quote) || isQuote(mint)) return null;
  const [baseVault, quoteVault] = [base, 1 - base].map((i) => key(buf, layout.vaults[i]));
  const accounts = layout.sqrt ? [address] : layout.virtualQuote ? [baseVault, quoteVault, address] : [baseVault, quoteVault];
  return { program: account.owner, mint, quote, base, quoteVault, accounts };
}

const graduated = (curve) => curve[48] === 1;

function decodeCurve(address, account, mint) {
  if (account?.owner !== PUMP) return null;
  const buf = bytes(account);
  if (graduated(buf)) return null;
  const rawQuote = buf.length >= 115 ? key(buf, 83) : '1'.repeat(32);
  const quote = /^1+$/.test(rawQuote) ? WSOL : rawQuote;
  return isQuote(quote) ? { program: PUMP, mint, quote, base: 0, accounts: [address] } : null;
}

// Price in quote tokens per coin.
function quotePrice({ program, quote, base }, buffers, decimals) {
  const [a, b, c] = buffers, layout = POOLS[program];
  if (program === PUMP) return (Number(u64(a, 16)) / 10 ** quoteDecimals(quote)) / (Number(u64(a, 8)) / 10 ** decimals);
  if (layout.sqrt) {
    const d = base === 0 ? [decimals, quoteDecimals(quote)] : [quoteDecimals(quote), decimals], p = sqrtPrice(a, layout.sqrt, d[0], d[1]);
    return base === 0 ? p : 1 / p;
  }
  // PumpSwap prices trades on the vault balance plus a signed number kept on the pool account, up to
  // 14% of the vault when measured. Older pools end before that field and mean zero.
  const virtual = c && c.length >= layout.virtualQuote + 16 ? Number(i128(c, layout.virtualQuote)) : 0;
  return ((vaultAmount(b) + virtual) / 10 ** quoteDecimals(quote)) / (vaultAmount(a) / 10 ** decimals);
}

// Waits out a rate limit once instead of failing the search. Solana prices come from one company, so there is no other server to ask.
const patient = (rpc) => async (method, params) => {
  try {
    return await rpc(method, params);
  } catch (error) {
    if (!error.retryAfter) throw error;
    await new Promise((done) => setTimeout(done, error.retryAfter * 1000));
    return rpc(method, params);
  }
};

async function getAccounts(keys, rpc) {
  const chunks = [];
  for (let i = 0; i < keys.length; i += 100) chunks.push(rpc('getMultipleAccounts', [keys.slice(i, i + 100), BASE64]));
  const answers = await Promise.all(chunks);
  return Object.assign(answers.flatMap((r) => r.value), { slot: answers[0]?.context.slot });
}

// Finds pools through the coin's latest trades. Searching a whole exchange is refused by Helius.
async function searchPools(mint, rpc) {
  const recent = await rpc('getSignaturesForAddress', [mint, { limit: 40, commitment: 'confirmed' }]);
  const trades = recent.filter((t) => !t.err).slice(0, RECENT_TRADES);
  const seen = new Set([WSOL, ...STABLES].map((quote) => pumpSwapAddress(mint, quote)));
  let read = 0;
  for (let i = 0; i < trades.length; i += 5) {
    if (i) await new Promise((done) => setTimeout(done, 700)); // stays under Helius's free 10 requests a second
    const found = await Promise.all(trades.slice(i, i + 5).map(({ signature }) =>
      rpc('getTransaction', [signature, { encoding: 'json', commitment: 'confirmed', maxSupportedTransactionVersion: 1 }]).catch(() => null)));
    read += found.filter(Boolean).length;
    for (const tx of found) {
      const { writable = [], readonly = [] } = tx?.meta?.loadedAddresses ?? {};
      for (const k of [...(tx?.transaction.message.accountKeys ?? []), ...writable, ...readonly]) seen.add(k);
    }
  }
  if (trades.length && !read) throw new Error('the Solana feed is busy');
  const keys = [...seen], accounts = await getAccounts(keys, rpc);
  return keys.map((k, i) => accounts[i] && decodePool(k, accounts[i])).filter((pool) => pool?.mint === mint);
}

// Where a coin's main PumpSwap pool lives after it leaves pump.fun.
function pumpSwapAddress(mint, quote) {
  const authority = pda(['pool-authority', b58decode(mint)], PUMP);
  return pda(['pool', Buffer.from([0, 0]), b58decode(authority), b58decode(mint), b58decode(quote)], PUMPSWAP);
}

async function deepest(pools, rpc) {
  const [sol, ...vaults] = await getAccounts([SOL_USD_POOL, ...pools.map((p) => p.quoteVault)], rpc);
  const solUsd = sqrtPrice(bytes(sol), 65, 9, 6);
  const dollars = vaults.map((v, i) =>
    (v ? vaultAmount(bytes(v)) / 10 ** quoteDecimals(pools[i].quote) * (pools[i].quote === WSOL ? solUsd : 1) : 0));
  const usd = Math.max(...dollars);
  return { pool: pools[dollars.indexOf(usd)], usd };
}

// The ticker, from the coin's metadata account or, for newer coins, from the coin itself. Null if it has neither.
function symbolOf(mint, metadata) {
  const string = (buf, at) => { const size = buf.readUInt32LE(at); return { text: buf.toString('utf8', at + 4, at + 4 + size).replace(/\0/g, '').trim(), end: at + 4 + size }; };
  try {
    if (metadata) return string(bytes(metadata), string(bytes(metadata), 65).end).text || null;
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
export async function findCoin(address, call, known) {
  const rpc = patient(call);
  if (isQuote(address)) throw new Refusal('That is SOL or a dollar coin. Send me the memecoin\'s address.');
  const curveAddress = pda(['bonding-curve', b58decode(address)], PUMP);
  const metadataAddress = (mint) => pda(['metadata', b58decode(METADATA), b58decode(mint)], METADATA);
  const [account, curve, metadata] = await getAccounts([address, curveAddress, metadataAddress(address)], rpc);
  if (!account) return null;

  if (!TOKEN_PROGRAMS.includes(account.owner)) {
    const pool = decodePool(address, account);
    if (!pool) throw new Refusal('That is not a coin or a pool I can read. I can read pump.fun, PumpSwap, Raydium and Orca, paired with SOL or a dollar coin.');
    return findCoin(pool.mint, call);
  }
  const symbol = symbolOf(account, metadata), live = decodeCurve(curveAddress, curve, address);
  if (live) return { address, symbol, pool: live };
  const candidates = await searchPools(address, rpc);
  if (known?.quoteVault && !candidates.some((pool) => pool.quoteVault === known.quoteVault)) candidates.push(known);
  if (!candidates.length) throw new Refusal('I found no pump.fun, PumpSwap, Raydium or Orca pool for that coin.');
  const { pool, usd } = await deepest(candidates, rpc);
  if (usd < MIN_LIQUIDITY_USD) throw new Refusal(`The biggest pool I found for that coin holds only $${Math.round(usd)}. That is too small to give a true price, so I will not use it.`);
  return { address, symbol, pool };
}

// ---------- reading prices ----------

// Dollars per coin from the newest bytes of every account. Null until they all come from the same
// block, or adding liquidity would look like a price jump.
function priceNow(pool, { latest, decimals, solUsd }) {
  if (latest.some((a) => a.slot !== latest[0].slot)) return null;
  const buffers = latest.map((a) => a.buffer);
  if (pool.program === PUMP && graduated(buffers[0])) return null;
  const usd = quotePrice(pool, buffers, decimals) * (pool.quote === WSOL ? solUsd : 1);
  return Number.isFinite(usd) && usd > 0 ? usd : null;
}

// Prices many coins from one block with one request. Null where a coin has to be found again.
export async function readCoins(coins, rpc) {
  const accounts = await getAccounts([SOL_USD_POOL, ...coins.flatMap(({ address, pool }) => [address, ...pool.accounts])], rpc);
  const solUsd = sqrtPrice(bytes(accounts[0]), 65, 9, 6);
  let at = 1;
  return coins.map(({ pool }) => {
    const group = accounts.slice(at, at += 1 + pool.accounts.length);
    if (group.includes(null)) return null;
    const [mint, ...buffers] = group.map(bytes), decimals = mint[44];
    const facts = { decimals, solUsd, supply: Number(u64(mint, 36)) / 10 ** decimals, latest: buffers.map((buffer) => ({ slot: accounts.slot, buffer })) };
    const price = priceNow(pool, facts);
    return price && { ...facts, price };
  });
}

// ---------- live trades ----------

export const subscriptions = (pool) => pool.accounts.map((address) => ({ method: 'accountSubscribe', params: [address, BASE64] }));

// Keeps account bytes from a live update that are newer than the ones just read.
export function newer(old, facts) {
  const latest = facts.latest.map((a, i) => (old?.latest[i]?.slot > a.slot ? old.latest[i] : a));
  return { ...facts, latest };
}

// The price after one watched account changed, or null while the others have not caught up.
export function priceAfter(pool, facts, i, { context, value }) {
  if (facts.latest[i].slot > context.slot) return null;
  facts.latest[i] = { slot: context.slot, buffer: bytes(value) };
  return priceNow(pool, facts);
}
