# Nightwatch

Sets off your iPhone's native alarm when a coin hits a market cap you choose. The ring comes from Apple's own Clock app, even while the phone is locked.

You control it with buttons in a Telegram bot. It runs on Cloudflare, so your PC can be off.

The bot watches up to 10 coins at once on Solana, Ethereum, Base, BNB Chain, Robinhood Chain, and HyperEVM. Every price comes from the coin's own pool on the chain, not from a price website.

<img src="docs/menu.png" width="289" alt="The bot's menu in Telegram. It lists two coins with their market cap, price, target, and time left. Each coin has a Turn off button. Below them are Add coin, Refresh, Test alarm, and All off.">

## How it works

1. You paste a coin's address into the bot and pick a target market cap.
2. A Cloudflare Worker finds the chain and the pool where the coin trades. It opens two live connections to that chain.
3. After each trade, the Worker multiplies the new price by the coin's supply to get the market cap.
4. When the market cap hits the target, the bot sends a Telegram message that starts with `MCAP HIT`.
5. That notification starts a shortcut on your iPhone. The shortcut starts a one-second timer in Apple's Clock app. When the timer ends, your iPhone's native alarm rings until you stop it.
6. The shortcut then tells the Worker that the phone rang. Until that happens, the bot repeats the alert every 30 seconds for up to 30 minutes.

The Worker also reads every pool every 10 seconds, or every 3 seconds while a chain has no live connection. If it cannot get a price for two minutes, the bot tells you which coin is affected.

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

## Buttons

Send `menu` to open the list of your coins. Green means that the alarm is on. Red means that it is off.

| Button | What it does |
| --- | --- |
| **Add coin** | Asks for an address. You can also paste an address or a link at any time. |
| A coin's name | Opens the coin, with its price, target, and time left |
| **Turn on** and **Turn off** | Switches the alarm and keeps the target |
| **Edit target** | Offers targets from -50% to 10x, or takes the one you type |
| **Expiry** | Turns the alarm off by itself after 1 to 48 hours |
| **Delete** | Removes the coin after you confirm |
| **Test alarm** | Rings your phone after 20 seconds |
| **Stop ringing** | Stops the alert |

A target above the current market cap rings on the way up. A target below it rings on the way down. An alarm turns itself off after it rings, and one tap turns it on again.

## Commands

You can type these messages instead of using the buttons:

| Message | What it does |
| --- | --- |
| A coin's address | Adds the coin and shows its market cap now |
| An address, then `5m 8h` | Adds the coin and turns its alarm on |
| `5m`, `500k`, or `$5,000,000` | Sets the target for the coin on screen and turns its alarm on |
| `5m 8h` | Does the same, then turns the alarm off after 8 hours |
| `8h` | Makes the alarm turn off 8 hours from now |
| `menu` or `status` | Shows your coins |
| `test` or `test 10` | Rings your phone after 20 seconds or 10 minutes |
| `stop` | Stops the ringing. When nothing is ringing, it turns every alarm off. |

If you have several coins and none is on screen, the bot asks which one you mean.

## Supported pools

| Chain | Pools |
| --- | --- |
| Solana | pump.fun curve, PumpSwap, Raydium V4, CPMM, and CLMM, and Orca Whirlpool |
| Ethereum | Uniswap V2, V3, and V4 |
| Base | Uniswap V2, V3, and V4, Aerodrome, and PancakeSwap V3 |
| BNB Chain | PancakeSwap V2, V3, and Infinity, and Uniswap V3 and V4 |
| Robinhood Chain | Uniswap V2, V3, and V4, and the exchanges that copy them |
| HyperEVM | Uniswap V2, V3, and V4, HyperSwap, Project X, Nest, Ramses, Hybra, and KittenSwap |

On the EVM chains, the bot also reads any other pool that works like Uniswap when it finds one in the coin's recent trades. To learn where a quiet coin trades, it asks GeckoTerminal for a list of pools. It never takes a price from there.

When a coin has several pools, the bot prefers the ones with recent trades and the most money. It refuses a pool that holds less than $1,000, because the price there is not reliable. That minimum does not apply to the pump.fun curve.

## Your own servers

Solana prices come through your Helius account. The other chains use free public servers, and the bot switches to another one when a server fails. To use your own server for a chain, store its URL as a secret:

```sh
npx wrangler secret put RPC_BASE
```

The names are `RPC_ETHEREUM`, `RPC_BASE`, `RPC_BSC`, `RPC_ROBINHOOD`, and `RPC_HYPEREVM`. The server must support WebSocket connections at the same URL.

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

`npm test` runs three suites. They run the Worker on your PC with a fake Telegram, so they never message your bot.

| Path | Contents |
| --- | --- |
| `src/index.mjs` | The Worker: the coin list, the alarms, and what each button does |
| `src/menu.mjs` | Every screen and button |
| `src/chains.mjs` | The list of chains, their exchanges, and their servers |
| `src/net.mjs` | Requests that move on when a server fails, and live connections |
| `src/market.mjs` | Finds and prices coins on Solana |
| `src/evm.mjs` | Finds and prices coins on the EVM chains |
| `src/solana.mjs` | Decodes Solana addresses and account data |
| `src/format.mjs` | Reads and writes amounts, prices, and times |
| `setup.mjs` | Guided setup and first deploy |
| `test/logic.mjs` | Tests every rule and button against fake chains |
| `test/prices.mjs` | Compares EVM prices with an outside index |
| `test/live.mjs` | Rings on real trades of real coins on every chain |
| `test/kit.mjs` | The fake servers that the suites share |
| `site/` | The website. `npm --prefix site run dev` shows it on your PC. |
