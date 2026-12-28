"use client"

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import Image from "next/image"
import * as Slider from "@radix-ui/react-slider"
import { GripVertical, RotateCcw } from "lucide-react"
import { Ascii } from "@/components/ascii"
import { Button } from "@/components/ui/button"
import { useNight } from "@/components/use-night"
import { CHART, nightScene } from "@/lib/ascii/night"
import cashcat from "@/images/coins/cashcat.webp"
import { capAt, clockAt, down, HIGHEST, hitAt, LOWEST, millions, MORNING } from "@/lib/night"
import { cn } from "@/lib/utils"

const GRIP = 44 // how tall the part of the line you can grab is, in pixels

export function Demo() {
  const { night, play, stop, setTarget } = useNight()
  const [inView, setInView] = useState(false)
  const phone = useRef<HTMLDivElement>(null)
  const dragged = useRef(false)
  const { phase, step, target } = night, ringing = phase === "ringing"

  // The picture reads the night from here each time it's drawn.
  const latest = useRef(night)
  const [scene] = useState(() => ({ draw: nightScene(() => latest.current), from: 2, fine: true }))
  useLayoutEffect(() => {
    latest.current = night
  }, [night])

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.5 })
    observer.observe(phone.current!)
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
    <div id="demo" className="scroll-mt-28">
      {/* An iPhone on its side, the way it sits on a nightstand. On small screens it stands up. */}
      <div ref={phone} className={cn("phone-edge relative rounded-[52px] p-[3px] md:rounded-[82px]", ringing && "motion-safe:animate-shake")}>
        <div className="rounded-[49px] bg-black p-2 md:rounded-[79px] md:p-3">
          <div className="relative h-[640px] overflow-hidden rounded-[41px] bg-background md:h-[590px] md:rounded-[67px]">
            <Ascii scene={scene} live={night} className="absolute inset-0" />
            <div aria-hidden className="absolute left-1/2 top-3 h-7 w-24 -translate-x-1/2 rounded-full bg-black ring-1 ring-white/10 md:left-4 md:top-1/2 md:h-28 md:w-8 md:-translate-y-1/2 md:translate-x-0" />

            <div className="halo absolute left-5 top-[184px] flex items-center gap-3 md:left-auto md:right-12 md:top-10 md:flex-row-reverse md:gap-5 md:text-right">
              <Image src={cashcat} alt="" className="size-14 rounded-full md:size-20" />
              <div>
                <p className="text-sm text-muted-foreground md:text-base">$CASHCAT on Robinhood Chain</p>
                <p className="text-4xl leading-none tracking-[-0.04em] md:text-6xl md:leading-none">${capAt(step).toFixed(1)}M</p>
              </div>
            </div>

            <div className="absolute inset-x-0" style={{ bottom: CHART.bottom, height: CHART.height }}>
              {/* Half a grip of extra room at each end keeps its middle exactly on the line. */}
              <Slider.Root
                orientation="vertical"
                min={LOWEST}
                max={HIGHEST}
                step={1.5}
                value={[target]}
                onValueChange={([value]) => {
                  dragged.current = true
                  setTarget(value)
                }}
                // Radix puts the thumb in a box of its own, which has to be as wide as the line.
                className="pointer-events-none absolute inset-x-0 [&>span:last-of-type]:w-full"
                style={{ top: `calc(${down(HIGHEST)}% - ${GRIP / 2}px)`, bottom: `calc(${100 - down(LOWEST)}% - ${GRIP / 2}px)` }}
              >
                <Slider.Track className="h-full" />
                <Slider.Thumb
                  aria-label="Target market cap"
                  aria-valuetext={millions(target)}
                  className="group pointer-events-auto flex w-full cursor-ns-resize touch-none select-none items-center justify-end outline-none"
                  style={{ height: GRIP }}
                >
                  <span className="flex h-10 w-28 items-center gap-1 rounded-l-full bg-alarm pl-3 text-base font-medium text-black group-focus-visible:ring-4 group-focus-visible:ring-white">
                    <GripVertical aria-hidden className="size-4 opacity-60" />
                    {millions(target)}
                  </span>
                </Slider.Thumb>
              </Slider.Root>
            </div>

            {ringing && (
              <div className="absolute inset-x-5 bottom-5 flex items-center justify-end gap-5 md:inset-x-auto md:bottom-9 md:right-12">
                <p className="halo hidden font-medium text-alarm lg:block">Timer done</p>
                <button type="button" onClick={stop} className="h-16 w-full rounded-full bg-alarm text-xl font-medium text-black outline-none transition-transform active:scale-[0.97] focus-visible:ring-4 focus-visible:ring-white md:w-44">
                  Stop
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-x-8 gap-y-4 md:px-4">
        <p aria-live="polite" className={cn("min-h-14 text-lg sm:min-h-7", ringing ? "text-alarm" : "text-muted-foreground")}>
          {story}
        </p>
        <div className="flex items-center gap-5">
          <p className="text-sm text-muted-foreground">Example prices, 11:50 PM to 7:00 AM</p>
          <Button size="sm" variant="outline" onClick={play}>
            <RotateCcw /> Replay
          </Button>
        </div>
      </div>
    </div>
  )
}
