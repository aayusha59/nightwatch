import { city } from "./city"
import { alarmClock } from "./clock"
import type { Scene } from "./grid"
import { lighthouse } from "./lighthouse"
import { links } from "./links"
import { owl } from "./owl"
import { plane } from "./plane"
import { pool } from "./pool"
import { sleeper } from "./sleeper"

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
  clock: { draw: alarmClock, from: 3 },
  plane: { draw: plane, from: 9 },
  pool: { draw: pool, from: 9 },
  links: { draw: links, from: 1 },
  owl: { draw: owl, from: 1 },
  lighthouse: { draw: lighthouse, from: 4.2 },
  sleeper: { draw: sleeper, from: 2.3 },
} satisfies Record<string, Drawing>
