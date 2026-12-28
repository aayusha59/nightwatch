import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

type FeatureCardProps = { title: string; description: string; className?: string; children: ReactNode }

export function FeatureCard({ title, description, className, children }: FeatureCardProps) {
  return (
    <div className={cn("flex flex-col rounded-2xl border bg-card/80 p-6 md:p-7", className)}>
      <h3 className="text-xl font-semibold">{title}</h3>
      <p className="mt-2 max-w-[56ch] leading-relaxed text-muted-foreground">{description}</p>
      <div className="mt-auto pt-7">{children}</div>
    </div>
  )
}
