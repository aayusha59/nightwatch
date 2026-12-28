import { ACCENT, ALARM, TEXT, bump, clamp, ease, mix, noise, put, stars, type Scene } from "./grid"

type Vec = [number, number, number]
const length = (x: number, y: number, z = 0) => Math.sqrt(x * x + y * y + z * z)
const capsule = ([x, y, z]: Vec, [ax, ay]: number[], [bx, by]: number[], r: number) => {
  const dx = bx - ax, dy = by - ay, part = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))
  return length(x - ax - dx * part, y - ay - dy * part, z) - r
}

const BODY = 0, FACE = 1, BELL = 2, METAL = 3
/** The closest surface of the clock and which part it belongs to. The face looks along z. */
function clock(p: Vec): [number, number] {
  const [x, y, z] = p, ax = Math.abs(x), r = length(x, y)
  const parts: [number, number][] = [
    [Math.max(r - 0.95, Math.abs(z) - 0.3), BODY],
    [length(r - 0.98, z - 0.24) - 0.12, BODY],
    [Math.max(r - 0.9, Math.abs(z - 0.2) - 0.12), FACE],
    // Two domes, cut flat on the side that faces the clock.
    [Math.max(length(ax - 0.62, y - 1.0, z) - 0.42, -((ax - 0.62) * 0.5 + (y - 1.02) * 0.87)), BELL],
    [length(ax - 0.86, y - 1.42, z) - 0.07, METAL],
    [capsule(p, [0, 0.95], [0, 1.42], 0.045), METAL],
    [capsule(p, [-0.13, 1.44], [0.13, 1.44], 0.09), METAL],
    [capsule([ax, y, z], [0.6, -0.8], [0.86, -1.24], 0.075), METAL],
    [length(ax - 0.88, y + 1.27, z) - 0.12, METAL],
  ]
  return parts.reduce((a, b) => (b[0] < a[0] ? b : a))
}

const YAW = -0.42, PITCH = 0.16
const turned = ([x, y, z]: Vec): Vec => {
  const y1 = y * Math.cos(PITCH) - z * Math.sin(PITCH), z1 = y * Math.sin(PITCH) + z * Math.cos(PITCH)
  return [x * Math.cos(YAW) + z1 * Math.sin(YAW), y1, -x * Math.sin(YAW) + z1 * Math.cos(YAW)]
}

const LOOP = 17, RINGS = 8.5, STOPS = 12.5
const BED = 23 * 60 + 50, HIT = 28 * 60 + 13

