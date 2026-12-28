import { ACCENT, TEXT, bump, chance, clamp, each, ease, noise, put, puffs, stars, type Scene } from "./grid"

/** Rolling cloud tops, from the farthest layer to the nearest. */
const LAYERS = [
  { base: 0.7, puff: 46, speed: 3, light: 0.3 },
  { base: 0.77, puff: 64, speed: 6, light: 0.42 },
  { base: 0.86, puff: 88, speed: 11, light: 0.6 },
]

/** How high the clouds of one layer reach above their base at x. */
function billow(x: number, puff: number, seed: number) {
  const near = Math.floor(x / puff)
  let top = 0
  for (let i = near - 1; i <= near + 1; i++) {
    const r = puff * (0.55 + 0.55 * chance(i, seed)), dx = x - (i + 0.5 + 0.5 * (chance(i, seed + 1) - 0.5)) * puff
    if (Math.abs(dx) < r) top = Math.max(top, Math.sqrt(r * r - dx * dx) * (0.55 + 0.5 * chance(i, seed + 2)))
  }
  return top
}

/** A lighthouse standing above the clouds, with its beam going round. */
export const lighthouse: Scene = (g) => {
  const w = g.cols * g.cw, h = g.rows * g.ch, wide = w > 620
  const x0 = w * (wide ? 0.72 : 0.6), lamp = h * (wide ? 0.25 : 0.2), foot = h * 0.95, unit = Math.min(h / 900, w / 640)

  return (t) => {
    stars(g, t, h * 0.72, 0.008)
    const turn = t * 0.7, aim = Math.cos(turn), toward = Math.max(0, Math.sin(turn))
    const reach = Math.max(60, w * 0.95 * Math.abs(aim))
    /** The light of the beam and its mirror image at a spot. */
    const beam = (x: number, y: number) => {
      const dx = x - x0, along = Math.abs(dx), slope = 0.05 * dx * Math.sign(aim)
      const width = 7 * unit + along * 0.085
      const strength = Math.sign(dx) === Math.sign(aim) ? 1 : 0.35
      const flash = 0.9 * toward ** 6 * Math.exp(-Math.hypot(dx, y - lamp) / (95 * unit))
      return clamp(strength * Math.exp(-(((y - lamp - Math.abs(slope)) / width) ** 2) * 1.6) * Math.exp(-along / reach) * (0.25 + 0.75 * Math.abs(aim)) + flash)
    }

    each(g, (x, y, col, row) => {
      const v = beam(x, y) * (0.7 + 0.5 * puffs(x / 46 - t * 0.35, y / 22, 3))
      if (v > 0.06) put(g, col, row, v, ACCENT)
    })

    const layer = (i: number) => {
      const { base, puff, speed, light } = LAYERS[i], size = puff * Math.max(0.7, unit)
      for (let col = 0; col < g.cols; col++) {
        const x = (col + 0.5) * g.cw, drift = x + t * speed + i * 900
        const crest = h * base - billow(drift, size, i * 5 + 2)
        for (let row = Math.max(0, Math.floor(crest / g.ch)); row < g.rows; row++) {
          const y = (row + 0.5) * g.ch, deep = (y - crest) / (size * 1.5)
          const soft = puffs(drift / 34, y / 17, i + 20)
          const shine = 0.6 * bump(x - x0 - aim * w * 0.25, w * 0.35) * Math.exp(-deep * 2)
          put(g, col, row, clamp((light + shine * 0.4) * Math.exp(-deep * 1.3) * (0.45 + 0.9 * soft) + 0.03), shine > 0.4 && soft > 0.55 ? ACCENT : TEXT)
        }
      }
    }
    layer(0)
    layer(1)

    each(g, (x, y, col, row) => {
      const dx = (x - x0) / unit, up = (y - lamp) / unit, ax = Math.abs(dx)
      const shade = (half: number) => clamp(0.92 - 0.62 * ((dx + half) / (2 * half)))
      if (up < -26 && up > -52 && ax < 25 * Math.sqrt(1 - ((up + 26) / -27) ** 2)) return put(g, col, row, shade(25) * 0.75)
      if (up <= -52 && up > -76 && ax < 3.4) return put(g, col, row, 0.6, TEXT, "|")
      if (Math.abs(up) <= 26 && ax < 23) {
        const glow = clamp(1.1 - Math.hypot(dx, up) / 34)
        return ax > 19 ? put(g, col, row, 0.5, TEXT, "|") : put(g, col, row, 0.35 + 0.65 * glow, ACCENT)
      }
      if (up > 26 && up < 38 && ax < 42) return put(g, col, row, shade(42))
      const half = 27 + (up - 38) * 0.052
      if (up >= 38 && y < foot && ax < half) {
        const band = Math.floor((up - 38) / 92) % 2
        const window = band === 0 && ax < 5 && Math.abs(((up - 38) % 92) - 46) < 11
        const curve = shade(half) * (0.82 + 0.3 * noise(x / 9, y / 13, 7))
        return put(g, col, row, window ? 0 : curve * (band ? 0.3 : 1) * (1 - 0.35 * ease(250, 700, up)))
      }
    })
    layer(2)
  }
}
