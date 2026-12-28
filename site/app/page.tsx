import type { ReactNode } from "react"
import { Ascii, MotionButton } from "@/components/ascii"
import { Demo } from "@/components/demo"
import { Header } from "@/components/header"
import { Telegram } from "@/components/telegram"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Button } from "@/components/ui/button"
import { REPO, SECTIONS, SETUP } from "@/lib/links"
import { cn } from "@/lib/utils"

const FACTS = [
  ["6", "chains, Solana and EVM"],
  ["10", "coins at once"],
  ["0.3 s", "to see a trade on Base"],
]

const STEPS = [
  { title: "Paste a coin", text: "Send the bot a coin's address. It finds the chain and the pool where the coin trades.", message: "0x020b...18b4" },
  { title: "Pick a market cap", text: "Tap a target, or type one. Add hours if you want the alarm to expire.", message: "75m 8h" },
  { title: "Go to sleep", text: "At your number, the bot's alert starts a shortcut on your iPhone, and the Clock app rings.", message: "MCAP HIT" },
]

// Typical seconds from a trade's block to the bot, from test/live.mjs on December 28, 2026.
const DELAYS = [["0.3 s", "Base"], ["0.7 s", "BNB Chain"], ["0.9 s", "Robinhood Chain"]]

const CHAINS = [
  ["Solana", "pump.fun, PumpSwap, Raydium and Orca"],
  ["Ethereum", "Uniswap V2, V3 and V4"],
  ["Base", "Uniswap, Aerodrome and PancakeSwap"],
  ["BNB Chain", "PancakeSwap and Uniswap"],
  ["Robinhood Chain", "Uniswap and the exchanges that copy it"],
  ["HyperEVM", "HyperSwap, Project X, KittenSwap and more"],
]

const WATCH = [
  ["Two live connections", "If one to a chain drops, the other keeps listening. Every pool is also read again every 10 seconds."],
  ["Rings both ways", "A target above the price rings on the way up. A target below it rings on the way down."],
  ["Tries again", "If your phone hasn't confirmed the ring, the alert repeats every 30 seconds for up to 30 minutes."],
  ["Expires when you say", "Only care about tonight? The alarm turns itself off after 1 to 48 hours."],
]

const PARTS = [
  ["Cloudflare", "Runs the bot, so your PC can stay off."],
  ["Helius", "Sends the live Solana trades."],
  ["Telegram", "Holds the menu and carries the alert."],
  ["iPhone on iOS 27", "A shortcut starts the ring in the Clock app."],
]