/** An alarm clock that runs from bedtime to 4:13, rings, and starts over. */
export const alarmClock: Scene = (g) => {
  const w = g.cols * g.cw, h = g.rows * g.ch, size = Math.min(h / 3.35, w / 3.1)
  const at = { x: w * 0.5, y: h * 0.58 }

  // The clock itself never changes, so its shape and shading are worked out once.
  const part = new Int8Array(g.cols * g.rows).fill(-1), shade = new Float32Array(part.length)
  const faceX = new Float32Array(part.length), faceY = new Float32Array(part.length)
  for (let row = 0; row < g.rows; row++)
    for (let col = 0; col < g.cols; col++) {
      const sx = ((col + 0.5) * g.cw - at.x) / size, sy = (at.y - (row + 0.5) * g.ch) / size
      if (Math.abs(sx) > 1.5 || sy > 1.75 || sy < -1.6) continue
      let far = 0
      for (let step = 0; step < 40 && far < 6; step++) {
        const p = turned([sx, sy, 3 - far]), [near, kind] = clock(p)
        if (near < 0.004) {
          const e = 0.01, n: Vec = [
            clock(turned([sx + e, sy, 3 - far]))[0] - near,
            clock(turned([sx, sy + e, 3 - far]))[0] - near,
            clock(turned([sx, sy, 3 - far + e]))[0] - near,
          ]
          const size = length(...n) || 1, i = row * g.cols + col
          const lit = clamp((-0.52 * n[0] + 0.62 * n[1] + 0.58 * n[2]) / size)
          const back = clamp((0.8 * n[0] - 0.1 * n[1] + 0.1 * n[2]) / size)
          part[i] = kind
          shade[i] = 0.07 + 0.72 * lit + 0.5 * lit ** 14 + 0.22 * back
          faceX[i] = p[0]
          faceY[i] = p[1]
          break
        }
        far += near
      }
    }

  return (t) => {
    const now = t % LOOP, ringing = now > RINGS && now < STOPS
    const minutes = now < RINGS ? mix(BED, HIT, ease(0.4, RINGS, now)) : now < STOPS ? HIT : mix(HIT, BED + 1440, ease(STOPS + 0.8, LOOP, now))
    const hour = (minutes / 720) * Math.PI * 2, minute = (minutes / 60) * Math.PI * 2
    stars(g, t, h * 0.95, 0.006)

    // Sound leaves both bells in rings.
    if (ringing)
      for (let row = 0; row < g.rows; row++)
        for (let col = 0; col < g.cols; col++) {
          const x = ((col + 0.5) * g.cw - at.x) / size, y = (at.y - (row + 0.5) * g.ch) / size
          const d = length(Math.abs(x) - 0.62, y - 1.05), angle = Math.atan2(y - 0.95, Math.abs(x) - 0.55)
          const wave = bump(((d * 3.4 - (now - RINGS) * 5.5) % 1 + 1) % 1 - 0.5, 0.17)
          const v = wave * ease(0.5, 0.62, d) * (1 - ease(0.75, 1.25, d)) * bump(angle - 0.45, 0.75) * Math.min(1, (now - RINGS) * 4)
          if (v > 0.14) put(g, col, row, v * 0.9, ALARM, x < 0 ? "(" : ")")
        }

    const swing = ringing ? 0.045 * Math.sin(now * 60) : 0, cos = Math.cos(swing), sin = Math.sin(swing)
    for (let row = 0; row < g.rows; row++)
      for (let col = 0; col < g.cols; col++) {
        const dx = (col + 0.5) * g.cw - at.x, dy = (row + 0.5) * g.ch - at.y - size * 1.3
        const from = Math.floor((dx * cos + dy * sin + at.x) / g.cw), down = Math.floor((-dx * sin + dy * cos + at.y + size * 1.3) / g.ch)
        if (from < 0 || down < 0 || from >= g.cols || down >= g.rows) continue
        const i = down * g.cols + from
        if (part[i] < 0) continue
        if (part[i] !== FACE) {
          put(g, col, row, shade[i] * (part[i] === BODY ? 0.92 : 1), part[i] === BELL ? (ringing ? ALARM : ACCENT) : TEXT)
          continue
        }
        const x = faceX[i], y = faceY[i], r = length(x, y), turn = (Math.atan2(x, y) / (Math.PI * 2)) * 12
        const hand = (angle: number, reach: number, width: number) => {
          const along = x * Math.sin(angle) + y * Math.cos(angle)
          return along > -0.1 && along < reach && Math.abs(x * Math.cos(angle) - y * Math.sin(angle)) < width
        }
        if (hand(hour, 0.46, 0.055) || hand(minute, 0.7, 0.036) || r < 0.075) put(g, col, row, 1, ringing ? ALARM : TEXT, "@")
        else {
          const quarter = Math.abs(turn / 3 - Math.round(turn / 3)) * 3 < 0.16, mark = Math.abs(turn - Math.round(turn)) < 0.13
          if (r > (quarter ? 0.64 : 0.72) && r < 0.82 && (quarter || mark)) put(g, col, row, quarter ? 0.85 : 0.5)
          else put(g, col, row, 0.1 + 0.07 * noise(x * 6, y * 6, 3) + 0.06 * (0.5 - x * 0.5 + y * 0.5))
        }
      }
  }
}
