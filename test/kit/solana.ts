// A fake Solana whose prices we control, and a bridge to the real one.
import https from 'node:https';
import type { Duplex } from 'node:stream';
import { SOL_USD_POOL } from '../../src/market.ts';
import { b58decode, b58encode, pda } from '../../src/solana.ts';
import { acceptSocket, body, forwardSocket, listen, type Rpc } from './servers.ts';

export async function fakeSolana() {
  const accounts = new Map<string, { owner: string; data: Buffer }>(), clients = new Set<{ socket: Duplex; watching: Map<number, string>; send(message: unknown): void }>();
  const value = (address: string) => { const account = accounts.get(address); return account ? { owner: account.owner, data: [account.data.toString('base64'), 'base64'] } : null; };
  const answers: Record<string, (params: unknown[]) => unknown> = {
    getMultipleAccounts: ([keys]) => ({ context: { slot: chain.slot }, value: (keys as string[]).map(value) }),
    getSignaturesForAddress: () => { chain.lookups++; return [{ signature: 'trade', err: null }]; },
    getTransaction: () => ({ transaction: { message: { accountKeys: [...accounts.keys()] } }, meta: {} }),
  };
  const { server, port } = await listen(async (request, response) => {
    const { method, params } = JSON.parse(await body(request)) as Rpc;
    if (chain.busy > 0) { chain.busy--; response.writeHead(429, { 'retry-after': '1' }); response.end('{}'); return; }
    response.end(JSON.stringify({ result: answers[method]?.(params) }));
  });
  server.on('upgrade', (request, socket) => {
    if (chain.refuseLive) { socket.destroy(); return; }
    const watching = new Map<number, string>();
    const send = acceptSocket(request, socket, (text) => {
      const { id, method, params } = JSON.parse(text) as Rpc, subscribing = method === 'accountSubscribe';
      if (subscribing) watching.set(100 + id, String(params[0])); else watching.delete(Number(params[0]));
      send({ id, result: subscribing ? 100 + id : true });
    });
    const client = { socket, watching, send };
    clients.add(client);
    socket.on('close', () => clients.delete(client));
  });

  const chain = {
    slot: 1000, refuseLive: false, busy: 0, lookups: 0, url: `http://127.0.0.1:${port}`,
    get live() { return clients.size; },
    get watching() { return new Set([...clients].flatMap((client) => [...client.watching.values()])); },
    put(address: string, owner: string, data: Buffer) { accounts.set(address, { owner, data }); },
    edit(address: string, change: (data: Buffer) => void) { const account = accounts.get(address); if (account) change(account.data); },
    announce(address: string) {
      for (const { watching, send } of clients) for (const [subscription, watched] of watching) if (watched === address) send({ params: { subscription, result: { context: { slot: chain.slot }, value: value(address) } } });
    },
    dropLive() { for (const { socket } of clients) socket.destroy(); },
    close() { chain.dropLive(); server.close(); },
  };
  return chain;
}

const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', PUMP = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P', SWAP = 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA';
const WSOL = 'So11111111111111111111111111111111111111112', METADATA = 'metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s', WHIRLPOOL = 'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc';
const address = (n: number) => b58encode(Buffer.alloc(32, n));
export const COIN = address(11), POOL = address(12), NOT_A_COIN = address(15);
const BASE = address(13), QUOTE = address(14), CURVE = pda(['bonding-curve', b58decode(COIN)], PUMP);

const vault = (amount: number) => { const b = Buffer.alloc(165); b.writeBigUInt64LE(BigInt(Math.round(amount)), 64); return b; };
const string = (text: string) => { const size = Buffer.alloc(4); size.writeUInt32LE(Buffer.byteLength(text)); return Buffer.concat([size, Buffer.from(text)]); };
const billion = () => { const mint = Buffer.alloc(82); mint.writeBigUInt64LE(10n ** 15n, 36); mint[44] = 6; return mint; };
const pumpSwap = (mint: string, base: string, quote: string) => { const pool = Buffer.alloc(301); b58decode(mint).copy(pool, 43); b58decode(WSOL).copy(pool, 75); b58decode(base).copy(pool, 139); b58decode(quote).copy(pool, 171); return pool; };

