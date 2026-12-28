"use client"

import { type ReactNode, useState } from "react"
import Image, { type StaticImageData } from "next/image"
import cashcat from "@/images/coins/cashcat.webp"
import mihao from "@/images/coins/mihao.webp"
import { cn } from "@/lib/utils"

type Coin = { id: string; name: string; picture: StaticImageData; chain: string; address: string; price: number; supply: number; target: number; on: boolean; hours?: number }
type Screen = { at: "home" | "add" | "test" } | { at: "coin" | "targets" | "expiry"; id: string }
type Key = { label: string; press: () => void; strong?: boolean }

const COINS: Coin[] = [
  { id: "cashcat", name: "$CASHCAT", picture: cashcat, chain: "Robinhood Chain", address: "0x020b...18b4", price: 0.05029, supply: 1e9, target: 7.5e7, on: true, hours: 8 },
  { id: "mihao", name: "$MIHAO", picture: mihao, chain: "Solana", address: "4Cxj...pump", price: 0.003252, supply: 1e9, target: 5e6, on: false },
]
const TARGETS: [string, number][] = [["+10%", 1.1], ["+25%", 1.25], ["+50%", 1.5], ["2x", 2], ["5x", 5], ["10x", 10], ["-10%", 0.9], ["-25%", 0.75], ["-50%", 0.5]]
const HOURS = [1, 4, 8, 12, 24, 48]

const capOf = (coin: Coin) => coin.price * coin.supply
const chunk = <T,>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size))

function usd(value: number) {
  const [unit, suffix] = value >= 1e9 ? [1e9, "B"] : value >= 1e6 ? [1e6, "M"] : [1e3, "K"]
  return `$${Number((value / Number(unit)).toPrecision(4))}${suffix}`
}

function away(coin: Coin) {
  const percent = (coin.target / capOf(coin) - 1) * 100
  return percent >= 900 ? `${Math.round(percent / 100 + 1)}x` : `${percent < 0 ? "" : "+"}${percent.toFixed(Math.abs(percent) < 10 ? 1 : 0)}%`
}

function Light({ on }: { on: boolean }) {
  return <span role="img" aria-label={on ? "On" : "Off"} className={cn("inline-block size-2 shrink-0 rounded-full", on ? "bg-foreground ring-4 ring-foreground/20" : "ring-1 ring-inset ring-muted-foreground")} />
}

function Head({ coin }: { coin: Coin }) {
  return (
    <div className="flex items-center gap-3">
      <Image src={coin.picture} alt="" className={cn("size-12 rounded-full transition", !coin.on && "opacity-50 grayscale")} />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2.5 text-lg font-medium leading-tight">
          {coin.name} <Light on={coin.on} />
        </p>
        <p className="text-sm text-muted-foreground">{coin.chain}</p>
      </div>
      <div className="text-right tabular-nums">
        <p className="text-lg font-medium leading-tight"><span className="sr-only">Market cap </span>{usd(capOf(coin))}</p>
        <p className="text-sm text-muted-foreground"><span className="sr-only">Price </span>${Number(coin.price.toPrecision(4))}</p>
      </div>
    </div>
  )
}

function Plan({ coin }: { coin: Coin }) {
  const goal = `${usd(coin.target)} (${away(coin)})`
  return (
    <p className="mt-3 flex flex-wrap justify-between gap-x-3 text-sm text-muted-foreground">
      <span>{coin.on ? `Rings when it ${coin.target > capOf(coin) ? "reaches" : "falls to"} ${goal}` : `Alarm off. Target ${goal}`}</span>
      {coin.on && coin.hours && <span>Turns off in {coin.hours}h</span>}
    </p>
  )
}

