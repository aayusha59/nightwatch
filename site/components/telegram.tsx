"use client"

import { type ReactNode, useState } from "react"
import { Mark } from "@/components/logo"
import { cn } from "@/lib/utils"

type Coin = { id: string; name: string; chain: string; address: string; price: number; supply: number; target: number; on: boolean; hours?: number }
type Screen = { at: "home" | "add" | "test" } | { at: "coin" | "targets" | "expiry"; id: string }
type Key = { label: string; press: () => void; tone?: "red" | "green" | "blue" }

const COINS: Coin[] = [
  { id: "owl", name: "OWL", chain: "Solana", address: "8Kf3...pump", price: 0.003318, supply: 1e9, target: 5e6, on: true, hours: 8 },
  { id: "moth", name: "MOTH", chain: "Base", address: "0x4a1c...9e07", price: 0.0005021, supply: 1e11, target: 7.5e7, on: false },
]
const TARGETS: [string, number][] = [["+10%", 1.1], ["+25%", 1.25], ["+50%", 1.5], ["2x", 2], ["5x", 5], ["10x", 10], ["-10%", 0.9], ["-25%", 0.75], ["-50%", 0.5]]
const HOURS = [1, 4, 8, 12, 24, 48]
const TONES = { red: "bg-[#9a4038] hover:bg-[#a94a41]", green: "bg-[#2f7a4b] hover:bg-[#368955]", blue: "bg-[#2a6b8b] hover:bg-[#317a9e]" }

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

const Light = ({ on }: { on: boolean }) => <span role="img" aria-label={on ? "On" : "Off"} className={cn("mr-1.5 inline-block size-3 shrink-0 rounded-full", on ? "bg-[#31c95a]" : "bg-[#e5453b]")} />

function Money({ coin }: { coin: Coin }) {
  return (
    <>
      Market cap <b>{usd(capOf(coin))}</b>, price ${Number(coin.price.toPrecision(4))}
    </>
  )
}

function Plan({ coin }: { coin: Coin }) {
  const goal = `${usd(coin.target)} (${away(coin)})`
  if (!coin.on) return <>Alarm off. Target {goal}</>
  return (
    <>
      Rings when it {coin.target > capOf(coin) ? "reaches" : "falls to"} {goal}
      {coin.hours && (
        <>
          <br />
          Turns off in {coin.hours}h
        </>
      )}
    </>
  )
}

/** A working copy of the bot's menu. The words and buttons match src/menu.mjs, except Help, which this copy leaves out. */
export function Telegram() {
  const [coins, setCoins] = useState(COINS)
  const [screen, setScreen] = useState<Screen>({ at: "home" })

  const home: Key = { label: "Back", press: () => setScreen({ at: "home" }) }
  const change = (id: string, next: Partial<Coin>) => setCoins((all) => all.map((coin) => (coin.id === id ? { ...coin, ...next } : coin)))
  const flip = (coin: Coin): Key =>
    coin.on
      ? { label: "Turn off", tone: "red", press: () => change(coin.id, { on: false, hours: undefined }) }
      : { label: "Turn on", tone: "green", press: () => change(coin.id, { on: true }) }
  const refresh: Key = { label: "Refresh", press: () => setCoins((all) => all.map((coin) => ({ ...coin, price: coin.price * (0.99 + Math.random() * 0.02) }))) }

  function view(): { body: ReactNode; keys: Key[][] } {
    const coin = "id" in screen ? coins.find(({ id }) => id === screen.id)! : undefined
    const on = coins.filter((c) => c.on).length
    if (!coin) {
      if (screen.at === "add") return { body: <p>Paste the coin&apos;s address, or a link that contains it.</p>, keys: [[home]] }
      if (screen.at === "test") return { body: <p>Lock your phone now. I will ring it in 20 seconds.</p>, keys: [[{ label: "Cancel the test", tone: "red", press: home.press }, { label: "Your coins", press: home.press }]] }
      return {
        body: (
          <>
            <p className="flex flex-wrap items-center gap-x-4">
              <b>Your coins</b>
              <span><Light on />{on} on</span>
              <span><Light on={false} />{coins.length - on} off</span>
            </p>
            {coins.map((c) => (
              <p key={c.id}>
                <Light on={c.on} />
                <b>{c.name}</b> on {c.chain}
                <br />
                <Money coin={c} />
                <br />
                <Plan coin={c} />
              </p>
            ))}
          </>
        ),
        keys: [
          ...coins.map((c) => [{ label: c.name, press: () => setScreen({ at: "coin", id: c.id }) }, flip(c)]),
          [{ label: "Add coin", tone: "blue", press: () => setScreen({ at: "add" }) }, refresh],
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
            <p><b>{coin.name}</b> on {coin.chain}<br /><Money coin={coin} /></p>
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
        body: <p><b>{coin.name}</b> on {coin.chain}<br />Turn this alarm off by itself after how long?</p>,
        keys: [...chunk(HOURS, 3).map((row) => row.map((hours) => ({ label: `${hours}h`, press: pick({ hours }) }))), [{ label: "Never", press: pick({ hours: undefined }) }, back]],
      }
    return {
      body: (
        <p>
          <Light on={coin.on} />
          <b>{coin.name}</b> on {coin.chain}
          <br />
          <span className="font-mono text-sm text-white/60">{coin.address}</span>
          <br />
          <Money coin={coin} />
          <br />
          <Plan coin={coin} />
          {coin.on && <><br />Watching every trade live</>}
        </p>
      ),
      keys: [[flip(coin), refresh], [{ label: "Edit target", press: open("targets") }, ...(coin.on ? [{ label: "Expiry", press: open("expiry") }] : [])], [home]],
    }
  }

  const { body, keys } = view()
  return (
    <div className="flex min-h-[540px] w-full max-w-[420px] flex-col rounded-3xl border border-white/10 bg-[#0e1621] p-3 text-[15px] leading-[1.5] text-white sm:p-4">
      <div className="mb-auto flex items-center gap-3 px-1 pb-4">
        <Mark className="size-10" />
        <p className="leading-tight">
          <b>Nightwatch</b>
          <br />
          <span className="text-sm text-white/60">bot</span>
        </p>
      </div>
      <div className="space-y-4 rounded-2xl rounded-b-md bg-[#182533] px-4 py-3.5" aria-live="polite">
        {body}
      </div>
      <div className="mt-1.5 grid gap-1.5">
        {keys.map((row, i) => (
          <div key={i} className="grid auto-cols-fr grid-flow-col gap-1.5">
            {row.map(({ label, press, tone }) => (
              <button key={label} type="button" onClick={press} className={cn("min-h-11 rounded-lg px-1.5 text-sm font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-white", tone ? TONES[tone] : "bg-[#22303f] hover:bg-[#2b3c4e]")}>
                {label}
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