// One billion coins, SOL at $100. A pool with 200M coins and S sol is worth S / 200M * 1B * 100 = S * 500 dollars.
export async function solanaMarket({ curve = false } = {}) {
  const chain = await fakeSolana();
  const sol = Buffer.alloc(653), root = BigInt(Math.round(Math.sqrt(0.1) * 2 ** 52)) << 12n;
  sol.writeBigUInt64LE(root & (2n ** 64n - 1n), 65);
  sol.writeBigUInt64LE(root >> 64n, 73);
  chain.put(SOL_USD_POOL, WHIRLPOOL, sol);
  chain.put(COIN, TOKEN, billion());
  const market = Object.assign(chain, {
    call(symbol: string) { chain.put(pda(['metadata', b58decode(METADATA), b58decode(COIN)], METADATA), METADATA, Buffer.concat([Buffer.alloc(65), string('A name'), string(symbol)])); },
    openPool(sols: number) { chain.put(POOL, SWAP, pumpSwap(COIN, BASE, QUOTE)); chain.put(BASE, TOKEN, vault(200e12)); chain.put(QUOTE, TOKEN, vault(sols * 1e9)); },
    trade(sols: number) { chain.slot++; chain.put(QUOTE, TOKEN, vault(sols * 1e9)); const at = performance.now(); [BASE, QUOTE, POOL].forEach(chain.announce); return at; },
    // Doubles both sides of the pool, one account at a time, the way updates arrive.
    async addLiquidity(pause: () => Promise<unknown>) {
      chain.slot++;
      chain.put(BASE, TOKEN, vault(400e12)); chain.announce(BASE); await pause();
      chain.put(QUOTE, TOKEN, vault(200e9)); chain.announce(QUOTE); chain.announce(POOL); await pause();
    },
    graduate() { chain.slot++; chain.edit(CURVE, (b) => { b[48] = 1; }); chain.announce(CURVE); },
    // A second coin whose only pool holds 1 sol.
    tinyCoin() {
      const coin = address(21);
      chain.put(coin, TOKEN, billion()); chain.put(address(24), SWAP, pumpSwap(coin, address(22), address(23))); chain.put(address(22), TOKEN, vault(200e12)); chain.put(address(23), TOKEN, vault(1e9));
      return coin;
    },
  });
  market.call('WIF');
  if (curve) { const c = Buffer.alloc(206); c.writeBigUInt64LE(10n ** 15n, 8); c.writeBigUInt64LE(100n * 10n ** 9n, 16); chain.put(CURVE, PUMP, c); } else market.openPool(100);
  return market;
}
export type SolanaMarket = Awaited<ReturnType<typeof solanaMarket>>;

// Lets the local Worker use the real Solana feed from this PC.
export const SOLANA_HOST = 'api.mainnet-beta.solana.com';
export async function realSolana() {
  const { server, port } = await listen(async (request, response) => {
    const answer = await fetch(`https://${SOLANA_HOST}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: await body(request) }), wait = answer.headers.get('retry-after');
    response.writeHead(answer.status, wait ? { 'retry-after': wait } : {});
    response.end(await answer.text());
  });
  server.on('upgrade', (request, socket) => {
    const headers = Object.fromEntries(['connection', 'upgrade', 'sec-websocket-key', 'sec-websocket-version'].map((name) => [name, String(request.headers[name])]));
    const up = https.request({ host: SOLANA_HOST, headers });
    up.on('upgrade', (response, remote) => forwardSocket(request, socket, remote, String(response.headers['sec-websocket-accept'])));
    up.on('response', () => socket.destroy());
    up.on('error', () => socket.destroy());
    socket.on('error', () => up.destroy());
    up.end();
  });
  return { url: `http://127.0.0.1:${port}`, close: () => server.close() };
}
