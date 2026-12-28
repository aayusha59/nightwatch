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
      <div style={{ width: "100%", height: "100%", display: "flex", background: "#090a0c", color: "#edeff2" }}>
        <img src={`data:image/png;base64,${scene}`} width={1200} height={630} style={{ position: "absolute", left: 0, top: 0 }} />
        <div style={{ position: "absolute", left: 0, top: 0, width: 1200, height: 630, backgroundImage: "linear-gradient(to right, rgba(9,10,12,0.7) 35%, rgba(9,10,12,0) 62%)" }} />
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72 }}>
          <div style={{ display: "flex", fontSize: 42, letterSpacing: -1 }}>Nightwatch</div>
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
