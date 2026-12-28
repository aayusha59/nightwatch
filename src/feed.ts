// Setup asks this whether the Helius URL works, for single questions and for a live connection.
import { createHash } from 'node:crypto';
import { CHAINS } from './chains.ts';
import { Nodes, reason } from './net.ts';
import type { Settings } from './settings.ts';

const KNOWN_COIN = '9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump';

export interface FeedReport { feed: 'ok' | 'refused'; reason?: string; using: string }

export async function checkFeed(settings: Settings): Promise<FeedReport> {
  const using = createHash('sha256').update(settings.RPC_URLS ?? '').digest('hex').slice(0, 12); // lets setup see that its newest value is live
  try {
    const servers = CHAINS.solana.servers(settings);
    await CHAINS.solana.find(KNOWN_COIN, new Nodes('Solana', servers).call);
    const socket = new WebSocket((servers.own?.[0] ?? '').replace(/^http/, 'ws'));
    await new Promise<void>((open, fail) => {
      socket.addEventListener('open', () => open());
      socket.addEventListener('error', () => fail(new Error('the live connection was refused')));
      setTimeout(() => fail(new Error('the live connection timed out')), 8000);
    });
    socket.close();
    return { feed: 'ok', using };
  } catch (error) {
    return { feed: 'refused', reason: reason(error), using };
  }
}
