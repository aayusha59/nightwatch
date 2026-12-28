// Every chain the bot can watch, all behind the same few functions.
import type { Address } from 'viem';
import * as evm from './evm.ts';
import type { EvmChain, EvmFacts, EvmPool } from './evm.ts';
import * as solana from './market.ts';
import type { SolanaFacts, SolanaPool } from './market.ts';
import type { Ask, Call, Servers } from './net.ts';
import type { Settings } from './settings.ts';
import { isAddress } from './solana.ts';

// Lists of fee sizes that pools are created with. PancakeSwap uses 2500 where Uniswap uses 3000.
const FEES = [100, 500, 3000, 10000], CAKE_FEES = [100, 500, 2500, 10000], SPACINGS = [1, 10, 50, 100, 200];

// Addresses are lower case, the way nodes return them.
export const EVM = {
  ethereum: {
    name: 'Ethereum', index: 'eth',
    wrapped: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2',
    stables: { '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48': 6, '0xdac17f958d2ee523a2206206994597c13d831ec7': 6, '0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d': 18 },
    usd: { kind: 'v3', at: '0x88e6a0c2ddd26feeb64f039a2c41296fcb3f5640', flip: true, decimals: 18, quoteDecimals: 6 },
    factories: [{ type: 'v2', at: '0x5c69bee701ef814a2b6a3edd4b1652cb9cc5aa6f' }, { type: 'fee', at: '0x1f98431c8ad98523631ae4a59f267346ea31f984', sizes: FEES }],
    v4: { manager: '0x000000000004444c5dc75cb358380d2e3de08a90', view: '0x7ffe42c4a5deea5b0fec41c94c136cf115597227', positions: '0xbd216513d74c8cf14cf4747e6aaa6420ff64ee9e' },
    calls: ['https://mainnet.gateway.tenderly.co', 'https://eth.drpc.org', 'https://ethereum-rpc.publicnode.com', 'https://eth.api.pocket.network'],
    reach: { url: 'https://ethereum-rpc.publicnode.com', spans: [9000] },
    live: ['wss://eth.drpc.org', 'wss://mainnet.gateway.tenderly.co', 'wss://ethereum-rpc.publicnode.com'],
  },
  base: {
    name: 'Base', index: 'base',
    wrapped: '0x4200000000000000000000000000000000000006',
    stables: { '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913': 6, '0xfde4c96c8593536e31f229ea8f37b2ada2699bb2': 6 },
    usd: { kind: 'v3', at: '0xd0b53d9277642d899df5c87a3966a349a798f224', flip: false, decimals: 18, quoteDecimals: 6 },
    factories: [
      { type: 'v2', at: '0x8909dc15e40173ff4699343b6eb8132c65e18ec6' }, { type: 'fee', at: '0x33128a8fc17869897dce68ed026d694621f6fdfd', sizes: FEES },
      { type: 'stable', at: '0x420dd381b31aef6683db6b902084cb0ffece40da' }, { type: 'spacing', at: '0x9cb220581b91b0c83223012fe69688b92ad07a76', sizes: SPACINGS },
      { type: 'spacing', at: '0x5e7bb104d84c7cb9b682aac2f3d509f5f406809a', sizes: SPACINGS }, { type: 'fee', at: '0x0bfbcf9fa4f9c56b0f40a671ad40e0805a091865', sizes: CAKE_FEES },
    ],
    v4: { manager: '0x498581ff718922c3f8e6a244956af099b2652b2b', view: '0xa3c0c9b65bad0b08107aa264b0f3db444b867a71', positions: '0x7c5f5a4bbd8fd63184577525326123b519429bdc' },
    calls: ['https://base.drpc.org', 'https://base.gateway.tenderly.co', 'https://base.public.blockpi.network/v1/rpc/public', 'https://base.api.pocket.network'],
    reach: { url: 'https://base-rpc.publicnode.com', spans: [40_000] },
    live: ['wss://base.drpc.org', 'wss://base.gateway.tenderly.co', 'wss://base-rpc.publicnode.com', 'wss://base-rpc.blockreq.com/v1/rpc/public'],
  },
  bsc: {
    name: 'BNB Chain', index: 'bsc',
    wrapped: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',
    stables: { '0x55d398326f99059ff775485246999027b3197955': 18, '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d': 18, '0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d': 18 },
    usd: { kind: 'v3', at: '0x172fcd41e0913e95784454622d1c3724f546f849', flip: true, decimals: 18, quoteDecimals: 18 },
    factories: [{ type: 'v2', at: '0xca143ce32fe78f1f7019d7d551a6402fc5350c73' }, { type: 'fee', at: '0x0bfbcf9fa4f9c56b0f40a671ad40e0805a091865', sizes: CAKE_FEES }, { type: 'fee', at: '0xdb1d10011ad0ff90774d0c6bb92e5c5c8b4461f7', sizes: FEES }],
    v4: { manager: '0x28e2ea090877bf75740558f6bfb36a5ffee9e9df', view: '0xd13dd3d6e93f276fafc9db9e6bb47c1180aee0c4', positions: '0x7a4a5c919ae2541aed11041a1aeee68f1287f95b' },
    infinity: '0xa0ffb9c1ce1fe56963b0321b32e7a0302114058b', infinityVault: '0x238a358808379702088667322f80ac48bad5e6c4',
    calls: ['https://bsc-dataseed.bnbchain.org', 'https://rpc-bsc.48.club', 'https://bsc-dataseed1.defibit.io', 'https://bsc.api.pocket.network', 'https://bsc.drpc.org'],
    reach: { url: 'https://bsc-rpc.publicnode.com', spans: [9000] },
    live: ['wss://bsc.drpc.org', 'wss://bsc-rpc.publicnode.com', 'wss://bsc-rpc.blockreq.com/v1/rpc/public'],
  },
  robinhood: {
    name: 'Robinhood Chain', index: 'robinhood',
    wrapped: '0x0bd7d308f8e1639fab988df18a8011f41eacad73',
    stables: { '0x5fc5360d0400a0fd4f2af552add042d716f1d168': 6 },
    usd: { kind: 'v3', at: '0x52e65b17fb6e5ba00ed806f37afcd2daa50271ca', flip: false, decimals: 18, quoteDecimals: 6 },
    factories: [
      { type: 'v2', at: '0x8bceaa40b9acdfaedf85adf4ff01f5ad6517937f' }, { type: 'fee', at: '0x1f7d7550b1b028f7571e69a784071f0205fd2efa', sizes: FEES },
      { type: 'spacing', at: '0xc63d7338c178e805c544b8f897066bd3bbcbe136', sizes: SPACINGS }, { type: 'spacing', at: '0xe0c4ceb92d08ca985bb70fe0a22feb121a9854a8', sizes: SPACINGS },
    ],
    v4: { manager: '0x8366a39cc670b4001a1121b8f6a443a643e40951', view: '0xf3334192d15450cdd385c8b70e03f9a6bd9e673b', positions: '0x58daec3116aae6d93017baaea7749052e8a04fa7' },
    calls: ['https://robinhood.drpc.org', 'https://robinhood-rpc.publicnode.com', 'https://robinhood.api.pocket.network', 'https://rpc.mainnet.chain.robinhood.com'],
    reach: { url: 'https://rpc.mainnet.chain.robinhood.com', spans: [20_000, 9_000_000] },
    live: ['wss://robinhood.drpc.org', 'wss://robinhood-rpc.publicnode.com'],
  },
  hyperevm: {
    name: 'HyperEVM', index: 'hyperevm',
    wrapped: '0x5555555555555555555555555555555555555555',
    stables: { '0xb88339cb7199b77e23db6e890353e22632ba630f': 6, '0xb8ce59fc3717ada4c02eadf9682a9e934f625ebb': 6 },
    usd: { kind: 'v3', at: '0x6c9a33e3b592c0d65b3ba59355d5be0d38259285', flip: false, decimals: 18, quoteDecimals: 6 },
    factories: [
      { type: 'v2', at: '0x89e5db8b5aa49aa85ac63f691524311aeb649eba' }, { type: 'fee', at: '0xf0db7b58379503491d857db50ac9ece64c653918', sizes: FEES },
      { type: 'fee', at: '0xff7b3e8c00e57ea31477c32a5b52a58eea47b072', sizes: FEES }, { type: 'fee', at: '0xb1c0fa0b789320044a6f623cfe5ebda9562602e3', sizes: FEES },
      { type: 'spacing', at: '0x07e60782535752be279929e2dffdd136db2e6b45', sizes: [1, 5, 10, 50, 100] }, { type: 'algebra', at: '0xf77bd082c627aa54591cf2f2eaa811fd1ab3b1f3' }, { type: 'algebra', at: '0x5f95e92c338e6453111fc55ee66d4aafcce661a7' },
      { type: 'spacing', at: '0x32b9da73215255d50d84feb51540b75acc1324c2', sizes: [1, 10, 50, 100, 200] },
    ],
    v4: { manager: '0x12d4fd9c5dedd00ab8a0bce2cf0167bbf94b6b1f', view: '0x1656326235cb9e34cb58cade53ae30789ab32a1a', positions: '0x0d7ab5b3db668128aff6f70c4ebc71d7d4da9bf9' },
    calls: ['https://hyperliquid.drpc.org', 'https://rpc.hyperliquid.xyz/evm', 'https://hyperliquid-json-rpc.stakely.io', 'https://rpc.hypurrscan.io'],
    reach: { url: 'https://rpc.hyperliquid.xyz/evm', spans: [990] },
    live: ['wss://hyperliquid.drpc.org'],
  },
} satisfies Record<string, EvmChain>;

