// Willy's SOP pricing engine. Pure functions only — no network, no database —
// so the same numbers are used by the quote builder, Jobber sync and commissions.

export const RATES = {
  exteriorPerPane: 9,
  interiorPerPaneWithExterior: 5.5,
  interiorPerPaneAlone: 9,
  gutterPerLinearFt: 1.75,
  roofPerSqFt: 0.4,
  houseWashPerSqFtPerStory: 0.1,
  gstRate: 0.05,
} as const;

export type PlanType = "one_time" | "bi_annual" | "quarterly";

// minimumVisit is the lowest pre-GST price for any single visit on that plan.
export const PLANS: Record<PlanType, { label: string; visitsPerYear: number; discountPerVisit: number; minimumVisit: number }> = {
  one_time: { label: "One-Time Clean", visitsPerYear: 1, discountPerVisit: 0, minimumVisit: 275 },
  bi_annual: { label: "Bi-Annual Plan", visitsPerYear: 2, discountPerVisit: 50, minimumVisit: 225 },
  quarterly: { label: "Quarterly Plan", visitsPerYear: 4, discountPerVisit: 100, minimumVisit: 175 },
};

export interface QuoteInput {
  plan: PlanType;
  exteriorPanes?: number;
  interiorPanes?: number;
  gutterLinearFt?: number;
  roofSqFt?: number;
  houseWashSqFt?: number;
  houseWashStories?: number;
}

export interface LineItem {
  key: string;
  name: string;
  description: string;
  quantity: number;
  unitPrice: number;
  total: number;
}

export interface VisitPrice {
  label: string;
  lineItems: LineItem[];
  subtotal: number;
  gst: number;
  total: number;
}

export interface QuoteResult {
  plan: PlanType;
  firstVisit: VisitPrice;
  /** Price of each later plan visit (exterior windows only). Null for one-time cleans. */
  recurringVisit: VisitPrice | null;
  recurringVisitCount: number;
  errors: string[];
}

const round = (n: number) => Math.round(n * 100) / 100;
const qty = (n: number | undefined) => (n && n > 0 ? n : 0);

function line(key: string, name: string, description: string, quantity: number, unitPrice: number): LineItem {
  return { key, name, description, quantity, unitPrice, total: round(quantity * unitPrice) };
}

function finishVisit(label: string, items: LineItem[], plan: PlanType): VisitPrice {
  let subtotal = round(items.reduce((s, i) => s + i.total, 0));
  const minimum = PLANS[plan].minimumVisit;
  if (subtotal > 0 && subtotal < minimum) {
    const top = round(minimum - subtotal);
    items.push(line("minimum", "Minimum Charge Adjustment", `Brings visit to the $${minimum} ${PLANS[plan].label} minimum`, 1, top));
    subtotal = minimum;
  }
  const gst = round(subtotal * RATES.gstRate);
  return { label, lineItems: items, subtotal, gst, total: round(subtotal + gst) };
}

function exteriorWindows(input: QuoteInput, plan: PlanType): LineItem[] {
  const panes = qty(input.exteriorPanes);
  if (!panes) return [];
  const items = [line("exterior_windows", "Exterior Window Cleaning", `${panes} panes`, panes, RATES.exteriorPerPane)];
  const discount = PLANS[plan].discountPerVisit;
  if (discount > 0) {
    // Discount never takes exterior windows below $0.
    const applied = Math.min(discount, items[0].total);
    items.push(line(`${plan}_discount`, `${PLANS[plan].label} Discount`, "Per-visit plan discount", 1, -applied));
  }
  return items;
}

export function priceQuote(input: QuoteInput): QuoteResult {
  const errors: string[] = [];
  const plan = input.plan;
  const ext = qty(input.exteriorPanes);

  if (plan !== "one_time" && !ext) errors.push("Plans require exterior windows.");
  if (qty(input.roofSqFt) && !qty(input.gutterLinearFt))
    errors.push("Roof cleaning includes gutter cleaning — enter the gutter linear footage.");
  if (qty(input.houseWashSqFt) && !qty(input.houseWashStories)) errors.push("Enter the number of stories for house washing.");

  const first: LineItem[] = [...exteriorWindows(input, plan)];

  const interior = qty(input.interiorPanes);
  if (interior) {
    const rate = ext ? RATES.interiorPerPaneWithExterior : RATES.interiorPerPaneAlone;
    first.push(line("interior_windows", "Interior Window Cleaning", `${interior} panes`, interior, rate));
  }

  const gutterFt = qty(input.gutterLinearFt);
  if (gutterFt) {
    first.push(line("gutters", "Gutter Cleaning", `${gutterFt} linear ft`, gutterFt, RATES.gutterPerLinearFt));
  }

  const roof = qty(input.roofSqFt);
  if (roof) {
    first.push(line("roof", "Roof Cleaning", `${roof} sq ft (gutter cleaning included above)`, roof, RATES.roofPerSqFt));
  }

  const washSqFt = qty(input.houseWashSqFt);
  const stories = qty(input.houseWashStories);
  if (washSqFt && stories) {
    first.push(
      line("house_wash", "House Washing", `${washSqFt} sq ft, ${stories} ${stories === 1 ? "story" : "stories"}`, washSqFt, round(RATES.houseWashPerSqFtPerStory * stories)),
    );
  }

  if (!first.length) errors.push("Add at least one service.");

  const firstVisit = finishVisit(plan === "one_time" ? "Clean" : "Visit 1", first, plan);

  let recurringVisit: VisitPrice | null = null;
  if (plan !== "one_time" && ext) {
    recurringVisit = finishVisit("Each later visit", exteriorWindows(input, plan), plan);
  }

  return {
    plan,
    firstVisit,
    recurringVisit,
    recurringVisitCount: PLANS[plan].visitsPerYear - 1,
    errors,
  };
}
