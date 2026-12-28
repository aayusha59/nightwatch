// Every rule of the bot, against a fake Telegram and fake chains. Usage: node test/logic.mjs [scenario]; with no name it runs them all.
import { spawn } from 'node:child_process';
import { EVM } from '../src/chains.mjs';
import { SOL_USD_POOL } from '../src/market.mjs';
import { b58decode, b58encode, pda } from '../src/solana.mjs';
import { fakeEvm, fakeSolana, results, runBot, sleep } from './kit.mjs';

const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', PUMP = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P', SWAP = 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA', WSOL = 'So11111111111111111111111111111111111111112', METADATA = 'metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s';
const address = (n) => b58encode(Buffer.alloc(32, n));
const [COIN, POOL, BASE, QUOTE, OTHER] = [11, 12, 13, 14, 15].map(address), CURVE = pda(['bonding-curve', b58decode(COIN)], PUMP);
const vault = (amount) => { const b = Buffer.alloc(165); b.writeBigUInt64LE(BigInt(Math.round(amount)), 64); return b; };
const string = (text) => { const b = Buffer.alloc(4 + Buffer.byteLength(text)); b.writeUInt32LE(b.length - 4); b.write(text, 4); return b; };

// One billion coins, SOL at $100. A pool with 200M coins and S sol is worth S / 200M * 1B * 100 = S * 500 dollars.
async function solanaMarket({ curve = false } = {}) {
  const chain = await fakeSolana();
  const mint = Buffer.alloc(82); mint.writeBigUInt64LE(10n ** 15n, 36); mint[44] = 6;
  const sol = Buffer.alloc(653); const root = BigInt(Math.round(Math.sqrt(0.1) * 2 ** 52)) << 12n; sol.writeBigUInt64LE(root & (2n ** 64n - 1n), 65); sol.writeBigUInt64LE(root >> 64n, 73);
  chain.put(COIN, TOKEN, mint); chain.put(SOL_USD_POOL, 'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc', sol);
  chain.call = (symbol) => chain.put(pda(['metadata', b58decode(METADATA), b58decode(COIN)], METADATA), METADATA, Buffer.concat([Buffer.alloc(65), string('A name'), string(symbol)]));
  chain.call('WIF');
  chain.openPool = (sols) => {
    const pool = Buffer.alloc(301); [[COIN, 43], [WSOL, 75], [BASE, 139], [QUOTE, 171]].forEach(([k, at]) => b58decode(k).copy(pool, at));
    chain.put(POOL, SWAP, pool); chain.put(BASE, TOKEN, vault(200e12)); chain.put(QUOTE, TOKEN, vault(sols * 1e9));
  };
  chain.trade = (sols) => { chain.slot++; chain.put(QUOTE, TOKEN, vault(sols * 1e9)); const at = performance.now(); [BASE, QUOTE, POOL].forEach(chain.announce); return at; };
  if (curve) { const c = Buffer.alloc(206); c.writeBigUInt64LE(10n ** 15n, 8); c.writeBigUInt64LE(100n * 10n ** 9n, 16); chain.put(CURVE, PUMP, c); } else chain.openPool(100);
  return chain;
}

// The same idea on Base: one billion coins, ETH at $2500. A pool with 500M coins and E eth is worth E * 5000 dollars.
const TOSHI = '0x' + '11'.repeat(20), PAIR = '0x' + '22'.repeat(20), SYNC = '0x1c411e9a96e071241c2f21f7726b17ae89e3cab4c78be50e062b03a9fffbbad1';
async function baseMarket() {
  const chain = await fakeEvm(), { word } = chain, { wrapped, usd, factories } = EVM.base, wei = (n) => BigInt(Math.round(n * 1e6)) * 10n ** 12n;
  const reserves = (eths) => word(wei(500e6)) + word(wei(eths));
  chain.contracts[TOSHI] = { '95d89b41': word(32) + word(5) + Buffer.from('TOSHI').toString('hex').padEnd(64, '0'), '313ce567': word(18), '18160ddd': word(wei(1e9)), '70a08231': word(0) };
  chain.contracts[usd.at] = { '3850c7bd': word(BigInt(Math.round(5e-5 * 2 ** 52)) << 44n) };
  chain.contracts[factories.find((f) => f.type === 'v2').at] = { e6a43905: (pair) => (pair.includes(wrapped.slice(2)) ? word(BigInt(PAIR)) : word(0)) };
  chain.contracts[PAIR] = { '0dfe1681': word(BigInt(TOSHI)), d21220a7: word(BigInt(wrapped)), '0902f1ac': reserves(10) };
  chain.set = (eths) => { chain.contracts[PAIR]['0902f1ac'] = reserves(eths); };
  chain.trade = (eths) => { chain.set(eths); const at = performance.now(); chain.announce({ address: PAIR, topics: [SYNC], data: '0x' + reserves(eths) }); return at; };
  return chain;
}

