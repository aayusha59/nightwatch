// Watches the coins, rings the phone, and answers the user. One copy runs for as long as the bot exists.
import { DurableObject } from 'cloudflare:workers';
import type { Bot } from './app.ts';
import { CHAIN_IDS, type ChainId, CHAINS, type Facts, findAddress, type Found, isChainId, type Pool } from './chains.ts';
import { cleanSymbol, parseUsd, Refusal, showUsd } from './format.ts';
import * as menu from './menu.ts';
import type { Screen } from './menu.ts';
import { type Ask, Line, Nodes, reason } from './net.ts';
import { readSettings, type Settings } from './settings.ts';
import { type Alarm, type Coin, empty, type Ring, type Seen, type State } from './state.ts';
import { SentMessage, type Telegram, telegramFor, WebhookInfo } from './telegram.ts';

const POLL_MS = 10_000;
const FAST_POLL_MS = 3000; // while a chain has no live connection
const MAX_TRIES = 60; // 30 minutes of retries if the phone never confirms
const LINES = 2; // free servers drop connections often, so one covers for the other
const MINUTE_MS = 60_000, HOUR_MS = 3_600_000;
const MAX_COINS = 10;
const COMMANDS = Object.entries({ menu: 'Your coins and alarms', add: 'Add a coin', test: 'Ring your phone in 20 seconds', stop: 'Stop the ringing, or turn every alarm off', help: 'What you can type' });

export interface Env { WATCHER: DurableObjectNamespace<Watcher> }

type ArmedCoin = Coin & { target: number; alarm: Alarm };
interface Reading extends Seen { facts: Facts | null } // no facts: the coin just moved to another pool
interface Watched extends Ask { coin: Coin; pool: Pool; i: number } // i: which of the pool's subscriptions this is
interface Order { usd: number | undefined; hours: number | undefined }

const isArmed = (coin: Coin): coin is ArmedCoin => coin.alarm !== null && coin.target !== null;
const isOver = ({ expires = Infinity }: Alarm) => Date.now() >= expires;
const disarm = (coin: Coin) => { coin.alarm = null; };

