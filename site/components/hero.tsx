"use client"

import { useEffect, useRef, useState } from "react"
import * as Slider from "@radix-ui/react-slider"
import { GripVertical } from "lucide-react"
import { Phone } from "@/components/phone"
import { Button } from "@/components/ui/button"
import { LightRays } from "@/components/ui/light-rays"
import { useNight } from "@/components/use-night"
import { across, capAt, clockAt, down, HIGHEST, hitAt, lineTo, LOWEST, millions, MORNING } from "@/lib/night"
import { cn } from "@/lib/utils"

const MOONLIGHT = "#89cff0", ALARM = "#ffa23d"
const TAG = 40 // height of the target's tag, in pixels

export function Hero() {
  const { night, play, stop, setTarget } = useNight()
  const [inView, setInView] = useState(false)
  const demo = useRef<HTMLDivElement>(null)
  const started = useRef(false)
  const { phase, step, target } = night, ringing = phase === "ringing"

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.35 })
    observer.observe(demo.current!)
    return () => observer.disconnect()
  }, [])

  const start = () => {
    started.current = true
    play()
  }
  useEffect(() => {
    if (inView && !started.current) start()
  }, [inView])

  const story = {
    watching: `Your alarm is set for ${millions(target)}.`,
    ringing: `It hit ${millions(target)} at ${clockAt(hitAt(target))} AM.`,
    awake: `You got up at ${clockAt(hitAt(target))} AM. By 7:00 it was back at ${millions(capAt(MORNING))}.`,
  }[phase]

  return (
    <section id="top" className="relative pb-20 pt-36 md:pb-28 md:pt-44">
      <LightRays color={ringing && inView ? ALARM : MOONLIGHT} />
      <div className="night-grid -z-10" />

      <div className="container text-center">
        <h1 className="mx-auto max-w-[14ch] text-[2.75rem] font-semibold leading-[1.04] tracking-[-0.02em] sm:text-6xl lg:text-7xl">Set your alarm for a market cap</h1>
        <p className="mx-auto mt-6 max-w-[52ch] text-balance text-lg leading-relaxed text-muted-foreground md:text-xl">
          Nightwatch follows your coins on Solana and EVM chains while you sleep. When one hits your number, your iPhone&apos;s native alarm goes off.
        </p>
        <div className="mt-9 flex flex-wrap justify-center gap-3">
          <Button
            size="lg"
            onClick={() => {
              demo.current?.scrollIntoView({ block: "center" })
              start()
            }}
          >
            Watch it ring
          </Button>
          <Button size="lg" variant="outline" asChild>
            <a href="#how-it-works">How it works</a>
          </Button>
        </div>
      </div>

      <div ref={demo} className="container mt-16 md:mt-24">
        <div className="mx-auto grid max-w-5xl rounded-3xl border bg-card/85 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="flex min-w-0 flex-col p-5 sm:p-8">
            <p className="text-muted-foreground">OWL on Solana</p>
            <p className="mt-1 text-5xl font-semibold tracking-[-0.02em] [font-stretch:114%] sm:text-6xl">${capAt(step).toFixed(2)}M</p>
            <p aria-live="polite" className={cn("mt-3 min-h-14 text-lg sm:min-h-7", ringing ? "text-alarm" : "text-muted-foreground")}>
              {story}
            </p>

            <div className="relative mt-6 min-h-[270px] flex-1 lg:min-h-[320px]">
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Example market cap over one night" className="absolute inset-0 size-full overflow-visible">
                <path d={lineTo(MORNING)} fill="none" vectorEffect="non-scaling-stroke" strokeWidth="2" strokeLinejoin="round" className="stroke-muted-foreground/30" />
                <path d={`${lineTo(step)}V100H0Z`} className="fill-primary/10" />
                <path d={lineTo(step)} fill="none" vectorEffect="non-scaling-stroke" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" className="stroke-primary" />
              </svg>
              <div aria-hidden className="absolute inset-x-0 border-t-2 border-dashed border-alarm/80" style={{ top: `${down(target)}%` }} />
              <div aria-hidden className={cn("absolute -ml-2 -mt-2 size-4 rounded-full ring-4", ringing ? "bg-alarm ring-alarm/30" : "bg-primary ring-primary/30")} style={{ left: `${across(step)}%`, top: `${down(capAt(step))}%` }} />
              {/* Half a tag of extra room at each end keeps the tag's middle exactly on the dashed line. */}
              <Slider.Root
                orientation="vertical"
                min={LOWEST}
                max={HIGHEST}
                step={0.1}
                value={[target]}
                onValueChange={([value]) => {
                  started.current = true
                  setTarget(value)
                }}
                className="pointer-events-none absolute left-0 w-28"
                style={{ top: `calc(${down(HIGHEST)}% - ${TAG / 2}px)`, bottom: `calc(${100 - down(LOWEST)}% - ${TAG / 2}px)` }}
              >
                <Slider.Track className="h-full" />
                <Slider.Thumb
                  aria-label="Target market cap"
                  aria-valuetext={millions(target)}
                  className="pointer-events-auto flex w-28 cursor-ns-resize touch-none select-none items-center gap-1 rounded-full bg-alarm pl-2.5 text-base font-semibold text-alarm-foreground outline-none focus-visible:ring-4 focus-visible:ring-white"
                  style={{ height: TAG }}
                >
                  <GripVertical aria-hidden className="size-4 opacity-60" />
                  {millions(target)}
                </Slider.Thumb>
              </Slider.Root>
            </div>

            <div className="mt-4 flex justify-between gap-4 whitespace-nowrap text-sm text-muted-foreground">
              <span>11:50 PM</span>
              <span>
                <span className="hidden sm:inline">Drag the target. </span>Example prices
              </span>
              <span>7:00 AM</span>
            </div>
          </div>
          <div className="flex justify-center px-5 pb-8 lg:-mt-14 lg:items-start lg:pr-8">
            <Phone night={night} onStop={stop} />
          </div>
        </div>
      </div>
    </section>
  )
}
