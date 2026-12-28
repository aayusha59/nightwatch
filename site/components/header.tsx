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
    const check = () => setScrolled(scrollY > 24)
    check()
    addEventListener("scroll", check, { passive: true })
    return () => removeEventListener("scroll", check)
  }, [])

  useEffect(() => {
    if (!open) return
    const wide = matchMedia("(min-width: 1024px)")
    const shut = () => setOpen(false)
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && shut()
    document.documentElement.style.overflow = "hidden"
    addEventListener("keydown", onKey)
    wide.addEventListener("change", shut)
    return () => {
      document.documentElement.style.overflow = ""
      removeEventListener("keydown", onKey)
      wide.removeEventListener("change", shut)
    }
  }, [open])

  return (
    <header className={cn("fixed inset-x-0 top-0 z-50 transition-[padding] duration-500", scrolled && !open && "px-3 pt-3 lg:px-6 lg:pt-4")}>
      <div
        className={cn(
          "relative z-10 mx-auto flex max-w-[1400px] items-center justify-between gap-4 rounded-2xl border transition-all duration-500",
          scrolled && !open ? "h-14 max-w-[1200px] border-white/10 bg-background/85 px-4 backdrop-blur-xl lg:px-6" : "h-20 border-transparent px-[clamp(1.5rem,4vw,3rem)]",
        )}
      >
        <a href="#top" className="rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setOpen(false)}>
          <Logo />
        </a>
        <nav aria-label="Page" className="hidden items-center gap-9 lg:flex">
          {SECTIONS.map(({ href, label }) => (
            <a key={href} href={href} className="rounded py-2 text-sm text-white/70 outline-none transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-ring">
              {label}
            </a>
          ))}
        </nav>
        <Button asChild size="sm" className="hidden lg:inline-flex">
          <a href={REPO}>View the code</a>
        </Button>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="mobile-menu"
          aria-label={open ? "Close the menu" : "Open the menu"}
          onClick={() => setOpen(!open)}
          className="-mr-2.5 flex size-11 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
        >
          {open ? <X className="size-6" /> : <Menu className="size-6" />}
        </button>
      </div>
      {open && (
        <div id="mobile-menu" className="fixed inset-0 flex flex-col justify-between overflow-y-auto bg-background px-6 pb-8 pt-28 lg:hidden">
          <nav aria-label="Page">
            {SECTIONS.map(({ href, label }) => (
              <a key={href} href={href} onClick={() => setOpen(false)} className="block py-3 text-4xl tracking-[-0.03em]">
                {label}
              </a>
            ))}
          </nav>
          <Button asChild size="lg" className="mt-8">
            <a href={REPO}>View the code</a>
          </Button>
        </div>
      )}
    </header>
  )
}