export type ChainId = 'solana' | keyof typeof EVM;
export type Pool = SolanaPool | EvmPool;
export type Facts = SolanaFacts | EvmFacts; // what was read along with the last price, enough to price the next trade

// A coin's pool and facts always come from its own chain, so each chain only ever sees its own kind.
interface Chain {
  name: string;
  unsubscribe: string;
  servers(settings: Settings): Servers;
  // Whether there is a coin or a pool at an address. Solana has no need for it, because no other chain writes addresses its way.
  isHere?(address: string, call: Call): Promise<boolean>;
  find(address: string, call: Call, known?: Pool | null): Promise<{ address: string; symbol: string | null; pool: Pool } | null>;
  // Null where the pool is gone.
  read(coins: { address: string; pool: Pool }[], call: Call): Promise<(Facts & { price: number } | null)[]>;
  subscriptions(pool: Pool): Ask[];
  // Dollars per coin after a live update to subscription number i, or null.
  priceAfter(pool: Pool, facts: Facts, i: number, update: unknown): number | null;
  // The facts, without going back in time.
  newer(old: Facts | null | undefined, facts: Facts): Facts;
}

// Pasting is hidden during setup, so the same URL can arrive twice in a row with nothing between.
const listed = (urls: string | undefined) => (urls ? [...new Set(urls.match(/(?:http|ws)s?:\/\/.+?(?=(?:http|ws)s?:\/\/|[\s,]|$)/g))] : undefined);

