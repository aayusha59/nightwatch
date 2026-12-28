import { ACCENT, ALARM, TEXT, bump, chance, clamp, each, ease, moonAt, noise, put, stars, type Grid, type Scene } from "./grid"

type Candle = { col: number; width: number; top: number; bottom: number; high: number; low: number; up: boolean }

/** A price climbing to the right, as candles that stand like towers. Heights are 0 to 1. */
function market(cols: number, wide: boolean): Candle[] {
  const width = wide ? 5 : 4, step = width + 2, count = Math.ceil(cols / step), peak = Math.round(count * (wide ? 0.735 : 0.66))
  const close = (i: number) => {
    const climb = ease(wide ? 0.3 : 0.05, 1, i / peak) ** 1.5
    const after = i > peak ? 0.22 * ease(0, count - peak, i - peak) + 0.05 : 0
    return clamp(0.07 + 0.8 * climb - after + (i === peak ? 0.03 : 0.1 * (chance(i, 9) - 0.6)), 0.05, 0.92)
  }
  return Array.from({ length: count }, (_, i) => {
    const from = close(i - 1), to = close(i)
    const top = Math.max(from, to) + 0.012, bottom = Math.min(from, to) - 0.012
    return { col: i * step + 1, width, top, bottom, high: top + 0.02 + 0.05 * chance(i, 2), low: bottom - 0.03 - 0.06 * chance(i, 3), up: to >= from }
  })
}

/** An owl looking out from the tallest candle, dark in front of the moon. Its spot is where its feet are. */
function perch(g: Grid, col: number, row: number, t: number) {
  const shape = [
    " |\\     /| ",
    " | \\___/ | ",
    " |       | ",
    " |       | ",
    "  \\     /  ",
    " /       \\ ",
    "|         |",
    "|         |",
    "|         |",
    " \\       / ",
    "  \\_\" \"_/  ",
  ]
  const left = col - 5, top = row - shape.length
  shape.forEach((line, y) => {
    const from = line.search(/\S/), to = line.trimEnd().length
    for (let x = from; x < to; x++) put(g, left + x, top + y, line[x] === " " ? 0 : 0.5, TEXT, line[x])
  })
  for (const x of [1, 2, 8, 9]) put(g, left + x, top + 1, x === 1 || x === 9 ? 0.5 : 0, TEXT, x === 1 || x === 9 ? "|" : "")
  const blink = t % 5.3 > 5.12
  const look = Math.sin(t * 0.35) > 0.55 ? 1 : Math.sin(t * 0.35) < -0.7 ? -1 : 0
  for (const x of [3, 7]) put(g, left + x + look, top + 2, blink ? 0.5 : 1, ACCENT, blink ? "-" : "O")
  put(g, left + 5 + look, top + 3, 0.7, TEXT, "v")
}

