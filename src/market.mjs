// Finds a coin's pool on-chain and turns raw account bytes into a dollar market cap.
import { b58decode, i128, key, pda, u64, u128 } from './solana.mjs';

const PUMP = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P';
const PUMPSWAP = 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA';
const RECENT_TRADES = 10;
const TOKEN_PROGRAMS = ['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'];

const WSOL = 'So11111111111111111111111111111111111111112';
const STABLES = {
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'USDC',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'USDT',
  USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB: 'USD1',
};
const isQuote = (mint) => mint === WSOL || mint in STABLES;
const quoteDecimals = (mint) => (mint === WSOL ? 9 : 6);

// Deep SOL/USDC pool, used live to convert SOL prices into dollars.
export const SOL_USD_POOL = 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE';
const MIN_LIQUIDITY_USD = 1000;

// Byte offsets inside each program's pool account. `sqrt` marks concentrated pools, whose price
// is one field on the pool itself; the others are priced as quote vault / base vault.
const POOLS = {
  [PUMPSWAP]: { name: 'PumpSwap', mints: [43, 75], vaults: [139, 171], virtualQuote: 245 },
  '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8': { name: 'Raydium V4', mints: [400, 432], vaults: [336, 368], size: 752 },
  CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C: { name: 'Raydium CPMM', mints: [168, 200], vaults: [72, 104] },
  CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK: { name: 'Raydium CLMM', mints: [73, 105], vaults: [137, 169], sqrt: 253 },
  whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc: { name: 'Orca Whirlpool', mints: [101, 181], vaults: [133, 213], sqrt: 65 },
};

const BASE64 = { encoding: 'base64', commitment: 'processed' };
export const bytes = (account) => Buffer.from(account.data[0], 'base64');
const vaultAmount = (buf) => Number(u64(buf, 64));

// An Error whose message is written for the operator.
export class Refusal extends Error {}

function sqrtPrice(buf, at, decimals0, decimals1) {
  const root = Number(u128(buf, at)) / 2 ** 64;
  return root * root * 10 ** (decimals0 - decimals1);
}

// A pool is { name, address, mint, quote, accounts, price(buffers, decimals), quoteVault?, finished?(buffers) }.
// `accounts` are the ones to watch, `buffers` their bytes in the same order, price is in quote units per coin.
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
  const pool = { name: layout.name, address, mint, quote, quoteVault };

  if (layout.sqrt) {
    return { ...pool, accounts: [address], price([b], decimals) {
      const d = mints.map((m) => (isQuote(m) ? quoteDecimals(m) : decimals));
      const p = sqrtPrice(b, layout.sqrt, d[0], d[1]);
      return base === 0 ? p : 1 / p;
    } };
  }
  // PumpSwap prices trades on the vault balance plus a signed number kept on the pool account, up to
  // 14% of the vault when measured. Older pools end before that field and mean zero.
  const virtual = (b) => (b && b.length >= layout.virtualQuote + 16 ? Number(i128(b, layout.virtualQuote)) : 0);
  return {
    ...pool,
    accounts: layout.virtualQuote ? [baseVault, quoteVault, address] : [baseVault, quoteVault],
    price: ([b, q, p], decimals) =>
      ((vaultAmount(q) + virtual(p)) / 10 ** quoteDecimals(quote)) / (vaultAmount(b) / 10 ** decimals),
  };
}

function decodeCurve(address, account, mint) {
  if (account?.owner !== PUMP) return null;
  const buf = bytes(account);
  const finished = ([b]) => b[48] === 1;
  if (finished([buf])) return null;
  const rawQuote = buf.length >= 115 ? key(buf, 83) : '1'.repeat(32);
  const quote = /^1+$/.test(rawQuote) ? WSOL : rawQuote;
  if (!isQuote(quote)) return null;
  return {
    name: 'pump.fun curve', address, mint, quote, accounts: [address], finished,
    price: ([b], decimals) => (Number(u64(b, 16)) / 10 ** quoteDecimals(quote)) / (Number(u64(b, 8)) / 10 ** decimals),
  };
}

async function getAccounts(keys, rpc) {
  const chunks = [];
  for (let i = 0; i < keys.length; i += 100) chunks.push(rpc('getMultipleAccounts', [keys.slice(i, i + 100), BASE64]));
  return (await Promise.all(chunks)).flatMap((r) => r.value);
}

