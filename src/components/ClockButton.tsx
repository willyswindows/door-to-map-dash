import { useEffect, useState } from "react";
import { Clock, LogOut as ClockOutIcon, Play, Loader2 } from "lucide-react";
import { useShift, formatElapsed } from "@/hooks/use-shift";
import { cn } from "@/lib/utils";

/**
 * Big, impossible-to-miss clock in/out button.
 * - Green when clocked OUT (tap to clock in)
 * - Red with live timer when clocked IN (tap to clock out)
 */
export function ClockButton({ className }: { className?: string }) {
  const { activeShift, loading, busy, clockIn, clockOut } = useShift();
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!activeShift) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [activeShift]);

  if (loading) return null;

  const isIn = !!activeShift;

  return (
    <button
      type="button"
      onClick={() => (isIn ? clockOut() : clockIn())}
      disabled={busy}
      className={cn(
        "group flex items-center gap-2 rounded-full px-4 h-12 shadow-xl text-sm font-semibold transition-all active:scale-95 disabled:opacity-70",
        isIn
          ? "bg-red-600 hover:bg-red-700 text-white pr-5"
          : "bg-emerald-600 hover:bg-emerald-700 text-white",
        className,
      )}
      aria-label={isIn ? "Clock out" : "Clock in"}
    >
      {busy ? (
        <Loader2 className="h-5 w-5 animate-spin" />
      ) : isIn ? (
        <ClockOutIcon className="h-5 w-5" />
      ) : (
        <Play className="h-5 w-5 fill-current" />
      )}
      {isIn ? (
        <>
          <span>Clock out</span>
          <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-black/20 px-2 py-0.5 text-xs font-mono tabular-nums">
            <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
            {formatElapsed(activeShift.clock_in_time, now)}
          </span>
        </>
      ) : (
        <span>Clock in</span>
      )}
    </button>
  );
}

/** Small inline indicator (used on Team page next to a rep). */
export function LiveIndicator({ label = "Live" }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 px-2 py-0.5 text-[10px] font-semibold">
      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
      {label}
    </span>
  );
}
