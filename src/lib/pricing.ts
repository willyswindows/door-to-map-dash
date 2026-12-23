// Willy's SOP pricing engine. Pure functions only — no network, no database —
// so the same numbers are used by the quote builder, Jobber sync and commissions.

export const RATES = {
  exteriorPerPane: 9,
  /** Exterior windows bundled into a house wash are charged at the old $7 rate. */
  exteriorPerPaneWithHouseWash: 7,
  interiorPerPaneWithExterior: 5.5,
  interiorPerPaneAlone: 9,
  gutterPerLinearFt: 1.75,
  roofPerSqFt: 0.4,
  houseWashPerSqFtPerStory: 0.1,
  gstRate: 0.05,
} as const;

import catalog from "./jobber-catalog.json";

export interface CatalogItem {
  jobberId: string;
  name: string;
  description: string;
  defaultPrice: number;
}

export const CATALOG: CatalogItem[] = catalog;

/** Catalog items that are priced by SOP inputs rather than picked as add-ons. */
export function isSopItem(jobberId: string): boolean {
  const ids = [
    ...Object.values(SOP_ITEMS.exterior),
    SOP_ITEMS.interior,
    ...Object.values(SOP_ITEMS.gutters),
    SOP_ITEMS.roof,
    ...Object.values(SOP_ITEMS.houseWash),
  ].map((c) => c.jobberId);
  return ids.includes(jobberId);
}

function item(name: string): CatalogItem {
  const found = CATALOG.find((c) => c.name.trim() === name);
  if (!found) throw new Error(`Jobber catalog item not found: ${name}`);
  return found;
}

/** Catalog items priced by the SOP rates. Every other catalog item uses its Jobber default price. */
export const SOP_ITEMS = {
  exterior: {
    one_time: item("Exterior Window Cleaning - One Time Clean"),
    bi_annual: item("Bi Annual Service Plan - Exterior Windows"),
    quarterly: item("Quarterly Service Plan - Exterior Windows"),
  },
  interior: item("Interior Window Cleaning"),
  // All gutter cleaning is $1.75/linear ft.
  gutters: {
    interior: item("Interior Gutter Cleaning"),
    interior_vac: item("Interior Gutter Cleaning - Gutter Vac"),
    exterior: item("Exterior Gutter Cleaning"),
  },
  roof: item("Asphalt Roof Clean"),
  // All siding types are $0.10/sq ft/story.
  houseWash: {
    vinyl: item("Vinyl/Hardie Board/Painted Wood House Wash"),
    stucco: item("Stucco House Wash"),
    cedar: item("Cedar Shake and Stained Wood House Wash"),
  },
} as const;

export type GutterType = keyof typeof SOP_ITEMS.gutters;
export type SidingType = keyof typeof SOP_ITEMS.houseWash;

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
  gutterType?: GutterType;
  roofSqFt?: number;
  houseWashSqFt?: number;
  houseWashStories?: number;
  sidingType?: SidingType;
  /** Any other catalog item, at its Jobber default price. Added to the first visit only. */
  addOns?: { jobberId: string; quantity: number }[];
}

export interface LineItem {
  key: string;
  /** Jobber product/service id; null for app-generated lines like the minimum adjustment. */
  jobberId: string | null;
  name: string;
  description: string;
  quantity: number;
  unitPrice: number;
  total: number;
  /** Rep-only detail (pane counts, sq ft). Never sent to Jobber, so customers can't back out the rates. */
  detail?: string;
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
  /** First visit + all later visits in the first year, before GST. */
  annualSubtotal: number;
  errors: string[];
}

const round = (n: number) => Math.round(n * 100) / 100;
const qty = (n: number | undefined) => (n && n > 0 ? n : 0);

/** Every line is quantity 1 at its total, so customers see a price per service, not our per-pane/per-sq-ft rate. */
function line(key: string, name: string, description: string, quantity: number, unitPrice: number, jobberId: string | null = null, detail?: string): LineItem {
  const total = round(quantity * unitPrice);
  return { key, jobberId, name, description, quantity: 1, unitPrice: total, total, ...(detail ? { detail } : {}) };
}

function catalogLine(key: string, c: CatalogItem, quantity: number, unitPrice: number, detail?: string): LineItem {
  return line(key, c.name.trim(), c.description, quantity, unitPrice, c.jobberId, detail);
}

/** Moves an included service's price into the service that includes it (e.g. windows into a house wash); the included line shows $0. */
function bundleInto(items: LineItem[], includedKey: string, intoKey: string, intoLabel: string) {
  const inc = items.find((i) => i.key === includedKey);
  const into = items.find((i) => i.key === intoKey);
  if (!inc || !into) return;
  into.total = round(into.total + inc.total);
  into.unitPrice = into.total;
  inc.total = 0;
  inc.unitPrice = 0;
  inc.detail = [inc.detail, `included in ${intoLabel}`].filter(Boolean).join(" · ");
}

