export type PinType =
  | "flyer"
  | "knocked"
  | "not_home"
  | "quote"
  | "comeback"
  | "not_interested"
  | "sale";

export interface PinTypeConfig {
  value: PinType;
  label: string;
  emoji: string;
  /** Solid hex/rgb fallback used by Leaflet div icon (CSS vars don't work inside L.divIcon HTML reliably across browsers without inheritance, so we duplicate). */
  color: string;
  /** Tailwind background class using semantic token */
  bgClass: string;
  fgClass: string;
}

export const PIN_TYPES: PinTypeConfig[] = [
  { value: "flyer", label: "Flyer Delivered", emoji: "📄", color: "#f4c430", bgClass: "bg-pin-flyer", fgClass: "text-pin-flyer-foreground" },
  { value: "not_home", label: "Not Home", emoji: "🏚️", color: "#94a3b8", bgClass: "bg-pin-not-home", fgClass: "text-pin-not-home-foreground" },
  { value: "quote", label: "Quote Given", emoji: "💬", color: "#3b82f6", bgClass: "bg-pin-quote", fgClass: "text-pin-quote-foreground" },
  { value: "not_interested", label: "Not Interested", emoji: "✕", color: "#ef4444", bgClass: "bg-pin-not-interested", fgClass: "text-pin-not-interested-foreground" },
  { value: "sale", label: "Sale / Closed", emoji: "⭐", color: "#eab308", bgClass: "bg-pin-sale", fgClass: "text-pin-sale-foreground" },
];

// Legacy types still present in DB but not user-selectable
const LEGACY_PIN_TYPES: PinTypeConfig[] = [
  { value: "comeback", label: "Comeback", emoji: "🔁", color: "#f97316", bgClass: "bg-pin-comeback", fgClass: "text-pin-comeback-foreground" },
  { value: "knocked", label: "Knocked", emoji: "🚪", color: "#22c55e", bgClass: "bg-pin-knocked", fgClass: "text-pin-knocked-foreground" },
];

const ALL_PIN_TYPES = [...PIN_TYPES, ...LEGACY_PIN_TYPES];

export const PIN_TYPE_MAP: Record<PinType, PinTypeConfig> = ALL_PIN_TYPES.reduce(
  (acc, t) => {
    acc[t.value] = t;
    return acc;
  },
  {} as Record<PinType, PinTypeConfig>,
);

export function getPinConfig(type: PinType): PinTypeConfig {
  return PIN_TYPE_MAP[type];
}
