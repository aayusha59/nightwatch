// The real Worker, run on this PC with a fake Telegram.
import { type ChildProcess, execSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { body, listen, sleep } from './servers.ts';

interface Button { text: string; callback_data: string }
export interface Message { id: number; at: number; text: string; buttons: Button[]; silent: boolean }
interface Params { chat_id?: number; text?: string; message_id?: number; disable_notification?: boolean; reply_markup?: { inline_keyboard: Button[][] }; url?: string; secret_token?: string; allowed_updates?: string[] }

const OWNER = 42;
const WINDOWS = process.platform === 'win32';
export const isHit = (message: Message) => message.text.startsWith('MCAP HIT');

// env: extra settings for the Worker, such as the address of a fake EVM chain.
export async function runBot(solanaUrl: string, env: Record<string, string | number> = {}) {
  const sent: Message[] = [], calls: { method: string; params: Params }[] = [], work = mkdtempSync(join(tmpdir(), 'nightwatch-test-'));
  const telegram = await listen(async (request, response) => {
    const at = performance.now(), method = request.url?.split('/').pop() ?? '', params = JSON.parse(await body(request)) as Params, { text = '' } = params;
    calls.push({ method, params });
    const reply = (result: unknown) => response.end(JSON.stringify({ ok: true, result }));
    const buttons = params.reply_markup?.inline_keyboard.flat() ?? [];
    bot.badButtons.push(...buttons.filter((button) => !button.text || Buffer.byteLength(button.callback_data) > 64));
    if (method === 'sendMessage') { sent.push({ id: sent.length + 1, at, text, buttons, silent: params.disable_notification ?? false }); return reply({ message_id: sent.length }); }
    if (method === 'editMessageText') {
      const message = sent[(params.message_id ?? 0) - 1];
      if (!message || (message.text === text && JSON.stringify(message.buttons) === JSON.stringify(buttons))) return response.end('{"ok":false,"description":"Bad Request: message is not modified"}');
      Object.assign(message, { text, buttons });
      return reply(true);
    }
    return reply(method === 'getWebhookInfo' ? { url: bot.hook } : true);
  });

  const spare = await listen(() => {}), url = `http://127.0.0.1:${spare.port}`;
  spare.server.close();
  const settings = { BOT_TOKEN: 'fake', CHAT_ID: OWNER, HOOK_SECRET: 'hook', RANG_SECRET: 'ring', TELEGRAM_API: `http://127.0.0.1:${telegram.port}`, RPC_URLS: solanaUrl, SOLANA_BACKUP: solanaUrl.replace(/^http(:\/\/[\d.:]+).*/, 'ws$1'), RETRY_MS: 8000, TEST_DELAY_MS: 2000, ...env };
  writeFileSync(join(work, 'env'), Object.entries(settings).map(([key, value]) => `${key}=${value}\n`).join(''));

  let dev: ChildProcess | undefined, log = '';
  const update = (content: object, secret = 'hook') => fetch(`${url}/telegram`, { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': secret }, body: JSON.stringify(content) });
  const bot = {
    sent, calls, url, hook: '', badButtons: [] as Button[], log: () => log,

    async start() {
      dev = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--test-scheduled', '--port', String(spare.port), '--inspector-port', '0', '--env-file', join(work, 'env'), '--persist-to', join(work, 'state')], { stdio: ['ignore', 'pipe', 'pipe'], detached: !WINDOWS });
      for (const out of [dev.stdout, dev.stderr]) out?.on('data', (data: Buffer) => { log += data; });
      for (let i = 0; i < 120; i++) { if (await fetch(url).then((response) => response.status === 404, () => false)) return; await sleep(500); }
      throw new Error(`the Worker did not start\n${log}`);
    },
    // Ends Wrangler and every program it started, because the Worker itself runs in one of those.
    async stop() {
      if (!dev?.pid) return;
      try { if (WINDOWS) execSync(`taskkill /pid ${dev.pid} /T /F`, { stdio: 'ignore' }); else process.kill(-dev.pid, 'SIGKILL'); } catch {}
      if (!await bot.until(() => fetch(url).then(() => false, () => true))) throw new Error('the Worker did not stop');
    },
    async close() { await bot.stop(); telegram.server.close(); await sleep(800); try { rmSync(work, { recursive: true, force: true }); } catch {} },

    post: (text: string, { secret = 'hook', chat = OWNER } = {}) => update({ message: { text, chat: { id: chat } } }, secret),
    // The newest message that is not an alert.
    screen(): Message { const message = sent.findLast((one) => !isHit(one)); if (!message) throw new Error('the bot has not said anything'); return message; },
    async say(text: string): Promise<string> { const from = sent.length; await bot.post(text); return sent.slice(from).findLast((message) => !isHit(message))?.text ?? ''; },
    message: (id: number) => sent[id - 1]?.text ?? '',
    // Presses the first button whose label contains `label` and returns the text of the screen after it.
    async tap(label: string, message: Message = bot.screen(), chat = OWNER): Promise<string> {
      const button = message.buttons.find((one) => one.text.includes(label));
      if (!button) throw new Error(`no button "${label}" on: ${message.text}\nbuttons: ${message.buttons.map((one) => one.text).join(' | ')}`);
      await bot.press(button.callback_data, message.id, chat);
      return bot.message(message.id);
    },
    press: (data: string, id = 1, chat = OWNER) => update({ callback_query: { id: '1', data, message: { message_id: id, chat: { id: chat } } } }),
    rang: (secret = 'ring') => fetch(`${url}/rang/${secret}`),
    minute: () => fetch(`${url}/__scheduled?cron=*+*+*+*+*`), // what Cloudflare's timer does

    hits: (from = 0) => sent.slice(from).filter(isHit),
    async waitHit(from: number, ms: number): Promise<Message> {
      for (const end = Date.now() + ms; Date.now() < end; await sleep(5)) { const [hit] = bot.hits(from); if (hit) return hit; }
      throw new Error(`no alert within ${ms / 1000} seconds`);
    },
    async until(test: () => boolean | Promise<boolean>, ms = 15_000): Promise<boolean> {
      for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await test()) return true;
      return false;
    },
  };
  return bot;
}
export type TestBot = Awaited<ReturnType<typeof runBot>>;