function finishVisit(label: string, items: LineItem[], plan: PlanType): VisitPrice {
  let subtotal = round(items.reduce((s, i) => s + i.total, 0));
  const minimum = PLANS[plan].minimumVisit;
  if (subtotal > 0 && subtotal < minimum) {
    const top = round(minimum - subtotal);
    const planLine = plan !== "one_time" ? items.find((i) => i.key === "exterior_windows") : undefined;
    if (planLine) {
      // Plans: raise the plan line's price to the minimum instead of adding a separate line.
      planLine.total = round(planLine.total + top);
      planLine.unitPrice = planLine.total;
    } else items.push(line("minimum", "Minimum Charge Adjustment", `Brings visit to the $${minimum} ${PLANS[plan].label} minimum`, 1, top));
    subtotal = minimum;
  }
  bundleInto(items, "exterior_windows", "house_wash", "house wash");
  bundleInto(items, "gutters", "roof", "roof clean");
  const gst = round(subtotal * RATES.gstRate);
  return { label, lineItems: items, subtotal, gst, total: round(subtotal + gst) };
}

function exteriorWindows(input: QuoteInput, plan: PlanType, withHouseWash = false): LineItem[] {
  const panes = qty(input.exteriorPanes);
  if (!panes) return [];
  const c = SOP_ITEMS.exterior[plan];
  // A house wash includes an exterior window clean at $7/pane (only on the visit the wash happens).
  const rate = withHouseWash ? RATES.exteriorPerPaneWithHouseWash : RATES.exteriorPerPane;
  const detail = `${panes} panes`;
  if (plan === "one_time") return [catalogLine("exterior_windows", c, panes, rate, detail)];
  // Plans: the per-visit discount is built into the plan line's price, not shown as its own line.
  const price = Math.max(0, round(panes * rate - PLANS[plan].discountPerVisit));
  return [catalogLine("exterior_windows", c, 1, price, detail)];
}

export function priceQuote(input: QuoteInput): QuoteResult {
  const errors: string[] = [];
  const plan = input.plan;
  const ext = qty(input.exteriorPanes);

  if (plan !== "one_time" && !ext) errors.push("Plans require exterior windows.");
  if (qty(input.roofSqFt) && !qty(input.gutterLinearFt))
    errors.push("Roof cleaning includes gutter cleaning — enter the gutter linear footage.");
  if (qty(input.houseWashSqFt) && !qty(input.houseWashStories)) errors.push("Enter the number of stories for house washing.");

  const washing = qty(input.houseWashSqFt) > 0;
  if (washing && !ext) errors.push("House washing includes an exterior window clean — enter the exterior pane count.");

  const first: LineItem[] = [...exteriorWindows(input, plan, washing)];

  const interior = qty(input.interiorPanes);
  if (interior) {
    const rate = ext ? RATES.interiorPerPaneWithExterior : RATES.interiorPerPaneAlone;
    first.push(catalogLine("interior_windows", SOP_ITEMS.interior, interior, rate, `${interior} panes`));
  }

  const gutterFt = qty(input.gutterLinearFt);
  if (gutterFt) {
    first.push(catalogLine("gutters", SOP_ITEMS.gutters[input.gutterType ?? "interior"], gutterFt, RATES.gutterPerLinearFt, `${gutterFt} ft`));
  }

  const roof = qty(input.roofSqFt);
  if (roof) {
    first.push(catalogLine("roof", SOP_ITEMS.roof, roof, RATES.roofPerSqFt, `${roof.toLocaleString()} sq ft`));
  }

  const washSqFt = qty(input.houseWashSqFt);
  const stories = qty(input.houseWashStories);
  if (washSqFt && stories) {
    first.push(
      catalogLine("house_wash", SOP_ITEMS.houseWash[input.sidingType ?? "vinyl"], washSqFt, round(RATES.houseWashPerSqFtPerStory * stories), `${washSqFt.toLocaleString()} sq ft · ${stories} ${stories === 1 ? "story" : "stories"}`),
    );
  }

  for (const a of input.addOns ?? []) {
    const c = CATALOG.find((x) => x.jobberId === a.jobberId);
    if (!c || !(a.quantity > 0)) continue;
    first.push(catalogLine(`addon_${c.jobberId}`, c, a.quantity, c.defaultPrice, a.quantity > 1 ? `× ${a.quantity}` : undefined));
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
    annualSubtotal: round(firstVisit.subtotal + (recurringVisit ? recurringVisit.subtotal * (PLANS[plan].visitsPerYear - 1) : 0)),
    errors,
  };
}
