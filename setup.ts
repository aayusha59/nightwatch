// One-time setup: puts the alarm on your Cloudflare account and connects your Telegram bot. Safe to run again.
// It installs the other packages, so it can only import what comes with Node. Types are fine, because Node drops them.
import { spawnSync, type SpawnSyncOptions } from 'node:child_process';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FeedReport } from './src/feed.ts';

process.chdir(import.meta.dirname);
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
function stop(message: string): never { console.error(`\n${message}`); process.exit(1); }

if (!existsSync('node_modules/wrangler')) spawnSync('npm ci', { stdio: 'inherit', shell: true });
const wrangler = (args: string[], options: SpawnSyncOptions = {}) => spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', ...args], { ...options, encoding: 'utf8' });

// Reads a pasted secret without showing it.
function askHidden(question: string): Promise<string> {
  process.stdout.write(question);
  if (!process.stdin.isTTY) stop('Run this in a terminal window so you can paste the token.');
  process.stdin.setRawMode(true);
  process.stdin.resume();
  return new Promise((done) => {
    let typed = '';
    const read = (chunk: Buffer) => {
      const text = chunk.toString().replace(/\x1b\[20[01]~/g, '');
      if (text.includes('\x03')) { process.stdin.setRawMode(false); stop('Cancelled.'); }
      for (const c of text) {
        if (c === '\r' || c === '\n') {
          process.stdin.off('data', read);
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdout.write('\n');
          return done(typed.trim());
        }
        typed = c === '\b' || c === '\x7f' ? typed.slice(0, -1) : typed + c;
      }
    };
    process.stdin.on('data', read);
  });
}

function storeSecrets(secrets: Record<string, string>) {
  const saved = wrangler(['secret', 'bulk'], { input: JSON.stringify(secrets) });
  if (saved.status !== 0) stop(`Cloudflare did not save the secrets.\n${saved.stderr}`);
}

console.log('Nightwatch setup\n');
if (/not authenticated/i.test(wrangler(['whoami']).stdout ?? '')) {
  console.log('Sign in to Cloudflare in the browser window that opens.');
  if (wrangler(['login'], { stdio: 'inherit' }).status !== 0) stop('Cloudflare sign-in did not finish. Run this again.');
}
console.log('1/5 Signed in to Cloudflare.');

interface Answer<T> { ok?: boolean; description?: string; result?: T }
interface Update { update_id: number; message?: { text?: string; chat: { id: number } } }

let token = '', bot: { username: string } | undefined;
const telegram = async <T>(method: string, body: object = {}): Promise<Answer<T>> => {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(40_000),
  });
  return await response.json() as Answer<T>;
};
const offline = (): Answer<never> => ({ description: 'no connection' });
while (!bot) {
  token = await askHidden('\nPaste your Telegram bot token and press Enter (it stays hidden): ');
  if (!/^\d+:[\w-]{30,}$/.test(token)) { console.log('That does not look like a bot token. Copy the whole thing.'); continue; }
  const me = await telegram<{ username: string }>('getMe').catch(offline);
  if (me.ok) bot = me.result; else console.log(`Telegram did not accept it (${me.description}).`);
}
console.log(`2/5 Found your bot @${bot.username}.`);

// Only the person who opens this link becomes the bot's owner.
const code = randomBytes(9).toString('hex');
await telegram('deleteWebhook');
console.log(`\nOpen this link and tap Start:\nhttps://t.me/${bot.username}?start=${code}\n`);
let chatId = '', offset: number | undefined;
while (!chatId) {
  const { result = [] } = await telegram<Update[]>('getUpdates', { timeout: 25, offset, allowed_updates: ['message'] }).catch(offline);
  for (const { update_id, message } of result) {
    offset = update_id + 1;
    if (message?.text === `/start ${code}`) chatId = String(message.chat.id);
  }
  if (!result.length) await sleep(500);
}
console.log('3/5 Your Telegram is connected.');

// Derived from the token, so running setup again keeps the address your shortcut already uses.
const derive = (name: string) => createHmac('sha256', token).update(name).digest('hex').slice(0, 40);
const secrets = { BOT_TOKEN: token, CHAT_ID: chatId, HOOK_SECRET: derive('hook'), RANG_SECRET: derive('rang') };

const report = join(tmpdir(), `nightwatch-${process.pid}.ndjson`);
const deployed = wrangler(['deploy'], { stdio: 'inherit', env: { ...process.env, WRANGLER_OUTPUT_FILE_PATH: report } });
if (deployed.status !== 0) stop('Cloudflare did not accept the alarm. The reason is above.');
const url = readFileSync(report, 'utf8').match(/https:\/\/[\w.-]+\.workers\.dev/)?.[0];
rmSync(report, { force: true });
if (!url) stop('The alarm is online, but I could not find its web address.');
storeSecrets(secrets);
console.log(`4/5 The alarm is online at ${url}`);

// Telegram can remember for 30 minutes that a brand-new address did not exist, so give it the IP address as well.
let ip: { ip_address?: string } = {};
for (let i = 0; ; i++) {
  const hook = await telegram('setWebhook', { url: `${url}/telegram`, secret_token: secrets.HOOK_SECRET, allowed_updates: ['message', 'callback_query'], drop_pending_updates: true, ...ip }).catch(offline);
  if (hook.ok) break;
  if (i === 60) stop(`Telegram still does not accept the web address (${hook.description}).`);
  if (i === 0) console.log('Waiting for Telegram to find the new web address. This can take a few minutes, so leave this open.');
  if (/resolve host/i.test(hook.description ?? '')) ip = await lookup(new URL(url).hostname, 4).then(({ address }) => ({ ip_address: address }), () => ({}));
  await sleep(ip.ip_address && i === 0 ? 1000 : 10_000);
}

async function feed(rpc: string): Promise<Omit<FeedReport, 'using'>> {
  const wanted = createHash('sha256').update(rpc).digest('hex').slice(0, 12);
  for (let i = 0; i < 60; i++) {
    const answer = await fetch(`${url}/hello/${secrets.RANG_SECRET}`, { signal: AbortSignal.timeout(20_000) }).then((r) => (r.ok ? r.json() as Promise<FeedReport> : null)).catch(() => null);
    if (answer?.using === wanted) return answer;
    if (i === 0) console.log('Waiting for the new web address to start working...');
    await sleep(5000);
  }
  return { feed: 'refused', reason: 'the web address did not answer within five minutes' };
}
console.log('\nThe live prices come from Helius. Make a free account at https://helius.dev and copy your mainnet RPC URL.\nIt starts with https://mainnet.helius-rpc.com/');
for (let working = false; !working;) {
  const pasted = await askHidden('Paste that URL and press Enter (it stays hidden): ');
  const rpc = pasted.match(/^https:\/\/\S+?(?=https:\/\/|$)/)?.[0]; // keeps one copy if it was pasted twice
  if (!rpc) { console.log('That is not a web address. Copy the whole URL.'); continue; }
  storeSecrets({ RPC_URLS: rpc });
  await sleep(3000);
  const answer = await feed(rpc);
  working = answer.feed === 'ok';
  if (!working) console.log(`It did not work (${answer.reason}). Check the URL and try again.`);
}
console.log('5/5 The live Solana feed works.');

await telegram('sendMessage', { chat_id: chatId, text: `You are set up. Paste this address into the "Get Contents of URL" action of your iPhone shortcut:\n\n${url}/rang/${secrets.RANG_SECRET}\n\nThen send me: test\n\nTo add your first coin, send: menu`, link_preview_options: { is_disabled: true } });
console.log('\nDone. Your bot just sent you the address for your iPhone shortcut.');
