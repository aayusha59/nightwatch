import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { ImageResponse } from "next/og"

export const alt = "Nightwatch. Set your alarm for a market cap."
export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

export default async function Image() {
  const scene = await readFile(join(process.cwd(), "images/share.png"), "base64")
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "#000", color: "#ecebe7" }}>
        <img src={`data:image/png;base64,${scene}`} width={1200} height={630} style={{ position: "absolute", left: 0, top: 0 }} />
        <div style={{ position: "absolute", left: 0, top: 0, width: 1200, height: 630, backgroundImage: "linear-gradient(to right, rgba(0,0,0,0.7) 35%, rgba(0,0,0,0) 62%)" }} />
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 38 }}>
            <svg width="54" height="54" viewBox="0 0 32 32">
              <rect width="32" height="32" rx="9" fill="#eca8d6" />
              <path d="M24 19.4A9 9 0 1 1 13.2 7.2a7.6 7.6 0 0 0 10.8 12.2Z" fill="#000" />
              <circle cx="21.6" cy="10.4" r="2.4" fill="#000" />
            </svg>
            Nightwatch
          </div>
          <div style={{ display: "flex", flexDirection: "column", fontSize: 98, lineHeight: 1, letterSpacing: -4 }}>
            <div style={{ display: "flex" }}>Set your alarm</div>
            <div style={{ display: "flex" }}>for a market cap</div>
          </div>
        </div>
      </div>
    ),
    size,
  )
}