/** The market at night: candles for towers, a full moon, still water. At dawn the sun comes up instead. */
export const city = (dawn: boolean): Scene => (g) => {
  const w = g.cols * g.cw, h = g.rows * g.ch, wide = w > 760
  const shore = Math.round(g.rows * (wide || dawn ? 0.8 : 0.45))
  const tall = shore * (dawn ? 0.62 : wide ? 0.6 : 0.58)
  const candles = market(g.cols, wide)
  const top = candles.reduce((a, b) => (b.top > a.top ? b : a))
  const rowOf = (height: number) => Math.round(shore - height * tall)
  const goal = rowOf(top.top - 0.05)
  const disc = dawn
    ? { x: w * (wide ? 0.5 : 0.4), y: shore * g.ch * 0.98, r: Math.min(w * (wide ? 0.24 : 0.36), h * 0.62) }
    : wide
      ? { x: (top.col + 2.5) * g.cw, y: h * 0.375, r: Math.min(w * 0.2, h * 0.285) }
      : { x: (top.col + 2) * g.cw, y: h * 0.2, r: w * 0.31 }

  return (t) => {
    if (!dawn) stars(g, t, shore * g.ch)
    each(g, (x, y, col, row) => {
      const dx = (x - disc.x) / disc.r, dy = (y - disc.y) / disc.r, d = Math.hypot(dx, dy)
      if (d < 1) put(g, col, row, dawn ? 0.3 + 0.6 * clamp(-dy) : moonAt(dx, dy, t), dawn ? ACCENT : TEXT)
      else if (d < 1.9) {
        const glow = 0.2 * Math.exp(-(d - 1) * 4.2) * (dawn ? 0.7 + 0.5 * Math.sin(Math.atan2(dy, dx) * 30) : 1)
        if (glow > 0.035) put(g, col, row, glow, ACCENT)
      }
    }, 0, shore)

    // Towers far away, only a hint.
    for (let col = 0; col < g.cols; col++) {
      const block = Math.floor(col / 6), height = 0.05 + 0.16 * chance(block, 31) * (0.6 + noise(col / 40, 1, 5))
      for (let row = rowOf(height); row < shore; row++) put(g, col, row, chance(col * 3 + row * 17, 6) > 0.93 ? 0.3 : 0.07)
    }

    for (const [i, candle] of candles.entries()) {
      const middle = candle.col + (candle.width >> 1)
      const strong = candle.up ? 1 : 0.55
      // A dark edge keeps the towers clear of the moon.
      for (let row = rowOf(candle.top) - 1; row < shore; row++)
        for (let col = candle.col - 1; col <= candle.col + candle.width; col++) put(g, col, row, 0)
      for (let row = rowOf(candle.high); row < rowOf(candle.top); row++) {
        put(g, middle - 1, row, 0)
        put(g, middle + 1, row, 0)
        put(g, middle, row, 0.6 * strong, candle.up ? ACCENT : TEXT, "|")
      }
      for (let row = rowOf(candle.top); row < shore; row++)
        for (let x = 0; x < candle.width; x++) {
          const col = candle.col + x, body = row <= rowOf(candle.bottom)
          const window = x % 2 === 1 && row % 2 === 0
          // Now and then somebody turns a light on or off.
          const awake = chance(i * 91 + x * 7 + row * 13 + Math.floor(t / 7 + chance(row * 5 + x + i, 8)) * 3, 11) > (dawn ? 0.94 : 0.66)
          if (body) put(g, col, row, candle.up ? 0.92 - 0.3 * (x / candle.width) : 0.34, candle.up ? ACCENT : TEXT, candle.up ? "" : ":")
          else {
            // The rest of the tower sinks into the dark, with a few windows lit.
            const fade = 1 - 0.75 * ease(rowOf(candle.bottom), shore, row)
            put(g, col, row, window && awake ? 0.75 * fade : 0.13 * fade + 0.02, TEXT, window && awake ? "▪" : x === 0 ? ":" : ".")
          }
        }
    }

    if (!dawn) {
      // The target. The price is about to reach it.
      const from = Math.round(g.cols * (wide ? 0.54 : 0.08)), label = "$75M"
      for (let col = from; col < g.cols; col++) {
        const at = goal * g.cols + col, behind = g.tone[at] === ACCENT && g.light[at] > 0.25
        if (col <= from + label.length) put(g, col, goal, col < from + label.length ? 1 : 0, ALARM, label[col - from] ?? "")
        else if (!behind) put(g, col, goal, 1, ALARM, "━")
      }
      perch(g, top.col + (top.width >> 1), rowOf(top.top), t)
    }

    // The water repeats what stands above it, broken up by ripples.
    each(g, (x, _y, col, row) => {
      const deep = row - shore + 1
      const away = deep / (g.rows - shore)
      const from = shore - Math.round(deep * 1.5)
      const sway = Math.round(Math.sin(row * 1.9 + t * 1.1) * (0.6 + away * 2.4) + 1.4 * (noise(x / 60, row + t * 0.5, 3) - 0.5))
      const ripple = Math.sin(row * 2.4 + noise(x / 90 + t * 0.12, row * 0.7, 2) * 9 + t * 0.9)
      const source = from * g.cols + clamp(col + sway, 0, g.cols - 1)
      const seen = from >= 0 ? g.light[source] : 0
      const streak = bump(x - disc.x, disc.r * (0.35 + away * 0.8)) * clamp(ripple + 0.25) * 0.95
      const v = seen * (0.9 - 0.6 * away) * clamp(ripple * 0.7 + 0.55) + streak * (1 - away * 0.6)
      if (v > 0.04) put(g, col, row, v, from >= 0 && g.tone[source] === ACCENT ? ACCENT : TEXT, v > 0.62 ? "=" : v > 0.2 ? "-" : "~")
      else if (ripple > 0.93) put(g, col, row, 0.1, TEXT, "~")
    }, shore)
  }
}
