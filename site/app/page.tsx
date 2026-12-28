import type { ReactNode } from "react"
import { Ascii, MotionButton } from "@/components/ascii"
import { Demo } from "@/components/demo"
import { Header } from "@/components/header"
import { Telegram } from "@/components/telegram"
import { Button } from "@/components/ui/button"
import { REPO, SECTIONS } from "@/lib/links"
import { cn } from "@/lib/utils"

const FACTS = [
  ["6", "chains, Solana and EVM"],
  ["10", "coins at once"],
  ["$0", "to run, on free accounts"],
]

const STEPS = [
  ["Paste a coin", "Send the bot a coin's address. It finds the chain and the pool where the coin trades."],
  ["Pick a market cap", "Tap a target, or type one. Add hours if you want the alarm to expire."],
  ["Go to sleep", "At your number, the bot's alert starts a shortcut on your iPhone, and the Clock app rings."],
]

const CHAINS = [
  ["Solana", "pump.fun, PumpSwap, Raydium and Orca"],
  ["Ethereum", "Uniswap V2, V3 and V4"],
  ["Base", "Uniswap, Aerodrome and PancakeSwap"],
  ["BNB Chain", "PancakeSwap and Uniswap"],
  ["Robinhood Chain", "Uniswap and the exchanges that copy it"],
  ["HyperEVM", "HyperSwap, Project X, KittenSwap and more"],
]

const WATCH = [
  ["Rings both ways", "A target above the price rings on the way up. A target below it rings on the way down."],
  ["Tries again", "If your phone hasn't confirmed the ring, the alert repeats every 30 seconds for up to 30 minutes."],
  ["Tells you if it can't see", "If a coin has no price for two minutes, the bot messages you, and again when the price is back."],
]

function Heading({ children, soft, className }: { children: ReactNode; soft?: ReactNode; className?: string }) {
  return (
    <h2 className={cn("text-[clamp(2.75rem,7.4vw,6.75rem)] leading-[0.95] tracking-[-0.045em]", className)}>
      {children}
      {soft && <span className="block text-soft">{soft}</span>}
    </h2>
  )
}

const Lead = ({ children, className }: { children: ReactNode; className?: string }) => <p className={cn("max-w-[46ch] text-lg leading-relaxed text-muted-foreground lg:text-xl lg:leading-relaxed", className)}>{children}</p>

