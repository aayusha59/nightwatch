import { expect, test } from 'vitest';
import { CHAINS, EVM_IDS, findAddress } from '../../src/chains.ts';
import { readSettings } from '../../src/settings.ts';

const COIN = '9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump', TOKEN = '0xAbCdEf0123456789aBcDeF0123456789ABCDEF01';

test('finds a coin address in a message or a link', () => {
  expect(findAddress(`https://pump.fun/coin/${COIN}?tab=x 60k`)).toEqual({ raw: COIN, address: COIN, chains: ['solana'] });
  expect(findAddress(`look ${TOKEN} 5m`)).toEqual({ raw: TOKEN, address: TOKEN.toLowerCase(), chains: EVM_IDS });
  expect(findAddress(`${TOKEN}ff`)).toBeNull();
  expect(findAddress('5m 8h')).toBeNull();
});

test('a server address that was pasted twice counts once', () => {
  const url = 'https://example.com/?api-key=abc';
  expect(CHAINS.solana.servers(readSettings({ RPC_URLS: url + url })).own).toEqual([url]);
  expect(CHAINS.solana.servers(readSettings({ RPC_URLS: `${url}, wss://other.example` })).own).toEqual([url, 'wss://other.example']);
});

test('your own server replaces the public ones, for that chain only', () => {
  const settings = readSettings({ RPC_BASE: 'https://mine.example' });
  expect(CHAINS.base.servers(settings)).toMatchObject({ own: ['https://mine.example'], live: ['https://mine.example'] });
  expect(CHAINS.bsc.servers(settings).own).toBeUndefined();
});

test('a wait that is not a number falls back to the usual one', () => {
  expect(readSettings({ RETRY_MS: 'soon', OUTAGE_MS: '15000' })).toMatchObject({ RETRY_MS: 30_000, OUTAGE_MS: 15_000 });
});
