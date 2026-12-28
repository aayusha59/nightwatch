"use client"

import { useEffect, useRef, useSyncExternalStore } from "react"
import { Pause, Play } from "lucide-react"
import { SCENES, type Drawing } from "@/lib/ascii"
import { createGrid, RAMP, type Grid, type Pointer } from "@/lib/ascii/grid"
import { cn } from "@/lib/utils"

const CELL = { w: 6, h: 10 }, FINE = { w: 4, h: 7 }
const FONT = 'ui-monospace, Menlo, Consolas, "DejaVu Sans Mono", monospace'
const PER_SECOND = 14
const SHADES = 24

/** One switch for every scene on the page. It starts off for people who ask for less motion. */
const motion = {
  on: typeof window === "undefined" || !matchMedia("(prefers-reduced-motion: reduce)").matches,
  listeners: new Set<() => void>(),
}
function listen(listener: () => void) {
  motion.listeners.add(listener)
  return () => {
    motion.listeners.delete(listener)
  }
}

/** Draws a scene into the box, and keeps it moving while it's on screen. */
function start(box: HTMLElement, canvas: HTMLCanvasElement, { draw, from, fine }: Drawing) {
  const ctx = canvas.getContext("2d")!
  /** One character in screen pixels. They're whole, so clearing one never leaves a trace of it. */
  const cell = { w: 0, h: 0 }
  let grid: Grid | undefined, paint: ReturnType<typeof draw>, shown: Uint32Array
  let inks = ""
  let pointer: Pointer = null, near = false, stale = true, t = from, last = 0, frame = 0

  function render() {
    if (!grid) return
    const { cols, light, tone, char } = grid
    light.fill(0)
    tone.fill(0)
    char.fill(0)
    paint(t, pointer)
    const style = getComputedStyle(canvas)
    const colors = ["--foreground", "--watch", "--alarm"].map((name) => `hsl(${style.getPropertyValue(name)})`)
    if (inks !== colors.join()) {
      inks = colors.join()
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      shown.fill(0)
    }
    let color = -1
    for (let i = 0; i < light.length; i++) {
      const v = Math.min(light[i], 1)
      const code = v < 0.03 ? 0 : char[i] || RAMP.charCodeAt(Math.ceil(v * (RAMP.length - 1)))
      const next = code && (Math.ceil(v * SHADES) << 20) | (tone[i] << 18) | code
      // Most characters stay the same from one frame to the next.
      if (next === shown[i]) continue
      const x = (i % cols) * cell.w, y = Math.floor(i / cols) * cell.h
      if (shown[i]) ctx.clearRect(x, y, cell.w, cell.h)
      shown[i] = next
      if (!code) continue
      if (color !== tone[i]) ctx.fillStyle = colors[(color = tone[i])]
      ctx.globalAlpha = 0.16 + 0.84 * v
      ctx.fillText(String.fromCharCode(code), x + cell.w / 2, y + cell.h / 2)
    }
  }

  function fit() {
    const { clientWidth, clientHeight } = box
    if (!clientWidth || !clientHeight) return
    stale = false
    const ratio = Math.min(devicePixelRatio, 2)
    const { w, h } = fine && clientWidth < 500 ? FINE : CELL
    cell.w = Math.round(w * ratio)
    cell.h = Math.round(h * ratio)
    grid = createGrid(clientWidth, clientHeight, cell.w / ratio, cell.h / ratio)
    canvas.width = grid.cols * cell.w
    canvas.height = grid.rows * cell.h
    canvas.style.width = `${canvas.width / ratio}px`
    ctx.font = `${cell.h}px ${FONT}`
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    shown = new Uint32Array(grid.cols * grid.rows)
    paint = draw(grid)
    render()
    canvas.style.opacity = "1"
  }

  function tick(now: number) {
    frame = requestAnimationFrame(tick)
    if (now - last < 1000 / PER_SECOND) return
    t += Math.min((now - last) / 1000, 0.1)
    last = now
    render()
  }
  function update() {
    cancelAnimationFrame(frame)
    if (near && motion.on) frame = requestAnimationFrame(tick)
  }

  const size = new ResizeObserver(() => {
    stale = true
    if (near) fit()
  })
  const sight = new IntersectionObserver(
    ([entry]) => {
      near = entry.isIntersecting
      if (near && stale) fit()
      update()
    },
    { rootMargin: "150px" },
  )
  const follow = (event: PointerEvent) => {
    if (!near || event.pointerType !== "mouse") return
    const { left, top } = box.getBoundingClientRect()
    pointer = { x: event.clientX - left, y: event.clientY - top }
  }
  const forget = () => (pointer = null)

  size.observe(box)
  sight.observe(box)
  addEventListener("pointermove", follow)
  document.documentElement.addEventListener("pointerleave", forget)
  const ignore = listen(update)
  return {
    redraw: () => near && render(),
    stop() {
      cancelAnimationFrame(frame)
      size.disconnect()
      sight.disconnect()
      removeEventListener("pointermove", follow)
      document.documentElement.removeEventListener("pointerleave", forget)
      ignore()
    },
  }
}

/**
 * A picture made of characters. It's decoration, so screen readers skip it.
 * A change in `live` redraws it right away, even while the pictures are paused.
 */
export function Ascii({ scene, live, className }: { scene: keyof typeof SCENES | Drawing; live?: unknown; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const picture = useRef<ReturnType<typeof start>>(null)
  useEffect(() => {
    picture.current = start(canvas.current!.parentElement!, canvas.current!, typeof scene === "string" ? SCENES[scene] : scene)
    return picture.current.stop
  }, [scene])
  useEffect(() => void picture.current?.redraw(), [live])
  return (
    <div aria-hidden className={cn("pointer-events-none relative overflow-hidden", className)}>
      <canvas ref={canvas} className="absolute left-0 top-0 max-w-none opacity-0 transition-opacity duration-700" />
    </div>
  )
}

/** Stops or starts every scene. */
export function MotionButton({ className }: { className?: string }) {
  const on = useSyncExternalStore(listen, () => motion.on, () => true)
  return (
    <button
      type="button"
      aria-label={on ? "Pause the moving pictures" : "Play the moving pictures"}
      onClick={() => {
        motion.on = !motion.on
        motion.listeners.forEach((listener) => listener())
      }}
      className={cn("flex size-11 items-center justify-center rounded-full border border-white/20 bg-background/60 text-white/80 outline-none transition-colors hover:bg-background hover:text-white focus-visible:ring-2 focus-visible:ring-white", className)}
    >
      {on ? <Pause className="size-4" /> : <Play className="size-4" />}
    </button>
  )
}
