"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { hitAt, MORNING } from "@/lib/night"

type Phase = "watching" | "ringing" | "awake"
export type Night = { phase: Phase; step: number; target: number }

export function useNight() {
  const [night, setNight] = useState<Night>({ phase: "watching", step: 0, target: 5 })
  const frame = useRef(0)

  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  const glide = useCallback((from: number, to: number, during: Phase, after: Phase) => {
    cancelAnimationFrame(frame.current)
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return setNight((n) => ({ ...n, step: to, phase: after }))
    const began = performance.now(), length = 600 + (to - from) * 100
    const draw = (now: number) => {
      const part = Math.min(Math.max(now - began, 0) / length, 1)
      setNight((n) => ({ ...n, step: from + (to - from) * part, phase: part < 1 ? during : after }))
      if (part < 1) frame.current = requestAnimationFrame(draw)
    }
    frame.current = requestAnimationFrame(draw)
  }, [])

  return {
    night,
    play: () => glide(0, hitAt(night.target), "watching", "ringing"),
    stop: () => glide(night.step, MORNING, "awake", "awake"),
    setTarget: (target: number) => {
      cancelAnimationFrame(frame.current)
      setNight({ phase: "ringing", step: hitAt(target), target })
    },
  }
}
