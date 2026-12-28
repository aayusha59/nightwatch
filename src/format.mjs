// Reads what the user types and writes what they see.

// An Error whose message is written for the user.
export class Refusal extends Error {}

// "5m", "500k", "1.2b", "$5,000,000" to a number of dollars, or null.
export function parseUsd(text) {
  const m = /^\$?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d*\.?\d+)([kmb]?)$/i.exec(text);
  const usd = m && Number(m[1].replaceAll(',', '')) * { k: 1e3, m: 1e6, b: 1e9, '': 1 }[m[2].toLowerCase()];
  return usd || null;
}

export function showUsd(usd) {
  const [unit, suffix] = [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K'], [1, '']].find(([size]) => usd >= size) ?? [1, ''];
  return `$${Number((usd / unit).toPrecision(4))}${suffix}`;
}

// Coin prices run from thousands of dollars to 0.0000000001, so never fall back to 1e-10 notation.
export function showPrice(usd) {
  if (usd >= 1000) return `$${Math.round(usd).toLocaleString('en-US')}`;
  if (usd >= 1) return `$${usd.toFixed(2)}`;
  const places = Math.min(20, 3 - Math.floor(Math.log10(usd)));
  return `$${usd.toFixed(places).replace(/0+$/, '')}`;
}

// Coin names are written by strangers. Keeps them short and stops one from faking the alert text.
export function cleanSymbol(symbol) {
  const plain = [...(symbol ?? '').replace(/[\p{C}\p{Z}]+/gu, ' ').trim()].slice(0, 16).join('');
  return /mcap\s*hit/i.test(plain) ? null : plain || null;
}

export function showTime(ms) {
  const minutes = Math.max(1, Math.round(ms / 60_000)), h = Math.floor(minutes / 60), m = minutes % 60;
  return [h && `${h}h`, m && `${m}m`].filter(Boolean).join(' ');
}
