import type { Metadata, Viewport } from "next"
import { Mona_Sans } from "next/font/google"
import type { ReactNode } from "react"
import "./globals.css"

const sans = Mona_Sans({ subsets: ["latin"], axes: ["wdth"], variable: "--font-sans" })
const host = process.env.VERCEL_PROJECT_PRODUCTION_URL
const title = "Nightwatch: set your alarm for a market cap"
const description = "Rings your iPhone's native alarm when a coin hits your target market cap. Works on Solana and EVM chains."

export const metadata: Metadata = {
  metadataBase: new URL(host ? `https://${host}` : "http://localhost:3000"),
  title,
  description,
  openGraph: { title, description, type: "website", url: "/", siteName: "Nightwatch" },
  twitter: { card: "summary_large_image", title, description },
}

export const viewport: Viewport = { themeColor: "#070b12", colorScheme: "dark" }

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={sans.variable}>
      <body>{children}</body>
    </html>
  )
}