// Finds pools through the coin's latest trades. Searching a whole exchange is refused by Helius.
async function searchPools(mint, rpc) {
  const recent = await rpc('getSignaturesForAddress', [mint, { limit: 40, commitment: 'confirmed' }]);
  const trades = recent.filter((t) => !t.err).slice(0, RECENT_TRADES);
  const seen = new Set([WSOL, ...Object.keys(STABLES)].map((quote) => pumpSwapAddress(mint, quote)));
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

// Waits out a rate limit once instead of failing the lookup.
const patient = (rpc) => async (method, params) => {
  try {
    return await rpc(method, params);
  } catch (error) {
    if (!error.retryAfter) throw error;
    await new Promise((done) => setTimeout(done, error.retryAfter * 1000));
    return rpc(method, params);
  }
};

async function deepest(pools, rpc) {
  const [sol, ...vaults] = await getAccounts([SOL_USD_POOL, ...pools.map((p) => p.quoteVault)], rpc);
  const solUsd = sqrtPrice(bytes(sol), 65, 9, 6);
  const dollars = vaults.map((v, i) =>
    (v ? vaultAmount(bytes(v)) / 10 ** quoteDecimals(pools[i].quote) * (pools[i].quote === WSOL ? solUsd : 1) : 0));
  const usd = Math.max(...dollars);
  return { pool: pools[dollars.indexOf(usd)], usd };
}

// Accepts a coin address or a pool address.
export async function findPool(address, impatientRpc) {
  const rpc = patient(impatientRpc);
  if (isQuote(address)) throw new Refusal('That is SOL or a dollar coin. Send me the memecoin\'s address.');
  const curveAddress = pda(['bonding-curve', b58decode(address)], PUMP);
  const [account, curve] = await getAccounts([address, curveAddress], rpc);
  if (!account) throw new Refusal('That address does not exist on Solana. Check you copied the whole thing.');

  let candidates;
  if (TOKEN_PROGRAMS.includes(account.owner)) {
    const live = decodeCurve(curveAddress, curve, address);
    if (live) return live;
    candidates = await searchPools(address, rpc);
    if (!candidates.length) throw new Refusal('I found no pump.fun, PumpSwap, Raydium or Orca pool for that coin.');
  } else {
    candidates = [decodePool(address, account)].filter(Boolean);
    if (!candidates.length) throw new Refusal('That is not a coin or a pool I can read. I can read pump.fun, PumpSwap, Raydium and Orca, paired with SOL or a dollar coin.');
  }
  const { pool, usd } = await deepest(candidates, rpc);
  if (usd < MIN_LIQUIDITY_USD) {
    throw new Refusal(`The biggest pool I found for that coin holds only $${Math.round(usd)}. That is too small to give a true price, so I will not use it.`);
  }
  return pool;
}

// Current bytes of the pool's accounts, plus what is needed to turn them into dollars. Null if an account is gone.
export async function readPool(pool, rpc) {
  const accounts = await getAccounts([...pool.accounts, pool.mint, SOL_USD_POOL], rpc);
  if (accounts.includes(null)) return null;
  const buffers = accounts.map(bytes);
  const [mint, sol] = buffers.splice(-2);
  const decimals = mint[44];
  return { buffers, facts: { decimals, supply: Number(u64(mint, 36)) / 10 ** decimals, solUsd: sqrtPrice(sol, 65, 9, 6) } };
}

export function marketCap(pool, buffers, { decimals, supply, solUsd }) {
  const usd = pool.price(buffers, decimals) * supply * (pool.quote === WSOL ? solUsd : 1);
  return Number.isFinite(usd) && usd > 0 ? usd : null;
}

// "5m", "500k", "1.2b", "$5,000,000" to a number of dollars, or null.
export function parseUsd(text) {
  const m = /^\$?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d*\.?\d+)([kmb]?)$/i.exec(text);
  const usd = m && Number(m[1].replaceAll(',', '')) * { k: 1e3, m: 1e6, b: 1e9, '': 1 }[m[2].toLowerCase()];
  return usd || null;
}

export function showUsd(usd) {
  const [unit, suffix] = [[1e9, 'B'], [1e6, 'M'], [1e3, 'K'], [1, '']].find(([size]) => usd >= size) ?? [1, ''];
  return `$${Number((usd / unit).toPrecision(4))}${suffix}`;
}
