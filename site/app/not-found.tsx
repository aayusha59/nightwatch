import { Button } from "@/components/ui/button"

export default function NotFound() {
  return (
    <main className="container flex min-h-svh flex-col items-start justify-center">
      <h1 className="text-5xl tracking-[-0.04em] lg:text-7xl">Nothing on watch here</h1>
      <p className="mt-6 text-lg text-muted-foreground">This page doesn&apos;t exist.</p>
      <Button size="lg" className="mt-10" asChild>
        <a href="/">Go to the home page</a>
      </Button>
    </main>
  )
}
