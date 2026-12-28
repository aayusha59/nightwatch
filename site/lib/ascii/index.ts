import { city } from "./city"
import type { Scene } from "./grid"
import { links } from "./links"
import { owl } from "./owl"

/** `from` is the second a scene opens on. It's also the picture people see when they ask for less motion. */
export type Drawing = {
  draw: Scene
  from: number
  /** Smaller characters on phones, for a scene with writing in it. */
  fine?: boolean
}

export const SCENES = {
  city: { draw: city(false), from: 3 },
  dawn: { draw: city(true), from: 2 },
  links: { draw: links, from: 1 },
  owl: { draw: owl, from: 1 },
} satisfies Record<string, Drawing>
