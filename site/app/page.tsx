import type { ReactNode } from "react"
import { Header } from "@/components/header"
import { Hero } from "@/components/hero"
import { Logo } from "@/components/logo"
import { Telegram } from "@/components/telegram"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Button } from "@/components/ui/button"
import { FeatureCard } from "@/components/ui/feature-card"
import { REPO, SECTIONS, SETUP } from "@/lib/links"
import { cn } from "@/lib/utils"

const CHAINS = ["Solana", "Ethereum", "Base", "BNB Chain", "Robinhood Chain", "HyperEVM"]

// Typical seconds from a trade's block to the bot, from test/live.mjs on December 28, 2026.
const DELAYS: [string, number][] = [["Base", 0.3], ["BNB Chain", 0.7], ["Robinhood Chain", 0.9]]

const STEPS = [
  { title: "Paste a coin", text: "Send the bot a coin's address. It finds the chain and the pool where the coin trades.", message: "0x4a1c...9e07" },
  { title: "Pick a market cap", text: "Tap a target, or type one. Add hours if you want the alarm to expire.", message: "75m 8h" },
  { title: "Go to sleep", text: "At your number, the bot's alert starts a shortcut on your iPhone, and the Clock app rings.", message: "MCAP HIT" },
]

const QUESTIONS = [
  {
    question: "Is it the iPhone's own alarm?",
    answer: "Yes. A shortcut on your iPhone starts a one-second timer in Apple's Clock app. When the timer ends, the phone rings with the timer sound you chose until you press Stop. It works while the phone is locked.",
  },
  {
    question: "Which coins can it watch?",
    answer: "Any coin on the six chains that trades in a pool the bot can read, such as pump.fun, Raydium, Uniswap, Aerodrome or PancakeSwap. You can watch up to 10 at once. It refuses pools that hold less than $1,000, because prices there aren't reliable.",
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
    question: "What do I need to run it?",
    answer: "An iPhone on iOS 27 with Telegram, a free Cloudflare account and a free Helius account. You use a PC once, for setup. After that it runs on Cloudflare and the PC can stay off.",
  },
]

function Heading({ children, className }: { children: ReactNode; className?: string }) {
  return <h2 className={cn("text-4xl font-semibold leading-[1.08] tracking-[-0.015em] md:text-5xl", className)}>{children}</h2>
}

