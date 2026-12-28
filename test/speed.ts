// Times how long a Solana trade takes to reach this computer. Usage: node test/speed.ts
// Set RPC_URL to your own Helius URL to time the server the bot uses. The URL is never printed.
import * as z from 'zod';
import { SOL_USD_POOL } from '../src/market.ts';
import { sleep } from './kit/servers.ts';

const PUBLIC = 'https://api.mainnet-beta.solana.com', feed = process.env.RPC_URL || PUBLIC;
const POOLS = [SOL_USD_POOL, '3ucNos4NbumPLZNWztqGHNFFgkHeRMBQAVemeeomsUxv', '58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2']; // busy SOL/USDC pools
const RUN_MS = 60_000, ENOUGH = 20, MOST_DRIFT = 0.3;
const middle = (list: number[]) => list.toSorted((a, b) => a - b)[Math.floor(list.length / 2)] ?? NaN;
const show = (seconds: number) => `${seconds.toFixed(2)} s`;

const Message = z.object({ error: z.object({ message: z.string() }).optional(), params: z.object({ result: z.unknown() }).optional() });
const SlotUpdate = z.object({ slot: z.number(), type: z.string(), timestamp: z.coerce.number() });
const AccountUpdate = z.object({ context: z.object({ slot: z.number() }) });

let closed = false;
function listen(url: string, asks: [method: string, params: unknown[]][], hear: (result: unknown, at: number) => void): WebSocket {
  const socket = new WebSocket(url.replace(/^http/, 'ws'));
  socket.addEventListener('open', () => asks.forEach(([method, params], i) => socket.send(JSON.stringify({ jsonrpc: '2.0', id: i + 1, method, params }))));
  socket.addEventListener('message', ({ data }) => {
    const at = Date.now(), { error, params } = Message.parse(JSON.parse(String(data)));
    if (error) console.log(`The server refused: ${error.message}`);
    if (params) hear(params.result, at);
  });
  socket.addEventListener('close', () => { closed = true; });
  return socket;
}

// A block starts when its first data reaches the public server, which stamps that moment in milliseconds.
const starts = new Map<number, { timestamp: number; at0: number }>(), trades = new Map<number, number>();
const sockets = [
  listen(PUBLIC, [['slotsUpdatesSubscribe', []]], (result, at) => { const { slot, type, timestamp } = SlotUpdate.parse(result); if (type === 'firstShredReceived') starts.set(slot, { timestamp, at0: at }); }),
  listen(feed, POOLS.map((pool): [string, unknown[]] => ['accountSubscribe', [pool, { encoding: 'base64', commitment: 'processed' }]]), (result, at) => { const { context: { slot } } = AccountUpdate.parse(result); if (!trades.has(slot)) trades.set(slot, at); }),
];
console.log(`Listening for ${RUN_MS / 1000} seconds on ${feed === PUBLIC ? "Solana's public server" : 'your own server'}...`);
for (const end = Date.now() + RUN_MS; Date.now() < end && !closed;) await sleep(200);
const dropped = closed;
for (const socket of sockets) socket.close();

const trips: number[] = [];
for (let i = 0; i < 5; i++) { const from = performance.now(); await fetch(PUBLIC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"getHealth"}' }).then((r) => r.text()); trips.push((performance.now() - from) / 1000); }

const lags = [...starts.values()].map(({ timestamp, at0 }) => (at0 - timestamp) / 1000), third = Math.floor(lags.length / 3);
const drift = third ? middle(lags.slice(-third)) - middle(lags.slice(0, third)) : 0;
const matched = [...trades].flatMap(([slot, at]) => { const start = starts.get(slot); return start ? [{ at, ...start }] : []; });
console.log(`${matched.length} blocks with trades, drift ${show(drift)}`);
if (dropped || Math.abs(drift) > MOST_DRIFT || matched.length < ENOUGH) {
  console.log(`No result: ${dropped ? 'a connection dropped' : matched.length < ENOUGH ? 'too few trades' : 'this connection falls behind, so its delay is not Solana\'s'}.`);
  process.exit(1);
}
// The first figure trusts this computer's clock. The second does not: it adds half a round trip instead.
console.log(`By the clock:      ${show(middle(matched.map((m) => (m.at - m.timestamp) / 1000)))}`);
console.log(`Without the clock: ${show(middle(matched.map((m) => (m.at - m.at0) / 1000)) + middle(trips) / 2)}`);
process.exit(0);
