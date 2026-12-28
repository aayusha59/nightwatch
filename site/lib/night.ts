// One example night, from 11:50 PM to 7:00 AM. Each step is ten minutes, each value a market cap in millions.
const CAPS = [
  3.32, 3.3, 3.35, 3.41, 3.38, 3.36, 3.44, 3.52, 3.49, 3.47, 3.55, 3.61, 3.58, 3.66, 3.74, 3.71, 3.79, 3.92, 3.88, 3.97, 4.11, 4.06,
  4.19, 4.33, 4.41, 4.58, 4.86, 5.22, 5.61, 5.93, 6.12, 6.04, 5.82, 5.55, 5.31, 5.02, 4.83, 4.71, 4.66, 4.52, 4.47, 4.41, 4.38, 4.36,
]
const FLOOR = 2.8, CEILING = 6.5

export const MORNING = CAPS.length - 1
export const LOWEST = 3.6
export const HIGHEST = 6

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

/** Chart positions, in percent from the left and from the top. */
export const across = (step: number) => (step / MORNING) * 100
export const down = (cap: number) => ((CEILING - cap) / (CEILING - FLOOR)) * 100

const point = (step: number) => `${across(step).toFixed(2)} ${down(capAt(step)).toFixed(2)}`
export const lineTo = (step: number) => `M${[...CAPS.keys()].filter((at) => at < step).map(point).concat(point(step)).join("L")}`
