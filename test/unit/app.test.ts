import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { createApp } from '../../src/app.ts';

const bot = { typed: vi.fn(async (_text: string) => {}), tapped: vi.fn(async (_tap: string, _message: number, _action: string) => {}), rang: vi.fn(async () => {}) };
let server: Server, url = '';
beforeAll(async () => {
  const app = createApp({ HOOK_SECRET: 'hook', RANG_SECRET: 'ring', CHAT_ID: '42' }, () => bot, async () => ({ feed: 'ok', using: 'abc' }));
  await new Promise<void>((done) => { server = app.listen(0, '127.0.0.1', () => done()); });
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { server.close(); });
beforeEach(() => { vi.clearAllMocks(); vi.spyOn(console, 'log').mockImplementation(() => {}); });

async function get(path: string, options?: RequestInit) {
  const response = await fetch(url + path, options);
  return [response.status, await response.text()];
}
const update = (content: unknown, secret = 'hook') => get('/telegram', { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': secret, 'content-type': 'application/json' }, body: typeof content === 'string' ? content : JSON.stringify(content) });
const message = (text: string, chat = 42) => ({ update_id: 1, message: { message_id: 5, date: 1, from: { id: chat }, chat: { id: chat, type: 'private' }, text } });

test('passes on what the owner types and taps', async () => {
  expect(await update(message('  5m 8h '))).toEqual([200, 'ok']);
  expect(bot.typed).toHaveBeenCalledExactlyOnceWith('5m 8h');
  expect(await update({ callback_query: { id: '9', data: 'home', message: { message_id: 7, chat: { id: 42 } } } })).toEqual([200, 'ok']);
  expect(bot.tapped).toHaveBeenCalledExactlyOnceWith('9', 7, 'home');
});

test('ignores strangers, photos, and updates it does not know, but accepts them', async () => {
  const { message: { chat } } = message('');
  for (const content of [message('stop', 7), { callback_query: { id: '9', data: 'home', message: { message_id: 7, chat: { id: 7 } } } }, { message: { chat, photo: [] } }, { edited_message: {} }, { message: 'odd' }, [], '{"message":', '']) expect(await update(content)).toEqual([200, 'ok']);
  expect(bot.typed).not.toHaveBeenCalled();
  expect(bot.tapped).not.toHaveBeenCalled();
});

test('a wrong or missing secret looks like an address that does not exist', async () => {
  const nothing = [404, 'not found'];
  expect(await update(message('stop'), 'wrong')).toEqual(nothing);
  expect(await update('not even json', 'wrong')).toEqual(nothing);
  for (const path of ['/', '/telegram', '/rang', '/rang/wrong', '/hello/wrong', '/rang/Ring', '/nothing/ring']) expect(await get(path)).toEqual(nothing);
  expect(bot.typed).not.toHaveBeenCalled();
  expect(bot.rang).not.toHaveBeenCalled();
});

test('the phone can confirm with any kind of request', async () => {
  for (const method of ['GET', 'POST', 'PUT']) expect(await get('/rang/ring', { method })).toEqual([200, 'ok']);
  expect(bot.rang).toHaveBeenCalledTimes(3);
});

test('answers in plain text and does not say what it is built with', async () => {
  const { headers } = await fetch(`${url}/rang/ring`);
  expect(headers.get('content-type')).toBe('text/plain; charset=utf-8');
  expect(headers.has('x-powered-by')).toBe(false);
});

test('tells setup whether the feed works', async () => {
  expect(await get('/hello/ring')).toEqual([200, '{"feed":"ok","using":"abc"}']);
});

test('a failure asks Telegram to try again and does not say what went wrong', async () => {
  bot.typed.mockRejectedValueOnce(new Error('secret detail'));
  expect(await update(message('5m'))).toEqual([500, 'error']);
});

test('nothing answers before setup has stored the secrets', async () => {
  const bare = createApp({}, () => bot, async () => ({ feed: 'ok', using: '' })).listen(0, '127.0.0.1');
  await new Promise((done) => bare.once('listening', done));
  const at = `http://127.0.0.1:${(bare.address() as AddressInfo).port}`;
  for (const path of ['/rang/undefined', '/rang/', '/hello/undefined']) expect((await fetch(at + path)).status).toBe(404);
  expect((await fetch(`${at}/telegram`, { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': 'undefined' }, body: '{}' })).status).toBe(404);
  bare.close();
});
