import { ACCENT, TEXT, clamp, each, ease, mix, noise, put, stars, type Scene } from "./grid"

/** An owl up close. Its eyes follow the mouse, and it blinks. One head is 2 units wide. */
export const owl: Scene = (g) => {
  const w = g.cols * g.cw, h = g.rows * g.ch, wide = w > 620
  const size = Math.min(h * 0.31, w * (wide ? 0.27 : 0.32))
  const at = { x: w * (wide ? 0.62 : 0.5), y: h * (wide ? 0.48 : 0.6) }

  return (t, pointer) => {
    stars(g, t, h, 0.006)
    const wander = { x: Math.sin(t * 0.5) * 0.8 + Math.sin(t * 0.23), y: 0.35 * Math.sin(t * 0.37) }
    const away = pointer ? { x: (pointer.x - at.x) / size, y: (pointer.y - at.y) / size } : wander
    const far = Math.max(1, Math.hypot(away.x, away.y) / 0.9)
    const gaze = { x: (away.x / far) * 0.1, y: (away.y / far) * 0.09 }
    const beat = t % 4.7
    const lid = beat > 4.45 ? 1 - Math.abs(beat - 4.575) / 0.125 : 0

    each(g, (px, py, col, row) => {
      const x = (px - at.x) / size, y = (py - at.y) / size, side = Math.sign(x) || 1, ax = Math.abs(x)
      const tilt = 0.75 - 0.28 * x - 0.22 * y // moonlight from the upper left

      const eye = Math.hypot(ax - 0.44, y + 0.02)
      if (eye < 0.33) {
        const shut = y + 0.02 < -0.33 + 0.66 * lid
        const pupil = Math.hypot(x - side * 0.44 - gaze.x, y + 0.02 - gaze.y)
        const shine = Math.hypot(x - side * 0.44 - gaze.x * 0.6 + 0.09, y + 0.12 - gaze.y * 0.6)
        if (shut) return put(g, col, row, 0.34 + 0.2 * noise(x * 14, y * 5, 2), TEXT)
        if (shine < 0.05) return put(g, col, row, 1, TEXT, "@")
        if (pupil < 0.16) return put(g, col, row, 0)
        if (eye > 0.285) return put(g, col, row, 0.12)
        const rays = noise(Math.atan2(y + 0.02 - gaze.y, x - side * 0.44 - gaze.x) * 7, 1, 4)
        return put(g, col, row, clamp(mix(1, 0.5, ease(0.16, 0.29, pupil)) + 0.25 * (rays - 0.5)), ACCENT)
      }

      const beak = ax / 0.1 + Math.abs(y - 0.3) / 0.2
      if (beak < 1) return put(g, col, row, x < 0 ? 0.95 : 0.6)

      // Ears and brows are one stroke, from the beak up and out.
      const lift = (0.1 - y) / 1.32
      const brow = 0.03 + lift ** 1.25 * 0.92
      const thick = 0.075 + 0.13 * lift * (1 - lift) * 2
      if (lift > 0 && lift < 1.02 && Math.abs(ax - brow) < thick * (1.1 - lift * 0.75)) return put(g, col, row, clamp((0.95 - 0.35 * noise(x * 26, y * 5, 6)) * (x < 0 ? 1 : 0.75)))

      const face = Math.hypot((ax - 0.42) / 0.62, (y - 0.02) / 0.7)
      if (face < 1) {
        const angle = Math.atan2(y - 0.02, ax - 0.42)
        const barbs = noise(angle * 11 + 20, eye * 3, 8)
        const rim = ease(0.86, 0.97, face)
        return put(g, col, row, clamp((0.16 + 0.46 * barbs * (1 - 0.45 * face) + 0.45 * rim) * tilt * 1.15))
      }

      const head = (ax / 1.12) ** 2.6 + (Math.abs(y + 0.05) / 0.86) ** 2.6
      const chest = y > 0.45 ? ax / (0.98 + 0.3 * ease(0.4, 1.3, y)) : 9
      if (head < 1) return put(g, col, row, clamp((0.2 + 0.4 * noise(x * 16, y * 8, 9)) * tilt))
      if (chest < 1) {
        // Feathers overlap like roof tiles.
        const line = y / 0.15, odd = Math.floor(line) % 2, across = x / 0.2 + odd * 0.5
        const u = (across - Math.floor(across)) * 2 - 1, v = line - Math.floor(line)
        const edge = Math.abs(v - (0.92 - 0.55 * u * u))
        const feather = edge < 0.16 ? 0.75 : v < 0.92 - 0.55 * u * u ? 0.16 + 0.16 * v : 0.1
        put(g, col, row, clamp(feather * tilt * 1.15 * (1 - ease(0.75, 1, chest) * 0.7) * (1 - 0.5 * ease(0.7, 1.7, y))))
      }
    })
  }
}
