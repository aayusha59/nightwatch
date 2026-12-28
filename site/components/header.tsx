"use client"

import { useEffect, useState } from "react"
import { Menu, X } from "lucide-react"
import { Logo } from "@/components/logo"
import { Button } from "@/components/ui/button"
import { REPO, SECTIONS } from "@/lib/links"
import { cn } from "@/lib/utils"

export function Header() {
  const [scrolled, setScrolled] = useState(false)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const check = () => setScrolled(scrollY > 10)
    check()
    addEventListener("scroll", check, { passive: true })
    return () => removeEventListener("scroll", check)
  }, [])

  useEffect(() => {
    if (!open) return
    const close = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false)
    addEventListener("keydown", close)
    return () => removeEventListener("keydown", close)
  }, [open])

  return (
    <header className={cn("fixed inset-x-0 top-0 z-50 border-b border-transparent transition-colors duration-300", (scrolled || open) && "border-border bg-background/90 backdrop-blur-lg")}>
      <div className="container flex h-[72px] items-center justify-between gap-4">
        <a href="#top" className="rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setOpen(false)}>
          <Logo />
        </a>
        <nav aria-label="Page" className="hidden rounded-full border bg-card/70 p-1 lg:flex">
          {SECTIONS.map(({ href, label }) => (
            <a key={href} href={href} className="rounded-full px-4 py-2 text-sm font-medium text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
              {label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <Button asChild className="hidden sm:inline-flex">
            <a href={REPO}>View the code</a>
          </Button>
          <Button variant="outline" size="icon" className="lg:hidden" aria-expanded={open} aria-controls="mobile-menu" aria-label={open ? "Close the menu" : "Open the menu"} onClick={() => setOpen(!open)}>
            {open ? <X /> : <Menu />}
          </Button>
        </div>
      </div>
      {open && (
        <nav id="mobile-menu" aria-label="Page" className="container pb-5 lg:hidden">
          {[...SECTIONS, { href: REPO, label: "View the code" }].map(({ href, label }) => (
            <a key={href} href={href} onClick={() => setOpen(false)} className="block border-t py-4 text-lg font-medium">
              {label}
            </a>
          ))}
        </nav>
      )}
    </header>
  )
}
