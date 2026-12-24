// Every rule of the alarm, against a fake Solana. Usage: node test/logic.mjs [scenario]; with no name it runs all at once.
import { spawn } from 'node:child_process';
import { b58decode, b58encode, pda } from '../src/solana.mjs';
import { SOL_USD_POOL } from '../src/market.mjs';
import { fakeSolana, results, runBot, sleep } from './kit.mjs';

const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', PUMP = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P', SWAP = 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA', WSOL = 'So11111111111111111111111111111111111111112';
const address = (n) => b58encode(Buffer.alloc(32, n));
const [COIN, POOL, BASE, QUOTE, OTHER] = [11, 12, 13, 14, 15].map(address), CURVE = pda(['bonding-curve', b58decode(COIN)], PUMP);
const vault = (amount) => { const b = Buffer.alloc(165); b.writeBigUInt64LE(BigInt(Math.round(amount)), 64); return b; };

// One billion coins, SOL at $100. A pool with 200M coins and S sol is worth S / 200M * 1B * 100 = S * 500 dollars.
async function market({ curve = false } = {}) {
  const chain = await fakeSolana();
  const mint = Buffer.alloc(82); mint.writeBigUInt64LE(10n ** 15n, 36); mint[44] = 6;
  const sol = Buffer.alloc(653); const root = BigInt(Math.round(Math.sqrt(0.1) * 2 ** 52)) << 12n; sol.writeBigUInt64LE(root & (2n ** 64n - 1n), 65); sol.writeBigUInt64LE(root >> 64n, 73);
  chain.put(COIN, TOKEN, mint); chain.put(SOL_USD_POOL, 'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc', sol);
  chain.openPool = (sols) => {
    const pool = Buffer.alloc(301); [[COIN, 43], [WSOL, 75], [BASE, 139], [QUOTE, 171]].forEach(([k, at]) => b58decode(k).copy(pool, at));
    chain.put(POOL, SWAP, pool); chain.put(BASE, TOKEN, vault(200e12)); chain.put(QUOTE, TOKEN, vault(sols * 1e9));
  };
  chain.trade = (sols) => { chain.slot++; chain.put(QUOTE, TOKEN, vault(sols * 1e9)); const at = performance.now(); [BASE, QUOTE, POOL].forEach(chain.announce); return at; };
  if (curve) { const c = Buffer.alloc(206); c.writeBigUInt64LE(10n ** 15n, 8); c.writeBigUInt64LE(100n * 10n ** 9n, 16); chain.put(CURVE, PUMP, c); } else chain.openPool(100);
  return chain;
}

