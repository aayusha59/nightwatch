export function Mark({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={className}>
      <rect width="32" height="32" rx="9" className="fill-petal" />
      <path d="M24 19.4A9 9 0 1 1 13.2 7.2a7.6 7.6 0 0 0 10.8 12.2Z" />
      <circle cx="21.6" cy="10.4" r="2.4" />
    </svg>
  )
}

export function Logo() {
  return (
    <span className="flex items-center gap-2.5">
      <Mark className="size-8" />
      <span className="text-xl tracking-[-0.02em]">Nightwatch</span>
    </span>
  )
}
