/** A sheet of characters. A scene fills it in, and components/ascii.tsx puts it on the page. */
export type Grid = {
  cols: number
  rows: number
  /** One character's size in pixels. */
  cw: number
  ch: number
  /** How bright each character is, from 0 to 1. */
  light: Float32Array
  tone: Uint8Array
  /** A chosen character's code, or 0 to pick one by brightness. */
  char: Uint16Array
}
export type Pointer = { x: number; y: number } | null
/** Sets a scene up for one size. What it returns draws the moment `t`, in seconds, on an empty grid. */
export type Scene = (grid: Grid) => (t: number, pointer: Pointer) => void

export const TEXT = 0, ACCENT = 1, ALARM = 2
export const RAMP = " .·:;+*x%#@"

export function createGrid(width: number, height: number, cw: number, ch: number): Grid {
  const cols = Math.ceil(width / cw), rows = Math.ceil(height / ch), size = cols * rows
  return { cols, rows, cw, ch, light: new Float32Array(size), tone: new Uint8Array(size), char: new Uint16Array(size) }
}

export function put(g: Grid, col: number, row: number, light: number, tone = TEXT, char = "") {
  if (col < 0 || row < 0 || col >= g.cols || row >= g.rows) return
  const at = row * g.cols + col
  g.light[at] = light
  g.tone[at] = tone
  g.char[at] = char ? char.charCodeAt(0) : 0
}

/** Visits every character between two rows with its center in pixels. */
export function each(g: Grid, visit: (x: number, y: number, col: number, row: number) => void, from = 0, to = g.rows) {
  for (let row = Math.max(0, from); row < Math.min(g.rows, to); row++)
    for (let col = 0; col < g.cols; col++) visit((col + 0.5) * g.cw, (row + 0.5) * g.ch, col, row)
}

export const clamp = (n: number, low = 0, high = 1) => Math.min(high, Math.max(low, n))
export const mix = (a: number, b: number, part: number) => a + (b - a) * part
/** 0 before `from`, 1 after `to`, and a soft step between them. */
export function ease(from: number, to: number, n: number) {
  const part = clamp((n - from) / (to - from))
  return part * part * (3 - 2 * part)
}
export const bump = (distance: number, size: number) => Math.exp(-((distance / size) ** 2))

/** The same number from 0 to 1 every time for the same input. */
export function chance(n: number, seed = 0) {
  const s = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453
  return s - Math.floor(s)
}

// Scenes ask for noise thousands of times a frame, so its random numbers are made once.
const SIDE = 128
const RANDOM = Float32Array.from({ length: SIDE * SIDE }, (_, i) => chance(i))

/** Smooth random patches. */
export function noise(x: number, y: number, seed = 0) {
  const col = Math.floor(x), row = Math.floor(y), fx = x - col, fy = y - row
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy)
  const left = (col + seed * 37) & (SIDE - 1), right = (left + 1) & (SIDE - 1)
  const top = ((row + seed * 59) & (SIDE - 1)) * SIDE, bottom = ((row + seed * 59 + 1) & (SIDE - 1)) * SIDE
  return mix(mix(RANDOM[top + left], RANDOM[top + right], sx), mix(RANDOM[bottom + left], RANDOM[bottom + right], sx), sy)
}
export const puffs = (x: number, y: number, seed = 0) => 0.6 * noise(x, y, seed) + 0.27 * noise(x * 2.1, y * 2.1, seed + 3) + 0.13 * noise(x * 4.3, y * 4.3, seed + 7)

/** Slowly twinkling stars above `floor`, in pixels. */
export function stars(g: Grid, t: number, floor: number, amount = 0.008) {
  each(g, (_x, y, col, row) => {
    const pick = chance(col + row * 311, 4)
    if (pick > amount) return
    const kind = pick / amount
    const low = clamp((floor - y) / 120)
    put(g, col, row, (kind < 0.15 ? 0.85 : kind < 0.5 ? 0.5 : 0.28) * (0.7 + 0.3 * Math.sin(t * (0.5 + kind) + kind * 90)) * low, kind < 0.2 ? ACCENT : TEXT, kind < 0.08 ? "+" : kind < 0.5 ? "·" : ".")
  }, 0, Math.ceil(floor / g.ch))
}

/** How bright the moon is at a spot, where its edge is 1 away from the middle. Nothing outside it. */
export function moonAt(dx: number, dy: number, t: number) {
  const d = dx * dx + dy * dy
  if (d >= 1) return 0
  const z = Math.sqrt(1 - d)
  // Its face turns very slowly, so the seas drift across it.
  const turn = Math.atan2(dx, z) + t * 0.012
  const seas = ease(0.44, 0.6, puffs(turn * 2.3 + 3, dy * 2.6 + 9, 5))
  let craters = 0
  for (const [cx, cy, r] of [[-0.35, -0.5, 0.13], [0.2, 0.55, 0.17], [0.52, -0.12, 0.1], [-0.1, 0.12, 0.08], [-0.58, 0.25, 0.12], [0.3, -0.6, 0.09]]) {
    const away = Math.hypot(Math.sin(turn - t * 0.012) - cx, dy - cy) / r
    craters += bump(away - 1, 0.28) * 0.22 - bump(away, 0.7) * 0.2
  }
  const lit = clamp(0.6 * z - 0.5 * dx - 0.42 * dy + 0.2)
  return clamp(lit * (1.08 - 0.6 * seas + craters) + 0.07)
}
