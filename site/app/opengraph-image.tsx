import { ImageResponse } from "next/og"

export const alt = "Nightwatch. Set your alarm for a market cap."
export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

export default function Image() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "#ffad3d", color: "#060a14", padding: 72, justifyContent: "space-between" }}>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 660 }}>
          <div style={{ fontSize: 40, display: "flex" }}>Nightwatch</div>
          <div style={{ fontSize: 84, lineHeight: 1.04, letterSpacing: -3, display: "flex" }}>Set your alarm for a market cap</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 350, height: 660, borderRadius: 60, background: "#060a14", color: "#ffffff", padding: "40px 26px" }}>
          <div style={{ fontSize: 118, lineHeight: 1, letterSpacing: -4, display: "flex" }}>4:13</div>
          <div style={{ display: "flex", flexDirection: "column", marginTop: 44, width: "100%", borderRadius: 26, background: "#1a2334", padding: "20px 24px", fontSize: 24, lineHeight: 1.4 }}>
            <div style={{ display: "flex" }}>MCAP HIT</div>
            <div style={{ display: "flex", color: "#c4ccda" }}>OWL is at $5.01M</div>
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", marginTop: 40, width: "100%", height: 92, borderRadius: 46, background: "#ffad3d", color: "#060a14", fontSize: 36 }}>Stop</div>
        </div>
      </div>
    ),
    size,
  )
}