const QUESTIONS = [
  {
    question: "Is it the iPhone's own alarm?",
    answer: "Yes. A shortcut on your iPhone starts a one-second timer in Apple's Clock app. When the timer ends, the phone rings with the timer sound you chose until you press Stop. It works while the phone is locked.",
  },
  {
    question: "Which coins can it watch?",
    answer: "Any coin on the six chains that trades in a pool the bot can read. It refuses pools that hold less than $1,000, because prices there aren't reliable. Coins still on pump.fun's own curve are the exception.",
  },
  {
    question: "How fast is it?",
    answer: "The bot usually sees a trade on Base 0.3 seconds after its block. BNB Chain takes 0.7 seconds and Robinhood Chain 0.9. Telegram and the iPhone shortcut then add their own delay before the ring.",
  },
  {
    question: "Does it need my wallet?",
    answer: "No. It only reads public prices from the chain. You never connect a wallet, and it can't trade.",
  },
  {
    question: "What does it cost?",
    answer: "Nothing. The bot runs on a free Cloudflare account, and Solana prices come through a free Helius account. You use a PC once, for setup.",
  },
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
                <a href="#setup">Set it up</a>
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

        <section id="how-it-works" className="container pt-12 lg:pt-20">
          <div className="grid items-end gap-6 lg:grid-cols-2">
            <h2 className="text-[clamp(3.5rem,8.4vw,7.75rem)] leading-[0.9] tracking-[-0.045em] lg:pb-28">
              <span className="block">Paste.</span>
              <span className="block text-foreground/60">Pick.</span>
              <span className="block text-foreground/35">Sleep.</span>
            </h2>
            <Ascii scene="clock" className="h-[380px] w-full sm:h-[480px] lg:h-[640px]" />
          </div>
          <ol className="grid gap-4 lg:grid-cols-3">
            {STEPS.map(({ title, text, message }, i) => (
              <li key={title} className={"relative flex flex-col border border-foreground/25 p-8 pb-10 lg:p-10 lg:pb-12"}>
                <span className={cn("text-4xl tracking-[-0.03em]", i === 2 ? "text-alarm" : "text-watch")}>{i + 1}</span>
                <h3 className="mt-8 text-3xl tracking-[-0.03em] lg:text-4xl">{title}</h3>
                <p className="mb-8 mt-4 leading-relaxed text-muted-foreground">{text}</p>
                <p className={cn("mt-auto self-start rounded-2xl px-4 py-2 font-medium", i === 2 ? "rounded-bl-md bg-muted" : "rounded-br-md bg-foreground text-background")}>{message}</p>
                <span aria-hidden className={cn("absolute inset-x-0 bottom-0 h-1", i === 2 ? "bg-alarm" : "bg-watch")} />
              </li>
            ))}
          </ol>
        </section>

        <section id="telegram" className="overflow-hidden pt-28 lg:pt-44">
          <div className="container">
            <Heading soft="Hear it on your iPhone." className="text-center">Set it in Telegram.</Heading>
          </div>
          <Ascii scene="plane" className="h-[340px] sm:h-[460px] lg:h-[540px]" />
          <div className="container relative -mt-12 grid items-center gap-x-12 gap-y-10 sm:-mt-20 lg:-mt-28 lg:grid-cols-[1fr_420px_1fr]">
            <div className="order-2 lg:order-none">
              <h3 className="text-2xl tracking-[-0.02em]">One tap changes it</h3>
              <p className="mt-3 max-w-[36ch] leading-relaxed text-muted-foreground">There&apos;s no app to install. Each coin shows its market cap, its target and whether its alarm is on.</p>
            </div>
            <div className="flex justify-center">
              <Telegram />
            </div>
            <div className="order-1 lg:order-none">
              <h3 className="text-2xl tracking-[-0.02em]">This copy works</h3>
              <p className="mt-3 max-w-[36ch] leading-relaxed text-muted-foreground">Open $CASHCAT and change its target, or turn $MIHAO on. The prices are examples. The real bot has the same buttons.</p>
            </div>
          </div>
        </section>

        <section id="speed" className="container pt-28 lg:pt-44">
          <Heading soft="not a price website.">It reads the trades,</Heading>
          <Ascii scene="pool" className="mt-6 h-[300px] lg:h-[420px]" />
          <dl className="grid gap-4 sm:grid-cols-3 lg:gap-6">
            {DELAYS.map(([delay, chain]) => (
              <div key={chain} className="flex flex-col-reverse justify-end border p-8 lg:p-10">
                <dt className="mt-3 text-lg text-muted-foreground">{chain}</dt>
                <dd className="text-6xl tracking-[-0.045em] lg:text-7xl">{delay}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-6 max-w-[62ch] leading-relaxed text-muted-foreground">Typical time from a trade&apos;s block to the bot, measured on December 28, 2026. Prices come straight from the coin&apos;s own pool.</p>
        </section>

        <section id="chains" className="container pt-28 lg:pt-44">
          <div className="grid items-center gap-8 lg:grid-cols-[auto_1fr] lg:gap-16">
            <Ascii scene="links" className="aspect-square w-full max-w-[340px] lg:w-[460px] lg:max-w-none" />
            <div>
              <Heading soft="One night watch.">Six chains.</Heading>
              <Lead className="mt-8">Watch up to 10 coins at once, on any mix of them. Paste an address and the bot works out the rest.</Lead>
            </div>
          </div>
          <dl className="mt-14 grid gap-px border bg-border sm:grid-cols-2 lg:mt-20 lg:grid-cols-3">
            {CHAINS.map(([chain, pools]) => (
              <div key={chain} className="bg-background p-8">
                <dt className="text-2xl tracking-[-0.02em]">{chain}</dt>
                <dd className="mt-2 leading-relaxed text-muted-foreground">{pools}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="container pt-28 lg:pt-44">
          <Heading soft="never trading.">Always watching,</Heading>
          <Lead className="mt-8">It reads public prices and nothing else. There&apos;s no wallet to connect, so it can&apos;t touch your coins.</Lead>
          <div className="mt-14 grid gap-4 lg:mt-20 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
            <div className="relative flex min-h-[520px] flex-col overflow-hidden border p-8 lg:min-h-[420px] lg:p-12">
              <Ascii scene="owl" className="absolute inset-0" />
              <p className="relative">
                <span className="block text-8xl tracking-[-0.05em]">0</span>
                <span className="mt-3 block text-lg text-muted-foreground">wallets connected</span>
              </p>
            </div>
            <dl className="grid gap-px border bg-border">
              {WATCH.map(([title, text]) => (
                <div key={title} className="bg-background px-8 py-6">
                  <dt className="text-xl tracking-[-0.015em]">{title}</dt>
                  <dd className="mt-1.5 leading-relaxed text-muted-foreground">{text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section id="setup" className="relative mt-28 overflow-hidden lg:mt-44">
          <div className="container relative z-20 py-12 lg:py-20">
            <Heading soft="On free accounts.">Run your own.</Heading>
            <Lead className="mt-8 max-w-[38ch]">You use a PC once, for setup. After that the bot runs in the cloud, day and night.</Lead>
            <dl className="mt-12 grid max-w-2xl gap-x-10 gap-y-8 sm:grid-cols-2">
              {PARTS.map(([part, job]) => (
                <div key={part}>
                  <dt className="text-xl tracking-[-0.015em]">{part}</dt>
                  <dd className="mt-1.5 max-w-[30ch] leading-relaxed text-muted-foreground">{job}</dd>
                </div>
              ))}
            </dl>
            <Button size="lg" className="mt-12" asChild>
              <a href={SETUP}>Open the setup guide</a>
            </Button>
          </div>
          <div aria-hidden className="absolute inset-0 z-10 hidden bg-gradient-to-r from-background/90 from-40% to-transparent to-60% lg:block" />
          <Ascii scene="lighthouse" className="h-[440px] lg:absolute lg:inset-0 lg:h-auto" />
        </section>

        <section id="faq" className="paper">
          <div className="container grid gap-10 py-24 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16 lg:py-32">
            <Heading className="lg:text-7xl">Questions</Heading>
            <Accordion type="single" collapsible defaultValue={QUESTIONS[0].question} className="border-t">
              {QUESTIONS.map(({ question, answer }) => (
                <AccordionItem key={question} value={question}>
                  <AccordionTrigger>{question}</AccordionTrigger>
                  <AccordionContent>{answer}</AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </div>
        </section>

        <section className="container py-24 lg:py-32">
          <div className="relative overflow-hidden border border-foreground/70 lg:min-h-[640px]">
            <div className="relative z-10 p-8 sm:p-12 lg:max-w-[50%] lg:p-16 lg:py-28">
              <h2 className="text-5xl leading-none tracking-[-0.04em] lg:text-7xl">Get some sleep</h2>
              <Lead className="mt-6 max-w-[36ch]">Set a number and put the phone down. If it hits, you&apos;ll hear about it.</Lead>
              <div className="mt-10 flex flex-wrap gap-3">
                <Button size="lg" asChild>
                  <a href={SETUP}>Open the setup guide</a>
                </Button>
                <Button size="lg" variant="outline" asChild>
                  <a href={REPO}>View the code</a>
                </Button>
              </div>
            </div>
            <Ascii scene="sleeper" className="h-[340px] sm:h-[460px] lg:absolute lg:inset-y-0 lg:right-0 lg:h-auto lg:w-[56%]" />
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