export class Watcher extends DurableObject<Env> implements Bot {
  private readonly settings: Settings;
  private readonly telegram: Telegram;
  private readonly nodes = {} as Record<ChainId, Nodes>;
  private readonly lines = {} as Record<ChainId, (Line<Watched> | null)[]>;
  private readonly seen = new Map<number, Reading>(); // by coin id, like the next two
  private readonly searches = new Map<number, { next: number; wait: number }>(); // coins whose pool has to be found again
  private readonly lost = new Set<number>(); // coins whose price the user was told is gone
  private readonly started = Date.now();
  private state: State = empty();
  private nextPoll = 0;
  private searching = false;
  private connected: boolean | undefined;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.settings = readSettings(env);
    this.telegram = telegramFor(this.settings);
    for (const id of CHAIN_IDS) {
      this.nodes[id] = new Nodes(CHAINS[id].name, CHAINS[id].servers(this.settings));
      this.lines[id] = Array(LINES).fill(null);
    }
    ctx.blockConcurrencyWhile(async () => { this.state = (await ctx.storage.get<State>('coins')) ?? empty(); });
  }

  private send(screen: Screen, extra?: object) { return this.telegram('sendMessage', { chat_id: this.settings.CHAT_ID, ...menu.render(screen), ...extra }); }
  private armed() { return this.state.coins.filter(isArmed); }
  private has(coin: Coin) { return this.state.coins.includes(coin); }
  private save() { return this.ctx.storage.put('coins', this.state); }

  // One timer serves the price check and the ringing, whichever is due first.
  private plan() {
    const due = Math.min(this.state.ring?.due ?? Infinity, this.armed().length ? this.nextPoll : Infinity);
    return due === Infinity ? this.ctx.storage.deleteAlarm() : this.ctx.storage.setAlarm(Math.max(due, Date.now()));
  }

  override async alarm() {
    if (this.state.ring && this.state.ring.due <= Date.now()) await this.ringAgain(this.state.ring);
    if (this.armed().length && this.nextPoll <= Date.now()) await this.poll();
    else await this.plan();
  }

  // Runs every minute, in case the timer was ever lost.
  async check() {
    if ((this.state.ring || this.armed().length) && (await this.ctx.storage.getAlarm()) === null) { this.nextPoll = 0; await this.plan(); }
    await this.connectButtons();
  }

  // Telegram only sends button taps to bots that asked for them. Asks once.
  private async connectButtons() {
    if (this.connected ??= await this.ctx.storage.get('buttons')) return;
    const webhook = WebhookInfo.safeParse((await this.telegram('getWebhookInfo')).result);
    if (!webhook.success) return;
    const answers = [
      await this.telegram('setWebhook', { url: webhook.data.url, secret_token: this.settings.HOOK_SECRET, allowed_updates: ['message', 'callback_query'] }),
      await this.telegram('setMyCommands', { commands: COMMANDS.map(([command, description]) => ({ command, description })) }),
    ];
    console.log('connecting the buttons:', answers.map((a) => (a.ok ? 'ok' : a.description)).join(', '));
    if (answers.every((a) => a.ok)) { this.connected = true; await this.ctx.storage.put('buttons', true); }
  }

  // ---------- watching ----------

  // Every 10 seconds: covers anything the live connections missed, and keeps them open.
  private async poll() {
    this.nextPoll = Date.now() + (this.allLive() ? POLL_MS : FAST_POLL_MS);
    await this.plan(); // before the work, so a crash cannot stop the loop
    await this.expire(); // before reading, so a late hit cannot ring
    await this.read(this.armed());
    this.keepLive();
    this.searchAgain(this.armed());
    await this.reportOutages();
  }

  private isLive(chain: ChainId) { return this.lines[chain].some((line) => line?.isLive); }
  private allLive() { return this.armed().every((coin) => this.isLive(coin.chain)); }

  // One request per chain. A chain that fails leaves the others alone.
  private async read(coins: Coin[]) {
    await Promise.all(CHAIN_IDS.map(async (id) => {
      const group = coins.flatMap((coin) => (coin.chain === id && coin.pool ? [{ coin, address: coin.address, pool: coin.pool }] : []));
      if (!group.length) return;
      try {
        const answers = await CHAINS[id].read(group, this.nodes[id].call);
        group.forEach(({ coin, pool }, i) => {
          if (coin.pool !== pool) return; // it moved to another pool while this was loading
          const answer = answers[i];
          if (answer) this.priced(coin, answer.price, CHAINS[id].newer(this.seen.get(coin.id)?.facts, answer));
          else coin.pool = null;
        });
      } catch (error) { console.log(`${id} prices failed:`, reason(error)); }
    }));
  }

  // Every price passes through here, from the timer and from live trades. The first one past the target rings.
  private priced(coin: Coin, price: number, facts: Facts) {
    const cap = price * facts.supply;
    this.seen.set(coin.id, { facts, price, cap, at: Date.now() });
    if (!isArmed(coin) || isOver(coin.alarm)) return;
    const { alarm, target } = coin;
    if (alarm.above ? cap >= target : cap <= target) this.ctx.waitUntil(this.hit(coin, cap));
  }

  // Keeps two live connections to every chain with an alarm on, and none to the others.
  private keepLive() {
    for (const id of CHAIN_IDS) {
      const wanted = new Map<string, Watched>(), lines = this.lines[id], nodes = this.nodes[id];
      for (const coin of this.armed()) {
        const { pool } = coin;
        if (coin.chain !== id || !pool || !this.seen.get(coin.id)?.facts) continue;
        CHAINS[id].subscriptions(pool).forEach((ask, i) => wanted.set(`${coin.id} ${JSON.stringify(ask)}`, { ...ask, coin, pool, i }));
      }
      for (let n = 0; n < LINES; n++) {
        const line = lines[n];
        if (line && (!wanted.size || line.isDead())) {
          if (wanted.size) nodes.failed(line.url);
          lines[n] = null;
          line.close();
        } else if (line?.steady) nodes.worked(line.url);
        if (wanted.size) (lines[n] ??= this.openLine(id, n))?.sync(wanted);
      }
    }
  }

  private openLine(id: ChainId, n: number): Line<Watched> | null {
    const nodes = this.nodes[id], url = nodes.liveUrl(this.lines[id][1 - n]?.url);
    if (!url) return null;
    const line = new Line<Watched>(url, CHAINS[id].unsubscribe, ({ coin, pool, i }, update) => {
      const facts = this.seen.get(coin.id)?.facts;
      if (!facts || coin.pool !== pool || !this.has(coin)) return;
      const price = CHAINS[id].priceAfter(pool, facts, i, update);
      if (price) this.priced(coin, price, facts);
    }, () => {
      if (this.lines[id][n] !== line) return;
      this.lines[id][n] = null;
      console.log(`${CHAINS[id].name}: the live connection to ${new URL(url).host} ended after ${Math.round((Date.now() - line.opened) / 1000)}s, ${this.isLive(id) ? 'the other one is up' : 'none left'}`); // the host only, because the rest of the address can hold a key
      if (!line.steady) nodes.failed(url); // so the next try goes to another server
      this.nextPoll = Math.min(this.nextPoll, Date.now() + (line.steady ? 0 : FAST_POLL_MS));
      this.ctx.waitUntil(this.plan());
    });
    return line;
  }

  // Finds a coin's pool again when the old one is gone, and once an hour in case trading moved elsewhere.
  private searchAgain(coins: Coin[]) {
    const now = Date.now(), due = (coin: Coin) => (this.searches.get(coin.id)?.next ?? 0) <= now;
    const coin = this.searching ? null : coins.find((c) => (!c.pool || now - c.foundAt > this.settings.SEARCH_MS) && due(c));
    if (coin) this.ctx.waitUntil(this.search(coin));
  }

  private async search(coin: Coin) {
    this.searching = true;
    try {
      const found = await CHAINS[coin.chain].find(coin.address, this.nodes[coin.chain].call, coin.pool);
      if (!found) throw new Error('no coin there');
      this.searches.delete(coin.id);
      this.adopt(coin, found);
      await this.save();
    } catch (error) {
      console.log(`no pool for coin ${coin.id}:`, reason(error));
      const wait = Math.min((this.searches.get(coin.id)?.wait ?? POLL_MS / 2) * 2, 10 * MINUTE_MS); // a search is many requests, so slow down
      this.searches.set(coin.id, { wait, next: Date.now() + wait });
    } finally { this.searching = false; }
  }

  private adopt(coin: Coin, { symbol, pool }: { symbol: string | null; pool: Pool }) {
    coin.symbol ??= cleanSymbol(symbol);
    coin.foundAt = Date.now();
    if (JSON.stringify(coin.pool) === JSON.stringify(pool)) return;
    coin.pool = pool;
    const seen = this.seen.get(coin.id);
    if (seen) seen.facts = null; // they belong to the old pool
    this.nextPoll = 0;
    this.ctx.waitUntil(this.plan());
  }

  private async expire() {
    const over = this.armed().filter((coin) => isOver(coin.alarm));
    if (!over.length) return;
    const notes = over.map((coin) => `The ${menu.nameOf(coin)} alarm expired and is now off. Its market cap did not ${coin.alarm.above ? 'reach' : 'fall to'} ${showUsd(coin.target)}.`);
    for (const coin of over) disarm(coin);
    await Promise.all([this.save(), this.plan()]);
    await this.send(menu.note(notes.join('\n')), { disable_notification: true });
  }

  private async reportOutages() {
    const now = Date.now(), names = (coins: Coin[]) => coins.map(menu.nameOf).join(', ');
    const gone = this.armed().filter((coin) => now - Math.max(this.seen.get(coin.id)?.at ?? 0, this.started) > this.settings.OUTAGE_MS);
    const fresh = gone.filter((coin) => !this.lost.has(coin.id)), back = this.armed().filter((coin) => this.lost.has(coin.id) && !gone.includes(coin));
    for (const coin of fresh) this.lost.add(coin.id);
    for (const coin of back) this.lost.delete(coin.id);
    if (fresh.length) await this.send(menu.note(`I lost the live price of ${names(fresh)}, so ${fresh.length === 1 ? 'that alarm' : 'those alarms'} will not work right now. I am still trying.`));
    if (back.length) await this.send(menu.note(`The live price of ${names(back)} is back, so ${back.length === 1 ? 'that alarm works' : 'those alarms work'} again.`), { disable_notification: true });
  }

  // ---------- ringing ----------

  private async hit(coin: Coin, cap: number) {
    if (!isArmed(coin)) return;
    const { ring: before } = this.state, line = `${menu.nameOf(coin)} on ${CHAINS[coin.chain].name} is at ${showUsd(cap)}. Your target was ${showUsd(coin.target)}.`;
    disarm(coin); // the coin and its target stay, so one tap turns it on again
    const ring = { lines: [...(before?.sentAt ? before.lines : []), line], tries: 1, sentAt: before?.sentAt ?? Date.now(), due: Date.now() + this.settings.RETRY_MS };
    this.state.ring = ring;
    const sending = this.alert(ring); // before anything else: this is what wakes them
    await Promise.all([this.save(), this.plan()]);
    this.keepLive();
    await sending;
  }

  private async alert(ring: Ring) {
    const { ok } = await this.send(menu.alert(ring.lines));
    if (ok || this.state.ring !== ring) return;
    ring.tries--;
    ring.due = Date.now() + 1000;
    await Promise.all([this.save(), this.plan()]);
  }

  private async ringAgain(ring: Ring) {
    if (ring.tries >= MAX_TRIES) { this.state.ring = null; return this.save(); }
    Object.assign(ring, { tries: ring.tries + 1, sentAt: ring.sentAt ?? Date.now(), due: Date.now() + this.settings.RETRY_MS });
    await Promise.all([this.save(), this.plan()]);
    await this.alert(ring);
  }

  async rang() {
    const { ring } = this.state;
    if (!ring?.sentAt) return; // a leftover from an earlier alert, before this test has rung
    const took = ((Date.now() - ring.sentAt) / 1000).toFixed(1);
    await this.quiet();
    const on = this.armed().length;
    await this.send(menu.note(`Your phone rang ${took} seconds after the first alert (alerts sent: ${ring.tries}). ${on ? `${on} ${on === 1 ? 'alarm is' : 'alarms are'} still on.` : 'No alarms are on now.'}`), { disable_notification: true });
  }

  private async quiet() {
    this.state.ring = null;
    await Promise.all([this.save(), this.plan()]);
  }

  private async test(minutes?: number): Promise<Screen> {
    if (this.state.ring?.sentAt) return this.home('I am already ringing your phone.');
    this.state.ring = { lines: ['This is a test.'], tries: 0, due: Date.now() + (minutes ? minutes * MINUTE_MS : this.settings.TEST_DELAY_MS) };
    await Promise.all([this.save(), this.plan()]);
    return menu.testing(minutes, this.armed().length);
  }

  // ---------- changing coins ----------

  private async turnOff(coins: Coin[]) {
    coins.forEach(disarm);
    await Promise.all([this.save(), this.plan()]);
    this.keepLive();
  }

  // Reads the price first, because which side of it the target is on decides the direction.
  private async turnOn(coin: Coin, target: number, hours?: number) {
    const { cap } = await this.priceNow(coin);
    if (!this.has(coin)) return;
    const expires = hours ? Date.now() + hours * HOUR_MS : coin.alarm?.expires;
    Object.assign(coin, { target, alarm: { above: target > cap, ...(expires && { expires }) } });
    this.lost.delete(coin.id);
    this.nextPoll = 0;
    this.keepLive();
    await Promise.all([this.save(), this.plan()]);
  }

  private async priceNow(coin: Coin): Promise<Reading> {
    const asked = Date.now();
    if (!coin.pool) {
      const found = await CHAINS[coin.chain].find(coin.address, this.nodes[coin.chain].call);
      if (found) this.adopt(coin, found);
    }
    await this.read([coin]);
    const seen = this.seen.get(coin.id);
    if (!seen || seen.at < asked) throw new Error(`the ${CHAINS[coin.chain].name} feed did not answer`);
    return seen;
  }

  private async addCoin(chain: ChainId, address: string): Promise<Coin> {
    const saved = (at: string) => this.state.coins.find((coin) => coin.chain === chain && coin.address === at);
    const already = saved(address);
    if (already) return already;
    if (this.state.coins.length >= MAX_COINS) throw new Refusal(`You already have ${MAX_COINS} coins, which is the most I can watch. Delete one first.`);
    const found = await CHAINS[chain].find(address, this.nodes[chain].call);
    if (!found) throw new Refusal(`There is no coin at that address on ${CHAINS[chain].name}.`);
    const coin: Coin = { id: this.state.nextId++, chain, address: found.address, symbol: cleanSymbol(found.symbol), pool: found.pool, foundAt: Date.now(), target: null, alarm: null };
    await this.priceNow(coin);
    const meanwhile = saved(coin.address);
    if (meanwhile) return meanwhile;
    this.state.coins.push(coin);
    await this.save();
    return coin;
  }

  private async deleteCoin(coin: Coin) {
    this.state.coins = this.state.coins.filter((other) => other !== coin);
    for (const kept of [this.seen, this.searches, this.lost]) kept.delete(coin.id);
    await Promise.all([this.save(), this.plan()]);
    this.keepLive();
  }

  // ---------- screens ----------

  private async home(notice?: string): Promise<Screen> {
    await this.focusOn(null);
    await this.read(this.state.coins);
    this.searchAgain(this.state.coins);
    return menu.home(this.state.coins.map((coin) => ({ coin, seen: this.seen.get(coin.id) })), this.state.ring, notice);
  }

  private async card(coin: Coin, notice?: string): Promise<Screen> {
    await this.focusOn(coin);
    await this.read([coin]);
    return menu.card(coin, this.seen.get(coin.id), this.isLive(coin.chain), notice);
  }

  private async targets(coin: Coin, notice?: string): Promise<Screen> {
    await this.focusOn(coin);
    return menu.targets(coin, await this.priceNow(coin), notice);
  }

  private async focusOn(coin: Coin | null) {
    if (this.state.focus === (coin?.id ?? null)) return;
    this.state.focus = coin?.id ?? null;
    await this.save();
  }

  // Turns a problem into something the user can read.
  private async careful(work: () => Screen | Promise<Screen>): Promise<Screen> {
    try {
      return await work();
    } catch (error) {
      if (!(error instanceof Refusal)) console.log('failed:', error instanceof Error ? error.stack : error);
      const on = this.armed().length;
      return menu.note(`${error instanceof Refusal ? error.message : `I could not do that just now (${reason(error)}). Try again in a few seconds.`}${on ? `\nNothing changed. ${on} ${on === 1 ? 'alarm is' : 'alarms are'} on.` : ''}`);
    }
  }

  // ---------- buttons ----------

  async tapped(tapId: string, messageId: number, action: string) {
    const screen = await this.careful(() => this.act(action));
    await Promise.all([this.telegram('answerCallbackQuery', { callback_query_id: tapId }), this.replace(messageId, screen)]);
  }

  private async replace(messageId: number, screen: Screen) {
    const { ok, description } = await this.telegram('editMessageText', { chat_id: this.settings.CHAT_ID, message_id: messageId, ...menu.render(screen) });
    if (!ok && !/not modified/i.test(description)) await this.send(screen);
  }

  // Every action says what the result should be, so Telegram sending the same tap twice does no harm.
  private async act(action: string): Promise<Screen> {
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
      case 'n': return isChainId(id) && value ? this.start(await this.addCoin(id, value)) : this.home();
    }
    const coin = this.state.coins.find((c) => c.id === Number(id));
    if (!coin) return this.home('That coin was deleted.');
    switch (verb) {
      case 'c': return this.card(coin);
      case 'off': await this.turnOff([coin]); return value === 'home' ? this.home() : this.card(coin);
      case 'on': if (!coin.alarm && coin.target) await this.turnOn(coin, coin.target); return value === 'home' ? this.home() : this.card(coin);
      case 't': if (!value) return this.targets(coin); await this.turnOn(coin, Number(value), Number(hours)); return this.card(coin);
      case 'x': return value === undefined ? menu.expiry(coin) : this.setExpiry(coin, Number(value));
      case 'd': if (value !== 'yes') return menu.confirmDelete(coin); await this.deleteCoin(coin); return this.home(`${menu.nameOf(coin)} is deleted.`);
    }
    return this.home();
  }

  private async setExpiry(coin: Coin, hours: number): Promise<Screen> {
    if (!coin.alarm) return this.card(coin, 'This alarm is off, so there is nothing to expire. Set a market cap with the hours, such as 5m 8h.');
    coin.alarm = { above: coin.alarm.above, ...(hours && { expires: Date.now() + hours * HOUR_MS }) };
    await this.save();
    return this.card(coin);
  }

  private start(coin: Coin): Promise<Screen> { return coin.target ? this.card(coin) : this.targets(coin, 'Added.'); }

  // ---------- typing ----------

  async typed(text: string) {
    const address = findAddress(text);
    if (!address) { await this.send(await this.careful(() => this.answer(text))); return; }
    const { result } = await this.telegram('sendMessage', { chat_id: this.settings.CHAT_ID, text: 'Looking that up...' }); // a search takes a few seconds
    const rest = text.slice(text.indexOf(address.raw)).replace(/^\S+/, ''); // after the address, or after the link it is in
    const screen = await this.careful(() => this.paste(address, rest));
    const placeholder = SentMessage.safeParse(result);
    await (placeholder.success ? this.replace(placeholder.data.message_id, screen) : this.send(screen));
  }

  // Reads "5m", "8h" or "5m 8h". Null if it is anything else.
  private order(text: string): Order | null {
    const expiry = text.match(/(?:^|\s)(\d{1,3}(?:\.\d+)?)\s*h(?:(?:ou)?rs?)?$/i), amount = (expiry ? text.slice(0, expiry.index) : text).trim();
    const hours = expiry ? Number(expiry[1]) : undefined, usd = amount ? parseUsd(amount) : undefined;
    return hours === 0 || usd === null || !(hours || usd) ? null : { usd, hours };
  }

  private async paste({ address, chains }: Found, rest: string): Promise<Screen> {
    const order = this.order(rest.trim());
    const [chain, ...others] = chains.length === 1 ? chains : await this.whereIs(address, chains);
    if (!chain) return this.home();
    if (others.length) return menu.chooseChain(address, [chain, ...others]);
    const coin = await this.addCoin(chain, address);
    if (!order?.usd) return this.start(coin);
    await this.turnOn(coin, order.usd, order.hours);
    return this.card(coin);
  }

  private async whereIs(address: string, chains: ChainId[]): Promise<ChainId[]> {
    const answers = await Promise.all(chains.map((id) => CHAINS[id].isHere?.(address, this.nodes[id].call).catch(() => null)));
    const here = chains.filter((_, i) => answers[i]), silent = chains.filter((_, i) => answers[i] === null).map((id) => CHAINS[id].name);
    if (here.length) return here;
    throw new Refusal(silent.length ? `I did not find that coin, and ${silent.join(', ')} did not answer. Try again in a few seconds.` : `There is no coin at that address on ${chains.map((id) => CHAINS[id].name).join(', ')}.`);
  }

  private async answer(text: string): Promise<Screen> {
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
    if (!order.usd) return this.setExpiry(coin, order.hours ?? 0);
    await this.turnOn(coin, order.usd, order.hours);
    return this.card(coin);
  }
}
