import { ACCENT, TEXT, chance, clamp, each, ease, noise, put, stars, type Pointer, type Scene } from "./grid"

const FALL = 0.75, LIFE = 4.6
/** Rings look flat because the water is seen from low above it. */
const FLAT = 0.3

/** Trades fall into the coin's pool, and each one moves the water. The mouse does too. */
export const pool: Scene = (g) => {
  const w = g.cols * g.cw, h = g.rows * g.ch, shore = h * 0.34
  /** Things lower on the screen are closer, so they look bigger. */
  const scale = (y: number) => 0.5 + 0.85 * ((y - shore) / (h - shore))
  /** Seconds between trades. A narrow pool gets fewer, so the rings stay apart. */
  const every = w < 600 ? 1.7 : 0.5
  let touched: { x: number; y: number; at: number }[] = [], last: Pointer = null

  return (t, pointer) => {
    stars(g, t, shore, 0.01)
    if (pointer && pointer.y > shore + 15 && pointer.y < h && pointer.x > 0 && pointer.x < w && (!last || Math.hypot(pointer.x - last.x, pointer.y - last.y) > 60)) {
      touched = [...touched, { ...pointer, at: t }].slice(-4)
      last = pointer
    }

    const rings = touched.map(({ x, y, at }) => ({ x, y, age: t - at, size: 0.7 })).filter(({ age }) => age < LIFE)
    const falling = []
    for (let n = Math.max(0, Math.floor((t - FALL - LIFE) / every)); n <= t / every; n++) {
      const x = w * (0.05 + 0.9 * ((n * 0.618) % 1)), y = shore + (h - shore) * (0.22 + 0.6 * chance(n, 2)), age = t - n * every - FALL
      if (age < 0) falling.push({ x, y, n, part: 1 + age / FALL })
      else if (age < LIFE) rings.push({ x, y, age, size: 0.65 + 0.35 * chance(n, 5) })
    }

    each(g, (x, y, col, row) => {
      let wave = 0
      for (const ring of rings) {
        const s = scale(ring.y), behind = 8 + ring.age * 74 - Math.hypot(x - ring.x, (y - ring.y) / FLAT) / s
        if (behind < -16 || behind > 260) continue
        wave += Math.cos(behind / 12.5) * Math.exp(-Math.abs(behind) / 130 - ring.age * 0.5) * ring.size
      }
      const near = ease(0, h * 0.25, y - shore)
      const calm = noise(x / (70 * scale(y)) - t * 0.15, row * 0.75 + t * 0.12, 4) * 0.6 + noise(x / 26 + t * 0.2, row * 0.9, 9) * 0.4
      const v = (0.9 * clamp(calm - 0.47) + clamp(wave - 0.05) * 1.9) * (0.4 + 0.6 * near) * (wave < -0.1 ? 0 : 1)
      if (v > 0.03) put(g, col, row, clamp(v), wave > 0.14 ? ACCENT : TEXT)
    }, Math.ceil(shore / g.ch))

    for (const { x, y, n, part } of falling) {
      const trade = `${chance(n, 7) > 0.45 ? "+" : "-"}$${Math.round(40 + 900 * chance(n, 8))}`
      const col = Math.floor(x / g.cw), row = Math.floor((y * part ** 1.7) / g.ch)
      for (let i = 0; i < trade.length; i++) put(g, col, row - i, 1 - i * 0.12, TEXT, trade[trade.length - 1 - i])
    }
  }
}
