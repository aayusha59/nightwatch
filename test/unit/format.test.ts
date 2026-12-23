import { expect, test } from 'vitest';
import { cleanSymbol, parseUsd, showPrice, showTime, showUsd } from '../../src/format.ts';

test.each([
  ['5m', 5e6], ['500k', 5e5], ['1.2B', 1.2e9], ['$5,000,000', 5e6], ['.5m', 5e5], ['750', 750],
  ['0', null], ['', null], ['5 m', null], ['5mm', null], ['5,00', null], ['hello', null],
])('reads %j as %j dollars', (text, usd) => { expect(parseUsd(text)).toBe(usd); });

test.each([[60_499, '$60.5K'], [1e6, '$1M'], [2.5e9, '$2.5B'], [3e12, '$3T'], [999, '$999'], [0.5, '$0.5']])('shows %d dollars as %s', (usd, text) => { expect(showUsd(usd)).toBe(text); });

test.each([[64_250.4, '$64,250'], [1.5, '$1.50'], [0.0650123, '$0.06501'], [0.0000000001234, '$0.0000000001234']])('shows a price of %d as %s', (usd, text) => { expect(showPrice(usd)).toBe(text); });

test.each([[5_400_000, '1h 30m'], [3_600_000, '1h'], [1000, '1m']])('shows %d ms as %s', (ms, text) => { expect(showTime(ms)).toBe(text); });

test('a coin name cannot fake the alert, hide text, or fill the screen', () => {
  expect(cleanSymbol('MCAP HIT')).toBeNull();
  expect(cleanSymbol('mcap\u200b \n hit')).toBeNull();
  expect(cleanSymbol('WIF\0\u202e')).toBe('WIF');
  expect(cleanSymbol('a'.repeat(40))).toHaveLength(16);
  expect(cleanSymbol(' ')).toBeNull();
});