export default function Home() {
  return (
    <>
      <Header />
      <main>
        <Hero />

        <section id="telegram" className="border-t bg-card/70">
          <div className="container grid items-center gap-12 py-20 md:py-28 lg:grid-cols-[minmax(0,1fr)_420px] lg:gap-20">
            <div>
              <Heading className="max-w-[13ch]">You run it from a Telegram chat</Heading>
              <p className="mt-6 max-w-[50ch] text-lg leading-relaxed text-muted-foreground">
                There&apos;s no app to install and no wallet to connect. Every coin shows its market cap, its target and whether its alarm is on, and one tap changes it.
              </p>
              <p className="mt-6 max-w-[50ch] text-lg leading-relaxed">This copy of the menu works. Open OWL and change its target.</p>
            </div>
            <div className="flex justify-center lg:justify-end">
              <Telegram />
            </div>
          </div>
        </section>

        <section id="features" className="border-t bg-background">
          <div className="container py-20 md:py-28">
            <Heading className="max-w-[17ch]">It reads the trades, not a price website</Heading>
            <div className="mt-12 grid gap-4 md:mt-16 lg:grid-cols-6">
              <FeatureCard className="lg:col-span-4" title="Prices come from the coin's own pool" description="The bot holds two live connections to each chain you use, and reads every pool again every 10 seconds in case both miss something.">
                <dl className="space-y-3">
                  {DELAYS.map(([chain, seconds]) => (
                    <div key={chain} className="grid items-center gap-x-4 gap-y-1 sm:grid-cols-[9rem_1fr]">
                      <dt className="text-muted-foreground">{chain}</dt>
                      <dd className="flex items-center gap-3 text-lg font-semibold">
                        <span aria-hidden className="h-9 rounded-lg bg-primary" style={{ width: `${seconds * 80}%` }} />
                        {seconds} s
                      </dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-5 text-sm text-muted-foreground">Typical time from a trade&apos;s block to the bot, measured on December 28, 2026.</p>
              </FeatureCard>
              <FeatureCard className="lg:col-span-2" title="Six chains" description="Up to 10 coins at once, on any mix of them.">
                <ul className="divide-y text-lg font-medium">
                  {CHAINS.map((chain) => (
                    <li key={chain} className="py-2.5 first:pt-0 last:pb-0">{chain}</li>
                  ))}
                </ul>
              </FeatureCard>
              <FeatureCard className="lg:col-span-2" title="Rings both ways" description="A target above the price rings on the way up. A target below it rings on the way down.">
                <svg viewBox="0 0 240 84" aria-hidden className="w-full" fill="none" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M0 22H112M128 66H240" strokeDasharray="5 6" className="stroke-alarm" />
                  <path d="M2 74 18 66 32 70 50 52 64 56 84 34 98 22" className="stroke-primary" />
                  <path d="M130 14 146 20 160 14 178 36 192 32 212 54 226 66" className="stroke-primary" />
                  <circle cx="98" cy="22" r="5" className="fill-alarm" />
                  <circle cx="226" cy="66" r="5" className="fill-alarm" />
                </svg>
              </FeatureCard>
              <FeatureCard className="lg:col-span-2" title="Expires when you say" description="Only care about tonight? The alarm turns itself off after the hours you pick.">
                <ul className="grid grid-cols-3 gap-2 text-center font-semibold">
                  {[1, 4, 8, 12, 24, 48].map((hours) => (
                    <li key={hours} className={cn("rounded-lg bg-muted py-2", hours === 8 && "bg-primary text-primary-foreground")}>{hours}h</li>
                  ))}
                </ul>
              </FeatureCard>
              <FeatureCard className="lg:col-span-2" title="Tries again" description="If your phone hasn't confirmed the ring, the alert repeats every 30 seconds for up to 30 minutes.">
                <div aria-hidden className="flex items-center gap-3">
                  {[0, 1, 2].map((at) => (
                    <span key={at} className="flex flex-1 items-center gap-3">
                      <span className={cn("size-3.5 shrink-0 rounded-full border-2", at === 2 ? "border-alarm bg-alarm" : "border-muted-foreground/60")} />
                      {at < 2 && <span className="flex-1 border-t-2 border-dashed" />}
                      {at === 2 && <span className="whitespace-nowrap font-semibold">Phone rang</span>}
                    </span>
                  ))}
                </div>
              </FeatureCard>
            </div>
          </div>
        </section>

        <section id="how-it-works" className="relative overflow-hidden border-t bg-card/70">
          <div className="container py-20 md:py-28">
            <Heading className="max-w-[16ch]">Two messages, then bed</Heading>
            <ol className="mt-12 grid gap-12 md:mt-16 md:grid-cols-3 md:gap-0">
              {STEPS.map(({ title, text, message }, i) => (
                <li key={title} className="relative md:pr-10">
                  {i < 2 && <span aria-hidden className="absolute left-14 right-0 top-7 hidden border-t-2 md:block" />}
                  <span className={cn("relative flex size-14 items-center justify-center rounded-full text-xl font-semibold", i === 2 ? "bg-alarm text-alarm-foreground" : "bg-primary text-primary-foreground")}>{i + 1}</span>
                  <p className={cn("mt-7 inline-block rounded-2xl px-4 py-2 font-medium", i === 2 ? "rounded-bl-md bg-[#182533]" : "rounded-br-md bg-[#2b5278]")}>{message}</p>
                  <h3 className="mt-5 text-2xl font-semibold">{title}</h3>
                  <p className="mt-2 max-w-[38ch] leading-relaxed text-muted-foreground">{text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="faq" className="border-t bg-background">
          <div className="container grid gap-8 py-20 md:py-28 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] lg:gap-16">
            <Heading>Questions</Heading>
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

        <section className="relative overflow-hidden border-t">
          <div className="night-grid" />
          <div className="container relative py-28 text-center md:py-40">
            <Heading className="lg:text-6xl">Get some sleep</Heading>
            <p className="mx-auto mt-6 max-w-[46ch] text-balance text-lg leading-relaxed text-muted-foreground">
              Run your own copy on free accounts. The setup guide covers the bot, the iPhone shortcut and the sound settings.
            </p>
            <div className="mt-9 flex flex-wrap justify-center gap-3">
              <Button size="lg" asChild>
                <a href={SETUP}>Open the setup guide</a>
              </Button>
              <Button size="lg" variant="outline" asChild>
                <a href={REPO}>View the code</a>
              </Button>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t bg-background">
        <div className="container flex flex-col items-start justify-between gap-6 py-10 md:flex-row md:items-center">
          <Logo />
          <nav aria-label="Footer" className="flex flex-wrap gap-x-7 text-sm text-muted-foreground">
            {[...SECTIONS, { href: REPO, label: "GitHub" }].map(({ href, label }) => (
              <a key={href} href={href} className="py-3 transition-colors hover:text-foreground">{label}</a>
            ))}
          </nav>
        </div>
      </footer>
    </>
  )
}
