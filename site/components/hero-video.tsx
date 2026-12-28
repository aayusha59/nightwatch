"use client"

import { useEffect, useRef, useState } from "react"
import Image from "next/image"
import { Pause, Play } from "lucide-react"
import poster from "@/images/hero.webp"
import { cn } from "@/lib/utils"

/** Shows the still first, then fades in the video. It stays still for people who ask for less motion, and rests off screen. */
export function HeroVideo() {
  const video = useRef<HTMLVideoElement>(null)
  const wanted = useRef(false)
  const [playing, setPlaying] = useState(false)
  const [started, setStarted] = useState(false)

  const play = () => {
    video.current!.muted = true // browsers only autoplay silent video
    video.current!.play().catch(() => {}) // when a browser refuses, the still stays
  }

  useEffect(() => {
    wanted.current = !matchMedia("(prefers-reduced-motion: reduce)").matches
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && wanted.current) play()
      else video.current?.pause()
    })
    observer.observe(video.current!)
    return () => observer.disconnect()
  }, [])

  return (
    <>
      <div aria-hidden className="absolute inset-0 opacity-80">
        <Image src={poster} alt="" fill preload sizes="100vw" className="object-cover object-[74%_center]" />
        <video
          ref={video}
          src="/hero.mp4"
          loop
          muted
          playsInline
          preload="none"
          tabIndex={-1}
          onPlaying={() => {
            setPlaying(true)
            setStarted(true)
          }}
          onPause={() => setPlaying(false)}
          className={cn("absolute inset-0 size-full object-cover object-[74%_center] transition-opacity duration-700", !started && "opacity-0")}
        />
      </div>
      <button
        type="button"
        aria-label={playing ? "Pause the background video" : "Play the background video"}
        onClick={() => {
          wanted.current = !playing
          if (playing) video.current!.pause()
          else play()
        }}
        className="absolute bottom-6 right-6 z-10 flex size-11 items-center justify-center rounded-full border border-white/20 bg-black/40 text-white/80 outline-none transition-colors hover:bg-black/70 hover:text-white focus-visible:ring-2 focus-visible:ring-white lg:bottom-10 lg:right-12"
      >
        {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
      </button>
    </>
  )
}
