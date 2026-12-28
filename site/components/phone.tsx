import { capAt, clockAt, millions } from "@/lib/night"
import type { Night } from "@/components/use-night"
import { cn } from "@/lib/utils"

export function Phone({ night, onStop }: { night: Night; onStop: () => void }) {
  const ringing = night.phase === "ringing"
  return (
    <div className={cn("w-[276px] rounded-[50px] border border-white/20 bg-[#1b2130] p-2.5 shadow-[0_40px_60px_-20px_rgb(0_0_0/0.7)]", ringing && "animate-shake")}>
      <div className={cn("flex h-[540px] flex-col items-center rounded-[40px] px-4 pb-5 pt-3.5 text-center", ringing ? "bg-alarm text-alarm-foreground" : "bg-[#05070d]")}>
        <div aria-hidden className="h-6 w-[84px] rounded-full bg-black" />
        <p className={cn("mt-8 text-[80px] font-semibold leading-none tracking-[-0.04em]", !ringing && "text-white/75")}>{clockAt(night.step)}</p>
        {ringing && (
          <>
            <div className="mt-7 w-full rounded-2xl bg-[#060a14] px-4 py-3 text-left text-sm leading-snug text-white">
              <p className="font-semibold">Nightwatch</p>
              <p>MCAP HIT</p>
              <p className="text-white/80">
                OWL on Solana is at {millions(capAt(night.step) + 0.01)}. Your target was {millions(night.target)}.
              </p>
            </div>
            <p className="mt-auto text-xl font-semibold">Timer done</p>
            <button type="button" onClick={onStop} className="mt-4 h-[70px] w-full rounded-full bg-[#060a14] text-2xl font-semibold text-white outline-none transition-transform active:scale-[0.97] focus-visible:ring-4 focus-visible:ring-white">
              Stop
            </button>
          </>
        )}
      </div>
    </div>
  )
}
