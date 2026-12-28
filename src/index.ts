// Where Cloudflare starts: web requests go to the Express app, and a timer checks on the Watcher every minute.
import { httpServerHandler } from 'cloudflare:node';
import { env } from 'cloudflare:workers';
import { createApp } from './app.ts';
import { checkFeed } from './feed.ts';
import { reason } from './net.ts';
import { readSettings } from './settings.ts';
import { telegramFor } from './telegram.ts';
import type { Env } from './watcher.ts';

export { Watcher } from './watcher.ts';

const PORT = 3000; // only a name inside the Worker, nothing listens on it outside
const settings = readSettings(env);

// Runs in Europe, close to Telegram's servers. Only the first call ever made decides this.
const watcher = () => { const { WATCHER } = env as Env; return WATCHER.get(WATCHER.idFromName('main'), { locationHint: 'weur' }); };

createApp(settings, watcher, () => checkFeed(settings)).listen(PORT);

export default {
  ...httpServerHandler({ port: PORT }),

  async scheduled(event) {
    try {
      await watcher().check();
    } catch (error) {
      if (new Date(event.scheduledTime).getUTCMinutes() % 30 === 0) await telegramFor(settings)('sendMessage', { chat_id: settings.CHAT_ID, text: `The watcher is down, so your alarms will not work right now. (${reason(error)})` });
    }
  },
} satisfies ExportedHandler;
