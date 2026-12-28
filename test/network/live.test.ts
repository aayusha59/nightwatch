// The real Worker on real coins on every chain at once, with a fake Telegram.
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import * as z from 'zod';
import { type ChainId, CHAINS, EVM_IDS } from '../../src/chains.ts';
import { runBot } from '../kit/bot.ts';
import { trending } from '../kit/index-of-pools.ts';
import { sleep } from '../kit/servers.ts';
import { realSolana, SOLANA_HOST } from '../kit/solana.ts';

const FARTCOIN = '9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump';
const PUMP = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P', PUMPSWAP = 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA';
const ROUNDS = 4, WINDOW_MS = 9000, STEP = 0.0007; // the bot shows four digits, so a closer target could already be passed

const Trade = z.object({ result: z.object({ meta: z.object({ postTokenBalances: z.array(z.object({ mint: z.string() })) }) }) });
const Logs = z.object({ params: z.object({ result: z.object({ value: z.object({ signature: z.string(), err: z.unknown(), logs: z.array(z.string()) }) }) }) });

// The coins in a trade. The public server refuses requests when it is busy, so ask twice before giving up.
async function mints(signature: string): Promise<string[]> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const answer = await fetch(`https://${SOLANA_HOST}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTransaction', params: [signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1, commitment: 'confirmed' }] }) }).then((response) => response.json()).catch(() => null);
    const { data } = Trade.safeParse(answer);
    if (data) return [...new Set(data.result.meta.postTokenBalances.map((balance) => balance.mint))];
    await sleep(2000);
  }
  return [];
}

// Coins traded in the last few seconds, busiest first. Samples again if it found too few to choose from.
async function busy(program: string): Promise<string[]> {
  const count = new Map<string, number>();
  for (let round = 0; round < 3 && count.size < 4; round++) {
    const seen: string[] = [], socket = new WebSocket(`wss://${SOLANA_HOST}`);
    socket.addEventListener('open', () => socket.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'logsSubscribe', params: [{ mentions: [program] }, { commitment: 'confirmed' }] })));
    socket.addEventListener('message', ({ data }) => { const value = Logs.safeParse(JSON.parse(String(data))).data?.params.result.value; if (value && !value.err && value.logs.some((line) => /Instruction: (Buy|Sell)/.test(line))) seen.push(value.signature); });
    await sleep(4000);
    socket.close();
    for (const signature of seen.slice(-9)) {
      await sleep(350);
      for (const mint of await mints(signature)) if (mint.endsWith('pump')) count.set(mint, (count.get(mint) ?? 0) + 1);
    }
  }
  return [...count].sort((a, b) => b[1] - a[1]).map(([mint]) => mint);
}

const cap = (text: string) => { const [, amount, unit = ''] = text.match(/Market cap <b>\$([\d.]+)([KMBT]?)/) ?? []; return amount ? Number(amount) * ({ K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[unit] ?? 1) : null; };
const plain = (text: string) => text.replace(/<[^>]+>/g, '');

describe('real coins', async () => {
  const solana = await realSolana(), bot = await runBot(solana.url);
  const lists: Partial<Record<ChainId | 'pumpswap' | 'older', string[]>> = { older: [FARTCOIN] };
  const coins: { id: string; chain: string; name: string; now: number; target: number; rang: number; missed: number }[] = [];

  beforeAll(async () => {
    await Promise.all([
      bot.start(),
      busy(PUMP).then(async (list) => { lists.solana = list; lists.pumpswap = await busy(PUMPSWAP); }), // one after the other, because the public server allows few requests
      trending().then((pools) => { for (const id of EVM_IDS) lists[id] = [...new Set(pools[id].filter((pool) => pool.reserve > 30_000).sort((a, b) => b.buys - a.buys).map((pool) => pool.coin))]; }),
    ]);
  });
  afterAll(async () => { await bot.close(); solana.close(); });

  const wanted: [ChainId, string, keyof typeof lists][] = [['solana', 'pump.fun curve coin', 'solana'], ['solana', 'PumpSwap coin', 'pumpswap'], ['solana', 'older coin', 'older'], ...EVM_IDS.map((id): [ChainId, string, keyof typeof lists] => [id, 'busy coin', id])];
  test.each(wanted)('%s: finds a %s', async (chain, _kind, list) => {
    const { name } = CHAINS[chain];
    for (const coin of lists[list]?.slice(0, 6) ?? []) {
      let answer = '';
      for (let i = 0; i < 3; i++) { answer = await bot.say(coin); if (!/busy/.test(answer)) break; await sleep(5000); }
      if (/exists on/.test(answer)) answer = await bot.tap(name).catch(() => '');
      const now = cap(answer), id = bot.screen().buttons[0]?.callback_data.split(':')[1], symbol = answer.match(/<b>([^<]+)<\/b> on/)?.[1];
      if (now && id && symbol) { console.log(plain(answer).split('\n').slice(2, 4).join(' ')); coins.push({ id, chain: name, name: symbol, now, target: 0, rang: 0, missed: 0 }); return; }
      console.log(`${name}, ${coin.slice(0, 8)}: ${answer.split('\n')[0]}`);
    }
    throw new Error(`none of ${lists[list]?.length ?? 0} coins could be priced`);
  });

  // Puts every target a hair away, then checks that a coin rang if its price went past it.
  test('no coin passes its target without ringing', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const from = bot.sent.length;
      await Promise.all(coins.map((coin) => { coin.target = coin.now * (round % 2 ? 1 - STEP : 1 + STEP); return bot.press(`t:${coin.id}:${coin.target}`); }));
      await sleep(WINDOW_MS);
      const rang = bot.hits(from).map((hit) => hit.text).join('\n'), list = await bot.say('menu');
      for (const coin of coins) {
        const block = list.split('\n\n').find((part) => part.includes(`<b>${coin.name}</b> on ${coin.chain}`)) ?? '', now = cap(block) ?? coin.now;
        // The direction the bot shows, because the price may have moved past the target first.
        const passed = (/reaches/.test(block) && now > coin.target * (1 + STEP)) || (/falls to/.test(block) && now < coin.target * (1 - STEP));
        if (rang.includes(`${coin.name} on ${coin.chain}`)) coin.rang++;
        else if (passed) { coin.missed++; console.log(`missed, round ${round}: ${plain(block).replaceAll('\n', ' | ')} (asked for ${coin.target}, was ${coin.now})`); }
        coin.now = now;
      }
      await bot.rang();
    }
    await bot.say('stop');
    console.log(`rings: ${coins.map((coin) => `${coin.name} ${coin.rang}`).join(', ')}`);
    expect(coins.filter((coin) => coin.missed)).toEqual([]);
  });

  test('real trades ring the alarm', () => { expect(coins.reduce((sum, coin) => sum + coin.rang, 0)).toBeGreaterThan(0); });
});
