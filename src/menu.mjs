// Every screen the bot shows. Each function takes plain data and returns { text, rows }.
// A button is [label, action, color]. Watcher.act() in index.mjs carries out the actions.
import { CHAINS } from './chains.mjs';
import { showPrice, showTime, showUsd } from './format.mjs';

const RED = 'danger', GREEN = 'success', BLUE = 'primary';
const TARGETS = [['+10%', 1.1], ['+25%', 1.25], ['+50%', 1.5], ['2x', 2], ['5x', 5], ['10x', 10], ['-10%', 0.9], ['-25%', 0.75], ['-50%', 0.5]];
const HOURS = [1, 4, 8, 12, 24, 48];
const BACK = ['⬅️ Back', 'home'];
const HELP = `Paste a coin's address to add it, then choose the market cap that should wake you.

You can also type:
<code>5m</code> or <code>500k</code> to set the market cap
<code>8h</code> to turn the alarm off after 8 hours
<code>5m 8h</code> to do both
<code>test</code> to ring your phone in 20 seconds, or <code>test 10</code> for 10 minutes
<code>stop</code> to stop the ringing, or to turn every alarm off`;

const escape = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const chunk = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
const light = (coin) => (coin.alarm ? '🟢' : '🔴');
const chainNames = () => Object.values(CHAINS).map((c) => c.name).join(', ').replace(/, ([^,]+)$/, ' and $1');

export const nameOf = (coin) => coin.symbol ?? `${coin.address.slice(0, 5)}...${coin.address.slice(-4)}`;
const title = (coin) => `<b>${escape(nameOf(coin))}</b> on ${CHAINS[coin.chain].name}`;

function away(target, cap) {
  const times = target / cap, percent = (times - 1) * 100;
  if (times >= 10) return `${Math.round(times).toLocaleString('en-US')}x`;
  return `${percent < 0 ? '' : '+'}${percent.toFixed(Math.abs(percent) < 10 ? 1 : 0)}%`;
}

function money(seen) {
  if (!seen?.cap) return 'No price yet';
  const age = Date.now() - seen.at;
  return `Market cap <b>${showUsd(seen.cap)}</b>, price ${showPrice(seen.price)}${age > 30_000 ? `\n⚠️ This price is ${showTime(age)} old. I cannot reach the coin's feed right now.` : ''}`;
}

function plan({ alarm, target }, seen) {
  if (!target) return 'No target yet';
  const goal = `${showUsd(target)}${seen?.cap ? ` (${away(target, seen.cap)})` : ''}`;
  if (!alarm) return `Alarm off. Target ${goal}`;
  return `Rings when it ${alarm.above ? 'reaches' : 'falls to'} ${goal}${alarm.expires ? `\nTurns off in ${showTime(alarm.expires - Date.now())}` : ''}`;
}

const switchFor = (coin, after = '') => (coin.alarm ? ['Turn off', `off:${coin.id}${after}`, RED] : coin.target ? ['Turn on', `on:${coin.id}${after}`, GREEN] : ['Set target', `t:${coin.id}`, BLUE]);

// ---------- screens ----------

// coins: [{ coin, seen }], where seen = { price, cap, at } or undefined
export function home(coins, ring, notice) {
  const on = coins.filter(({ coin }) => coin.alarm).length;
  const parts = coins.length
    ? [`<b>Your coins</b>   🟢 ${on} on   🔴 ${coins.length - on} off`, ...coins.map(({ coin, seen }) => `${light(coin)} ${title(coin)}\n${money(seen)}\n${plan(coin, seen)}`)]
    : [`<b>You have no coins yet</b>\nPaste a coin's address here to add one. I can read ${chainNames()}.`];
  if (ring) parts.unshift(ring.sentAt ? '🔔 I am ringing your phone.' : `🔔 A test will ring your phone in ${showTime(ring.due - Date.now())}.`);
  if (notice) parts.unshift(escape(notice));
  return {
    text: parts.join('\n\n'),
    rows: [
      ...(ring ? [[[ring.sentAt ? '🔕 Stop ringing' : '🔕 Cancel the test', 'quiet', RED]]] : []),
      ...coins.map(({ coin }) => [[`${light(coin)} ${nameOf(coin)}`, `c:${coin.id}`], switchFor(coin, ':home')]),
      [['➕ Add coin', 'add', BLUE], ['🔄 Refresh', 'home']],
      [['🔔 Test alarm', 'test'], on > 1 ? ['🔴 All off', 'alloff'] : ['❓ Help', 'help']],
    ],
  };
}

