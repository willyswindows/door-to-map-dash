import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { X, ChevronRight, ChevronLeft, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

export type TourStep = {
  /** CSS selector for the element to highlight. If omitted, step is a centered modal. */
  selector?: string;
  title: string;
  body: string;
  /** Preferred placement of the tooltip relative to the target. */
  placement?: "top" | "bottom" | "left" | "right" | "center";
};

interface TourProps {
  steps: TourStep[];
  open: boolean;
  onClose: () => void;
  onFinish?: () => void;
}

type Rect = { top: number; left: number; width: number; height: number };

const PADDING = 8;
const TOOLTIP_WIDTH = 320;
const TOOLTIP_GAP = 14;

export function Tour({ steps, open, onClose, onFinish }: TourProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [tick, setTick] = useState(0);

  const step = steps[stepIndex];

  useEffect(() => {
    if (!open) setStepIndex(0);
  }, [open]);

  // Recompute target rect on step change / resize / scroll
  const measure = useCallback(() => {
    if (!step?.selector) {
      setRect(null);
      return;
    }
    const el = document.querySelector<HTMLElement>(step.selector);
    if (!el) {
      setRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
  }, [step]);

  useLayoutEffect(() => {
    if (!open) return;
    measure();
  }, [open, stepIndex, tick, measure]);

  useEffect(() => {
    if (!open) return;
    const handler = () => setTick((t) => t + 1);
    window.addEventListener("resize", handler);
    window.addEventListener("scroll", handler, true);
    const interval = window.setInterval(handler, 400);
    return () => {
      window.removeEventListener("resize", handler);
      window.removeEventListener("scroll", handler, true);
      window.clearInterval(interval);
    };
  }, [open]);

  if (!open || !step) return null;

  const isLast = stepIndex === steps.length - 1;
  const isFirst = stepIndex === 0;

  const next = () => {
    if (isLast) {
      onFinish?.();
      onClose();
    } else {
      setStepIndex((i) => i + 1);
    }
  };
  const prev = () => setStepIndex((i) => Math.max(0, i - 1));

  // Compute tooltip position
  const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
  const vh = typeof window !== "undefined" ? window.innerHeight : 768;

  let tooltipStyle: React.CSSProperties = {
    width: Math.min(TOOLTIP_WIDTH, vw - 24),
  };

  if (rect && step.placement !== "center") {
    const placement = step.placement ?? autoPlacement(rect, vw, vh);
    const w = Math.min(TOOLTIP_WIDTH, vw - 24);
    let top = 0;
    let left = 0;
    switch (placement) {
      case "top":
        top = rect.top - TOOLTIP_GAP;
        left = rect.left + rect.width / 2 - w / 2;
        tooltipStyle.transform = "translateY(-100%)";
        break;
      case "bottom":
        top = rect.top + rect.height + TOOLTIP_GAP;
        left = rect.left + rect.width / 2 - w / 2;
        break;
      case "left":
        top = rect.top + rect.height / 2;
        left = rect.left - TOOLTIP_GAP;
        tooltipStyle.transform = "translate(-100%, -50%)";
        break;
      case "right":
        top = rect.top + rect.height / 2;
        left = rect.left + rect.width + TOOLTIP_GAP;
        tooltipStyle.transform = "translateY(-50%)";
        break;
    }
    // Clamp horizontally
    left = Math.max(12, Math.min(left, vw - w - 12));
    tooltipStyle.top = Math.max(12, top);
    tooltipStyle.left = left;
  } else {
    tooltipStyle.top = "50%";
    tooltipStyle.left = "50%";
    tooltipStyle.transform = "translate(-50%, -50%)";
  }

  // Build SVG mask cutout for the spotlight
  const cutout = rect
    ? {
        x: Math.max(0, rect.left - PADDING),
        y: Math.max(0, rect.top - PADDING),
        w: rect.width + PADDING * 2,
        h: rect.height + PADDING * 2,
      }
    : null;

  return (
    <div
      className="fixed inset-0 z-[2000] animate-in fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="Tutorial"
    >
      {/* Spotlight mask */}
      <svg
        className="absolute inset-0 h-full w-full pointer-events-auto"
        onClick={(e) => {
          // clicks on the dimmed area do nothing (prevent accidental close)
          e.stopPropagation();
        }}
      >
        <defs>
          <mask id="tour-mask">
            <rect width="100%" height="100%" fill="white" />
            {cutout && (
              <rect
                x={cutout.x}
                y={cutout.y}
                width={cutout.w}
                height={cutout.h}
                rx={14}
                ry={14}
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect
          width="100%"
          height="100%"
          fill="rgba(0,0,0,0.6)"
          mask="url(#tour-mask)"
        />
      </svg>

      {/* Highlight ring */}
      {cutout && (
        <div
          className="absolute pointer-events-none rounded-2xl ring-2 ring-primary shadow-[0_0_0_4px_rgba(59,130,246,0.25)] transition-all duration-200"
          style={{
            top: cutout.y,
            left: cutout.x,
            width: cutout.w,
            height: cutout.h,
          }}
        />
      )}

      {/* Tooltip */}
      <div
        className={cn(
          "absolute bg-card text-card-foreground border border-border rounded-2xl shadow-2xl p-4",
          "animate-in fade-in zoom-in-95",
        )}
        style={tooltipStyle}
      >
        <div className="flex items-start gap-2">
          <div className="h-8 w-8 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Step {stepIndex + 1} of {steps.length}
            </p>
            <h3 className="text-base font-bold leading-tight mt-0.5">{step.title}</h3>
          </div>
          <button
            type="button"
            onClick={() => {
              onFinish?.();
              onClose();
            }}
            className="h-7 w-7 rounded-full hover:bg-muted flex items-center justify-center text-muted-foreground shrink-0"
            aria-label="Skip tutorial"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="text-sm text-muted-foreground mt-2 leading-relaxed">{step.body}</p>

        {/* Progress dots */}
        <div className="flex items-center gap-1.5 mt-4">
          {steps.map((_, i) => (
            <span
              key={i}
              className={cn(
                "h-1.5 rounded-full transition-all",
                i === stepIndex ? "w-6 bg-primary" : "w-1.5 bg-muted",
              )}
            />
          ))}
        </div>

        <div className="flex items-center justify-between gap-2 mt-4">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              onFinish?.();
              onClose();
            }}
            className="text-muted-foreground"
          >
            Skip
          </Button>
          <div className="flex items-center gap-2">
            {!isFirst && (
              <Button variant="outline" size="sm" onClick={prev} className="gap-1">
                <ChevronLeft className="h-4 w-4" />
                Back
              </Button>
            )}
            <Button size="sm" onClick={next} className="gap-1">
              {isLast ? "Done" : "Next"}
              {!isLast && <ChevronRight className="h-4 w-4" />}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function autoPlacement(rect: Rect, vw: number, vh: number): "top" | "bottom" | "left" | "right" {
  const spaceBelow = vh - (rect.top + rect.height);
  const spaceAbove = rect.top;
  if (spaceBelow > 200) return "bottom";
  if (spaceAbove > 200) return "top";
  if (rect.left > vw / 2) return "left";
  return "right";
}
