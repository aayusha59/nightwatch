"use client"

import { useEffect, useRef, useState } from "react"
import * as Slider from "@radix-ui/react-slider"
import { GripVertical, RotateCcw } from "lucide-react"
import { Phone } from "@/components/phone"
import { Button } from "@/components/ui/button"
import { useNight } from "@/components/use-night"
import { across, capAt, clockAt, down, HIGHEST, hitAt, lineTo, LOWEST, millions, MORNING } from "@/lib/night"
import { cn } from "@/lib/utils"

const TAG = 40 // height of the target's tag, in pixels

export function Demo() {
  const { night, play, stop, setTarget } = useNight()
  const [inView, setInView] = useState(false)
  const card = useRef<HTMLDivElement>(null)
  const dragged = useRef(false)
  const { phase, step, target } = night, ringing = phase === "ringing"

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.35 })
    observer.observe(card.current!)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (inView && !dragged.current) play()
  }, [inView])

  const story = {
    watching: `Your alarm is set for ${millions(target)}.`,
    ringing: `It hit ${millions(target)} at ${clockAt(hitAt(target))} AM.`,
    awake: `You got up at ${clockAt(hitAt(target))} AM. By 7:00 it was back at ${millions(capAt(MORNING))}.`,
  }[phase]

  return (
    <div ref={card} id="demo" className="grid scroll-mt-28 border bg-background lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="flex min-w-0 flex-col p-6 lg:p-12">
        <div className="flex items-start justify-between gap-4">
          <p className="pt-2 text-muted-foreground">OWL on Solana</p>
          <Button size="sm" variant="outline" onClick={play}>
            <RotateCcw /> Replay
          </Button>
        </div>
        <p className="mt-2 text-6xl tracking-[-0.04em] lg:text-7xl">${capAt(step).toFixed(2)}M</p>
        <p aria-live="polite" className={cn("mt-3 min-h-14 text-lg sm:min-h-7", ringing ? "text-alarm" : "text-muted-foreground")}>
          {story}
        </p>

        <div className="relative mt-8 min-h-[270px] flex-1 lg:min-h-[320px]">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Example market cap over one night" className="absolute inset-0 size-full overflow-visible">
            <path d={lineTo(MORNING)} fill="none" vectorEffect="non-scaling-stroke" strokeWidth="2" strokeLinejoin="round" className="stroke-muted-foreground/30" />
            <path d={`${lineTo(step)}V100H0Z`} className="fill-petal/10" />
            <path d={lineTo(step)} fill="none" vectorEffect="non-scaling-stroke" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" className="stroke-petal" />
          </svg>
          <div aria-hidden className="absolute inset-x-0 border-t-2 border-dashed border-alarm/80" style={{ top: `${down(target)}%` }} />
          <div aria-hidden className={cn("absolute -ml-2 -mt-2 size-4 rounded-full ring-4", ringing ? "bg-alarm ring-alarm/30" : "bg-petal ring-petal/30")} style={{ left: `${across(step)}%`, top: `${down(capAt(step))}%` }} />
          {/* Half a tag of extra room at each end keeps the tag's middle exactly on the dashed line. */}
          <Slider.Root
            orientation="vertical"
            min={LOWEST}
            max={HIGHEST}
            step={0.1}
            value={[target]}
            onValueChange={([value]) => {
              dragged.current = true
              setTarget(value)
            }}
            className="pointer-events-none absolute left-0 w-28"
            style={{ top: `calc(${down(HIGHEST)}% - ${TAG / 2}px)`, bottom: `calc(${100 - down(LOWEST)}% - ${TAG / 2}px)` }}
          >
            <Slider.Track className="h-full" />
            <Slider.Thumb
              aria-label="Target market cap"
              aria-valuetext={millions(target)}
              className="pointer-events-auto flex w-28 cursor-ns-resize touch-none select-none items-center gap-1 rounded-full bg-alarm pl-2.5 text-base font-medium text-black outline-none focus-visible:ring-4 focus-visible:ring-white"
              style={{ height: TAG }}
            >
              <GripVertical aria-hidden className="size-4 opacity-60" />
              {millions(target)}
            </Slider.Thumb>
          </Slider.Root>
        </div>

        <div className="mt-4 flex justify-between gap-4 whitespace-nowrap text-sm text-muted-foreground">
          <span>11:50 PM</span>
          <span>Example prices</span>
          <span>7:00 AM</span>
        </div>
      </div>
      <div className="flex justify-center px-6 pb-10 lg:-my-10 lg:items-center lg:pb-0 lg:pr-12">
        <Phone night={night} onStop={stop} />
      </div>
    </div>
  )
}