/** A working copy of the bot's menu. Its buttons match src/menu.mjs, except Help, which this copy leaves out. */
export function Telegram() {
  const [coins, setCoins] = useState(COINS)
  const [screen, setScreen] = useState<Screen>({ at: "home" })

  const home: Key = { label: "Back", press: () => setScreen({ at: "home" }) }
  const change = (id: string, next: Partial<Coin>) => setCoins((all) => all.map((coin) => (coin.id === id ? { ...coin, ...next } : coin)))
  const flip = (coin: Coin): Key =>
    coin.on
      ? { label: "Turn off", press: () => change(coin.id, { on: false, hours: undefined }) }
      : { label: "Turn on", strong: true, press: () => change(coin.id, { on: true }) }
  const refresh: Key = { label: "Refresh", press: () => setCoins((all) => all.map((coin) => ({ ...coin, price: coin.price * (0.99 + Math.random() * 0.02) }))) }

  function view(): { body: ReactNode; keys: Key[][] } {
    const coin = "id" in screen ? coins.find(({ id }) => id === screen.id)! : undefined
    const on = coins.filter((c) => c.on).length
    if (!coin) {
      if (screen.at === "add") return { body: <p>Paste the coin&apos;s address, or a link that contains it.</p>, keys: [[home]] }
      if (screen.at === "test") return { body: <p>Lock your phone now. I will ring it in 20 seconds.</p>, keys: [[{ label: "Cancel the test", strong: true, press: home.press }, { label: "Your coins", press: home.press }]] }
      return {
        body: (
          <>
            <p className="flex justify-between text-sm text-muted-foreground">
              <span>Your coins</span>
              <span>{on} on, {coins.length - on} off</span>
            </p>
            {coins.map((c) => (
              <div key={c.id} className="border-t border-white/[0.08] pt-4">
                <Head coin={c} />
                <Plan coin={c} />
              </div>
            ))}
          </>
        ),
        keys: [
          ...coins.map((c) => [{ label: c.name, press: () => setScreen({ at: "coin", id: c.id }) }, flip(c)]),
          [{ label: "Add coin", press: () => setScreen({ at: "add" }) }, refresh],
          [{ label: "Test alarm", press: () => setScreen({ at: "test" }) }, { label: "All off", press: () => setCoins((all) => all.map((c) => ({ ...c, on: false, hours: undefined }))) }],
        ],
      }
    }

    const open = (at: "coin" | "targets" | "expiry") => () => setScreen({ at, id: coin.id })
    const back: Key = { label: "Back", press: open("coin") }
    const pick = (next: Partial<Coin>) => () => {
      change(coin.id, next)
      setScreen({ at: "coin", id: coin.id })
    }
    if (screen.at === "targets")
      return {
        body: (
          <>
            <Head coin={coin} />
            <p>What market cap should wake you? Pick one, or type it, such as 5m or 500k. Add hours to make it expire, such as 5m 8h.</p>
          </>
        ),
        keys: [
          ...chunk(TARGETS.map(([label, times]) => [label, Number((capOf(coin) * times).toPrecision(4))] as const), 3).map((row) => row.map(([label, target]) => ({ label: `${label} ${usd(target)}`, press: pick({ target, on: true }) }))),
          [back],
        ],
      }
    if (screen.at === "expiry")
      return {
        body: (
          <>
            <Head coin={coin} />
            <p>Turn this alarm off by itself after how long?</p>
          </>
        ),
        keys: [...chunk(HOURS, 3).map((row) => row.map((hours) => ({ label: `${hours}h`, press: pick({ hours }) }))), [{ label: "Never", press: pick({ hours: undefined }) }, back]],
      }
    return {
      body: (
        <div>
          <Head coin={coin} />
          <Plan coin={coin} />
          <p className="mt-4 flex flex-wrap justify-between gap-x-3 border-t border-white/[0.08] pt-4 text-sm text-muted-foreground">
            <span className="font-mono">{coin.address}</span>
            {coin.on && <span>Watching every trade live</span>}
          </p>
        </div>
      ),
      keys: [[flip(coin), refresh], [{ label: "Edit target", press: open("targets") }, ...(coin.on ? [{ label: "Expiry", press: open("expiry") }] : [])], [home]],
    }
  }

  const { body, keys } = view()
  return (
    <div className="flex min-h-[560px] w-full max-w-[420px] flex-col rounded-3xl border bg-background p-3 leading-normal">
      <p className="mb-auto px-4 pb-5 pt-2 leading-tight">
        <span className="font-medium">Nightwatch</span>
        <br />
        <span className="text-sm text-muted-foreground">bot</span>
      </p>
      <div className="space-y-4 rounded-2xl rounded-b-md bg-white/[0.05] p-4" aria-live="polite">
        {body}
      </div>
      <div className="mt-1.5 grid gap-1.5">
        {keys.map((row, i) => (
          <div key={i} className="grid auto-cols-fr grid-flow-col gap-1.5">
            {row.map(({ label, press, strong }) => (
              <button
                key={label}
                type="button"
                onClick={press}
                className={cn(
                  "min-h-12 rounded-md px-1.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-white",
                  i === keys.length - 1 && "first:rounded-bl-2xl last:rounded-br-2xl",
                  strong ? "bg-foreground text-background hover:bg-foreground/85" : "bg-white/[0.08] hover:bg-white/[0.14]",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
