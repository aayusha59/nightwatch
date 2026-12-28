// The real Worker on real coins on every chain at once, with a fake Telegram. Usage: node test/live.mjs
import { EVM } from '../src/chains.mjs';
import { realSolana, results, runBot, sleep } from './kit.mjs';

const HOST = 'api.mainnet-beta.solana.com', FARTCOIN = '9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump';
const PROGRAMS = ['6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P', 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA'];

// The public server refuses requests when it is busy, so ask twice before giving up on a trade.
async function trade(signature) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const answer = await fetch(`https://${HOST}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTransaction', params: [signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1, commitment: 'confirmed' }] }) }).then((r) => r.json()).catch(() => null);
    if (answer?.result) return answer.result;
    await sleep(2000);
  }
}

// Coins traded in the last few seconds, busiest first. Samples again if it found too few to choose from.
async function busy(program) {
  const count = {};
  for (let round = 0; round < 3 && Object.keys(count).length < 4; round++) await sample(program, count);
  return Object.entries(count).sort((a, b) => b[1] - a[1]).map(([mint]) => mint);
}
async function sample(program, count) {
  const seen = await new Promise((done) => {
    const list = [], socket = new WebSocket(`wss://${HOST}`);
    socket.onopen = () => socket.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'logsSubscribe', params: [{ mentions: [program] }, { commitment: 'confirmed' }] }));
    socket.onmessage = ({ data }) => { const v = JSON.parse(data).params?.result?.value; if (v && !v.err && v.logs.some((l) => /Instruction: (Buy|Sell)/.test(l))) list.push(v.signature); };
    setTimeout(() => { socket.close(); done(list); }, 4000);
  });
  for (const signature of seen.slice(-9)) {
    await sleep(350);
    const result = await trade(signature);
    for (const mint of new Set(result?.meta.postTokenBalances.map((b) => b.mint) ?? [])) if (mint.endsWith('pump')) count[mint] = (count[mint] ?? 0) + 1;
  }
}
const cap = (text) => { const m = text.match(/Market cap <b>\$([\d.]+)([KMB]?)/); return m && m[1] * { K: 1e3, M: 1e6, B: 1e9, '': 1 }[m[2]]; };

// Coins with the most trades in the last five minutes.
async function trending(index) {
  for (let i = 0; i < 5; i++) {
    const list = await fetch(`https://api.geckoterminal.com/api/v2/networks/${index}/trending_pools?page=1`, { headers: { accept: 'application/json' } }).then((r) => (r.ok ? r.json() : null), () => null);
    if (list) return [...new Set(list.data.filter((p) => +p.attributes.reserve_in_usd > 30_000).sort((a, b) => b.attributes.transactions.m5.buys - a.attributes.transactions.m5.buys).map((p) => p.relationships.base_token.data.id.split('_').pop()))];
    await sleep(5000);
  }
  return [];
}

const ROUNDS = 4, WINDOW_MS = 9000, STEP = 0.0007; // the bot shows four digits, so a closer target could already be passed
const { check } = results('live');
let failed = 0; const expect = (ok, ...rest) => { if (!ok) failed++; check(ok, ...rest); };
const solana = await realSolana(), bot = await runBot(solana.url);
try {
  const sampleSolana = async () => [await busy(PROGRAMS[0]), await busy(PROGRAMS[1])]; // one after the other, because the public server allows few requests
  const [[curves, swaps], lists] = await Promise.all([sampleSolana(), Promise.all(Object.values(EVM).map((chain, i) => sleep(i * 700).then(() => trending(chain.index)))), bot.start()]);
  const wanted = [['Solana', 'pump.fun curve coin', curves], ['Solana', 'PumpSwap coin', swaps], ['Solana', 'older coin', [FARTCOIN]], ...Object.values(EVM).map((chain, i) => [chain.name, 'busy coin', lists[i]])], coins = [];
  for (const [chain, kind, list] of wanted) {
    let answer = '', coin;
    for (coin of list.slice(0, 6)) { for (let i = 0; i < 3; i++) { answer = await bot.say(coin); if (!/busy/.test(answer)) break; await sleep(5000); } if (/exists on/.test(answer)) { try { answer = await bot.tap(chain); } catch { answer = ''; } } if (cap(answer)) break; console.log(`      ${chain}, ${coin.slice(0, 8)}: ${answer.split('\n')[0]}`); }
    expect(!!cap(answer), `${chain}: finds a ${kind}`, cap(answer) ? answer.replace(/<[^>]+>/g, '').split('\n').slice(2, 4).join(' ') : `${list.length} coins tried`);
    if (cap(answer)) coins.push({ id: bot.screen().buttons[0].callback_data.split(':')[1], chain, name: answer.match(/<b>([^<]+)<\/b> on/)[1], now: cap(answer), rang: 0, missed: 0 });
  }
  // Puts every target a hair away, then checks that a coin rang if its price went past it.
  for (let round = 0; round < ROUNDS; round++) {
    const from = bot.sent.length;
    await Promise.all(coins.map((c) => { c.target = c.now * (round % 2 ? 1 - STEP : 1 + STEP); return bot.press(`t:${c.id}:${c.target}`); }));
    await sleep(WINDOW_MS);
    const rang = bot.hits(from).map((m) => m.text).join('\n'), list = await bot.say('menu');
    for (const c of coins) {
      const block = list.split('\n\n').find((b) => b.includes(`<b>${c.name}</b> on ${c.chain}`)) ?? '', now = cap(block);
      if (rang.includes(`${c.name} on ${c.chain}`)) c.rang++;
      else if ((/reaches/.test(block) && now > c.target * (1 + STEP)) || (/falls to/.test(block) && now < c.target * (1 - STEP))) { c.missed++; console.log(`      missed, round ${round}: ${block.replace(/<[^>]+>/g, '').replaceAll('\n', ' | ')} (asked for ${c.target}, was ${c.now})`); } // the direction the bot shows, because the price may have moved past the target first
      if (now) c.now = now;
    }
    await bot.rang();
  }
  expect(coins.every((c) => !c.missed), 'no coin passed its target without ringing', coins.map((c) => `${c.name} ${c.rang}`).join(', '));
  expect(coins.some((c) => c.rang), 'real trades ring the alarm', `${coins.reduce((n, c) => n + c.rang, 0)} rings on ${new Set(coins.filter((c) => c.rang).map((c) => c.chain)).size} chains in ${ROUNDS} rounds`);
  await bot.say('stop');
} catch (error) { expect(false, 'finished', error.stack); }
if (failed) console.log(bot.log().split('\n').filter((l) => /error|fail|refused|busy/i.test(l)).slice(-8).join('\n'));
await bot.close(); solana.close();
process.exit(failed ? 1 : 0);
