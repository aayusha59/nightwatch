import { ACCENT, TEXT, bump, chance, clamp, each, ease, mix, moonAt, noise, put, type Scene } from "./grid"

/** The outline of somebody lying on their side: distance along the bed, then height. */
const OUTLINE = [[0.2, 0.2], [0.26, 0.55], [0.33, 0.92], [0.4, 0.97], [0.48, 0.78], [0.56, 0.66], [0.64, 0.8], [0.7, 0.82], [0.78, 0.62], [0.87, 0.44], [0.93, 0.42], [0.965, 0.34], [0.99, 0.08], [1, 0]]
function outline(at: number) {
  const i = OUTLINE.findIndex(([x]) => x > at)
  if (i < 1) return 0
  const [[x0, y0], [x1, y1]] = [OUTLINE[i - 1], OUTLINE[i]]
  return mix(y0, y1, ease(x0, x1, at))
}

/** Someone asleep by the window. The blanket rises and falls with their breath. */
export const sleeper: Scene = (g) => {
  const w = g.cols * g.cw, h = g.rows * g.ch, wide = w > 560
  const bed = { left: w * 0.06, width: w * 0.9, top: h * (wide ? 0.82 : 0.84), tall: Math.min(h * 0.3, w * 0.24) }
  const pane = { left: w * (wide ? 0.47 : 0.42), right: w * (wide ? 0.9 : 0.94), top: h * 0.07, bottom: h * (wide ? 0.47 : 0.5) }
  const moon = { x: mix(pane.left, pane.right, 0.68), y: mix(pane.top, pane.bottom, 0.4), r: (pane.bottom - pane.top) * 0.24 }

  return (t) => {
    const breath = 0.5 - 0.5 * Math.cos((t / 4.6) * Math.PI * 2)
    each(g, (x, y, col, row) => {
      if (x < pane.left || x > pane.right || y < pane.top || y > pane.bottom) return
      const bar = Math.abs(x - (pane.left + pane.right) / 2) <= g.cw * 0.5 || Math.abs(y - (pane.top + pane.bottom) / 2) < g.ch * 0.6
      const edge = x < pane.left + g.cw || x > pane.right - g.cw, sill = y < pane.top + g.ch || y > pane.bottom - g.ch
      if (edge || sill || bar) return put(g, col, row, edge || sill ? 0.5 : 0.32, TEXT, edge || (bar && !sill && Math.abs(y - (pane.top + pane.bottom) / 2) >= g.ch * 0.6) ? "|" : "=")
      const dx = (x - moon.x) / moon.r, dy = (y - moon.y) / moon.r, light = moonAt(dx, dy, t)
      if (light) return put(g, col, row, light)
      const pick = chance(col + row * 311, 4)
      if (pick < 0.022) put(g, col, row, 0.3 + 0.5 * Math.abs(Math.sin(t * 0.4 + pick * 900)), pick < 0.006 ? ACCENT : TEXT, pick < 0.006 ? "+" : "·")
      else put(g, col, row, 0.16 * Math.exp(-(Math.hypot(dx, dy) - 1) * 1.6), ACCENT)
    })

    const head = { x: bed.left + bed.width * 0.155, y: bed.top - bed.tall * 0.5, r: bed.tall * 0.3 }
    each(g, (x, y, col, row) => {
      const at = (x - bed.left) / bed.width, up = (bed.top - y) / bed.tall
      // Moonlight lands on the bed from the window.
      const moonlit = 0.55 + 0.6 * bump(at - 0.62, 0.32)

      const lift = outline(at) * (1 + 0.075 * breath * bump(at - 0.38, 0.2))
      if (up >= 0 && up < lift) {
        const deep = (lift - up) / lift, thick = (lift - up) * bed.tall
        const fold = Math.sin(deep * 9 + at * 34 + 5 * noise(at * 7, deep * 2, 3)) * 0.5 + 0.5
        const rim = Math.exp(-thick / 9)
        return put(g, col, row, clamp((0.14 + 0.36 * fold ** 2.4 * (1 - deep * 0.5) + 0.72 * rim) * moonlit), ACCENT)
      }
      const hx = (x - head.x) / head.r, hy = (y - head.y) / head.r, d = Math.hypot(hx * 0.92, hy)
      if (d < 1) {
        const hair = hx + hy * 0.35 < 0.02 || hy < -0.5
        const strand = noise(Math.atan2(hy, hx - 0.4) * 6, d * 1.5, 6)
        const eye = Math.abs(hy - 0.02) < (g.ch * 0.6) / head.r && Math.abs(hx - 0.55) < 0.17
        return put(g, col, row, eye ? 0.3 : clamp(hair ? 0.1 + 0.34 * strand : 0.95 - 0.22 * d), hair ? ACCENT : TEXT, eye ? "-" : "")
      }
      const px = (x - bed.left - bed.width * 0.13) / (bed.width * 0.145), py = (y - bed.top + bed.tall * 0.17) / (bed.tall * 0.21)
      if (Math.abs(px) ** 3 + Math.abs(py) ** 3 < 1) return put(g, col, row, clamp(0.62 - 0.32 * py + 0.12 * noise(px * 5, py * 4, 2)))
      if (at > -0.02 && at < 1.02 && up < 0) {
        const down = (y - bed.top) / (h - bed.top)
        const sheet = noise(at * 40, down * 1.5, 8)
        put(g, col, row, down < 0.12 ? 0.55 * moonlit : clamp((0.12 + 0.3 * sheet) * (1 - 0.75 * down)))
      }
    })

    for (let i = 0; i < 3; i++) {
      const part = (t / 4.6 + i / 3) % 1, col = Math.round((head.x + head.r * 1.3 + part * 46 + 8 * Math.sin(part * 7 + i)) / g.cw), row = Math.round((head.y - head.r * 1.1 - part * bed.tall * 1.05) / g.ch)
      put(g, col, row, Math.sin(part * Math.PI), TEXT, part < 0.4 ? "z" : "Z")
    }
  }
}
