# Nightwatch setup

Nightwatch rings your iPhone's native alarm, from Apple's Clock app, when a coin hits your market cap.

You do this once. After that, you control everything from your Telegram bot, and your PC can be off.

You need an iPhone on iOS 27, Telegram on that iPhone, and free accounts at Cloudflare and Helius.

## 1. Make the Telegram bot

1. In Telegram, open **@BotFather** and send `/newbot`.
2. Pick any name, then a username that ends in `bot`.
3. BotFather gives you a token. Treat it like a password. You paste it once, in step 2, and nowhere else.

## 2. Put the alarm online

1. Create a free account at cloudflare.com. This runs the alarm while your PC is off.
2. Create a free account at helius.dev and copy your **mainnet RPC URL**. This supplies the live Solana prices, because Solana's own free feed blocks Cloudflare. The other chains need no account. Treat the URL like a password too.
3. On your PC, open a terminal in the project folder and run:

   ```powershell
   node setup.mjs
   ```

4. Follow the prompts. It opens Cloudflare for you to sign in, asks for the bot token, gives you a link that opens your bot (tap **Start** there), and asks for the Helius URL. What you paste stays hidden.
5. When it finishes, the bot sends you a private web address that contains `/rang/`. You paste it into the shortcut in step 3.

## 3. Make the iPhone shortcut

1. Open **Shortcuts** and create a new shortcut called `Nightwatch`.
2. Tap **Edit**, then **Automation**, and choose the notification trigger ("When I receive a notification from"). Pick **Telegram**.
3. Add a filter so the message must contain `MCAP HIT`.
4. Tap the arrow on the trigger and check that **Enabled** is on.
5. Tap the **Info** button, then **Privacy**, and turn **Allow Running When Locked** on.
6. Add these two actions, in this order:
   1. **Start Timer**, set to 1 second. This rings the native alarm in Apple's Clock app.
   2. **Get Contents of URL**, with the `/rang/` address from the bot. This tells the bot your phone rang, so it stops messaging.

## 4. Make sure it can wake you

- **Volume.** In Settings, open Sounds & Haptics, then Alarms and Timers. Turn off **Match Ringtone Volume** and turn the volume up.
- **Timer sound.** In Clock, open Timers and pick a loud **Sound**, such as Radar. Do not leave it on Stop Playing.
- **Telegram.** Do not mute the bot. Do not require Face ID for Telegram. Keep its notification previews on.
- **Sleep Focus.** Allow Telegram in it.

## 5. Test it

1. Quit Telegram on your PC, and turn on Sleep Focus on the phone.
2. Send `test` to the bot from your iPhone, then lock the phone. The bot waits 20 seconds before it rings.
3. The phone should ring once, and the bot should say your phone confirmed the alarm.
4. Do this about 10 times, including once after the phone has been locked for an hour.

After an iPhone restarts, unlock it once before you go to sleep.

## Using it

Send `menu` to the bot. Tap **Add coin**, paste the coin's address, and pick a target. The [README](README.md#buttons) explains every button and command.

Always compare the market cap the bot shows with the one you normally look at. If they do not match, do not rely on the alarm for that coin.
