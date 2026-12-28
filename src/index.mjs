import { DurableObject } from 'cloudflare:workers';
import { createHash } from 'node:crypto';
import { CHAINS, findAddress } from './chains.mjs';
import { cleanSymbol, parseUsd, Refusal, showUsd } from './format.mjs';
import * as menu from './menu.mjs';
import { Line, Nodes } from './net.mjs';

const POLL_MS = 10_000;
const FAST_POLL_MS = 3000; // while a chain has no live connection
const RETRY_MS = 30_000; // shorter than this, a slow notification turns into several rings
const TEST_DELAY_MS = 20_000; // time to lock the phone: an open chat shows no notification
const MAX_TRIES = 60; // 30 minutes of retries if the phone never confirms
const LINES = 2; // free servers drop connections often, so one covers for the other
const OUTAGE_MS = 120_000; // how long without a price before the user is told
const MINUTE_MS = 60_000, HOUR_MS = 3_600_000;
const MAX_COINS = 10;
const KNOWN_COIN = '9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump';
const COMMANDS = [['menu', 'Your coins and alarms'], ['add', 'Add a coin'], ['test', 'Ring your phone in 20 seconds'], ['stop', 'Stop the ringing, or turn every alarm off'], ['help', 'What you can type']];

// Runs in Europe, close to Telegram's servers. Only the first call ever made decides this.
const watcher = (env) => env.WATCHER.get(env.WATCHER.idFromName('main'), { locationHint: 'weur' });
const isOwner = (env, message) => String(message?.chat.id) === env.CHAT_ID;

export default {
  async fetch(request, env) {
    const [, route, secret] = new URL(request.url).pathname.split('/');
    if (route === 'telegram' && env.HOOK_SECRET && request.headers.get('x-telegram-bot-api-secret-token') === env.HOOK_SECRET) {
      const { message, callback_query: tap } = await request.json();
      if (message?.text && isOwner(env, message)) await watcher(env).typed(message.text.trim());
      if (tap?.data && isOwner(env, tap.message)) await watcher(env).tapped(tap.id, tap.message.message_id, tap.data);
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
      if (new Date(event.scheduledTime).getUTCMinutes() % 30 === 0) await telegram(env, 'sendMessage', { chat_id: env.CHAT_ID, text: `The watcher is down, so your alarms will not work right now. (${error.message})` });
    }
  },
};

