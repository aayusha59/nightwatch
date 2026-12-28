import { capAt, clockAt, down, hitAt, MORNING, type Night } from "../night"
import { ACCENT, ALARM, TEXT, bump, clamp, each, ease, noise, put, stars, type Grid, type Scene } from "./grid"

/** Where the prices sit, in pixels from the bottom. At this height, one row of characters is $1.5M. */
export const CHART = { height: 370, bottom: 55 }

/** Writes the time in characters, as big as `size` and the width allow, standing on `y`. */
function clockFace(g: Grid, x: number, y: number, size: number) {
  const sheet = document.createElement("canvas")
  sheet.width = g.cols
  sheet.height = g.rows
  const ctx = sheet.getContext("2d", { willReadFrequently: true })!
  ctx.scale(1 / g.cw, 1 / g.ch)
  const font = (px: number) => (ctx.font = `600 ${px}px ${getComputedStyle(document.body).fontFamily}`)
  font(100)
  const fits = Math.min(size, ((g.cols * g.cw - 2 * x) / ctx.measureText("12:00").width) * 100)
  font(fits)
  let shown = "", width = 0, ink = new Uint8ClampedArray()
  return {
    top: y - fits * 0.72,
    /** How much of each cell the letters cover, in every fourth value, from 0 to 255. */
    write(text: string) {
      if (text !== shown) {
        ctx.clearRect(0, 0, g.cols * g.cw, g.rows * g.ch)
        ctx.fillText((shown = text), x, y)
        width = ctx.measureText(text).width
        ink = ctx.getImageData(0, 0, g.cols, g.rows).data
      }
      return { ink, width }
    },
  }
}

/** The demo's screen: the time, the night's prices, and the target line. It rings where they meet. */
export const nightScene = (read: () => Night): Scene => (g) => {
  const w = g.cols * g.cw, h = g.rows * g.ch, wide = w > 700
  const time = wide ? { x: 92, y: 246, size: 268 } : { x: 20, y: 160, size: 130 }
  const face = clockFace(g, time.x, time.y, time.size)
  const yOf = (cap: number) => h - CHART.bottom - CHART.height + (down(cap) / 100) * CHART.height
  const rowOf = (cap: number) => Math.floor(yOf(cap) / g.ch)
  // Narrow screens put half an hour in each candle instead of ten minutes.
  const span = wide ? 1 : 3
  const colOf = (step: number) => Math.round((Math.min(step, MORNING) / MORNING) * g.cols)

  return (t) => {
    const { step, target, phase } = read(), ringing = phase === "ringing", goal = rowOf(target)
    const { ink, width } = face.write(clockAt(step))
    stars(g, t, h - CHART.bottom - 90, 0.007)
    for (let col = 0; col < g.cols; col++) put(g, col, goal, 1, ALARM, "━")

    for (let from = 0; from < MORNING; from += span) {
      const to = Math.min(from + span, MORNING), left = colOf(from), right = Math.max(left + 1, colOf(to) - 1)
      if (from >= step) {
        // The rest of the night, only a hint.
        const row = rowOf(capAt((from + to) / 2))
        if (row !== goal) for (let col = left; col < right; col += 2) put(g, col, row, 0.34, TEXT, "·")
        continue
      }
      const open = capAt(from), close = capAt(Math.min(to, step)), up = close >= open
      const top = rowOf(Math.max(open, close)), bottom = rowOf(Math.min(open, close))
      const tone = ringing && to >= step ? ALARM : up ? ACCENT : TEXT
      put(g, (left + right - 1) >> 1, top - 1, 0.6, tone, "|")
      for (let col = left; col < right; col++) {
        for (let row = top; row <= bottom; row++) put(g, col, row, up ? 1 - 0.25 * ((col - left) / (right - left)) : 0.45, tone, up ? "" : ":")
        for (let row = bottom + 1; row < g.rows; row++) {
          const fade = 1 - ease(bottom, g.rows, row)
          put(g, col, row, 0.06 + (up ? 0.52 : 0.3) * fade * (0.45 + noise(col / 6, row / 4 - t * 0.6, 6)), tone)
        }
      }
    }

    // The ring spreads from the spot where the price touched the target.
    if (ringing) {
      const cx = (hitAt(target) / MORNING) * w, cy = yOf(target)
      each(g, (x, y, col, row) => {
        const at = row * g.cols + col
        if (row === goal || g.light[at] > 0.36) return
        const d = Math.hypot(x - cx, y - cy)
        // The time stays easy to read, so the ring fades out around it.
        const clear = Math.hypot(Math.max(time.x - x, x - time.x - width, 0), Math.max(face.top - y, y - time.y, 0))
        const v = ease(4, 46, clear) * bump((((d / 84 - t * 1.5) % 1) + 1) % 1 - 0.5, 0.15) * Math.exp(-d / 400) * ease(10, 40, d)
        if (v > 0.07) put(g, col, row, v * 0.95, ALARM)
      })
    }

    const shake = ringing ? Math.round(Math.sin(t * 50)) : 0
    each(g, (x, y, col, row) => {
      const cover = ink[(row * g.cols + clamp(col - shake, 0, g.cols - 1)) * 4 + 3] / 255
      if (cover < 0.15) return
      const shine = 0.86 + 0.14 * Math.sin(x / 110 + y / 70 - t * 1.2)
      put(g, col, row, cover * shine, ringing ? ALARM : TEXT)
    }, Math.floor(face.top / g.ch) - 1, Math.ceil(time.y / g.ch) + 1)
  }
}