export function card(coin, seen, isLive, notice) {
  const live = !coin.alarm ? '' : isLive ? '\nWatching every trade live' : '\nConnecting to live trades. Until then I check every 3 seconds.';
  return {
    text: `${notice ? `${escape(notice)}\n\n` : ''}${light(coin)} ${title(coin)}\n<code>${coin.address}</code>\n\n${money(seen)}\n${plan(coin, seen)}${live}`,
    rows: [
      [switchFor(coin), ['🔄 Refresh', `c:${coin.id}`]],
      [['✏️ Edit target', `t:${coin.id}`], ...(coin.alarm ? [['⏳ Expiry', `x:${coin.id}`]] : [])],
      [['🗑 Delete', `d:${coin.id}`], BACK],
    ],
  };
}

export function targets(coin, seen, notice) {
  const goals = TARGETS.map(([label, times]) => [label, Number((seen.cap * times).toPrecision(4))]);
  return {
    text: `${notice ? `${escape(notice)}\n\n` : ''}🎯 ${title(coin)}\n${money(seen)}\n\nWhat market cap should wake you? Pick one, or type it, such as <code>5m</code> or <code>500k</code>. Add hours to make it expire, such as <code>5m 8h</code>.`,
    rows: [...chunk(goals.map(([label, usd]) => [`${label}  ${showUsd(usd)}`, `t:${coin.id}:${usd}`]), 3), [['⬅️ Back', `c:${coin.id}`]]],
  };
}

export const expiry = (coin) => ({
  text: `⏳ ${title(coin)}\n\nTurn this alarm off by itself after how long? Pick one, or type the hours, such as <code>8h</code>.`,
  rows: [...chunk(HOURS.map((h) => [`${h}h`, `x:${coin.id}:${h}`]), 3), [['Never', `x:${coin.id}:0`], ['⬅️ Back', `c:${coin.id}`]]],
});

export const confirmDelete = (coin) => ({
  text: `Delete ${title(coin)}${coin.alarm ? ' and its alarm' : ''}?`,
  rows: [[['🗑 Yes, delete', `d:${coin.id}:yes`, RED], ['⬅️ Keep it', `c:${coin.id}`]]],
});

export const confirmAllOff = (count) => ({
  text: `Turn off all ${count} alarms? Your coins and targets stay.`,
  rows: [[['🔴 Yes, all off', 'alloff:yes', RED], ['⬅️ Keep them on', 'home']]],
});

export const add = () => ({ text: `➕ Paste the coin's address, or a link that contains it.\n\nI can read ${chainNames()}.`, rows: [[BACK]] });
export const help = () => ({ text: HELP, rows: [[['📋 Your coins', 'home', BLUE]]] });
export const note = (text) => ({ text: escape(text), rows: [[['📋 Your coins', 'home']]] });

export const testing = (minutes, on) => ({
  text: `Lock your phone now. I will ring it in ${minutes ? `${minutes} minutes` : '20 seconds'}.${on ? ' Your alarms stay on.' : ''}`,
  rows: [[['🔕 Cancel the test', 'quiet', RED], ['📋 Your coins', 'home']]],
});

export const chooseChain = (address, chains) => ({
  text: `<code>${address}</code>\n\nThat address exists on ${chains.length} chains. Which one do you want?`,
  rows: [...chunk(chains.map((id) => [CHAINS[id].name, `n:${id}:${address}`]), 2), [BACK]],
});

export const chooseCoin = (coins, usd, hours) => ({
  text: `Which coin is ${[usd && showUsd(usd), hours && `${hours}h`].filter(Boolean).join(' for ')} for?`,
  rows: [...chunk(coins.map((coin) => [`${light(coin)} ${nameOf(coin)}`, usd ? `t:${coin.id}:${usd}${hours ? `:${hours}` : ''}` : `x:${coin.id}:${hours}`]), 2), [BACK]],
});

// The iPhone shortcut runs when a message contains MCAP HIT, so no other screen may say that.
export const alert = (lines) => ({ text: `MCAP HIT\n${lines.map(escape).join('\n')}`, rows: [[['🔕 Stop ringing', 'quiet', RED]]] });

// ---------- for Telegram ----------

export const render = ({ text, rows }) => ({
  text, parse_mode: 'HTML', link_preview_options: { is_disabled: true },
  reply_markup: { inline_keyboard: rows.map((row) => row.map(([label, action, style]) => ({ text: label, callback_data: action, ...(style && { style }) }))) },
});
