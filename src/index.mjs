import { DurableObject } from 'cloudflare:workers';
import { createHash } from 'node:crypto';
import { bytes, findPool, marketCap, parseUsd, readPool, Refusal, showUsd } from './market.mjs';
import { isAddress } from './solana.mjs';

const LOOP_MS = 10_000;
const RETRY_MS = 30_000; // shorter than this, a slow notification turns into several rings
const TEST_DELAY_MS = 20_000; // time to lock the phone: an open chat shows no notification
const MAX_TRIES = 60; // 30 minutes of retries if the phone never confirms
const FEEDS = 2; // the free endpoint drops connections often, so one covers for the other
const OUTAGE_MS = 60_000;
const HOUR_MS = 3_600_000;
const HELP = 'Send me a coin address, then a market cap such as 5m or 500k.\nAdd hours to make it expire, such as 5m 8h.\n\nstatus: what I am watching\ntest: ring your phone in 20 seconds (test 10 waits 10 minutes)\nstop: turn the alarm off';

// Pasting is hidden during setup, so the same URL can arrive twice in a row with nothing between.
const endpoints = (env) => [...new Set(env.RPC_URLS.match(/https?:\/\/.+?(?=https?:\/\/|[\s,]|$)/g))];
// Runs in Europe, close to Telegram's servers. Only the first call ever made decides this.
const watcher = (env) => env.WATCHER.get(env.WATCHER.idFromName('main'), { locationHint: 'weur' });
const KNOWN_COIN = '9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump';

function showTime(ms) {
  const minutes = Math.max(1, Math.round(ms / 60_000)), h = Math.floor(minutes / 60), m = minutes % 60;
  return [h && `${h}h`, m && `${m}m`].filter(Boolean).join(' ');
}

export default {
  async fetch(request, env) {
    const [, route, secret] = new URL(request.url).pathname.split('/');
    if (route === 'telegram' && env.HOOK_SECRET && request.headers.get('x-telegram-bot-api-secret-token') === env.HOOK_SECRET) {
      const { message } = await request.json();
      if (message?.text && String(message.chat.id) === env.CHAT_ID) await watcher(env).command(message.text.trim());
      return new Response('ok');
    }
    if (env.RANG_SECRET && secret === env.RANG_SECRET) {
      if (route === 'rang') { await watcher(env).rang(); return new Response('ok'); }
      if (route === 'hello') return Response.json(await checkFeed(env));
    }
    return new Response('not found', { status: 404 });
  },

  async scheduled(event, env) {
    try {
      await watcher(env).check();
    } catch (error) {
      const minute = new Date(event.scheduledTime).getUTCMinutes();
      if (minute % 5 === 0) await say(env, `The watcher is down, so your alarm will not work right now. (${error.message})`);
    }
  },
};