const scenarios = {
  async alarm({ check, chain, bot }) {
    check(/\$50K/.test(await bot.say(COIN)), 'reads the right market cap', bot.sent.at(-1).text.split('\n')[0]);
    check(/reaches \$60K/.test(await bot.say('60k')), 'sets a target above');
    for (let i = 0; i < 40 && chain.live < 2; i++) await sleep(100);
    await sleep(500);
    chain.trade(119); await sleep(700);
    check(bot.hits().length === 0, 'stays quiet just under the target');
    const lags = []; let at = chain.trade(121), hit = await bot.waitHit(0, 5000); lags.push(hit?.at - at);
    check(!!hit, 'fires on the first trade over the target', hit?.text.split('\n')[1]);
    check((await bot.rang('wrong')).status === 404 && /ringing/.test(await bot.say('status')), 'a wrong confirm address does nothing');
    await bot.rang(); await sleep(12_000);
    check(bot.hits().length === 1, 'one alert only once the phone confirms', `${bot.hits().length} in 12s`);
    check(/alarm is off/.test(await bot.say('status')), 'alarm is off afterwards');
    for (let i = 0; i < 8; i++) {
      chain.trade(100); await bot.say(i % 2 ? '60k' : '40k'); for (let t = 0; t < 40 && chain.live < 2; t++) await sleep(50); await sleep(250);
      const from = bot.sent.length; at = chain.trade(i % 2 ? 125 : 75); hit = await bot.waitHit(from, 5000); lags.push(hit?.at - at); await bot.rang(); await sleep(150);
    }
    check(lags.every((l) => l < 1000), 'works above and below, 9 times in a row', `trade to alert sent: ${lags.map((l) => Math.round(l)).join(', ')} ms`);
  },
  async rules({ check, chain, bot }) {
    check((await bot.post('test', { secret: 'wrong' })).status === 404, 'wrong Telegram secret refused');
    await bot.post('test', { chat: 7 }); await sleep(500);
    check(bot.sent.length === 0, 'strangers are ignored');
    check(/coin address first/.test(await bot.say('5m')) && /Send me a coin/.test(await bot.say('hello')), 'asks for a coin first');
    await bot.say(`${COIN} 40k`); for (let t = 0; t < 60 && chain.live < 2; t++) await sleep(100); await sleep(400);
    chain.slot++; chain.put(BASE, TOKEN, vault(400e12)); chain.announce(BASE); await sleep(600);
    chain.put(QUOTE, TOKEN, vault(200e9)); chain.announce(QUOTE); chain.announce(POOL); await sleep(600);
    check(bot.hits().length === 0, 'adding liquidity does not ring');
    const bad = await bot.say(OTHER);
    check(/does not exist/.test(bad) && /still on/.test(bad) && /falls to \$40K/.test(await bot.say('status')), 'a mistyped coin keeps the old alarm on');
    const from = bot.sent.length, lookups = chain.lookups; const asked = performance.now(); await bot.say('test'); await sleep(20_000);
    const rings = bot.hits(from), gaps = rings.slice(1).map((m, i) => (m.at - rings[i].at) / 1000);
    check(rings.length === 3 && rings[0].at - asked > 1900 && gaps.every((g) => g > 7.5 && g < 10), 'a test waits, then retries on schedule until confirmed', `gaps ${gaps.map((g) => g.toFixed(1)).join(', ')}s`);
    await bot.rang(); await sleep(1500);
    check(/rang 1\d\.\d seconds after the first alert \(alerts sent: 3\)/.test(bot.sent.at(-1).text), 'reports how long the phone took', bot.sent.at(-1).text);
    check(/falls to \$40K/.test(await bot.say('status')) && chain.lookups === lookups, 'a test returns to the real target without a new lookup');
    check(/10 minutes.*paused/.test(await bot.say('test 10')) && (await bot.rang(), await sleep(300), /ringing/.test(await bot.say('status'))), 'a longer test waits, and an old confirmation does not cancel it');
    check(/off/.test(await bot.say('stop')) && (await sleep(500), chain.live === 0), 'stop turns it off and disconnects');
  },
  async drops({ check, chain, bot }) {
    await bot.say(`${COIN} 60k`); for (let t = 0; t < 60 && chain.live < 2; t++) await sleep(100);
    await sleep(3500); chain.dropLive(); const at = performance.now(); await sleep(20); for (let t = 0; t < 100 && chain.live < 2; t++) await sleep(50);
    check(chain.live === 2, 'both live connections come back', `${Math.round(performance.now() - at)} ms`);
    chain.refuseLive = true; chain.dropLive(); chain.trade(130); const gone = performance.now(), hit = await bot.waitHit(0, 15_000);
    check(!!hit, 'a hit while disconnected still rings', `${((hit?.at - gone) / 1000).toFixed(1)}s later`);
    await bot.rang(); chain.refuseLive = false; chain.trade(100); await bot.say('60k'); await sleep(1500);
    bot.stop(); await sleep(1500); chain.slot++; await bot.start();
    for (let t = 0; t < 150 && chain.live < 2; t++) await sleep(100);
    const status = await bot.say('status');
    check(/reaches \$60K/.test(status) && chain.live === 2, 'carries on by itself after a restart', status.split('\n')[1]);
    const from = bot.sent.length; await sleep(300); chain.trade(140);
    check(!!(await bot.waitHit(from, 3000)), 'and still rings');
    await bot.rang();
  },
  async expiry({ check, chain, bot }) {
    const live = async () => { for (let t = 0; t < 100 && chain.live < 2; t++) await sleep(100); await sleep(400); };
    const expired = async (from) => { for (let t = 0; t < 250; t++) { const m = bot.sent.slice(from).find((m) => /expired/.test(m.text)); if (m) return m; await sleep(100); } };
    check(/nothing to expire/.test(await bot.say('8h')), 'hours alone need an alarm to act on');
    check(/reaches \$60K\.\nIt turns off in 8h/.test(await bot.say(`${COIN} 60k 8h`)) && /Turns off in 8h/.test(await bot.say('status')), 'sets a target with an expiry', bot.sent.at(-1).text.split('\n')[3]);
    check(/\$60K\nTurns off in 1h 30m/.test(await bot.say('1.5 hours')), 'hours alone change the time and keep the target');
    check(/Send me a coin/.test(await bot.say('60k 0h')) && /1h 30m/.test(await bot.say('status')), 'zero hours changes nothing');
    await live(); let from = bot.sent.length; chain.trade(125);
    check(!!(await bot.waitHit(from, 3000)), 'still rings before it expires'); await bot.rang(); await sleep(300);
    chain.trade(100); check(/It turns off/.test(await bot.say('60k 8h')) && !/turns off/.test(await bot.say('60k')) && /Does not expire/.test(await bot.say('status')), 'a new target without hours does not expire');
    from = bot.sent.length; await bot.say('60k 0.002h'); const note = await expired(from); await sleep(300);
    check(/did not reach \$60K/.test(note?.text) && chain.live === 0, 'turns itself off on time and disconnects', note?.text);
    chain.trade(130); await sleep(1500);
    check(bot.hits(from).length === 0 && /alarm is off/.test(await bot.say('status')), 'a hit after that does not ring');
    chain.trade(100); from = bot.sent.length; await bot.say('60k 0.003h'); bot.stop(); await sleep(11_500); chain.trade(130); await bot.start();
    check(!!(await expired(from)) && bot.hits(from).length === 0, 'expires without ringing if it was down at the time');
  },
  async graduation({ check, chain, bot }) {
    check(/\$10K \(pump\.fun curve\)/.test(await bot.say(`${COIN} 60k`)), 'prices a pump.fun curve coin', bot.sent.at(-1).text.split('\n')[0]);
    for (let t = 0; t < 60 && chain.live < 2; t++) await sleep(100); await sleep(400);
    chain.slot++; chain.edit(CURVE, (b) => { b[48] = 1; }); chain.announce(CURVE); await sleep(3000); chain.openPool(100); chain.slot++;
    let status = ''; for (let t = 0; t < 40 && !/\$50K/.test(status); t++) { await sleep(500); status = await bot.say('status'); }
    check(/\$50K/.test(status), 'follows the coin to its new pool', status.split('\n')[1]);
    for (let t = 0; t < 60 && chain.live < 2; t++) await sleep(100); await sleep(400);
    const from = bot.sent.length; chain.trade(125);
    check(!!(await bot.waitHit(from, 3000)), 'and rings there'); await bot.rang();
  },
};

const name = process.argv[2];
if (!name) {
  const codes = await Promise.all(Object.keys(scenarios).map((s) => new Promise((done) => spawn(process.execPath, [import.meta.filename, s], { stdio: 'inherit' }).on('exit', done))));
  const bad = codes.filter(Boolean).length;
  console.log(bad ? `\n${bad} scenarios failed` : '\nall scenarios passed');
  process.exit(bad ? 1 : 0);
}
const tracker = results(name), chain = await market({ curve: name === 'graduation' }), bot = await runBot(name === 'rules' ? chain.url + chain.url : chain.url); // rules also covers a URL pasted twice
let bad = 0; const counted = (ok, ...rest) => { if (!ok) bad++; tracker.check(ok, ...rest); };
try { await bot.start(); await scenarios[name]({ check: counted, chain, bot }); } catch (error) { counted(false, 'finished', error.stack); }
if (bad) console.log(`${name} log:\n${bot.log().split('\n').filter((l) => /error|fail/i.test(l)).slice(-8).join('\n')}`);
await bot.close(); chain.close();
process.exit(bad ? 1 : 0);
