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

export async function fakeSolana() {
  const accounts = new Map(), clients = new Set();
  const chain = { slot: 1000, refuseLive: false, lookups: 0, get live() { return clients.size; } };
  const value = (address) => { const a = accounts.get(address); return a ? { owner: a.owner, data: [a.data.toString('base64'), 'base64'] } : null; };
  const answer = {
    getMultipleAccounts: ([keys]) => ({ context: { slot: chain.slot }, value: keys.map(value) }),
    getSignaturesForAddress() { chain.lookups++; return [{ signature: 'trade', err: null }]; },
    getTransaction: () => ({ transaction: { message: { accountKeys: [...accounts.keys()] } }, meta: {} }),
  };
  const server = createServer(async (request, response) => { const { method, params } = JSON.parse(await body(request)); response.end(JSON.stringify({ result: answer[method](params) })); });
  server.on('upgrade', (request, socket) => {
    if (chain.refuseLive) return socket.destroy();
    const client = { socket, watching: new Map() };
    client.send = acceptSocket(request, socket, (text) => { const { id, params } = JSON.parse(text), sub = 100 + id; client.watching.set(params[0], sub); client.send(JSON.stringify({ id, result: sub })); });
    clients.add(client);
    socket.on('close', () => clients.delete(client));
  });
  chain.url = `http://127.0.0.1:${await listen(server)}`;
  chain.put = (address, owner, data) => accounts.set(address, { owner, data });
  chain.remove = (address) => accounts.delete(address);
  chain.edit = (address, change) => change(accounts.get(address).data);
  chain.announce = (address) => { for (const c of clients) if (c.watching.has(address)) c.send(JSON.stringify({ params: { subscription: c.watching.get(address), result: { context: { slot: chain.slot }, value: value(address) } } })); };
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

export async function runBot(solanaUrl) {
  const sent = [], work = mkdtempSync(join(tmpdir(), 'mcap-test-'));
  const telegram = createServer(async (request, response) => { const at = performance.now(); sent.push({ at, text: JSON.parse(await body(request)).text }); response.end('{"ok":true}'); });
  const telegramPort = await listen(telegram), spare = createServer(), port = await listen(spare); spare.close();
  writeFileSync(join(work, 'env'), `BOT_TOKEN=fake\nCHAT_ID=42\nHOOK_SECRET=hook\nRANG_SECRET=ring\nTELEGRAM_API=http://127.0.0.1:${telegramPort}\nRPC_URLS=${solanaUrl}\nRETRY_MS=8000\nTEST_DELAY_MS=2000\n`);
  let dev, log = '';
  const url = `http://127.0.0.1:${port}`;
  const bot = {
    sent, url, log: () => log,
    async start() {
      dev = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--port', port, '--inspector-port', 0, '--env-file', join(work, 'env'), '--persist-to', join(work, 'state')], { stdio: ['ignore', 'pipe', 'pipe'] });
      for (const out of [dev.stdout, dev.stderr]) out.on('data', (d) => { log += d; });
      for (let i = 0; i < 120; i++) { if (await fetch(url).then((r) => r.status === 404, () => false)) return; await sleep(500); }
      throw new Error(`the Worker did not start\n${log}`);
    },
    stop() { try { execSync(process.platform === 'win32' ? `taskkill /pid ${dev.pid} /T /F` : `kill ${dev.pid}`, { stdio: 'ignore' }); } catch {} },
    async close() { bot.stop(); telegram.close(); await sleep(800); try { rmSync(work, { recursive: true, force: true }); } catch {} },
    post: (text, { secret = 'hook', chat = 42 } = {}) => fetch(`${url}/telegram`, { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': secret }, body: JSON.stringify({ message: { text, chat: { id: chat } } }) }),
    async say(text) { const from = sent.length; await bot.post(text); return sent.slice(from).findLast((m) => !m.text.startsWith('MCAP HIT'))?.text ?? ''; },
    rang: (secret = 'ring') => fetch(`${url}/rang/${secret}`),
    hits: (from = 0) => sent.slice(from).filter((m) => m.text.startsWith('MCAP HIT')),
    async waitHit(from, ms) { for (const end = Date.now() + ms; Date.now() < end; await sleep(5)) if (bot.hits(from).length) return bot.hits(from)[0]; },
  };
  return bot;
}
