// The addresses that Telegram, the iPhone shortcut, and setup call.
import express, { type ErrorRequestHandler, type Express, type RequestHandler, type Response } from 'express';
import type { FeedReport } from './feed.ts';
import { reason } from './net.ts';
import type { Settings } from './settings.ts';
import { Update } from './telegram.ts';

// What the bot does with a request. The Watcher in watcher.ts is the real one.
export interface Bot {
  typed(text: string): Promise<void>;
  tapped(tapId: string, messageId: number, action: string): Promise<void>;
  rang(): Promise<void>;
}

export function createApp({ HOOK_SECRET, RANG_SECRET, CHAT_ID }: Pick<Settings, 'HOOK_SECRET' | 'RANG_SECRET' | 'CHAT_ID'>, bot: () => Bot, checkFeed: () => Promise<FeedReport>): Express {
  const app = express().disable('x-powered-by').disable('etag').enable('case sensitive routing');
  const say = (response: Response, text: string, status = 200) => response.status(status).type('text/plain').send(text);
  const isOwner = (chat: { id: number } | undefined) => chat !== undefined && String(chat.id) === CHAT_ID;

  // A wrong secret looks like any address that does not exist.
  const fromTelegram: RequestHandler = (request, _response, next) => next(HOOK_SECRET && request.get('x-telegram-bot-api-secret-token') === HOOK_SECRET ? undefined : 'route');
  const withSecret: RequestHandler<{ secret: string }> = (request, _response, next) => next(RANG_SECRET && request.params.secret === RANG_SECRET ? undefined : 'route');

  // Not express.json(), which first loads tables for every character set. That counts towards the 10 ms that Cloudflare's free plan allows.
  app.post('/telegram', fromTelegram, express.raw({ type: () => true, limit: '1mb' }), async (request, response) => {
    const { data: update, error } = Update.safeParse(String(request.body));
    if (error) console.log('unreadable update from Telegram:', error.message); // answered all the same, because Telegram repeats an update until it is accepted
    const { message, callback_query: tap } = update ?? {};
    if (message?.text && isOwner(message.chat)) await bot().typed(message.text.trim());
    if (tap?.data && tap.message && isOwner(tap.message.chat)) await bot().tapped(tap.id, tap.message.message_id, tap.data);
    say(response, 'ok');
  });

  app.all('/rang/:secret', withSecret, async (_request, response) => {
    await bot().rang();
    say(response, 'ok');
  });

  app.all('/hello/:secret', withSecret, async (_request, response) => { response.json(await checkFeed()); });

  app.use((_request, response) => { say(response, 'not found', 404); });

  // Express would otherwise answer with the error's own text.
  const failed: ErrorRequestHandler = (error, _request, response, next) => {
    if (response.headersSent) return next(error);
    const status = Number(error?.status) || 500;
    if (status >= 500) console.log('request failed:', reason(error));
    say(response, status < 500 ? 'bad request' : 'error', status);
  };
  app.use(failed);
  return app;
}