export default function Home() {
  return (
    <>
      <Header />
      <main>
        <section id="top" className="relative flex min-h-svh flex-col overflow-hidden">
          <Ascii scene="city" className="absolute inset-0" />
          <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-background from-50% to-transparent to-65% md:from-0% md:to-25%" />
          <MotionButton className="absolute bottom-6 right-6 z-10 lg:bottom-10 lg:right-12" />
          <div className="container relative flex flex-1 flex-col justify-end pb-12 pt-32 md:justify-center">
            <h1 className="text-[clamp(2.9rem,7.4vw,6.75rem)] leading-[0.95] tracking-[-0.045em]">
              Set your alarm <span className="block">for a market cap</span>
            </h1>
            <p className="mt-7 max-w-[44ch] text-lg leading-relaxed text-white/75 lg:text-xl lg:leading-relaxed">
              Nightwatch follows your coins while you sleep. When one hits your number, your iPhone&apos;s native alarm goes off.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <Button size="lg" asChild>
                <a href="#demo">Watch it ring</a>
              </Button>
              <Button size="lg" variant="outline" asChild>
                <a href="#how-it-works">How it works</a>
              </Button>
            </div>
          </div>
          <dl className="container relative flex gap-8 pb-10 pr-20 sm:gap-14 lg:gap-20 lg:pb-12">
            {FACTS.map(([value, label]) => (
              <div key={label} className="flex flex-col-reverse justify-end gap-1.5">
                <dt className="max-w-[16ch] text-sm leading-snug text-white/70 sm:max-w-none">{label}</dt>
                <dd className="whitespace-nowrap text-3xl tracking-[-0.03em] lg:text-4xl">{value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="container py-24 lg:py-32">
          <div className="mb-14 grid items-end gap-8 lg:mb-24 lg:grid-cols-12">
            <Heading soft="Watch it ring." className="lg:col-span-8">Drag the line.</Heading>
            <Lead className="lg:col-span-4 lg:pb-3">Your target works like a limit order. The phone rings where the price crosses it.</Lead>
          </div>
          <Demo />
        </section>

        <section id="how-it-works" className="container grid items-center gap-x-16 gap-y-14 pt-12 lg:grid-cols-[1fr_420px] lg:pt-20">
          <div>
            <h2 className="text-[clamp(3.5rem,8.4vw,7.75rem)] leading-[0.9] tracking-[-0.045em]">
              <span className="block">Paste.</span>
              <span className="block text-foreground/60">Pick.</span>
              <span className="block text-foreground/35">Sleep.</span>
            </h2>
            <ol className="mt-12 max-w-xl border-t lg:mt-16">
              {STEPS.map(([title, text], i) => (
                <li key={title} className="flex gap-6 border-b py-5">
                  <span className={cn("w-4 text-xl", i === 2 ? "text-alarm" : "text-watch")}>{i + 1}</span>
                  <div>
                    <h3 className="text-xl tracking-[-0.015em]">{title}</h3>
                    <p className="mt-1.5 leading-relaxed text-muted-foreground">{text}</p>
                  </div>
                </li>
              ))}
            </ol>
            <p className="mt-6 max-w-xl text-sm leading-relaxed text-muted-foreground">You need an iPhone on iOS 27, Telegram, and free Cloudflare and Helius accounts.</p>
          </div>
          <div className="mx-auto w-full max-w-[420px]">
            <Telegram />
            <p className="mt-4 text-center text-sm text-muted-foreground">Try the buttons. The prices are examples.</p>
          </div>
        </section>

        <section id="chains" className="container pt-28 lg:pt-40">
          <div className="grid items-center gap-8 lg:grid-cols-[auto_1fr] lg:gap-16">
            <Ascii scene="links" className="aspect-square w-full max-w-[300px] lg:w-[400px] lg:max-w-none" />
            <div>
              <Heading soft="One night watch.">Six chains.</Heading>
              <Lead className="mt-8">It reads the trades on each chain, not a price website. Watch up to 10 coins at once, on any mix of them.</Lead>
            </div>
          </div>
          <dl className="mt-10 grid gap-px border bg-border sm:grid-cols-2 lg:grid-cols-3">
            {CHAINS.map(([chain, pools]) => (
              <div key={chain} className="bg-background p-6 lg:p-8">
                <dt className="text-2xl tracking-[-0.02em]">{chain}</dt>
                <dd className="mt-2 leading-relaxed text-muted-foreground">{pools}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="container grid items-center gap-x-16 gap-y-10 py-28 lg:grid-cols-2 lg:py-40">
          <Ascii scene="owl" className="h-[380px] lg:h-[600px]" />
          <div>
            <Heading soft="never trading." className="lg:text-7xl">Always watching,</Heading>
            <Lead className="mt-6">It only reads public prices. There&apos;s no wallet to connect, so it can&apos;t touch your coins.</Lead>
            <dl className="mt-10 border-t">
              {WATCH.map(([title, text]) => (
                <div key={title} className="border-b py-5">
                  <dt className="text-xl tracking-[-0.015em]">{title}</dt>
                  <dd className="mt-1.5 leading-relaxed text-muted-foreground">{text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      </main>

      <footer>
        <Ascii scene="dawn" className="h-[260px] sm:h-[340px] lg:h-[440px]" />
        <div className="container flex flex-col items-start justify-between gap-6 pb-12 pt-6 lg:flex-row lg:items-center">
          <p className="text-xl tracking-[-0.02em]">Nightwatch</p>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-7 text-muted-foreground">
            {[...SECTIONS, { href: REPO, label: "GitHub" }].map(({ href, label }) => (
              <a key={href} href={href} className="rounded py-3 text-sm outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">{label}</a>
            ))}
          </nav>
        </div>
      </footer>
    </>
  )
}