const scenarios = {
  async alarm({ check, solana, bot, live }) {
    check(/WIF.*Solana[^]*\$50K/.test(await bot.say(COIN)), 'reads the right name and market cap', bot.screen().text.split('\n').slice(2, 4).join(' '));
    check(/🟢.*WIF[^]*reaches \$60K \(\+20%\)/.test(await bot.say('60k')), 'sets a target above');
    await live(); solana.trade(119); await sleep(700);
    check(bot.hits().length === 0, 'stays quiet just under the target');
    const lags = []; let at = solana.trade(121), hit = await bot.waitHit(0, 5000); lags.push(hit?.at - at);
    check(/^MCAP HIT\nWIF on Solana is at \$60\.5K\. Your target was \$60K\.$/.test(hit?.text), 'fires on the first trade over the target', hit?.text.split('\n')[1]);
    check((await bot.rang('wrong')).status === 404 && /ringing/.test(await bot.say('status')), 'a wrong confirm address does nothing');
    await bot.rang(); await sleep(12_000);
    check(bot.hits().length === 1, 'one alert only once the phone confirms', `${bot.hits().length} in 12s`);
    check(/🔴[^]*Alarm off\. Target \$60K/.test(await bot.say('status')), 'the alarm is off afterwards and keeps its target');
    for (let i = 0; i < 8; i++) {
      solana.trade(100); await bot.say(i % 2 ? '60k' : '40k'); await live();
      const from = bot.sent.length; at = solana.trade(i % 2 ? 125 : 75); hit = await bot.waitHit(from, 5000); lags.push(hit?.at - at); await bot.rang(); await sleep(150);
    }
    check(lags.every((l) => l < 1000), 'works above and below, 9 times in a row', `trade to alert sent: ${lags.map((l) => Math.round(l)).join(', ')} ms`);
  },
  async rules({ check, solana, bot, live }) {
    check((await bot.post('test', { secret: 'wrong' })).status === 404, 'wrong Telegram secret refused');
    await bot.post('test', { chat: 7 }); await sleep(500);
    check(bot.sent.length === 0, 'strangers are ignored');
    check(/address first/.test(await bot.say('5m')) && /Paste a coin/.test(await bot.say('hello')), 'asks for a coin first');
    await bot.say(`${COIN} 40k`); await live();
    solana.slot++; solana.put(BASE, TOKEN, vault(400e12)); solana.announce(BASE); await sleep(600);
    solana.put(QUOTE, TOKEN, vault(200e9)); solana.announce(QUOTE); solana.announce(POOL); await sleep(600);
    check(bot.hits().length === 0, 'adding liquidity does not ring');
    const bad = await bot.say(OTHER);
    check(/no coin at that address/.test(bad) && /1 alarm is on/.test(bad) && /falls to \$40K/.test(await bot.say('status')), 'a mistyped coin changes nothing');
    const from = bot.sent.length, lookups = solana.lookups; const asked = performance.now(); await bot.say('test'); await sleep(20_000);
    const rings = bot.hits(from), gaps = rings.slice(1).map((m, i) => (m.at - rings[i].at) / 1000);
    check(rings.length === 3 && rings[0].at - asked > 1900 && gaps.every((g) => g > 7.5 && g < 10), 'a test waits, then retries on schedule until confirmed', `gaps ${gaps.map((g) => g.toFixed(1)).join(', ')}s`);
    await bot.rang(); await sleep(1500);
    check(/rang 1\d\.\d seconds after the first alert \(alerts sent: 3\)/.test(bot.screen().text), 'reports how long the phone took', bot.screen().text);
    check(/falls to \$40K/.test(await bot.say('status')) && solana.lookups === lookups, 'the real alarm stays on through a test');
    check(/10 minutes/.test(await bot.say('test 10')) && (await bot.rang(), await sleep(300), /A test will ring/.test(await bot.say('status'))), 'a longer test waits, and an old confirmation does not cancel it');
    let start = bot.sent.length; solana.trade(150);
    check(/WIF/.test((await bot.waitHit(start, 3000))?.text) && !/test/.test(bot.hits(start)[0].text), 'a real hit rings while a test is waiting');
    check(/Stopped/.test(await bot.say('stop')) && (start = bot.sent.length, await sleep(9000), bot.hits(start).length === 0), 'stop ends the ringing');
    await bot.say('30k'); await live(); check(/Every alarm is off/.test(await bot.say('stop')) && await bot.until(() => solana.live === 0), 'stop turns alarms off and disconnects');
  },
  async drops({ check, solana, bot, live }) {
    await bot.say(`${COIN} 60k`); await live();
    await sleep(3500); solana.dropLive(); const at = performance.now(); await sleep(20);
    check(await bot.until(() => solana.live === 2), 'both live connections come back', `${((performance.now() - at) / 1000).toFixed(1)} s`);
    solana.refuseLive = true; solana.dropLive(); solana.trade(130); const gone = performance.now(), hit = await bot.waitHit(0, 15_000);
    check(!!hit, 'a hit while disconnected still rings', `${((hit?.at - gone) / 1000).toFixed(1)}s later`);
    await bot.rang(); solana.refuseLive = false; solana.trade(100); await bot.say('60k'); await sleep(1500);
    bot.stop(); await sleep(1500); solana.slot++; await bot.start();
    check(await bot.until(() => solana.live === 2, 90_000) && /reaches \$60K/.test(await bot.say('status')), 'carries on by itself after a restart');
    const from = bot.sent.length; await sleep(300); solana.trade(140);
    check(!!(await bot.waitHit(from, 3000)), 'and still rings');
    await bot.rang();
  },
  async expiry({ check, solana, bot, live }) {
    const expired = async (from) => { await bot.until(() => bot.sent.slice(from).some((m) => /expired/.test(m.text)), 25_000); return bot.sent.slice(from).find((m) => /expired/.test(m.text)); };
    await bot.say(COIN);
    check(/nothing to expire/.test(await bot.say('8h')), 'hours alone need an alarm to act on');
    check(/reaches \$60K.*\nTurns off in 8h/.test(await bot.say(`${COIN} 60k 8h`)), 'sets a target with an expiry');
    check(/\$60K.*\nTurns off in 1h 30m/.test(await bot.say('1.5 hours')), 'hours alone change the time and keep the target');
    check(/Paste a coin/.test(await bot.say('60k 0h')) && /1h 30m/.test(await bot.say('status')), 'zero hours changes nothing');
    check(/\$70K.*\nTurns off in 1h 30m/.test(await bot.say('70k')), 'a new target keeps the expiry');
    await bot.say('60k'); await live(); let from = bot.sent.length; solana.trade(125);
    check(!!(await bot.waitHit(from, 3000)), 'still rings before it expires'); await bot.rang(); await sleep(300);
    solana.trade(100); check(!/Turns off/.test(await bot.say('60k')), 'an alarm set again after ringing does not expire');
    from = bot.sent.length; await bot.say('60k 0.002h'); const note = await expired(from); await sleep(300);
    check(/did not reach \$60K/.test(note?.text) && note.silent && await bot.until(() => solana.live === 0), 'turns itself off on time, quietly, and disconnects', note?.text);
    solana.trade(130); await sleep(1500);
    check(bot.hits(from).length === 0 && /Alarm off/.test(await bot.say('status')), 'a hit after that does not ring');
    solana.trade(100); from = bot.sent.length; await bot.say('60k 0.003h'); bot.stop(); await sleep(11_500); solana.trade(130); await bot.start();
    check(!!(await expired(from)) && bot.hits(from).length === 0, 'expires without ringing if it was down at the time');
  },
  async graduation({ check, solana, bot, live }) {
    check(/\$10K/.test(await bot.say(`${COIN} 60k`)), 'prices a pump.fun curve coin');
    await live(); solana.slot++; solana.edit(CURVE, (b) => { b[48] = 1; }); solana.announce(CURVE); await sleep(3000); solana.openPool(100); solana.slot++;
    check(await bot.until(async () => /\$50K/.test(await bot.say('status')), 45_000), 'follows the coin to its new pool');
    await bot.until(() => solana.watching.has(POOL)); await sleep(400);
    const from = bot.sent.length; solana.trade(125);
    check(!!(await bot.waitHit(from, 3000)), 'and rings there'); await bot.rang();
  },
  async coins({ check, solana, base, bot, live }) {
    check(/TOSHI.*Base[^]*\$50K/.test(await bot.say(TOSHI.toUpperCase().replace('0X', '0x'))), 'finds an EVM coin and its chain by address', bot.screen().text.split('\n')[2]);
    await bot.say('60k'); await bot.say(`https://pump.fun/coin/${COIN} 60k 5h`); await live(); await bot.until(() => base.live === 2);
    const both = await bot.say('status');
    check(/2 on/.test(both) && /TOSHI[^]*WIF[^]*Turns off in 5h/.test(both), 'watches two coins on two chains, one added by link', both.split('\n')[0]);
    base.trade(11.9); await sleep(600); check(bot.hits().length === 0, 'stays quiet just under the target');
    let at = base.trade(12.1); const first = await bot.waitHit(0, 3000);
    check(/TOSHI on Base is at \$60\.5K/.test(first?.text), 'an EVM trade over the target rings', `${Math.round(first?.at - at)} ms`);
    let from = bot.sent.length; at = solana.trade(121); const second = await bot.waitHit(from, 3000);
    check(/TOSHI[^]*WIF/.test(second?.text) && second.at - at < 1000, 'a second hit while ringing alerts at once and lists both');
    await bot.rang(); base.set(10); solana.trade(100); await sleep(300);
    await bot.say(COIN); await bot.say('60k'); await bot.say(TOSHI); await bot.say('60k'); await live(); await bot.until(() => base.live === 2);
    base.down = true; base.dropLive(); from = bot.sent.length; solana.trade(121);
    check(/WIF/.test((await bot.waitHit(from, 3000))?.text), 'one chain failing does not stop the other'); await bot.rang();
    check(await bot.until(() => bot.sent.slice(from).some((m) => /lost the live price of TOSHI/.test(m.text)), 40_000), 'says which coin lost its price');
    check(await bot.until(async () => /old\. I cannot reach/.test(await bot.say('status')), 25_000), 'and marks its price as old');
    base.down = false; base.set(13); const back = performance.now();
    check(/TOSHI/.test((await bot.waitHit(bot.sent.length, 25_000))?.text), 'rings if the target was passed in the meantime', `${((performance.now() - back) / 1000).toFixed(0)}s after it came back`);
    await bot.rang(); base.set(10); await bot.say(TOSHI); await bot.say('60k'); await bot.until(() => base.live === 2);
    await sleep(500); from = bot.sent.length; base.announce({ address: PAIR, removed: true, topics: [SYNC], data: '0x' + base.word(10n ** 26n) + base.word(10n ** 26n) }); await sleep(600);
    check(bot.hits(from).length === 0, 'a trade the chain undid does not ring');
  },
  async buttons({ check, solana, base, bot, live }) {
    await bot.say('/start'); check(/no coins yet/.test(bot.screen().text) && /address, or a link/.test(await bot.tap('Add coin')), 'start opens the menu, and Add coin asks for an address');
    await bot.say(COIN); const count = bot.sent.length;
    check(/reaches \$62\.5K \(\+25%\)/.test(await bot.tap('+25%')), 'a preset sets the target and turns the alarm on');
    check(/Turns off in 8h/.test((await bot.tap('Expiry'), await bot.tap('8h'))) && !/Turns off/.test((await bot.tap('Expiry'), await bot.tap('Never'))), 'expiry can be set and removed');
    check(/falls to \$25K \(-50%\)/.test((await bot.tap('Edit target'), await bot.tap('-50%'))), 'edit changes the target');
    check(/🔴[^]*Alarm off\. Target \$25K/.test(await bot.tap('Turn off')) && await bot.until(() => solana.live === 0), 'turn off keeps the target and disconnects');
    check(/🟢[^]*falls to \$25K/.test(await bot.tap('Turn on')), 'turn on uses it again');
    check(bot.sent.length === count, 'taps edit the same message instead of sending new ones');
    await bot.say(`${TOSHI} 60k`); const list = await bot.say('menu'), labels = bot.screen().buttons.map((b) => b.text).join(' | ');
    check(/2 on/.test(list) && /🟢 WIF \| Turn off \| 🟢 TOSHI \| Turn off \| ➕ Add coin/.test(labels), 'the menu lists every coin with its switch', labels);
    check(/Which coin/.test(await bot.say('70k 3h')) && /TOSHI[^]*\$70K[^]*Turns off in 3h/.test(await bot.tap('TOSHI')), 'a typed target asks which coin when it is not clear');
    await bot.say('menu'); await bot.tap('TOSHI'); check(/TOSHI[^]*\$80K/.test(await bot.say('80k')), 'a typed target goes to the coin on screen');
    await bot.say('menu'); const menu = bot.screen(), stale = { ...menu, buttons: menu.buttons };
    await bot.tap('All off'); check(/2 on/.test(await bot.say('menu')) && (await bot.tap('All off'), /0 on/.test(await bot.tap('Yes'))), 'all off asks first');
    await bot.tap('WIF', stale); await bot.say('menu'); await bot.tap('TOSHI'); await bot.tap('Delete');
    check(/TOSHI is deleted/.test(await bot.tap('Yes')) && !/TOSHI<|TOSHI \|/.test(await bot.say('menu')), 'delete asks first, then removes the coin');
    check(/was deleted/.test((await bot.tap('TOSHI', stale), bot.sent.find((m) => m.id === stale.id).text)), 'an old button for a deleted coin does no harm');
    await bot.say('menu'); const on = bot.screen(), copy = { ...on }; await bot.tap('Turn on', copy); await bot.tap('Turn on', copy);
    check(/Your coins[^]*1 on/.test(bot.sent.find((m) => m.id === on.id).text), 'the switch on the list stays on the list, and the same tap twice does no harm');
    const calls = bot.calls.length; await bot.tap('Turn off', bot.screen(), { chat: 7 }); await sleep(300); check(bot.calls.length === calls, 'taps from strangers are ignored');
    await live(); const from = bot.sent.length; solana.trade(40); const hit = await bot.waitHit(from, 3000); await bot.tap('Stop ringing', hit);
    const after = bot.sent.find((m) => m.id === hit.id).text; await sleep(9000);
    check(/Stopped[^]*WIF on Solana is at \$20K/.test(after) && bot.hits(from).length === 0, 'the alert has a stop button that keeps what happened');
    await bot.tap('Test alarm', bot.sent.at(-1).buttons.length ? bot.sent.at(-1) : bot.screen()).catch(() => bot.say('test')); await bot.say('menu'); await bot.tap('Cancel the test'); const quiet = bot.sent.length; await sleep(3000); check(bot.hits(quiet).length === 0, 'a waiting test can be cancelled');
    check(bot.badButtons.length === 0 && bot.calls.filter((c) => c.method === 'answerCallbackQuery').length > 15, 'every button fits Telegram\'s limit and every tap is answered');
  },
  async moves({ check, base, bot }) {
    const { word } = base, other = '0x' + '55'.repeat(20), aerodrome = EVM.base.factories.find((f) => f.type === 'stable').at;
    const second = (eths, coins) => { base.contracts[other] = { ...base.contracts[PAIR], '0902f1ac': word(BigInt(coins) * 10n ** 18n) + word(BigInt(eths * 1000) * 10n ** 15n) }; };
    second(1, 10e6); base.contracts[aerodrome] = { '79bc57d5': (pair) => (pair.includes(EVM.base.wrapped.slice(2)) ? word(BigInt(other)) : word(0)) };
    check(/\$50K/.test(await bot.say(`${TOSHI} 900k`)), 'picks the pool with the most money, not the first one');
    await bot.until(() => base.live === 2); const calls = base.calls; await sleep(6000);
    check(base.calls > calls + 4 && base.asks.every((ask) => ask.address === PAIR), 'looks again later and stays with the better pool');
    base.contracts[PAIR]['0902f1ac'] = word(5n * 10n ** 24n) + word(10n ** 17n); second(100, 5e9);
    check(await bot.until(() => base.asks.length === 2 && base.asks.every((ask) => ask.address === other), 25_000), 'follows the money when it moves to another pool');
    const from = bot.sent.length; base.announce({ address: other, topics: [SYNC], data: '0x' + word(5n * 10n ** 26n) + word(200n * 10n ** 18n) });
    check(/TOSHI on Base is at \$1M/.test((await bot.waitHit(from, 3000))?.text), 'and rings there', bot.hits(from)[0]?.text.split('\n')[1]);
  },
  async edges({ check, solana, base, bot }) {
    solana.call('<b>MCAP HIT</b>'); const spoof = await bot.say(COIN); check(!/MCAP HIT/.test(spoof), 'a coin named like the alert cannot trigger the phone', spoof.split('\n')[2]);
    await bot.tap('Back'); await bot.tap('Delete'); await bot.tap('Yes'); solana.call('<i>&'); check(/&lt;i&gt;&amp;/.test(await bot.say(COIN)), 'odd names are shown safely');
    check(/exists on 2 chains/.test(await bot.say(PAIR)), 'asks which chain when an address exists on several', bot.screen().buttons.map((b) => b.text).join(' | '));
    check(/TOSHI.*Base/.test(await bot.tap('Base')), 'and a pool address leads to its coin');
    const before = bot.calls.length; await bot.minute(); check(bot.calls.slice(before).every((c) => c.method !== 'setWebhook'), 'waits for setup before connecting the buttons');
    bot.hook = 'https://example.com/telegram'; await bot.minute(); await bot.minute(); const hooks = bot.calls.filter((c) => c.method === 'setWebhook');
    check(hooks.length === 1 && hooks[0].params.allowed_updates.includes('callback_query') && hooks[0].params.url === bot.hook && hooks[0].params.secret_token === 'hook' && bot.calls.some((c) => c.method === 'setMyCommands'), 'connects the buttons by itself, once');
    await bot.say('menu'); await bot.tap('&'); await bot.tap('Delete'); await bot.tap('Yes'); solana.busy = 1; check(/\$50K/.test(await bot.say(COIN)), 'waits when the Solana server is busy instead of failing');
    solana.trade(0.1); check(/holds only \$/.test(await bot.say(OTHER_COIN(solana))), 'refuses a pool too small to trust', bot.screen().text.split('.')[0]);
    check(/no coin at that address/.test(await bot.say('0x' + '33'.repeat(20))), 'an unknown EVM address is refused');
    base.down = true; check(/did not find that coin, and .*Base.* did not answer/.test(await bot.say('0x' + '44'.repeat(20))), 'says so when a chain does not answer');
  },
};
// A second coin that shares the first one's nearly empty pool shape.
const OTHER_COIN = (solana) => {
  const coin = address(21), pool = Buffer.alloc(301); [[coin, 43], [WSOL, 75], [address(22), 139], [address(23), 171]].forEach(([k, at]) => b58decode(k).copy(pool, at));
  const mint = Buffer.alloc(82); mint.writeBigUInt64LE(10n ** 15n, 36); mint[44] = 6;
  solana.put(coin, TOKEN, mint); solana.put(address(24), SWAP, pool); solana.put(address(22), TOKEN, vault(200e12)); solana.put(address(23), TOKEN, vault(1e9));
  return coin;
};

