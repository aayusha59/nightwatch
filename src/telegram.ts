// Everything that is said to Telegram, and what Telegram sends back.
import * as z from 'zod';
import { reason } from './net.ts';
import type { Settings } from './settings.ts';

const Chat = z.object({ id: z.number() });

function parsed(text: string, context: z.RefinementCtx): unknown {
  try { return JSON.parse(text); } catch { context.addIssue('not JSON'); return z.NEVER; }
}

// Only the parts of an update that the bot uses. https://core.telegram.org/bots/api#update
export const Update = z.string().transform(parsed).pipe(z.object({
  message: z.object({ chat: Chat, text: z.string().optional() }).optional(),
  callback_query: z.object({ id: z.string(), data: z.string().optional(), message: z.object({ chat: Chat, message_id: z.number() }).optional() }).optional(),
}));
Update.safeParse('{}'); // Zod prepares a schema on first use. This makes it part of the Worker's start, which has a time limit of its own

const Reply = z.object({ ok: z.boolean(), description: z.string().default(''), result: z.unknown() });
export type Reply = z.infer<typeof Reply>;
export type Telegram = (method: string, body?: object) => Promise<Reply>;

export const SentMessage = z.object({ message_id: z.number() });
export const WebhookInfo = z.object({ url: z.string().min(1) });

// Never throws, because an alarm has to carry on when one message fails.
export const telegramFor = ({ TELEGRAM_API, BOT_TOKEN }: Settings): Telegram => async (method, body = {}) => {
  try {
    const response = await fetch(`${TELEGRAM_API}/bot${BOT_TOKEN}/${method}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
    });
    return Reply.parse(await response.json());
  } catch (error) {
    return { ok: false, description: reason(error), result: undefined };
  }
};
