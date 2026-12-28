"use client"

import { useEffect, useRef } from "react"
import { Mesh, Program, Renderer, Triangle } from "ogl"

const VERTEX = `
attribute vec2 position;
void main() { gl_Position = vec4(position, 0.0, 1.0); }`

const FRAGMENT = `
precision highp float;
uniform float iTime;
uniform vec2 iResolution;
uniform vec2 mouse;
uniform vec3 color;

float noise(vec2 st) { return fract(sin(dot(st, vec2(12.9898, 78.233))) * 43758.5453123); }

float ray(vec2 source, vec2 direction, vec2 coord, float seedA, float seedB, float speed) {
  vec2 toCoord = coord - source;
  float far = length(toCoord);
  float angle = dot(normalize(toCoord), direction);
  angle += 0.01 * sin(iTime * 2.0 + far * 0.01);
  float spread = pow(max(angle, 0.0), 1.0 / 1.2);
  float reach = clamp(1.0 - far / (iResolution.x * 2.0), 0.0, 1.0) * clamp(1.0 - far / iResolution.x, 0.5, 1.0);
  float beam = 0.75 + 0.15 * sin(angle * seedA + iTime * speed) + 0.2 * cos(-angle * seedB + iTime * speed);
  return clamp(beam, 0.0, 1.0) * reach * spread;
}

void main() {
  vec2 coord = vec2(gl_FragCoord.x, iResolution.y - gl_FragCoord.y);
  vec2 source = vec2(0.5 * iResolution.x, -0.2 * iResolution.y);
  vec2 direction = normalize(mix(vec2(0.0, 1.0), normalize(mouse * iResolution - source), 0.1));
  float light = ray(source, direction, coord, 36.2214, 21.11349, 1.1) * 0.5
              + ray(source, direction, coord, 22.3991, 18.0234, 0.8) * 0.4;
  light *= 0.9 + 0.1 * noise(coord * 0.01 + iTime * 0.1);
  light *= 0.12 + 0.68 * pow(1.0 - coord.y / iResolution.y, 1.4);
  gl_FragColor = vec4(color * light, light);
}`

const rgb = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)

/** Light from the top of the page. A new color fades in instead of cutting. */
export function LightRays({ color }: { color: string }) {
  const box = useRef<HTMLDivElement>(null)
  const goal = useRef(rgb(color))

  useEffect(() => {
    goal.current = rgb(color)
  }, [color])

  useEffect(() => {
    const parent = box.current!
    let renderer: Renderer
    try {
      renderer = new Renderer({ dpr: 1, alpha: true, premultipliedAlpha: true })
    } catch {
      return // no WebGL: the page keeps its plain background
    }
    const { gl } = renderer
    const uniforms = {
      iTime: { value: 0 },
      iResolution: { value: [1, 1] },
      mouse: { value: [0.5, 0.5] },
      color: { value: [...goal.current] },
    }
    const scene = new Mesh(gl, { geometry: new Triangle(gl), program: new Program(gl, { vertex: VERTEX, fragment: FRAGMENT, uniforms }) })
    const pointer = [0.5, 0.5]
    const still = matchMedia("(prefers-reduced-motion: reduce)")
    let frame = 0

    const resize = () => {
      renderer.setSize(parent.clientWidth, parent.clientHeight)
      uniforms.iResolution.value = [gl.canvas.width, gl.canvas.height]
    }
    const follow = (event: PointerEvent) => {
      pointer[0] = event.clientX / innerWidth
      pointer[1] = event.clientY / innerHeight
    }
    const draw = (time: number) => {
      if (!still.matches) {
        uniforms.iTime.value = time / 1000
        uniforms.mouse.value = uniforms.mouse.value.map((v, i) => v + (pointer[i] - v) * 0.08)
      }
      uniforms.color.value = uniforms.color.value.map((v, i) => v + (goal.current[i] - v) * 0.06)
      renderer.render({ scene })
      frame = requestAnimationFrame(draw)
    }

    resize()
    parent.append(gl.canvas)
    addEventListener("resize", resize)
    addEventListener("pointermove", follow)
    frame = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(frame)
      removeEventListener("resize", resize)
      removeEventListener("pointermove", follow)
      gl.canvas.remove()
      gl.getExtension("WEBGL_lose_context")?.loseContext()
    }
  }, [])

  return <div ref={box} aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" />
}