async function say(env, text, extra) {
  try {
    const response = await fetch(`${env.TELEGRAM_API || 'https://api.telegram.org'}/bot${env.BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: env.CHAT_ID, text, ...extra }),
      signal: AbortSignal.timeout(5000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function solana(env, method, params = []) {
  let failure;
  for (const url of endpoints(env)) {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(5000),
      });
      if (response.status === 429) throw Object.assign(new Error('the Solana feed is busy'), { retryAfter: Math.min(Number(response.headers.get('retry-after')) || 2, 12) });
      if (!response.ok) throw new Error(`the Solana feed answered ${response.status}`);
      const { result, error } = await response.json();
      if (error) throw new Error(error.message);
      return result;
    } catch (error) { failure = error; }
  }
  throw failure;
}

async function checkFeed(env) {
  const using = createHash('sha256').update(env.RPC_URLS ?? '').digest('hex').slice(0, 12); // lets setup see that its newest value is live
  try {
    await findPool(KNOWN_COIN, (method, params) => solana(env, method, params));
    const socket = new WebSocket(endpoints(env)[0].replace(/^http/, 'ws'));
    await new Promise((open, fail) => {
      socket.addEventListener('open', open);
      socket.addEventListener('error', () => fail(new Error('the live connection was refused')));
      setTimeout(() => fail(new Error('the live connection timed out')), 8000);
    });
    socket.close();
    return { feed: 'ok', using };
  } catch (error) {
    return { feed: 'refused', reason: error.message, using };
  }
}

// state is one of:
//   { phase: 'idle', coin? }
//   { phase: 'watching', coin, target: { usd, above }, expires? }   expires = when to give up, in ms
//   { phase: 'ringing', reason, tries, sentAt, next }   next = the state to enter once the phone confirms
export class Watcher extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.retryMs = Number(env.RETRY_MS) || RETRY_MS;
    this.testDelayMs = Number(env.TEST_DELAY_MS) || TEST_DELAY_MS;
    this.feeds = [];
    this.pool = null; // the coin being watched, kept while ringing so a test does not have to find it again
    this.latest = []; // per pool account: { slot, buffer }
    this.facts = null;
    this.cap = null;
    this.lastGood = Date.now();
    this.outage = false;
    ctx.blockConcurrencyWhile(async () => { this.state = (await ctx.storage.get('state')) ?? { phase: 'idle' }; });
  }

  rpc = (method, params) => solana(this.env, method, params);
  loopIn(ms) { return this.ctx.storage.setAlarm(Date.now() + ms); }

  closeFeeds() {
    const open = this.feeds;
    this.feeds = [];
    for (const socket of open) try { socket?.close(); } catch {}
  }

  async enter(state) {
    this.closeFeeds();
    this.state = state;
    this.lastGood = Date.now();
    this.outage = false;
    await Promise.all([
      this.ctx.storage.put('state', state),
      state.phase === 'idle' ? this.ctx.storage.deleteAlarm() : this.loopIn(0),
    ]);
  }

  async alarm() {
    if (this.state.phase === 'ringing') return this.ringAgain();
    if (this.state.phase === 'watching') return this.watch();
  }

  async check() {
    if (this.state.phase !== 'idle' && (await this.ctx.storage.getAlarm()) === null) await this.loopIn(0);
  }

  // --- watching ---

  async watch() {
    if (Date.now() >= this.state.expires) return this.expire(); // before the price check, so a late hit cannot ring
    await this.loopIn(LOOP_MS);
    try {
      await this.load();
      if (this.state.phase !== 'watching') return; // stopped or fired while the price was loading
      for (let i = 0; i < FEEDS; i++) this.feeds[i] ??= this.openFeed(i);
    } catch (error) {
      console.log('price check failed:', error.message);
      if (error instanceof Refusal) await this.loopIn(12_000); // a coin moving off pump.fun has no pool for a moment
    }
    const down = Date.now() - this.lastGood > OUTAGE_MS;
    if (down !== this.outage) {
      this.outage = down;
      await say(this.env, down ? 'I lost the live price, so your alarm will not work right now. I am still trying.' : 'The live price is back and your alarm is on.');
    }
  }

  async expire() {
    const { coin, target } = this.state;
    await this.enter({ phase: 'idle', coin });
    await say(this.env, `The alarm expired and is now off. The market cap did not ${target.above ? 'reach' : 'fall to'} ${showUsd(target.usd)}.`, { disable_notification: true });
  }

  // Reads the whole pool at once. Starts the watch, and every 10 seconds covers anything the live feed missed.
  async load() {
    const { coin } = this.state;
    const pool = this.pool ?? await findPool(coin, this.rpc);
    const read = await this.read(pool);
    if (this.state.coin !== coin) return;
    this.pool = read ? pool : null;
    if (!read) throw new Error('the pool is gone');
    this.adopt(pool, read);
    this.compare();
  }

  async read(pool) {
    let slot = 0;
    const read = await readPool(pool, async (method, params) => {
      const result = await this.rpc(method, params);
      slot = result.context.slot;
      return result;
    });
    return read && { ...read, slot };
  }

  adopt(pool, { buffers, facts, slot }) {
    if (this.pool !== pool) this.latest = [];
    this.pool = pool;
    this.facts = facts;
    buffers.forEach((buffer, i) => this.store(i, slot, buffer));
  }

  store(i, slot, buffer) {
    if (!(this.latest[i]?.slot > slot)) this.latest[i] = { slot, buffer };
  }

  compare() {
    const { pool, latest, facts } = this;
    if (!pool || !facts || pool.accounts.some((_, i) => !latest[i])) return;
    // Every account must come from the same block, or adding liquidity would look like a price jump.
    if (latest.some((a) => a.slot !== latest[0].slot)) return;
    const buffers = latest.map((a) => a.buffer);
    if (pool.finished?.(buffers)) { this.pool = null; this.latest = []; this.closeFeeds(); this.loopIn(0); return; }
    const cap = marketCap(pool, buffers, facts);
    if (!cap) return;
    this.cap = cap;
    this.lastGood = Date.now();
    if (this.state.phase !== 'watching') return;
    const { usd, above } = this.state.target;
    if (above ? cap >= usd : cap <= usd) this.ctx.waitUntil(this.ring(`Market cap is ${showUsd(cap)}. Your target was ${showUsd(usd)}.`, { phase: 'idle', coin: this.state.coin }));
  }

  openFeed(slotIndex) {
    const { accounts } = this.pool;
    const urls = endpoints(this.env);
    const opened = Date.now();
    const subscriptions = {};
    const socket = new WebSocket(urls[slotIndex % urls.length].replace(/^http/, 'ws'));
    socket.addEventListener('open', () => accounts.forEach((address, id) => socket.send(JSON.stringify({
      jsonrpc: '2.0', id, method: 'accountSubscribe', params: [address, { encoding: 'base64', commitment: 'processed' }],
    }))));
    socket.addEventListener('message', ({ data }) => {
      if (this.feeds[slotIndex] !== socket) return;
      const { id, result, params } = JSON.parse(data);
      if (id !== undefined) { subscriptions[result] = id; return; }
      const i = subscriptions[params?.subscription];
      if (i === undefined) return;
      this.store(i, params.result.context.slot, bytes(params.result.value));
      this.compare();
    });
    const lost = () => {
      if (this.feeds[slotIndex] !== socket) return;
      this.feeds[slotIndex] = null;
      if (this.state.phase === 'watching') this.loopIn(Date.now() - opened < 3000 ? 3000 : 0);
    };
    socket.addEventListener('close', lost);
    socket.addEventListener('error', lost);
    return socket;
  }

  // --- ringing ---

  async ring(reason, next) {
    if (this.state.phase === 'ringing') return;
    this.state = { phase: 'ringing', reason, tries: 1, sentAt: Date.now(), next };
    const sending = say(this.env, `MCAP HIT\n${reason}`); // before anything else: this is what wakes them
    await Promise.all([this.ctx.storage.put('state', this.state), this.loopIn(this.retryMs)]);
    this.closeFeeds();
    if (!(await sending) && this.state.phase === 'ringing') await this.loopIn(1000);
  }

  async ringAgain() {
    const { reason, tries, next } = this.state;
    if (tries >= MAX_TRIES) return this.enter(next);
    this.state = { ...this.state, tries: tries + 1, sentAt: this.state.sentAt ?? Date.now() };
    await Promise.all([this.ctx.storage.put('state', this.state), this.loopIn(this.retryMs)]);
    await say(this.env, `MCAP HIT\n${reason}`);
  }

  async rang() {
    if (this.state.phase !== 'ringing') return;
    const { next, sentAt, tries } = this.state;
    if (!sentAt) return; // a leftover from an earlier alert, before this test has rung
    const took = `Your phone rang ${((Date.now() - sentAt) / 1000).toFixed(1)} seconds after the first alert (alerts sent: ${tries}).`;
    await this.enter(next);
    await say(this.env, next.phase === 'watching'
      ? `${took} Still watching for ${showUsd(next.target.usd)}.`
      : `${took} Send a market cap to set an alarm.`, { disable_notification: true });
  }

  // --- Telegram commands ---

  async command(text) { await say(this.env, await this.answer(text)); }

  async answer(text) {
    const word = text.toLowerCase().replace(/^\//, '');
    if (word === 'status') return this.describe();
    if (word === 'stop') { await this.enter({ phase: 'idle', coin: this.state.coin ?? this.state.next?.coin }); return 'The alarm is off.'; }
    if (this.state.phase === 'ringing') return 'I am ringing your phone. Send stop to cancel.';
    const test = word.match(/^test(?: (\d{1,2}))?$/);
    if (test) {
      this.closeFeeds();
      this.state = { phase: 'ringing', reason: 'This is a test.', tries: 0, next: this.state };
      await Promise.all([this.ctx.storage.put('state', this.state), this.loopIn(test[1] ? test[1] * 60_000 : this.testDelayMs)]);
      const paused = this.state.next.phase === 'watching' ? ' Your real alarm is paused until then.' : '';
      return `Lock your phone now. I will ring it in ${test[1] ? `${test[1]} minutes` : '20 seconds'}.${paused}`;
    }

    const expiry = text.match(/(?:^|\s)(\d{1,3}(?:\.\d+)?)\s*h(?:(?:ou)?rs?)?$/i);
    const lasts = expiry && Number(expiry[1]) * HOUR_MS;
    if (lasts === 0) return HELP;
    const order = expiry ? text.slice(0, expiry.index).trim() : text;
    if (!order) {
      if (this.state.phase !== 'watching') return 'The alarm is off, so there is nothing to expire. Send a market cap with the hours, such as 5m 8h.';
      this.state = { ...this.state, expires: Date.now() + lasts };
      await this.ctx.storage.put('state', this.state);
      return this.describe();
    }

    const [first, second] = order.split(/\s+/);
    const coin = isAddress(first) ? first : null;
    const usd = parseUsd(coin ? second ?? '' : order);
    if (!coin && !usd) return HELP;
    const chosen = coin ?? this.state.coin;
    if (!chosen) return 'Send me the coin address first.';

    // Read the price first, so a mistyped address leaves the current alarm on.
    let pool, read, cap;
    try {
      pool = (chosen === this.state.coin && this.pool) || await findPool(chosen, this.rpc);
      read = await this.read(pool);
      cap = read && marketCap(pool, read.buffers, read.facts);
      if (!cap) throw new Error('no price in its pool');
    } catch (error) {
      const why = error instanceof Refusal ? error.message : `I could not read the price just now (${error.message}). Try again in a few seconds.`;
      return this.state.phase === 'watching' ? `${why}\nYour current alarm is still on.` : why;
    }
    if (this.state.phase === 'ringing') return 'I am ringing your phone. Send stop to cancel.';
    const above = usd > cap;
    this.adopt(pool, read);
    this.cap = cap;
    await this.enter(usd ? { phase: 'watching', coin: chosen, target: { usd, above }, ...(lasts && { expires: Date.now() + lasts }) } : { phase: 'idle', coin: chosen });
    const now = `Market cap now: ${showUsd(cap)} (${pool.name}).`;
    return usd
      ? `The alarm is on. ${now}\nI will wake you when it ${above ? 'reaches' : 'falls to'} ${showUsd(usd)}.${lasts ? `\nIt turns off in ${showTime(lasts)} if that has not happened.` : ''}`
      : `${now}\nWhat market cap should wake you? For example 5m or 500k, or 5m 8h to give up after 8 hours. The alarm is off until you send one.`;
  }

  describe() {
    if (this.state.phase === 'ringing') return 'I am ringing your phone. Send stop to cancel.';
    if (this.state.phase === 'idle') return `The alarm is off.\n\n${HELP}`;
    const { coin, target, expires } = this.state;
    const live = this.feeds.filter((socket) => socket?.readyState === 1).length;
    return `The alarm is on for ${coin}\nMarket cap now: ${this.cap ? showUsd(this.cap) : 'loading'}, checked ${Math.round((Date.now() - this.lastGood) / 1000)}s ago\nWakes you when it ${target.above ? 'reaches' : 'falls to'} ${showUsd(target.usd)}\n${expires ? `Turns off in ${showTime(expires - Date.now())}` : 'Does not expire'}\nLive connections: ${live} of ${FEEDS}`;
  }
}