async function telegram(env, method, body = {}) {
  try {
    const response = await fetch(`${env.TELEGRAM_API || 'https://api.telegram.org'}/bot${env.BOT_TOKEN}/${method}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
    });
    return await response.json();
  } catch (error) {
    return { ok: false, description: error.message };
  }
}

// Setup asks this whether the Helius URL works, for single questions and for a live connection.
async function checkFeed(env) {
  const using = createHash('sha256').update(env.RPC_URLS ?? '').digest('hex').slice(0, 12); // lets setup see that its newest value is live
  try {
    const servers = CHAINS.solana.servers(env);
    await CHAINS.solana.find(KNOWN_COIN, new Nodes('Solana', servers).call);
    const socket = new WebSocket(servers.own[0].replace(/^http/, 'ws'));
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

// What is saved:
//   coins: [{ id, chain, address, symbol, pool, foundAt, target, alarm }]
//     pool    what the chain's reader needs, or null while it has to be found
//     target  dollars, kept when the alarm is off so it can be turned on again
//     alarm   null when off, or { above, expires? }   above = rings on the way up, expires = when to give up, in ms
//   ring: null, or { lines, tries, sentAt?, due }   no sentAt = a test that has not rung yet
//   focus: id of the coin whose screen is open, so a typed number goes to it
const empty = () => ({ coins: [], ring: null, focus: null, nextId: 1 });

// The first version watched one Solana coin. This carries its alarm over.
function fromOneCoin(old) {
  const state = empty(), saved = old?.phase === 'ringing' ? old.next : old;
  if (saved?.coin) {
    const { target, expires } = saved;
    state.coins.push({ id: state.nextId++, chain: 'solana', address: saved.coin, symbol: null, pool: null, foundAt: 0, target: target?.usd ?? null, alarm: target ? { above: target.above, ...(expires && { expires }) } : null });
  }
  if (old?.phase === 'ringing' && old.sentAt) state.ring = { lines: [old.reason], tries: old.tries, sentAt: old.sentAt, due: 0 };
  return state;
}

export class Watcher extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.retryMs = Number(env.RETRY_MS) || RETRY_MS;
    this.testDelayMs = Number(env.TEST_DELAY_MS) || TEST_DELAY_MS;
    this.outageMs = Number(env.OUTAGE_MS) || OUTAGE_MS;
    this.searchMs = Number(env.SEARCH_MS) || HOUR_MS;
    this.nodes = Object.fromEntries(Object.entries(CHAINS).map(([id, chain]) => [id, new Nodes(chain.name, chain.servers(env))]));
    this.lines = Object.fromEntries(Object.keys(CHAINS).map((id) => [id, Array(LINES).fill(null)]));
    this.seen = new Map(); // coin id → { facts, price, cap, at }
    this.searches = new Map(); // coin id → { next, wait }, for coins whose pool has to be found again
    this.lost = new Map(); // coin id → when the user was told that its price is gone
    this.started = Date.now();
    this.nextPoll = 0;
    ctx.blockConcurrencyWhile(async () => {
      this.state = await ctx.storage.get('coins');
      if (this.state) return;
      this.state = fromOneCoin(await ctx.storage.get('state'));
      await this.save();
    });
  }

  telegram(method, body) { return telegram(this.env, method, body); }
  send(screen, extra) { return this.telegram('sendMessage', { chat_id: this.env.CHAT_ID, ...menu.render(screen), ...extra }); }
  armed() { return this.state.coins.filter((coin) => coin.alarm); }
  has(coin) { return this.state.coins.includes(coin); }
  save() { return this.ctx.storage.put('coins', this.state); }

  // One timer serves the price check and the ringing, whichever is due first.
  plan() {
    const due = Math.min(this.state.ring?.due ?? Infinity, this.armed().length ? this.nextPoll : Infinity);
    return due === Infinity ? this.ctx.storage.deleteAlarm() : this.ctx.storage.setAlarm(Math.max(due, Date.now()));
  }

  async alarm() {
    if (this.state.ring?.due <= Date.now()) await this.ringAgain();
    if (this.armed().length && this.nextPoll <= Date.now()) await this.poll();
    else await this.plan();
  }

  // Runs every minute, in case the timer was ever lost.
  async check() {
    if ((this.state.ring || this.armed().length) && (await this.ctx.storage.getAlarm()) === null) { this.nextPoll = 0; await this.plan(); }
    await this.connectButtons();
  }

  // Telegram only sends button taps to bots that asked for them. Asks once.
  async connectButtons() {
    if (this.connected ??= await this.ctx.storage.get('buttons')) return;
    const { result } = await this.telegram('getWebhookInfo');
    if (!result?.url) return;
    const answers = [
      await this.telegram('setWebhook', { url: result.url, secret_token: this.env.HOOK_SECRET, allowed_updates: ['message', 'callback_query'] }),
      await this.telegram('setMyCommands', { commands: COMMANDS.map(([command, description]) => ({ command, description })) }),
    ];
    console.log('connecting the buttons:', answers.map((a) => (a.ok ? 'ok' : a.description)).join(', '));
    if (answers.every((a) => a.ok)) { this.connected = true; await this.ctx.storage.put('buttons', true); }
  }

  // ---------- watching ----------

  // Every 10 seconds: covers anything the live connections missed, and keeps them open.
  async poll() {
    this.nextPoll = Date.now() + (this.allLive() ? POLL_MS : FAST_POLL_MS);
    await this.plan(); // before the work, so a crash cannot stop the loop
    await this.expire(); // before reading, so a late hit cannot ring
    await this.read(this.armed());
    this.connect();
    this.searchAgain(this.armed());
    await this.reportOutages();
  }

  isLive(chain) { return this.lines[chain].some((line) => line?.isLive); }
  allLive() { return this.armed().every((coin) => this.isLive(coin.chain)); }

  // One request per chain. A chain that fails leaves the others alone.
  async read(coins) {
    const groups = Object.entries(Object.groupBy(coins.filter((coin) => coin.pool), (coin) => coin.chain));
    await Promise.all(groups.map(async ([id, group]) => {
      const pools = group.map((coin) => coin.pool);
      try {
        const answers = await CHAINS[id].read(group, this.nodes[id].call);
        group.forEach((coin, i) => {
          if (coin.pool !== pools[i]) return; // it moved to another pool while this was loading
          if (answers[i]) this.priced(coin, answers[i].price, CHAINS[id].newer(this.seen.get(coin.id)?.facts, answers[i]));
          else coin.pool = null;
        });
      } catch (error) { console.log(`${id} prices failed:`, error.message); }
    }));
  }

  // Every price passes through here, from the timer and from live trades. The first one past the target rings.
  priced(coin, price, facts = this.seen.get(coin.id).facts) {
    const cap = price * facts.supply, { alarm, target } = coin;
    this.seen.set(coin.id, { facts, price, cap, at: Date.now() });
    if (!alarm || Date.now() >= alarm.expires) return;
    if (alarm.above ? cap >= target : cap <= target) this.ctx.waitUntil(this.hit(coin, cap));
  }

  // Keeps two live connections to every chain with an alarm on, and none to the others.
  connect() {
    for (const [id, chain] of Object.entries(CHAINS)) {
      const wanted = new Map(), lines = this.lines[id];
      for (const coin of this.armed()) {
        if (coin.chain !== id || !coin.pool || !this.seen.get(coin.id)?.facts) continue;
        chain.subscriptions(coin.pool).forEach((ask, i) => wanted.set(`${coin.id} ${JSON.stringify(ask)}`, { ...ask, coin, pool: coin.pool, i }));
      }
      for (let n = 0; n < LINES; n++) {
        const line = lines[n];
        if (line && (!wanted.size || line.isDead())) {
          if (wanted.size) this.nodes[id].failed(line.url);
          lines[n] = null;
          line.close();
        }
        if (lines[n]?.steady) this.nodes[id].worked(line.url);
        if (wanted.size) (lines[n] ??= this.openLine(id, n))?.sync(wanted);
      }
    }
  }

  openLine(id, n) {
    const nodes = this.nodes[id], url = nodes.liveUrl(this.lines[id][1 - n]?.url);
    if (!url) return null;
    const line = new Line(url, CHAINS[id].unsubscribe, ({ coin, pool, i }, update) => {
      if (coin.pool !== pool || !this.has(coin)) return;
      const price = CHAINS[id].priceAfter(pool, this.seen.get(coin.id).facts, i, update);
      if (price) this.priced(coin, price);
    }, () => {
      if (this.lines[id][n] !== line) return;
      this.lines[id][n] = null;
      if (!line.steady) nodes.failed(url); // so the next try goes to another server
      this.nextPoll = Math.min(this.nextPoll, Date.now() + (line.steady ? 0 : FAST_POLL_MS));
      this.ctx.waitUntil(this.plan());
    });
    return line;
  }

  // Finds a coin's pool again when the old one is gone, and once an hour in case trading moved elsewhere.
  searchAgain(coins) {
    const now = Date.now(), due = (coin) => (this.searches.get(coin.id)?.next ?? 0) <= now;
    const coin = this.searching ? null : coins.find((c) => (!c.pool || now - c.foundAt > this.searchMs) && due(c));
    if (coin) this.ctx.waitUntil(this.search(coin));
  }

  async search(coin) {
    this.searching = true;
    try {
      const found = await CHAINS[coin.chain].find(coin.address, this.nodes[coin.chain].call, coin.pool);
      if (!found) throw new Error('no coin there');
      this.searches.delete(coin.id);
      this.adopt(coin, found);
      await this.save();
    } catch (error) {
      console.log(`no pool for coin ${coin.id}:`, error.message);
      const wait = Math.min((this.searches.get(coin.id)?.wait ?? POLL_MS / 2) * 2, 10 * MINUTE_MS); // a search is many requests, so slow down
      this.searches.set(coin.id, { wait, next: Date.now() + wait });
    } finally { this.searching = false; }
  }

  adopt(coin, { symbol, pool }) {
    coin.symbol ??= cleanSymbol(symbol);
    coin.foundAt = Date.now();
    if (JSON.stringify(coin.pool) === JSON.stringify(pool)) return;
    coin.pool = pool;
    if (this.seen.has(coin.id)) this.seen.get(coin.id).facts = null; // they belong to the old pool
    this.nextPoll = 0;
    this.ctx.waitUntil(this.plan());
  }

  async expire() {
    const over = this.armed().filter((coin) => Date.now() >= coin.alarm.expires);
    if (!over.length) return;
    const notes = over.map((coin) => `The ${menu.nameOf(coin)} alarm expired and is now off. Its market cap did not ${coin.alarm.above ? 'reach' : 'fall to'} ${showUsd(coin.target)}.`);
    for (const coin of over) coin.alarm = null;
    await Promise.all([this.save(), this.plan()]);
    await this.send(menu.note(notes.join('\n')), { disable_notification: true });
  }

  async reportOutages() {
    const now = Date.now(), names = (coins) => coins.map(menu.nameOf).join(', ');
    const gone = this.armed().filter((coin) => now - Math.max(this.seen.get(coin.id)?.at ?? 0, this.started) > this.outageMs);
    const fresh = gone.filter((coin) => !this.lost.has(coin.id)), back = this.armed().filter((coin) => this.lost.has(coin.id) && !gone.includes(coin));
    for (const coin of fresh) this.lost.set(coin.id, now);
    for (const coin of back) this.lost.delete(coin.id);
    if (fresh.length) await this.send(menu.note(`I lost the live price of ${names(fresh)}, so ${fresh.length === 1 ? 'that alarm' : 'those alarms'} will not work right now. I am still trying.`));
    if (back.length) await this.send(menu.note(`The live price of ${names(back)} is back, so ${back.length === 1 ? 'that alarm works' : 'those alarms work'} again.`), { disable_notification: true });
  }

  // ---------- ringing ----------

  async hit(coin, cap) {
    if (!coin.alarm) return;
    const { ring } = this.state, line = `${menu.nameOf(coin)} on ${CHAINS[coin.chain].name} is at ${showUsd(cap)}. Your target was ${showUsd(coin.target)}.`;
    coin.alarm = null; // the coin and its target stay, so one tap turns it on again
    this.state.ring = { lines: [...(ring?.sentAt ? ring.lines : []), line], tries: 1, sentAt: ring?.sentAt ?? Date.now(), due: Date.now() + this.retryMs };
    const sending = this.alert(); // before anything else: this is what wakes them
    await Promise.all([this.save(), this.plan()]);
    this.connect();
    await sending;
  }

  async alert() {
    const { ring } = this.state;
    const { ok } = await this.send(menu.alert(ring.lines));
    if (ok || this.state.ring !== ring) return;
    ring.tries--;
    ring.due = Date.now() + 1000;
    await Promise.all([this.save(), this.plan()]);
  }

  async ringAgain() {
    const { ring } = this.state;
    if (ring.tries >= MAX_TRIES) { this.state.ring = null; return this.save(); }
    Object.assign(ring, { tries: ring.tries + 1, sentAt: ring.sentAt ?? Date.now(), due: Date.now() + this.retryMs });
    await Promise.all([this.save(), this.plan()]);
    await this.alert();
  }

  async rang() {
    const { ring } = this.state;
    if (!ring?.sentAt) return; // a leftover from an earlier alert, before this test has rung
    const took = ((Date.now() - ring.sentAt) / 1000).toFixed(1);
    await this.quiet();
    const on = this.armed().length;
    await this.send(menu.note(`Your phone rang ${took} seconds after the first alert (alerts sent: ${ring.tries}). ${on ? `${on} ${on === 1 ? 'alarm is' : 'alarms are'} still on.` : 'No alarms are on now.'}`), { disable_notification: true });
  }

  async quiet() {
    this.state.ring = null;
    await Promise.all([this.save(), this.plan()]);
  }

  async test(minutes) {
    if (this.state.ring?.sentAt) return this.home('I am already ringing your phone.');
    this.state.ring = { lines: ['This is a test.'], tries: 0, due: Date.now() + (minutes ? minutes * MINUTE_MS : this.testDelayMs) };
    await Promise.all([this.save(), this.plan()]);
    return menu.testing(minutes, this.armed().length);
  }

  // ---------- changing coins ----------

  async turnOff(coins) {
    for (const coin of coins) coin.alarm = null;
    await Promise.all([this.save(), this.plan()]);
    this.connect();
  }

  // Reads the price first, because which side of it the target is on decides the direction.
  async turnOn(coin, target, hours) {
    const { cap } = await this.priceNow(coin);
    if (!this.has(coin)) return;
    const expires = hours ? Date.now() + hours * HOUR_MS : coin.alarm?.expires;
    Object.assign(coin, { target, alarm: { above: target > cap, ...(expires && { expires }) } });
    this.lost.delete(coin.id);
    this.nextPoll = 0;
    this.connect();
    await Promise.all([this.save(), this.plan()]);
  }

  async priceNow(coin) {
    const asked = Date.now();
    if (!coin.pool) this.adopt(coin, (await CHAINS[coin.chain].find(coin.address, this.nodes[coin.chain].call)) ?? {});
    await this.read([coin]);
    const seen = this.seen.get(coin.id);
    if (!(seen?.at >= asked)) throw new Error(`the ${CHAINS[coin.chain].name} feed did not answer`);
    return seen;
  }

  async addCoin(chain, address) {
    const saved = (at) => this.state.coins.find((coin) => coin.chain === chain && coin.address === at);
    if (saved(address)) return saved(address);
    if (this.state.coins.length >= MAX_COINS) throw new Refusal(`You already have ${MAX_COINS} coins, which is the most I can watch. Delete one first.`);
    const found = await CHAINS[chain].find(address, this.nodes[chain].call);
    if (!found) throw new Refusal(`There is no coin at that address on ${CHAINS[chain].name}.`);
    const coin = { id: this.state.nextId++, chain, address: found.address, symbol: cleanSymbol(found.symbol), pool: found.pool, foundAt: Date.now(), target: null, alarm: null };
    await this.priceNow(coin);
    if (saved(coin.address)) return saved(coin.address);
    this.state.coins.push(coin);
    await this.save();
    return coin;
  }

  async deleteCoin(coin) {
    this.state.coins = this.state.coins.filter((other) => other !== coin);
    for (const map of [this.seen, this.searches, this.lost]) map.delete(coin.id);
    await Promise.all([this.save(), this.plan()]);
    this.connect();
  }

  // ---------- screens ----------

  async home(notice) {
    await this.focusOn(null);
    await this.read(this.state.coins);
    this.searchAgain(this.state.coins);
    return menu.home(this.state.coins.map((coin) => ({ coin, seen: this.seen.get(coin.id) })), this.state.ring, notice);
  }

  async card(coin, notice) {
    await this.focusOn(coin);
    await this.read([coin]);
    return menu.card(coin, this.seen.get(coin.id), this.isLive(coin.chain), notice);
  }

  async targets(coin, notice) {
    await this.focusOn(coin);
    return menu.targets(coin, await this.priceNow(coin), notice);
  }

  async focusOn(coin) {
    if (this.state.focus === (coin?.id ?? null)) return;
    this.state.focus = coin?.id ?? null;
    await this.save();
  }

  // Turns a problem into something the user can read.
  async careful(work) {
    try {
      return await work();
    } catch (error) {
      if (!(error instanceof Refusal)) console.log('failed:', error.stack);
      const on = this.armed().length;
      return menu.note(`${error instanceof Refusal ? error.message : `I could not do that just now (${error.message}). Try again in a few seconds.`}${on ? `\nNothing changed. ${on} ${on === 1 ? 'alarm is' : 'alarms are'} on.` : ''}`);
    }
  }

  // ---------- buttons ----------

  async tapped(tapId, messageId, action) {
    const screen = await this.careful(() => this.act(action));
    await Promise.all([this.telegram('answerCallbackQuery', { callback_query_id: tapId }), this.replace(messageId, screen)]);
  }

  async replace(messageId, screen) {
    const { ok, description = '' } = await this.telegram('editMessageText', { chat_id: this.env.CHAT_ID, message_id: messageId, ...menu.render(screen) });
    if (!ok && !/not modified/i.test(description)) await this.send(screen);
  }

  // Every action says what the result should be, so Telegram sending the same tap twice does no harm.
  async act(action) {
    const [verb, id, value, hours] = action.split(':');
    switch (verb) {
      case 'home': return this.home();
      case 'help': return menu.help();
      case 'add': return menu.add();
      case 'test': return this.test();
      case 'quiet': { const lines = this.state.ring?.sentAt ? this.state.ring.lines : []; await this.quiet(); return this.home(['🔕 Stopped.', ...lines].join('\n')); }
      case 'alloff':
        if (id !== 'yes') return menu.confirmAllOff(this.armed().length);
        await this.turnOff(this.armed());
        return this.home();
      case 'n': return this.start(await this.addCoin(id, value));
    }
    const coin = this.state.coins.find((c) => c.id === Number(id));
    if (!coin) return this.home('That coin was deleted.');
    switch (verb) {
      case 'c': return this.card(coin);
      case 'off': await this.turnOff([coin]); return value === 'home' ? this.home() : this.card(coin);
      case 'on': if (!coin.alarm) await this.turnOn(coin, coin.target); return value === 'home' ? this.home() : this.card(coin);
      case 't': if (!value) return this.targets(coin); await this.turnOn(coin, Number(value), Number(hours)); return this.card(coin);
      case 'x': return value === undefined ? menu.expiry(coin) : this.setExpiry(coin, Number(value));
      case 'd': if (value !== 'yes') return menu.confirmDelete(coin); await this.deleteCoin(coin); return this.home(`${menu.nameOf(coin)} is deleted.`);
    }
    return this.home();
  }

  async setExpiry(coin, hours) {
    if (!coin.alarm) return this.card(coin, 'This alarm is off, so there is nothing to expire. Set a market cap with the hours, such as 5m 8h.');
    coin.alarm = { above: coin.alarm.above, ...(hours && { expires: Date.now() + hours * HOUR_MS }) };
    await this.save();
    return this.card(coin);
  }

  start(coin) { return coin.target ? this.card(coin) : this.targets(coin, 'Added.'); }

  // ---------- typing ----------

  async typed(text) {
    const address = findAddress(text);
    if (!address) return this.send(await this.careful(() => this.answer(text)));
    const { result } = await this.telegram('sendMessage', { chat_id: this.env.CHAT_ID, text: 'Looking that up...' }); // a search takes a few seconds
    const rest = text.slice(text.indexOf(address.raw)).replace(/^\S+/, ''); // after the address, or after the link it is in
    const screen = await this.careful(() => this.paste(address, rest));
    return result ? this.replace(result.message_id, screen) : this.send(screen);
  }

  // Reads "5m", "8h" or "5m 8h". Null if it is anything else.
  order(text) {
    const expiry = text.match(/(?:^|\s)(\d{1,3}(?:\.\d+)?)\s*h(?:(?:ou)?rs?)?$/i), amount = (expiry ? text.slice(0, expiry.index) : text).trim();
    const hours = expiry ? Number(expiry[1]) : undefined, usd = amount ? parseUsd(amount) : undefined;
    return hours === 0 || usd === null || !(hours || usd) ? null : { usd, hours };
  }

  async paste({ address, chains }, rest) {
    const order = this.order(rest.trim());
    const here = chains.length === 1 ? chains : await this.whereIs(address, chains);
    if (here.length > 1) return menu.chooseChain(address, here);
    const coin = await this.addCoin(here[0], address);
    if (!order?.usd) return this.start(coin);
    await this.turnOn(coin, order.usd, order.hours);
    return this.card(coin);
  }

  async whereIs(address, chains) {
    const answers = await Promise.all(chains.map((id) => CHAINS[id].isHere(address, this.nodes[id].call).catch(() => null)));
    const here = chains.filter((_, i) => answers[i]), silent = chains.filter((_, i) => answers[i] === null).map((id) => CHAINS[id].name);
    if (here.length) return here;
    throw new Refusal(silent.length ? `I did not find that coin, and ${silent.join(', ')} did not answer. Try again in a few seconds.` : `There is no coin at that address on ${chains.map((id) => CHAINS[id].name).join(', ')}.`);
  }

  async answer(text) {
    const word = text.toLowerCase().replace(/^\//, ''), { coins, focus, ring } = this.state;
    if (/^(start|menu|status|coins)\b/.test(word)) return this.home();
    if (word === 'help') return menu.help();
    if (word === 'add') return menu.add();
    if (word === 'stop') {
      if (ring) return this.act('quiet');
      await this.turnOff(this.armed());
      return this.home('Every alarm is off.');
    }
    const test = word.match(/^test(?: (\d{1,2}))?$/);
    if (test) return this.test(Number(test[1]));

    const order = this.order(text);
    if (!order) return menu.help();
    if (!coins.length) return menu.note('Paste a coin\'s address first.');
    const coin = coins.length === 1 ? coins[0] : coins.find((c) => c.id === focus);
    if (!coin) return menu.chooseCoin(coins, order.usd, order.hours);
    if (!order.usd) return this.setExpiry(coin, order.hours);
    await this.turnOn(coin, order.usd, order.hours);
    return this.card(coin);
  }
}
