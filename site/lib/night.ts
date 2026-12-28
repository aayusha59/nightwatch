// One example night, from 11:50 PM to 7:00 AM. Each step is ten minutes, each value a market cap in millions.
const CAPS = [
  49.8, 49.5, 50.25, 51.15, 50.7, 50.4, 51.6, 52.8, 52.35, 52.05, 53.25, 54.15, 53.7, 54.9, 56.1,
  55.65, 56.85, 58.8, 58.2, 59.55, 61.65, 60.9, 62.85, 64.95, 66.15, 68.7, 72.9, 78.3, 84.15, 88.95,
  91.8, 90.6, 87.3, 83.25, 79.65, 75.3, 72.45, 70.65, 69.9, 67.8, 67.05, 66.15, 65.7, 65.4,
]
/** What the demo shows: the moment of the night, and the target. */
export type Night = { phase: "watching" | "ringing" | "awake"; step: number; target: number }

const FLOOR = 42, CEILING = 97.5

export const MORNING = CAPS.length - 1
export const LOWEST = 54
export const HIGHEST = 90

export function capAt(step: number) {
  const at = Math.min(Math.floor(step), MORNING - 1)
  return CAPS[at] + (CAPS[at + 1] - CAPS[at]) * (step - at)
}

/** The step where the market cap first touches the target. */
export function hitAt(target: number) {
  const at = CAPS.findIndex((cap) => cap >= target)
  return at - 1 + (target - CAPS[at - 1]) / (CAPS[at] - CAPS[at - 1])
}

export function clockAt(step: number) {
  const minutes = (23 * 60 + 50 + Math.floor(step * 10)) % 1440
  return `${Math.floor(minutes / 60) % 12 || 12}:${String(minutes % 60).padStart(2, "0")}`
}

export const millions = (cap: number) => `$${Number(cap.toFixed(2))}M`

/** How far down the chart a market cap sits, in percent. */
export const down = (cap: number) => ((CEILING - cap) / (CEILING - FLOOR)) * 100
