import { ACCENT, TEXT, clamp, put, type Scene } from "./grid"

const LINKS = 6, AROUND = 190, THICK = 24
// Sized so that each link's end sits inside the next one.
const RING = 0.8, TUBE = 0.075, ROUND = 0.205, STRAIGHT = RING / 2 + TUBE - ROUND

/** A closed chain with one link for each network. It turns, and each link lights up in its turn. */
export const links: Scene = (g) => {
  const w = g.cols * g.cw, h = g.rows * g.ch, size = Math.min(w, h) * 0.4
  const depth = new Float32Array(g.cols * g.rows)

  // Points on one link, with the direction each one faces.
  const points: number[][] = []
  const side = STRAIGHT * 2, half = Math.PI * ROUND
  for (let i = 0; i < AROUND; i++) {
    // Along one straight side and round one end. The other half is the same, turned around.
    const flip = i % 2 ? -1 : 1, along = (i / AROUND) * (side + half), a = Math.max(0, along - side) / ROUND
    const cos = flip * Math.sin(a), sin = flip * Math.cos(a)
    const x = along < side ? flip * (along - STRAIGHT) : flip * STRAIGHT + cos * ROUND, y = sin * ROUND
    for (let j = 0; j < THICK; j++) {
      const b = (j / THICK) * Math.PI * 2, out = Math.cos(b), up = Math.sin(b)
      points.push([x + cos * out * TUBE, y + sin * out * TUBE, up * TUBE, cos * out, sin * out, up])
    }
  }

  const lean = { x: 0, y: 0 }
  return (t, pointer) => {
    depth.fill(-9)
    lean.x += ((pointer ? clamp(pointer.x / w, -0.5, 1.5) - 0.5 : 0) - lean.x) * 0.12
    lean.y += ((pointer ? clamp(pointer.y / h, -0.5, 1.5) - 0.5 : 0) - lean.y) * 0.12
    const spin = t * 0.22, tiltX = 0.5 + 0.2 * Math.sin(t * 0.31) + lean.y * 0.6, tiltY = 0.4 * Math.sin(t * 0.23) + lean.x * 0.8
    const cx = Math.cos(tiltX), sx = Math.sin(tiltX), cy = Math.cos(tiltY), sy = Math.sin(tiltY)
    const lit = Math.floor(t / 1.3) % LINKS
    for (let n = 0; n < LINKS; n++) {
      const place = (n / LINKS) * Math.PI * 2 + spin, cp = Math.cos(place), sp = Math.sin(place)
      const roll = n % 2 ? -0.62 : 0.95, cr = Math.cos(roll), sr = Math.sin(roll)
      const move = (x: number, y: number, z: number, far: number) => {
        // Roll the link, lay it along the circle, then tilt the whole chain.
        const y1 = y * cr - z * sr, z1 = y * sr + z * cr
        const X = (far + y1) * cp - x * sp, Y = (far + y1) * sp + x * cp
        const Y2 = Y * cx - z1 * sx, Z2 = Y * sx + z1 * cx
        return [X * cy + Z2 * sy, Y2, -X * sy + Z2 * cy]
      }
      for (const [x, y, z, nx, ny, nz] of points) {
        const [X, Y, Z] = move(x, y, z, RING), zoom = 3.4 / (3.4 - Z)
        const col = Math.floor((w / 2 + X * size * zoom) / g.cw), row = Math.floor((h / 2 + Y * size * zoom) / g.ch)
        if (col < 0 || row < 0 || col >= g.cols || row >= g.rows) continue
        const at = row * g.cols + col
        if (Z <= depth[at]) continue
        depth[at] = Z
        const [a, b, c] = move(nx, ny, nz, 0)
        const light = clamp(-0.5 * a - 0.55 * b + 0.67 * c), shine = light ** 12 * 0.5
        put(g, col, row, clamp((0.1 + 0.68 * light + shine) * (0.68 + 0.32 * (Z + 1))), n === lit ? ACCENT : TEXT)
      }
    }
  }
}