function evmChain(chain: EvmChain, own: (settings: Settings) => string | undefined): Chain {
  return {
    name: chain.name,
    unsubscribe: 'eth_unsubscribe',
    servers: (settings) => { const mine = listed(own(settings)); return { ...(mine && { own: mine }), calls: chain.calls, live: mine ?? chain.live }; },
    isHere: (address: Address, call) => evm.isHere(address, call),
    find: (address: Address, call, known?: EvmPool | null) => evm.findCoin(chain, address, call, known),
    read: (coins: { address: Address; pool: EvmPool }[], call) => evm.readCoins(chain, coins, call),
    subscriptions: (pool: EvmPool) => evm.subscriptions(chain, pool),
    priceAfter: (pool: EvmPool, facts: EvmFacts, _i, update) => evm.priceAfter(pool, facts, update),
    newer: (_old, facts) => facts,
  };
}

export const CHAINS: Record<ChainId, Chain> = {
  solana: {
    name: 'Solana',
    unsubscribe: 'accountUnsubscribe',
    // The live connections use two different companies, so one of them failing does not stop both.
    servers: (settings) => { const own = listed(settings.RPC_URLS) ?? []; return { own, live: [...own, settings.SOLANA_BACKUP] }; },
    find: solana.findCoin,
    read: solana.readCoins,
    subscriptions: solana.subscriptions,
    priceAfter: solana.priceAfter,
    newer: solana.newer,
  },
  ethereum: evmChain(EVM.ethereum, (settings) => settings.RPC_ETHEREUM),
  base: evmChain(EVM.base, (settings) => settings.RPC_BASE),
  bsc: evmChain(EVM.bsc, (settings) => settings.RPC_BSC),
  robinhood: evmChain(EVM.robinhood, (settings) => settings.RPC_ROBINHOOD),
  hyperevm: evmChain(EVM.hyperevm, (settings) => settings.RPC_HYPEREVM),
};
export const CHAIN_IDS = Object.keys(CHAINS) as ChainId[];
export const EVM_IDS = Object.keys(EVM) as (keyof typeof EVM)[];
export const isChainId = (id: string | undefined): id is ChainId => id !== undefined && Object.hasOwn(CHAINS, id);

export interface Found { raw: string; address: string; chains: ChainId[] } // raw: as it was typed, chains: where it could be

// The first coin address in a message, which may be a link. Null if there is none.
export function findAddress(text: string): Found | null {
  const evmAddress = text.match(/0x[0-9a-fA-F]{40}(?![0-9a-zA-Z])/)?.[0];
  if (evmAddress) return { raw: evmAddress, address: evmAddress.toLowerCase(), chains: EVM_IDS };
  const raw = text.match(/[1-9A-HJ-NP-Za-km-z]{32,44}/g)?.find(isAddress);
  return raw ? { raw, address: raw, chains: ['solana'] } : null;
}
