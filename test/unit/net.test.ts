import type { Server, ServerResponse } from 'node:http';
import { afterEach, expect, test } from 'vitest';
import * as z from 'zod';
import { Busy, Nodes } from '../../src/net.ts';
import { listen } from '../kit/servers.ts';

const open: Server[] = [];
afterEach(() => { for (const server of open.splice(0)) server.close(); });

async function node(answer: (response: ServerResponse) => void) {
  const { server, port } = await listen((_request, response) => { node.asked++; answer(response); });
  open.push(server);
  const node = { url: `http://127.0.0.1:${port}`, asked: 0 };
  return node;
}
const says = (answer: unknown, status = 200) => (response: ServerResponse) => { response.writeHead(status); response.end(typeof answer === 'string' ? answer : JSON.stringify(answer)); };
const good = says({ jsonrpc: '2.0', id: 1, result: '0x10' });
const ask = (nodes: Nodes) => nodes.call(z.string(), 'eth_blockNumber');
const over = (...list: { url: string }[]) => new Nodes('Base', { calls: list.map(({ url }) => url), live: list.map(({ url }) => url) });

test.each([
  ['a dead one', says('', 500)],
  ['one that answers with a web page', says('<html>')],
  ['one that is busy', says({}, 429)],
  ['one that cannot answer this question', says({ error: { code: -32601, message: 'unknown method' } })],
  ['one whose answer has the wrong shape', says({ result: { block: 16 } })],
  ['one that answers with nothing', says({ result: null })],
])('moves on to the next server after %s', async (_name, bad) => {
  const first = await node(bad), second = await node(good);
  expect(await ask(over(first, second))).toBe('0x10');
  expect([first.asked, second.asked]).toEqual([1, 1]);
});

test('leaves a failed server alone for a while', async () => {
  const first = await node(says('', 500)), second = await node(good), nodes = over(first, second);
  await ask(nodes);
  await ask(nodes);
  expect([first.asked, second.asked]).toEqual([1, 2]);
  expect(nodes.liveUrl()).toBe(second.url);
});

test('asks only your own server when you have one, even for questions that name another', async () => {
  const mine = await node(good), theirs = await node(good), nodes = new Nodes('Base', { own: [mine.url], calls: [theirs.url], live: [mine.url] });
  await ask(nodes);
  await nodes.call(z.string(), 'eth_getLogs', [], [theirs.url]);
  expect([mine.asked, theirs.asked]).toEqual([2, 0]);
});

test('says why when every server fails', async () => {
  await expect(ask(over(await node(says({ error: { message: 'too many blocks' } }))))).rejects.toThrow('too many blocks');
  await expect(ask(over(await node(says('', 502))))).rejects.toThrow('the Base feed answered 502');
  await expect(ask(over())).rejects.toThrow('no server is set up for Base');
});

test('says how long to wait when the only server is busy', async () => {
  const busy = await node((response) => { response.writeHead(429, { 'retry-after': '60' }); response.end('{}'); });
  const error = await ask(over(busy)).catch((reason: unknown) => reason);
  expect(error).toBeInstanceOf(Busy);
  expect(error).toMatchObject({ retryAfter: 12 }); // never longer than this
});

test('answers null when the servers work and there is nothing there', async () => {
  expect(await ask(over(await node(says({ result: null })), await node(says('', 500))))).toBeNull();
});
