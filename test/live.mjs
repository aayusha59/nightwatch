// The real Worker on real coins, with a fake Telegram. Usage: node test/live.mjs
import { realSolana, results, runBot, sleep } from './kit.mjs';

const HOST = 'api.mainnet-beta.solana.com', FARTCOIN = '9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump';
const PROGRAMS = ['6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P', 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA'];
const { check } = results('live');
let bad = 0; const expect = (ok, ...rest) => { if (!ok) bad++; check(ok, ...rest); };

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
const cap = (text) => { const m = text.match(/\$([\d.]+)([KMB]?)/); return m && m[1] * { K: 1e3, M: 1e6, B: 1e9, '': 1 }[m[2]]; };

const solana = await realSolana(), bot = await runBot(solana.url);
try {
  const [[curves, swaps]] = await Promise.all([(async () => [await busy(PROGRAMS[0]), await busy(PROGRAMS[1])])(), bot.start()]);
  const find = async (name, coins, pool) => {
    for (const coin of coins.slice(0, 4)) { const answer = await bot.say(coin); if (pool.test(answer)) { expect(true, `finds a ${name}`, `${coin.slice(0, 6)} ${answer.split('\n')[0]}`); return coin; } console.log(`      ${coin.slice(0, 6)}: ${answer.split('\n')[0]}`); }
    expect(false, `finds a ${name}`, `${coins.length} coins tried`);
  };
  const curve = await find('pump.fun curve coin', curves, /pump\.fun curve/), swap = await find('PumpSwap coin', swaps, /PumpSwap/);
  // Set a target 0.2% away on the busiest coins until the real market touches it.
  let hit; const coins = [swap, curve].filter(Boolean);
  for (let i = 0; i < 6 && !hit && coins.length; i++) {
    const now = cap(await bot.say(coins[i % coins.length])); if (!now) { await sleep(3000); continue; }
    const from = bot.sent.length; await bot.say((now * (i % 4 < 2 ? 1.002 : 0.998)).toFixed(2)); hit = await bot.waitHit(from, 12_000);
  }
  expect(!!hit, 'a real trade rings the alarm', hit?.text.split('\n')[1]);
  await bot.rang(); await bot.say('stop');
  await find('older coin (Fartcoin)', [FARTCOIN], /Raydium|Orca/);
} catch (error) { expect(false, 'finished', error.stack); }
if (bad) console.log(bot.log().split('\n').filter((l) => /error|fail/i.test(l)).slice(-8).join('\n'));
await bot.close(); solana.close();
process.exit(bad ? 1 : 0);
