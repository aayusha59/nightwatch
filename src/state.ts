// What is saved between restarts. The live bot already holds data in this shape, so a change here has to keep reading it.
import type { ChainId, Pool } from './chains.ts';

export interface Coin {
  id: number;
  chain: ChainId;
  address: string;
  symbol: string | null;
  pool: Pool | null; // null while it has to be found
  foundAt: number;
  target: number | null; // dollars, kept when the alarm is off so it can be turned on again
  alarm: Alarm | null; // null when off
}
export interface Alarm { above: boolean; expires?: number } // above: rings on the way up. expires: when to give up, in ms

export interface Ring { lines: string[]; tries: number; sentAt?: number; due: number } // no sentAt: a test that has not rung yet

export interface State {
  coins: Coin[];
  ring: Ring | null;
  focus: number | null; // id of the coin whose screen is open, so a typed number goes to it
  nextId: number;
}

export const empty = (): State => ({ coins: [], ring: null, focus: null, nextId: 1 });

// The newest price of a coin. Kept in memory only.
export interface Seen { price: number; cap: number; at: number }
