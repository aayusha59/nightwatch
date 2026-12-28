// The real Worker on real coins, with a fake Telegram. Usage: node test/live.mjs [solana, base, bsc, ...]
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
    if (list) return list.data.filter((p) => +p.attributes.reserve_in_usd > 30_000).sort((a, b) => b.attributes.transactions.m5.buys - a.attributes.transactions.m5.buys).map((p) => p.relationships.base_token.data.id.split('_').pop());
    await sleep(5000);
  }
  return [];
}

const chains = process.argv.length > 2 ? process.argv.slice(2) : ['solana', ...Object.keys(EVM)];
const solana = await realSolana(), bot = await runBot(solana.url);
let failed = 0;
try {
  await bot.start();
  for (const chain of chains) {
    const { check } = results(`live ${chain}`), expect = (ok, ...rest) => { if (!ok) failed++; check(ok, ...rest); };
    const found = [];
    for (const [name, list] of chain === 'solana' ? [['pump.fun curve coin', await busy(PROGRAMS[0])], ['PumpSwap coin', await busy(PROGRAMS[1])], ['older coin (Fartcoin)', [FARTCOIN]]] : [['busy coin', await trending(EVM[chain].index)]]) {
      let answer = '', coin;
      for (coin of list.slice(0, 4)) { answer = await bot.say(coin); if (/exists on/.test(answer)) answer = await bot.tap(EVM[chain].name); if (cap(answer)) break; console.log(`      ${coin.slice(0, 8)}: ${answer.split('\n')[0]}`); }
      expect(!!cap(answer), `finds a ${name}`, cap(answer) ? answer.split('\n').slice(2, 4).join(' ') : `${list.length} coins tried`);
      if (cap(answer)) found.push(coin);
    }
    // Sets a target 0.2% away until the real market touches it.
    let hit;
    for (let i = 0; i < 5 && !hit && found.length; i++) {
      await bot.say(found[i % Math.min(found.length, 2)]); if (bot.screen().buttons.some((b) => b.text.includes('Edit target'))) await bot.tap('Edit target');
      const now = cap(bot.screen().text), from = bot.sent.length; if (!now) { await sleep(3000); continue; }
      await bot.say((now * (i % 4 < 2 ? 1.002 : 0.998)).toFixed(2)); hit = await bot.waitHit(from, 12_000);
    }
    expect(!!hit, 'a real trade rings the alarm', hit?.text.split('\n')[1]);
    await bot.rang(); await bot.say('stop');
  }
} catch (error) { failed++; console.log(`FAIL  live: ${error.stack}`); }
if (failed) console.log(bot.log().split('\n').filter((l) => /error|fail|refused|busy/i.test(l)).slice(-8).join('\n'));
await bot.close(); solana.close();
process.exit(failed ? 1 : 0);
