// What the Worker is configured with. Setup stores the secrets, and the tests shorten the waits.
import * as z from 'zod';

const ms = (usual: number) => z.coerce.number().positive().catch(usual);

const Settings = z.object({
  // Missing until setup has stored them, and nothing answers without them.
  BOT_TOKEN: z.string().optional(),
  CHAT_ID: z.string().optional(), // the only Telegram account the bot listens to
  HOOK_SECRET: z.string().optional(), // Telegram sends it with every update
  RANG_SECRET: z.string().optional(), // part of the address that the iPhone shortcut opens

  // One or more addresses each, your own servers for a chain.
  RPC_URLS: z.string().optional(),
  RPC_ETHEREUM: z.string().optional(),
  RPC_BASE: z.string().optional(),
  RPC_BSC: z.string().optional(),
  RPC_ROBINHOOD: z.string().optional(),
  RPC_HYPEREVM: z.string().optional(),
  SOLANA_BACKUP: z.string().default('wss://solana-rpc.publicnode.com'),
  TELEGRAM_API: z.string().default('https://api.telegram.org'),

  RETRY_MS: ms(30_000), // shorter than this, a slow notification turns into several rings
  TEST_DELAY_MS: ms(20_000), // time to lock the phone: an open chat shows no notification
  OUTAGE_MS: ms(120_000), // how long without a price before the user is told
  SEARCH_MS: ms(3_600_000), // how often to check that trading has not moved to another pool
});
export type Settings = z.infer<typeof Settings>;

export const readSettings = (env: unknown): Settings => Settings.parse(env);
