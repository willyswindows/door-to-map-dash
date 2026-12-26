export type PinType =
  | "flyer"
  | "not_home"
  | "comeback"
  | "quote"
  | "not_interested"
  | "sale";

export interface PinTypeConfig {
  value: PinType;
  label: string;
  emoji: string;
  color: string;
  bgClass: string;
  fgClass: string;
}

export const PIN_TYPES: PinTypeConfig[] = [
  { value: "flyer", label: "Flyer Delivered", emoji: "📄", color: "#f4c430", bgClass: "bg-pin-flyer", fgClass: "text-pin-flyer-foreground" },
  { value: "not_home", label: "Not Home", emoji: "🏚️", color: "#94a3b8", bgClass: "bg-pin-not-home", fgClass: "text-pin-not-home-foreground" },
  { value: "comeback", label: "Come Back", emoji: "↩️", color: "#f59e0b", bgClass: "bg-pin-comeback", fgClass: "text-pin-comeback-foreground" },
  { value: "quote", label: "Quote Given", emoji: "💬", color: "#3b82f6", bgClass: "bg-pin-quote", fgClass: "text-pin-quote-foreground" },
  { value: "not_interested", label: "Not Interested", emoji: "✕", color: "#ef4444", bgClass: "bg-pin-not-interested", fgClass: "text-pin-not-interested-foreground" },
  { value: "sale", label: "Sale / Closed", emoji: "⭐", color: "#eab308", bgClass: "bg-pin-sale", fgClass: "text-pin-sale-foreground" },
];

export const PIN_TYPE_MAP: Record<PinType, PinTypeConfig> = PIN_TYPES.reduce(
  (acc, t) => {
    acc[t.value] = t;
    return acc;
  },
  {} as Record<PinType, PinTypeConfig>,
);

const FALLBACK: PinTypeConfig = PIN_TYPES[0];

export function getPinConfig(type: PinType | string): PinTypeConfig {
  return PIN_TYPE_MAP[type as PinType] ?? FALLBACK;
}
