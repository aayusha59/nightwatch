// Shared test tools: a fake Telegram, a fake Solana whose prices we control, and the real Worker run locally.
import { spawn, execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import https from 'node:https';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.chdir(join(import.meta.dirname, '..'));
export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const body = async (request) => { let text = ''; for await (const chunk of request) text += chunk; return text; };
const listen = (server) => new Promise((done) => server.listen(0, '127.0.0.1', () => done(server.address().port)));

export function results(name) {
  let failed = 0;
  return { check(ok, what, detail = '') { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${what}${detail ? `  [${detail}]` : ''}`); }, get failed() { return failed; } };
}

// Smallest WebSocket server that can talk to one well-behaved client per connection.
function acceptSocket(request, socket, onText) {
  const accept = createHash('sha1').update(request.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  let buffer = Buffer.alloc(0);
  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 6) {
      let length = buffer[1] & 127, at = 2;
      if (length === 126) { length = buffer.readUInt16BE(2); at = 4; }
      if (buffer.length < at + 4 + length) return;
      const mask = buffer.subarray(at, at + 4), data = Buffer.from(buffer.subarray(at + 4, at + 4 + length)).map((b, i) => b ^ mask[i % 4]);
      if ((buffer[0] & 15) === 8) return socket.end(Buffer.from([136, 0]));
      if ((buffer[0] & 15) === 1) onText(data.toString());
      buffer = buffer.subarray(at + 4 + length);
    }
  });
  socket.on('error', () => {});
  return (text) => {
    const data = Buffer.from(text), head = data.length < 126 ? Buffer.from([129, data.length]) : Buffer.from([129, 126, data.length >> 8, data.length & 255]);
    if (!socket.destroyed) socket.write(Buffer.concat([head, data]));
  };
}

// A fake EVM chain. `contracts` answers calls: contracts[address][first 4 bytes] = hex words, or a function of the rest of the call.
export async function fakeEvm() {
  const contracts = {}, logs = [], clients = new Set(), word = (n) => BigInt.asUintN(256, BigInt(n)).toString(16).padStart(64, '0');
  const chain = { contracts, logs, word, calls: 0, down: false, refuseLive: false, get live() { return [...clients].filter((c) => c.asks.size).length; }, get asks() { return [...clients].flatMap((c) => [...c.asks.values()]); } };
  const lookup = (to, data) => { const found = contracts[to]?.[data.slice(0, 8)]; return (typeof found === 'function' ? found(data.slice(8)) : found) ?? ''; };
  const num = (hex, byte) => Number(BigInt('0x' + hex.slice(byte * 2, byte * 2 + 64)));
  function aggregate(input) { // Multicall3 aggregate3
    const body = input.slice(8), list = num(body, 0) + 32, count = num(body, list - 32);
    const answers = Array.from({ length: count }, (_, i) => { const at = list + num(body, list + i * 32), bytes = at + num(body, at + 64), size = num(body, bytes); return lookup('0x' + body.slice(at * 2 + 24, at * 2 + 64), body.slice((bytes + 32) * 2, (bytes + 32 + size) * 2)); });
    const tuples = answers.map((a) => word(1) + word(64) + word(a.length / 2) + a.padEnd(Math.ceil(a.length / 64) * 64, '0'));
    let at = count * 32; const offsets = tuples.map((t) => { const here = word(at); at += t.length / 2; return here; });
    return '0x' + word(32) + word(count) + offsets.join('') + tuples.join('');
  }
  const answer = { eth_blockNumber: () => '0x100000', eth_getLogs: () => logs, eth_getTransactionReceipt: () => null, eth_call: ([{ data }]) => aggregate(data.slice(2)) };
  const server = createServer(async (request, response) => {
    chain.calls++;
    if (chain.down) return request.socket.destroy();
    const { method, params } = JSON.parse(await body(request)); response.end(JSON.stringify({ result: answer[method](params) }));
  });
  server.on('upgrade', (request, socket) => {
    if (chain.refuseLive || chain.down) return socket.destroy();
    const client = { socket, asks: new Map() }; let next = 1;
    client.send = acceptSocket(request, socket, (text) => {
      const { id, method, params } = JSON.parse(text), sub = '0x' + next++;
      if (method === 'eth_subscribe') { client.asks.set(sub, params[1]); return client.send(JSON.stringify({ id, result: sub })); }
      client.send(JSON.stringify({ id, result: client.asks.delete(params[0]) }));
    });
    clients.add(client); socket.on('close', () => clients.delete(client));
  });
  chain.url = `http://127.0.0.1:${await listen(server)}`;
  chain.announce = (log) => { for (const c of clients) for (const [sub, ask] of c.asks) if (ask.address === log.address && ask.topics[0].includes(log.topics[0])) c.send(JSON.stringify({ params: { subscription: sub, result: log } })); };
  chain.dropLive = () => { for (const c of clients) c.socket.destroy(); };
  chain.close = () => { chain.dropLive(); server.close(); };
  return chain;
}

export async function fakeSolana() {
  const accounts = new Map(), clients = new Set();
  const chain = { slot: 1000, refuseLive: false, busy: 0, lookups: 0, get live() { return clients.size; }, get watching() { return new Set([...clients].flatMap((c) => [...c.watching.values()])); } };
  const value = (address) => { const a = accounts.get(address); return a ? { owner: a.owner, data: [a.data.toString('base64'), 'base64'] } : null; };
  const answer = {
    getMultipleAccounts: ([keys]) => ({ context: { slot: chain.slot }, value: keys.map(value) }),
    getSignaturesForAddress() { chain.lookups++; return [{ signature: 'trade', err: null }]; },
    getTransaction: () => ({ transaction: { message: { accountKeys: [...accounts.keys()] } }, meta: {} }),
  };
  const server = createServer(async (request, response) => {
    const { method, params } = JSON.parse(await body(request));
    if (chain.busy > 0) { chain.busy--; response.writeHead(429, { 'retry-after': '1' }); return response.end('{}'); }
    response.end(JSON.stringify({ result: answer[method](params) }));
  });
  server.on('upgrade', (request, socket) => {
    if (chain.refuseLive) return socket.destroy();
    const client = { socket, watching: new Map() };
    client.send = acceptSocket(request, socket, (text) => {
      const { id, method, params } = JSON.parse(text), sub = 100 + id;
      if (method === 'accountSubscribe') client.watching.set(sub, params[0]); else client.watching.delete(params[0]);
      client.send(JSON.stringify({ id, result: method === 'accountSubscribe' ? sub : true }));
    });
    clients.add(client);
    socket.on('close', () => clients.delete(client));
  });
  chain.url = `http://127.0.0.1:${await listen(server)}`;
  chain.put = (address, owner, data) => accounts.set(address, { owner, data });
  chain.remove = (address) => accounts.delete(address);
  chain.edit = (address, change) => change(accounts.get(address).data);
  chain.announce = (address) => { for (const c of clients) for (const [sub, watched] of c.watching) if (watched === address) c.send(JSON.stringify({ params: { subscription: sub, result: { context: { slot: chain.slot }, value: value(address) } } })); };
  chain.dropLive = () => { for (const c of clients) c.socket.destroy(); };
  chain.close = () => { chain.dropLive(); server.close(); };
  return chain;
}

// Lets the local Worker use the real Solana feed from this PC.
export async function realSolana() {
  const host = 'api.mainnet-beta.solana.com';
  const server = createServer(async (request, response) => {
    const answer = await fetch(`https://${host}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: await body(request) });
    response.writeHead(answer.status, answer.headers.has('retry-after') ? { 'retry-after': answer.headers.get('retry-after') } : {});
    response.end(await answer.text());
  });
  server.on('upgrade', (request, socket) => {
    const headers = Object.fromEntries(['connection', 'upgrade', 'sec-websocket-key', 'sec-websocket-version'].map((h) => [h, request.headers[h]]));
    const up = https.request({ host, headers });
    up.on('upgrade', (r, remote) => { socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${r.headers['sec-websocket-accept']}\r\n\r\n`); remote.pipe(socket).pipe(remote); remote.on('error', () => socket.destroy()); });
    up.on('response', () => socket.destroy()); up.on('error', () => socket.destroy()); socket.on('error', () => up.destroy()); up.end();
  });
  return { url: `http://127.0.0.1:${await listen(server)}`, close: () => server.close() };
}

// env: extra settings for the Worker, such as the address of a fake EVM chain.
export async function runBot(solanaUrl, env = {}) {
  const sent = [], calls = [], work = mkdtempSync(join(tmpdir(), 'mcap-test-'));
  const telegram = createServer(async (request, response) => {
    const at = performance.now(), method = request.url.split('/').pop(), params = JSON.parse(await body(request));
    calls.push({ method, params });
    const reply = (result) => response.end(JSON.stringify({ ok: true, result }));
    const buttons = params.reply_markup?.inline_keyboard.flat() ?? [];
    for (const b of buttons) if (!b.text || Buffer.byteLength(b.callback_data) > 64) { bot.badButtons.push(b); }
    if (method === 'sendMessage') { sent.push({ id: sent.length + 1, at, text: params.text, buttons, silent: !!params.disable_notification }); return reply({ message_id: sent.length }); }
    if (method === 'editMessageText') {
      const message = sent[params.message_id - 1];
      if (message.text === params.text && JSON.stringify(message.buttons) === JSON.stringify(buttons)) return response.end('{"ok":false,"description":"Bad Request: message is not modified"}');
      Object.assign(message, { text: params.text, buttons }); return reply(true);
    }
    reply(method === 'getWebhookInfo' ? { url: bot.hook } : true);
  });
  const telegramPort = await listen(telegram), spare = createServer(), port = await listen(spare); spare.close();
  const settings = { BOT_TOKEN: 'fake', CHAT_ID: 42, HOOK_SECRET: 'hook', RANG_SECRET: 'ring', TELEGRAM_API: `http://127.0.0.1:${telegramPort}`, RPC_URLS: solanaUrl, SOLANA_BACKUP: solanaUrl.match(/^http:\/\/[^h]+/)[0].replace('http', 'ws'), RETRY_MS: 8000, TEST_DELAY_MS: 2000, ...env };
  writeFileSync(join(work, 'env'), Object.entries(settings).map(([k, v]) => `${k}=${v}\n`).join(''));
  let dev, log = '';
  const url = `http://127.0.0.1:${port}`;
  const update = (content, secret = 'hook') => fetch(`${url}/telegram`, { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': secret }, body: JSON.stringify(content) });
  const isHit = (m) => m.text.startsWith('MCAP HIT');
  const bot = {
    sent, calls, url, hook: '', badButtons: [], log: () => log, state: join(work, 'state'),
    async start() {
      dev = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', ...(env.CONFIG ? ['--config', env.CONFIG] : []), '--test-scheduled', '--port', port, '--inspector-port', 0, '--env-file', join(work, 'env'), '--persist-to', bot.state], { stdio: ['ignore', 'pipe', 'pipe'] });
      for (const out of [dev.stdout, dev.stderr]) out.on('data', (d) => { log += d; });
      for (let i = 0; i < 120; i++) { if (await fetch(url).then((r) => r.status === 404, () => false)) return; await sleep(500); }
      throw new Error(`the Worker did not start\n${log}`);
    },
    stop() { try { execSync(process.platform === 'win32' ? `taskkill /pid ${dev.pid} /T /F` : `kill ${dev.pid}`, { stdio: 'ignore' }); } catch {} },
    async close() { bot.stop(); telegram.close(); await sleep(800); try { rmSync(work, { recursive: true, force: true }); } catch {} },
    post: (text, { secret, chat = 42 } = {}) => update({ message: { text, chat: { id: chat } } }, secret),
    screen: () => sent.findLast((m) => !isHit(m)), // the newest message that is not an alert
    async say(text) { const from = sent.length; await bot.post(text); return sent.slice(from).findLast((m) => !isHit(m))?.text ?? ''; },
    // Presses the first button whose label contains `label` and returns the text of the screen after it.
    async tap(label, message = bot.screen(), { chat = 42 } = {}) {
      const button = message.buttons.find((b) => b.text.includes(label));
      if (!button) throw new Error(`no button "${label}" on: ${message.text}\nbuttons: ${message.buttons.map((b) => b.text).join(' | ')}`);
      await bot.press(button.callback_data, message.id, chat);
      return message.text;
    },
    press: (data, id = 1, chat = 42) => update({ callback_query: { id: '1', data, message: { message_id: id, chat: { id: chat } } } }),
    rang: (secret = 'ring') => fetch(`${url}/rang/${secret}`),
    minute: () => fetch(`${url}/__scheduled?cron=*+*+*+*+*`),
    hits: (from = 0) => sent.slice(from).filter(isHit),
    async waitHit(from, ms) { for (const end = Date.now() + ms; Date.now() < end; await sleep(5)) if (bot.hits(from).length) return bot.hits(from)[0]; },
    async until(test, ms = 15_000) { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await test()) return true; return false; },
  };
  return bot;
}
