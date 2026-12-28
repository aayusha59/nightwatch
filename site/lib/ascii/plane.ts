import { ACCENT, TEXT, bump, clamp, each, put, puffs, stars, type Scene } from "./grid"

type Point = [number, number]
const LOOP = 11

/** A paper plane that crosses the page, with one loop on the way. */
export const plane: Scene = (g) => {
  const w = g.cols * g.cw, h = g.rows * g.ch, wide = w > 760
  const size = wide ? clamp(w * 0.07, 66, 110) : 56
  const r = h * (wide ? 0.24 : 0.2), mid = w * (wide ? 0.3 : 0.4), low = h * (wide ? 0.6 : 0.56)

  /** The flight, with s from 0 to 1. */
  const straight = mid + w * 0.12, around = Math.PI * 2 * r, after = w * 1.2 - mid, whole = straight + around + after
  const path = (s: number): Point => {
    let along = s * whole
    if (along < straight) {
      const part = along / straight
      return [-w * 0.12 + along, low + h * 0.16 * (1 - part) ** 2]
    }
    along -= straight
    if (along < around) {
      const a = along / r
      return [mid + Math.sin(a) * r, low - r + Math.cos(a) * r]
    }
    along -= around
    const part = along / after
    return [mid + along, low + h * 0.1 * Math.sin(part * Math.PI) - h * 0.52 * part ** 2]
  }

  return (t) => {
    stars(g, t, h * 0.9, 0.006)
    each(g, (x, y, col, row) => {
      const at = y / h, band = 0.75 * bump(at - 0.16, 0.12) + bump(at - 0.86, 0.17)
      if (band < 0.06) return
      const v = clamp(puffs(x / 150 + t * 0.05, y / 40, 6) - 0.47) * 2.1 * band
      if (v > 0.05) put(g, col, row, v)
    })

    const s = ((t + 5.2) % LOOP) / (LOOP - 1.4)
    // A dashed trail that fades behind the plane.
    const gap = 9 / whole
    for (let i = 3; i < 150; i++) {
      const back = Math.floor(s / gap) - i
      if (back < 0 || back * gap > 1 || back % 4 === 3) continue
      const [x, y] = path(back * gap)
      put(g, Math.floor(x / g.cw), Math.floor(y / g.ch), 0.9 * (1 - i / 150) ** 1.3, ACCENT, i < 60 ? "*" : i < 105 ? "+" : "·")
    }
    if (s > 1) return

    const [x, y] = path(s), [x2, y2] = path(s + 0.004)
    const heading = Math.atan2(y2 - y, x2 - x), cos = Math.cos(heading), sin = Math.sin(heading)
    const spot = (px: number, py: number): Point => [x + (px * cos - py * sin) * size, y + (px * sin + py * cos) * size]
    // Folded paper seen from a little above: two wings, with the fold between them in shadow.
    const nose = spot(1.1, 0.02), far = spot(-0.95, -0.66), tail = spot(-0.52, -0.08), keel = spot(-0.62, 0.36), near = spot(-0.42, 0.78), hinge = spot(-0.2, 0.2)
    const fold = (a: Point, b: Point, c: Point, light: number, tone: number) => {
      const rows = [a, b, c].map((p) => p[1] / g.ch), cols = [a, b, c].map((p) => p[0] / g.cw)
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
      for (let row = Math.floor(Math.min(...rows)); row <= Math.max(...rows); row++)
        for (let col = Math.floor(Math.min(...cols)); col <= Math.max(...cols); col++) {
          const px = (col + 0.5) * g.cw, py = (row + 0.5) * g.ch
          const u = ((px - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (py - a[1])) / area
          const v = ((b[0] - a[0]) * (py - a[1]) - (px - a[0]) * (b[1] - a[1])) / area
          if (u >= -0.02 && v >= -0.02 && u + v <= 1.02) put(g, col, row, clamp(light * (0.8 + 0.25 * (1 - u - v)) + (Math.min(u, v) < 0.04 ? 0.12 : 0)), tone)
        }
    }
    fold(nose, far, tail, 0.95, TEXT)
    fold(nose, tail, keel, 0.3, ACCENT)
    fold(nose, hinge, near, 0.68, TEXT)
  }
}