const name = process.argv[2];
if (!name) {
  const waiting = Object.keys(scenarios), codes = [], one = (s) => new Promise((done) => spawn(process.execPath, [import.meta.filename, s], { stdio: 'inherit' }).on('exit', done));
  await Promise.all(Array.from({ length: 4 }, async () => { while (waiting.length) codes.push(await one(waiting.shift())); }));
  const bad = codes.filter(Boolean).length;
  console.log(bad ? `\n${bad} scenarios failed` : '\nall scenarios passed');
  process.exit(bad ? 1 : 0);
}
const tracker = results(name), solana = await solanaMarket({ curve: name === 'graduation' }), base = await baseMarket(), nothing = await fakeEvm();
const servers = Object.fromEntries(Object.keys(EVM).map((id) => [`RPC_${id.toUpperCase()}`, (id === 'base' || (id === 'bsc' && name === 'edges') ? base : nothing).url]));
const bot = await runBot(name === 'rules' ? solana.url + solana.url : solana.url, { ...servers, OUTAGE_MS: 15_000, ...(name === 'moves' && { SEARCH_MS: 2000 }) }); // rules also covers a URL pasted twice
const live = async () => { await bot.until(() => solana.live === 2 && solana.watching.size, 10_000); await sleep(400); };
let bad = 0; const check = (ok, ...rest) => { if (!ok) bad++; tracker.check(ok, ...rest); };
try { await bot.start(); await scenarios[name]({ check, solana, base, bot, live }); } catch (error) { check(false, 'finished', error.stack); }
if (bad) console.log(`${name} log:\n${bot.log().split('\n').filter((l) => /error|fail/i.test(l)).slice(-8).join('\n')}\nlast screen: ${bot.screen()?.text}`);
await bot.close(); for (const chain of [solana, base, nothing]) chain.close();
process.exit(bad ? 1 : 0);
