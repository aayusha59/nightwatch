// A fake EVM chain. `contracts` answers calls: contracts[address][first 4 bytes] = hex words, or a function of the rest of the call.
// It encodes by hand on purpose, so a mistake in how the bot uses viem cannot hide here too.
import type { Duplex } from 'node:stream';
import { EVM } from '../../src/chains.ts';
import { acceptSocket, body, listen, type Rpc } from './servers.ts';

export const word = (n: bigint | number | string) => BigInt.asUintN(256, BigInt(n)).toString(16).padStart(64, '0');

type Reply = string | ((input: string) => string);
interface Filter { address: string; topics: [string[], ...string[]] }
interface FakeLog { address: string; topics: string[]; data: string; removed?: boolean }

export async function fakeEvm() {
  const contracts: Record<string, Record<string, Reply>> = {}, clients = new Set<{ socket: Duplex; asks: Map<string, Filter>; send(message: unknown): void }>();
  const lookup = (to: string, data: string) => { const found = contracts[to]?.[data.slice(0, 8)]; return (typeof found === 'function' ? found(data.slice(8)) : found) ?? ''; };
  const num = (hex: string, byte: number) => Number(BigInt(`0x${hex.slice(byte * 2, byte * 2 + 64)}`));

  function aggregate(input: string): string { // Multicall3 aggregate3
    const body = input.slice(8), list = num(body, 0) + 32, count = num(body, list - 32);
    const answers = Array.from({ length: count }, (_, i) => {
      const at = list + num(body, list + i * 32), bytes = at + num(body, at + 64), size = num(body, bytes);
      return lookup(`0x${body.slice(at * 2 + 24, at * 2 + 64)}`, body.slice((bytes + 32) * 2, (bytes + 32 + size) * 2));
    });
    const tuples = answers.map((a) => word(1) + word(64) + word(a.length / 2) + a.padEnd(Math.ceil(a.length / 64) * 64, '0'));
    let at = count * 32;
    const offsets = tuples.map((t) => { const here = word(at); at += t.length / 2; return here; });
    return `0x${word(32)}${word(count)}${offsets.join('')}${tuples.join('')}`;
  }
  const answers: Record<string, (params: unknown[]) => unknown> = {
    eth_blockNumber: () => '0x100000',
    eth_getLogs: () => [],
    eth_getTransactionReceipt: () => null,
    eth_call: ([call]) => aggregate((call as { data: string }).data.slice(2)),
  };

  const { server, port } = await listen(async (request, response) => {
    chain.calls++;
    if (chain.down) { request.socket.destroy(); return; }
    const { method, params } = JSON.parse(await body(request)) as Rpc;
    response.end(JSON.stringify({ result: answers[method]?.(params) }));
  });
  server.on('upgrade', (request, socket) => {
    if (chain.down) { socket.destroy(); return; }
    const asks = new Map<string, Filter>();
    let next = 1;
    const send = acceptSocket(request, socket, (text) => {
      const { id, method, params } = JSON.parse(text) as Rpc, sub = `0x${next++}`;
      if (method === 'eth_subscribe') { asks.set(sub, params[1] as Filter); send({ id, result: sub }); } else send({ id, result: asks.delete(String(params[0])) });
    });
    const client = { socket, asks, send };
    clients.add(client);
    socket.on('close', () => clients.delete(client));
  });

  const chain = {
    contracts, calls: 0, down: false, url: `http://127.0.0.1:${port}`,
    get live() { return [...clients].filter((client) => client.asks.size).length; },
    get asks() { return [...clients].flatMap((client) => [...client.asks.values()]); },
    announce(log: FakeLog) {
      for (const { asks, send } of clients) for (const [subscription, ask] of asks) if (ask.address === log.address && ask.topics[0].includes(log.topics[0] ?? '')) send({ params: { subscription, result: log } });
    },
    dropLive() { for (const { socket } of clients) socket.destroy(); },
    close() { chain.dropLive(); server.close(); },
  };
  return chain;
}

// Base with one coin on it. One billion coins, ETH at $2500. A pool with 500M coins and E eth is worth E * 5000 dollars.
export const TOSHI = `0x${'11'.repeat(20)}` as const, PAIR = `0x${'22'.repeat(20)}` as const;
export const SYNC = '0x1c411e9a96e071241c2f21f7726b17ae89e3cab4c78be50e062b03a9fffbbad1';
export const WETH = EVM.base.wrapped;

export function factory(type: string): string {
  const found = EVM.base.factories.find((one) => one.type === type);
  if (!found) throw new Error(`Base has no ${type} factory`);
  return found.at;
}

export async function baseMarket() {
  const chain = await fakeEvm(), wei = (n: number) => BigInt(Math.round(n * 1e6)) * 10n ** 12n;
  const reserves = (eths: number) => word(wei(500e6)) + word(wei(eths));
  const pair = { '0dfe1681': word(TOSHI), d21220a7: word(WETH), '0902f1ac': reserves(10) };
  chain.contracts[TOSHI] = { '95d89b41': word(32) + word(5) + Buffer.from('TOSHI').toString('hex').padEnd(64, '0'), '313ce567': word(18), '18160ddd': word(wei(1e9)), '70a08231': word(0) };
  chain.contracts[EVM.base.usd.at] = { '3850c7bd': word(BigInt(Math.round(5e-5 * 2 ** 52)) << 44n) };
  chain.contracts[factory('v2')] = { e6a43905: (tokens) => (tokens.includes(WETH.slice(2)) ? word(PAIR) : word(0)) };
  chain.contracts[PAIR] = pair;
  const set = (eths: number) => { pair['0902f1ac'] = reserves(eths); };
  return Object.assign(chain, {
    pair, set,
    trade(eths: number) { set(eths); const at = performance.now(); chain.announce({ address: PAIR, topics: [SYNC], data: `0x${reserves(eths)}` }); return at; },
  });
}
export type BaseMarket = Awaited<ReturnType<typeof baseMarket>>;
