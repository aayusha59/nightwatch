# Nightwatch

Rings your iPhone when a Solana coin hits a market cap you choose. You control it by texting a Telegram bot. It runs on Cloudflare, so your PC can be off.

The bot reads the price from the coin's own pool on Solana. It does not use a price website.

```text
You:  <coin address>
Bot:  Market cap now: $3.318M (PumpSwap).
      What market cap should wake you? For example 5m or 500k, or 5m 8h to give up after 8 hours. The alarm is off until you send one.

You:  5m 8h
Bot:  The alarm is on. Market cap now: $3.318M (PumpSwap).
      I will wake you when it reaches $5M.
      It turns off in 8h if that has not happened.
```

## How it works

1. You send the bot a coin address and a target market cap.
2. A Cloudflare Worker finds the coin's pool and opens a live connection to it through Helius.
3. Each time the pool changes, the Worker multiplies the price by the coin's supply to get the market cap.
4. When the market cap hits the target, the bot sends a Telegram message that starts with `MCAP HIT`.
5. That notification starts a shortcut on your iPhone. The shortcut runs a one-second Clock timer, which is the alarm you hear.
6. The shortcut then tells the Worker that the phone rang. Until that happens, the bot repeats the alert every 30 seconds for up to 30 minutes.

The Worker also reads the pool every 10 seconds, in case the live connection drops. If it cannot get a price for a minute, the bot tells you.

## Requirements

You need the following:

- An iPhone on iOS 27 with Telegram installed
- A free Cloudflare account
- A free Helius account
- Node.js 22.19 or later on the PC that you use for setup

## Set it up

Follow the [setup guide](SETUP.md). It covers the Telegram bot, the iPhone shortcut, and the sound settings. The guide asks you to run this command:

```sh
npm run setup
```

## Commands

Send these messages to your bot:

| Message | What it does |
| --- | --- |
| A coin address | Shows the coin's market cap now and turns off any alarm that is on |
| `5m`, `500k`, or `$5,000,000` | Turns the alarm on for that market cap |
| `5m 8h` | Turns the alarm on, then off again after 8 hours |
| `8h` | Makes the current alarm turn off 8 hours from now |
| `status` | Shows the target, the market cap now, and the time left |
| `test` | Rings your phone after 20 seconds |
| `test 10` | Rings your phone after 10 minutes |
| `stop` | Turns the alarm off |

A target above the current market cap rings on the way up. A target below it rings on the way down. An alarm turns itself off after it rings.

## Supported pools

The bot reads these pools when the coin is paired with SOL, USDC, USDT, or USD1:

- pump.fun curve
- PumpSwap
- Raydium V4, CPMM, and CLMM
- Orca Whirlpool

When a coin has several pools, the bot uses the one that holds the most SOL or dollar coins. It refuses a pool that holds less than $1,000 of them, because the price there is not reliable. That minimum does not apply to the pump.fun curve.

## Secrets

Setup stores your bot token and Helius URL as Cloudflare secrets. It does not write them to this folder. The bot ignores every Telegram account except the one that you connect during setup.

Keep the shortcut's `/rang/` address private. Anyone who has it can silence an alarm that is ringing.

## Development

Install the dependencies, run the tests, and deploy your changes with these commands:

```sh
npm ci
npm test
npx wrangler deploy
```

`npm test` runs two suites. Both run the Worker on your PC and use a fake Telegram, so they never message your bot.

| Path | Contents |
| --- | --- |
| `src/index.mjs` | The Worker: bot commands, live connections, and the alarm |
| `src/market.mjs` | Finds a coin's pool and works out its market cap |
| `src/solana.mjs` | Decodes Solana addresses and account data |
| `setup.mjs` | Guided setup and first deploy |
| `test/logic.mjs` | Tests every alarm rule against a fake Solana |
| `test/live.mjs` | Tests real coins on Solana |
| `test/kit.mjs` | The fake servers that both suites share |
