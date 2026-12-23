import { slotLabel } from "./schedule";
import { createServerFn } from "@tanstack/react-start";
import { JOBBER_AUTHORIZE_URL, JOBBER_CLIENT_ID, adminDb, isAdmin, jobberGql, requireUser } from "@/lib/jobber.server";
import { GOOGLE_AUTHORIZE_URL, GOOGLE_SCOPES, googleClientId, sendGmail } from "@/lib/google.server";
import { quoteEmail } from "@/lib/quote-email";
import { PLANS, type PlanType } from "@/lib/pricing";

export type SendChannel = "sms" | "email";

/** Which channels a quote goes out on: whatever contact info the rep collected. */
export function sendChannels(q: { phone: string | null; email: string | null }): SendChannel[] {
  const out: SendChannel[] = [];
  if (q.phone?.trim()) out.push("sms");
  if (q.email?.trim()) out.push("email");
  return out;
}

interface SendQuoteInput {
  quoteId: string;
  /** The signed-in rep's Supabase access token, so the server acts as them (RLS applies). */
  accessToken: string;
}

export interface SendQuoteResult {
  ok: boolean;
  error?: string;
  channels?: SendChannel[];
  jobberQuoteId?: string;
  /** Link that opens the quote in Jobber, where the rep taps Send. */
  jobberUrl?: string;
  /** Plans only: the plan agreement quote (template contract + per-visit price). */
  jobberPlanUrl?: string;
}

/** Admin-only: returns the Jobber approval page URL for connecting the company's Jobber account. */
export const startJobberConnectFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown): { accessToken: string; origin: string } => {
    const v = input as { accessToken?: unknown; origin?: unknown };
    if (typeof v?.accessToken !== "string" || typeof v?.origin !== "string") throw new Error("Bad request");
    return { accessToken: v.accessToken, origin: v.origin };
  })
  .handler(async ({ data }): Promise<{ ok: boolean; url?: string; error?: string }> => {
    try {
      const { user } = await requireUser(data.accessToken);
      if (!(await isAdmin(user.id))) return { ok: false, error: "Only admins can connect Jobber." };
      if (!process.env.JOBBER_CLIENT_SECRET) return { ok: false, error: "JOBBER_CLIENT_SECRET isn't set in Cloudflare yet." };

      const state = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, "");
      const db = adminDb();
      // Clean out stale attempts, then record this one.
      await db.from("jobber_oauth_states").delete().lt("created_at", new Date(Date.now() - 15 * 60 * 1000).toISOString());
      const { error } = await db.from("jobber_oauth_states").insert({ state, user_id: user.id });
      if (error) return { ok: false, error: `Couldn't start the connection: ${error.message}` };

      const url = new URL(JOBBER_AUTHORIZE_URL);
      url.searchParams.set("response_type", "code");
      url.searchParams.set("client_id", JOBBER_CLIENT_ID);
      url.searchParams.set("redirect_uri", `${new URL(data.origin).origin}/api/jobber/callback`);
      url.searchParams.set("state", state);
      return { ok: true, url: url.toString() };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "Couldn't start the connection." };
    }
  });

/** Admin-only: returns Google's approval page URL for connecting the sending mailbox (sales@). */
export const startGoogleConnectFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown): { accessToken: string; origin: string } => {
    const v = input as { accessToken?: unknown; origin?: unknown };
    if (typeof v?.accessToken !== "string" || typeof v?.origin !== "string") throw new Error("Bad request");
    return { accessToken: v.accessToken, origin: v.origin };
  })
  .handler(async ({ data }): Promise<{ ok: boolean; url?: string; error?: string }> => {
    try {
      const { user } = await requireUser(data.accessToken);
      if (!(await isAdmin(user.id))) return { ok: false, error: "Only admins can connect Google." };
      const state = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, "");
      const db = adminDb();
      await db.from("jobber_oauth_states").delete().lt("created_at", new Date(Date.now() - 15 * 60 * 1000).toISOString());
      const { error } = await db.from("jobber_oauth_states").insert({ state, user_id: user.id, provider: "google" });
      if (error) return { ok: false, error: `Couldn't start the connection: ${error.message}` };
      const url = new URL(GOOGLE_AUTHORIZE_URL);
      url.searchParams.set("client_id", googleClientId());
      url.searchParams.set("redirect_uri", `${new URL(data.origin).origin}/api/google/callback`);
      url.searchParams.set("response_type", "code");
      url.searchParams.set("scope", GOOGLE_SCOPES);
      url.searchParams.set("access_type", "offline");
      url.searchParams.set("prompt", "consent select_account");
      url.searchParams.set("login_hint", "sales@willyswindows.ca");
      url.searchParams.set("state", state);
      return { ok: true, url: url.toString() };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "Couldn't start the connection." };
    }
  });

/** The Jobber user door-to-door quotes are credited to ("Sales" = info@willyswindows.ca). */
const JOBBER_SALES_USER_ID = process.env.JOBBER_SALES_USER_ID || "Z2lkOi8vSm9iYmVyL1VzZXIvMzcxNTQ2Mw==";
/** Jobber's "GST (5.0%)" tax rate; API-created quotes don't apply the default rate on their own. */
const JOBBER_GST_TAX_RATE_ID = process.env.JOBBER_GST_TAX_RATE_ID || "Z2lkOi8vSm9iYmVyL1RheFJhdGVCYXNlLzcxMzA0NQ==";
/** Willy's main Quo number that customer texts come from. */
const QUO_FROM_NUMBER = process.env.QUO_FROM_NUMBER || "+17782007927";

const PLAN_TITLES: Record<string, string> = {
  one_time: "Window Cleaning",
  bi_annual: "Bi-Annual Window Cleaning Plan",
  quarterly: "Quarterly Window Cleaning Plan",
};

function toE164(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return null;
}

/** "35448 Verado Ct, Abbotsford, BC V3G 0G2, Canada" → Jobber address fields. */
function parseAddress(address: string) {
  const parts = address.split(",").map((p) => p.trim()).filter(Boolean);
  const street1 = parts[0] ?? address;
  const city = parts[1] ?? "";
  const provPostal = parts[2] ?? "";
  const m = provPostal.match(/^([A-Z]{2})\s*(.*)$/);
  return {
    street1,
    city,
    province: m ? m[1] : provPostal,
    postalCode: m ? m[2] : "",
    country: parts[3] ?? "Canada",
  };
}

const sameStreet = (a?: string | null, b?: string | null) =>
  (a ?? "").toLowerCase().replace(/[^a-z0-9]/g, "") === (b ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

async function findOrCreateClient(q: {
  first_name: string;
  last_name: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
}) {
  const phone = q.phone ? toE164(q.phone) : null;
  const email = q.email?.trim().toLowerCase() || null;
  const address = q.address ? parseAddress(q.address) : null;

  // Reuse an existing Jobber client only when it is clearly the same person: same first AND last name,
  // plus a matching email or phone. Our own addresses/numbers never count as a match.
  const ownEmail = (e: string) => e.toLowerCase().endsWith("@willyswindows.ca");
  const ownPhones = ["7782007927", "7787694491", "2362335767"];
  const matchEmail = email && !ownEmail(email) ? email : null;
  const matchPhone = phone && !ownPhones.includes(phone.slice(2)) ? phone : null;
  const norm = (v?: string | null) => (v ?? "").trim().toLowerCase();

  if (q.last_name?.trim()) {
    for (const term of [matchEmail, matchPhone?.slice(2)].filter(Boolean) as string[]) {
      const found = await jobberGql<any>(
        `query($term: String) { clients(searchTerm: $term, first: 5) { nodes {
          id firstName lastName emails { address } phones { number }
          clientProperties { nodes { id address { street1 } } }
        } } }`,
        { term },
      );
      const match = (found.clients?.nodes ?? []).find(
        (c: any) =>
          norm(c.firstName) === norm(q.first_name) &&
          norm(c.lastName) === norm(q.last_name) &&
          ((matchEmail && c.emails?.some((e: any) => norm(e.address) === matchEmail)) ||
            (matchPhone && c.phones?.some((p: any) => p.number?.replace(/\D/g, "").endsWith(matchPhone.slice(2))))),
      );
      if (match) {
        let propertyId: string | null =
          (match.clientProperties?.nodes ?? []).find((p: any) => address && sameStreet(p.address?.street1, address.street1))?.id ?? null;
        if (!propertyId && address) {
          const created = await jobberGql<any>(
            `mutation($clientId: EncodedId!, $input: PropertyCreateInput!) {
              propertyCreate(clientId: $clientId, input: $input) { properties { id } userErrors { message } }
            }`,
            { clientId: match.id, input: { properties: [{ address }] } },
          );
          const errs = created.propertyCreate?.userErrors ?? [];
          if (errs.length) throw new Error(`Jobber property: ${errs.map((e: any) => e.message).join("; ")}`);
          propertyId = created.propertyCreate.properties?.[0]?.id ?? null;
        }
        return { clientId: match.id as string, propertyId, existing: true };
      }
    }
  }

  const input: Record<string, unknown> = {
    firstName: q.first_name,
    lastName: q.last_name || undefined,
    sourceAttribution: { sourceText: "Door to Door" },
  };
  if (phone) input.phones = [{ number: phone, description: "MOBILE", primary: true, smsAllowed: true }];
  if (email) input.emails = [{ address: email, description: "MAIN", primary: true }];
  if (address) input.properties = [{ address }];

  const created = await jobberGql<any>(
    `mutation($input: ClientCreateInput!) {
      clientCreate(input: $input) { client { id clientProperties { nodes { id } } } userErrors { message } }
    }`,
    { input },
  );
  const errs = created.clientCreate?.userErrors ?? [];
  if (errs.length) throw new Error(`Jobber client: ${errs.map((e: any) => e.message).join("; ")}`);
  const client = created.clientCreate.client;
  return { clientId: client.id as string, propertyId: (client.clientProperties?.nodes?.[0]?.id as string) ?? null, existing: false };
}

async function sendQuoText(to: string, content: string) {
  const key = process.env.QUO_API_KEY;
  if (!key) throw new Error("QUO_API_KEY isn't set in Cloudflare yet");
  const res = await fetch("https://api.openphone.com/v1/messages", {
    method: "POST",
    headers: { Authorization: key, "Content-Type": "application/json" },
    body: JSON.stringify({ content, from: QUO_FROM_NUMBER, to: [to] }),
  });
  if (!res.ok) throw new Error(`Quo text failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
}

/** Jobber quote templates for the plan agreements (each holds the plan contract). */
const PLAN_TEMPLATES: Record<string, { templateId: string; itemId: string; title: string }> = {
  bi_annual: {
    templateId: "Z2lkOi8vSm9iYmVyL1F1b3RlVGVtcGxhdGUvNjExMTg1",
    itemId: "Z2lkOi8vSm9iYmVyL1Byb2R1Y3RPclNlcnZpY2UvNTE3MjA0NDI=",
    title: "Bi Annual Service Plan - Exterior Windows",
  },
  quarterly: {
    templateId: "Z2lkOi8vSm9iYmVyL1F1b3RlVGVtcGxhdGUvNjExMTY2",
    itemId: "Z2lkOi8vSm9iYmVyL1Byb2R1Y3RPclNlcnZpY2UvNTE3MjA0MjI=",
    title: "Quarterly Service Plan - Exterior Windows",
  },
};

/** Line items as Jobber gets them: one per service at its total, never our per-pane / per-sq-ft rates. */
function toJobberItems(items: any[]) {
  return items.map((li) => ({
    name: li.name,
    description: li.description,
    quantity: 1,
    unitPrice: Number(li.total ?? li.quantity * li.unitPrice),
    taxable: true,
    saveToProductsAndServices: false,
    ...(li.jobberId ? { productOrServiceId: li.jobberId } : {}),
  }));
}

async function createJobberQuote(attributes: Record<string, unknown>, note: string) {
  const created = await jobberGql<any>(
    `mutation($attributes: QuoteCreateAttributes!) {
      quoteCreate(attributes: $attributes) {
        quote { id quoteNumber jobberWebUri }
        userErrors { message path }
      }
    }`,
    // Left as a Draft: the rep sends it from Jobber (sign-in links, bounce alerts, follow-ups).
    { attributes: { salespersonId: JOBBER_SALES_USER_ID, taxRateId: JOBBER_GST_TAX_RATE_ID, ...attributes } },
  );
  const errs = created.quoteCreate?.userErrors ?? [];
  if (errs.length) throw new Error(`Jobber quote: ${errs.map((e: any) => e.message).join("; ")}`);
  const q = created.quoteCreate.quote;
  // Internal note so the office can see which rep sold it (not shown to the customer).
  await jobberGql(
    `mutation($quoteId: EncodedId!, $input: QuoteCreateNoteInput!) {
      quoteCreateNote(quoteId: $quoteId, input: $input) { userErrors { message } }
    }`,
    { quoteId: q.id, input: { message: note, pinned: true } },
  ).catch(() => undefined);
  if (!q.jobberWebUri) throw new Error("Jobber didn't return a link for this quote.");
  return { id: q.id as string, url: q.jobberWebUri as string };
}

/** Shared send logic (used by the Send button, and by the admin test hook). */
export async function performSend(data: SendQuoteInput): Promise<SendQuoteResult> {
  let db;
  try {
    ({ db } = await requireUser(data.accessToken));
  } catch {
    return { ok: false, error: "You're signed out. Sign in again and retry." };
  }

  // RLS: reps can only read their own quotes; admins can read all.
  const { data: quote, error } = await db.from("quotes").select("*").eq("id", data.quoteId).maybeSingle();
  if (error || !quote) return { ok: false, error: "Quote not found." };
  const plan = PLAN_TEMPLATES[quote.plan];
  // A plan only needs its own first-visit quote when visit 1 includes other services (house wash, add-ons, …).
  // A windows-only plan is just the plan quote: every visit is the same price.
  const firstItems = (quote.first_visit_items as any[]) ?? [];
  const firstVisitQuote =
    !plan ||
    firstItems.some((li) => li.key !== "exterior_windows") ||
    Number(quote.first_visit_subtotal) !== Number(quote.recurring_visit_subtotal);
  // The plan quote is created last, so once it exists everything is done.
  const done = plan ? !!quote.jobber_plan_quote_url : !!quote.jobber_quote_url;
  if (done) return { ok: true, jobberQuoteId: quote.jobber_quote_id ?? undefined, jobberUrl: quote.jobber_quote_url ?? undefined, jobberPlanUrl: quote.jobber_plan_quote_url ?? undefined };
  if (quote.status !== "draft") return { ok: false, error: "This quote has already been sent from Jobber." };

  const phone = quote.phone?.trim() ? toE164(quote.phone) : null;
  if (quote.phone?.trim() && !phone) return { ok: false, error: "That phone number doesn't look right. Fix it and try again." };
  const email = quote.email?.trim().toLowerCase() || null;
  if (!phone && !email) return { ok: false, error: "Add the customer's phone or email before sending." };

  // Jobber requires a property on every quote. Check the address before creating anything in Jobber.
  if (!quote.address?.trim() && quote.pin_id) {
    const { data: pin } = await adminDb().from("pins").select("address").eq("id", quote.pin_id).maybeSingle();
    if (pin?.address) quote.address = pin.address;
  }
  const addrParts = (quote.address ?? "").split(",").map((p: string) => p.trim()).filter(Boolean);
  if (addrParts.length < 2) {
    return { ok: false, error: "This quote has no full address (street and city). Edit the pin's address, then try again." };
  }

  const { data: rep } = await adminDb().from("profiles").select("full_name, email").eq("id", quote.user_id).maybeSingle();
  const repName = rep?.full_name || rep?.email || "a Willy's rep";
  const note =
    `Door-to-door quote by ${repName} (Field Sales app).` +
    (quote.slot_start ? ` Customer picked: ${slotLabel(quote.slot_start)}. Book this when approved.` : "");

  // Each step is skipped if an earlier attempt already got that far.
  try {
    let clientId = quote.jobber_client_id as string | null;
    let propertyId = quote.jobber_property_id as string | null;
    if (!clientId) {
      ({ clientId, propertyId } = await findOrCreateClient(quote));
      await adminDb().from("quotes").update({ jobber_client_id: clientId, jobber_property_id: propertyId }).eq("id", quote.id);
    }
    if (!propertyId) {
      // Client exists (e.g. from an earlier failed try) but has no property: add it now.
      const created = await jobberGql<any>(
        `mutation($clientId: EncodedId!, $input: PropertyCreateInput!) {
          propertyCreate(clientId: $clientId, input: $input) { properties { id } userErrors { message } }
        }`,
        { clientId, input: { properties: [{ address: parseAddress(quote.address!) }] } },
      );
      const errs = created.propertyCreate?.userErrors ?? [];
      if (errs.length) throw new Error(`Jobber property: ${errs.map((e: any) => e.message).join("; ")}`);
      propertyId = created.propertyCreate.properties?.[0]?.id ?? null;
      if (!propertyId) throw new Error("Jobber didn't create a property for this address.");
      await adminDb().from("quotes").update({ jobber_property_id: propertyId }).eq("id", quote.id);
    }
    const where = { clientId, propertyId };

    // 1) The first visit (for a plan: visit 1, with the plan discount and any add-ons).
    if (firstVisitQuote && !quote.jobber_quote_url) {
      const q = await createJobberQuote(
        { ...where, title: plan ? `${PLAN_TITLES[quote.plan]} - First Visit` : PLAN_TITLES.one_time, lineItems: toJobberItems(quote.first_visit_items as any[]) },
        note,
      );
      quote.jobber_quote_id = q.id;
      quote.jobber_quote_url = q.url;
      await adminDb().from("quotes").update({ jobber_quote_id: q.id, jobber_quote_url: q.url }).eq("id", quote.id);
    }

    // 2) Plans: a separate quote from the plan's template, with its contract and the per-visit plan price.
    if (plan && !quote.jobber_plan_quote_url) {
      const t = await jobberGql<any>(`query($id: EncodedId!) { quoteTemplate(id: $id) { disclaimer message } }`, { id: plan.templateId });
      const contract = t.quoteTemplate?.disclaimer;
      if (!contract) throw new Error("Couldn't load the plan contract from Jobber's quote template.");
      const desc = (await import("./jobber-catalog.json")).default.find((c: any) => c.jobberId === plan.itemId)?.description ?? "";
      const perVisit = Number(quote.recurring_visit_subtotal ?? 0);
      const q = await createJobberQuote(
        {
          ...where,
          title: plan.title,
          quoteTemplateId: plan.templateId,
          contractDisclaimer: contract,
          ...(t.quoteTemplate?.message ? { message: t.quoteTemplate.message } : {}),
          lineItems: [
            { name: plan.title, description: desc, quantity: 1, unitPrice: perVisit, taxable: true, saveToProductsAndServices: false, productOrServiceId: plan.itemId },
          ],
        },
        `${note} Plan agreement — price shown is per visit after the first.`,
      );
      quote.jobber_plan_quote_url = q.url;
      await adminDb().from("quotes").update({ jobber_plan_quote_id: q.id, jobber_plan_quote_url: q.url }).eq("id", quote.id);
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Couldn't create the quote in Jobber.";
    await adminDb().from("quotes").update({ send_error: msg }).eq("id", quote.id);
    return { ok: false, error: msg };
  }

  // Ready: the rep opens the quote(s) in Jobber and sends from there. Status syncs back from Jobber.
  await adminDb().from("quotes").update({ send_error: null }).eq("id", quote.id);
  return { ok: true, jobberQuoteId: quote.jobber_quote_id ?? undefined, jobberUrl: quote.jobber_quote_url ?? undefined, jobberPlanUrl: quote.jobber_plan_quote_url ?? undefined };
}

export const sendQuoteFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown): SendQuoteInput => {
    const v = input as Partial<SendQuoteInput>;
    if (typeof v?.quoteId !== "string" || typeof v?.accessToken !== "string") {
      throw new Error("quoteId and accessToken required");
    }
    return { quoteId: v.quoteId, accessToken: v.accessToken };
  })
  .handler(async ({ data }): Promise<SendQuoteResult> => performSend(data));


const JOBBER_STATUS_MAP: Record<string, string> = {
  awaiting_response: "sent",
  approved: "approved",
  converted: "converted",
  changes_requested: "sent",
  archived: "lost",
};

/** Pulls the latest Jobber status for the given quotes (only ones the signed-in user can see). */
export const syncQuoteStatusesFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown): { accessToken: string; quoteIds: string[] } => {
    const v = input as { accessToken?: unknown; quoteIds?: unknown };
    if (typeof v?.accessToken !== "string" || !Array.isArray(v?.quoteIds)) throw new Error("Bad request");
    return { accessToken: v.accessToken, quoteIds: (v.quoteIds as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 25) };
  })
  .handler(async ({ data }): Promise<{ updated: number }> => {
    let db;
    try {
      ({ db } = await requireUser(data.accessToken));
    } catch {
      return { updated: 0 };
    }
    const { data: rows } = await db.from("quotes").select("id, status, plan_status, jobber_quote_id, jobber_plan_quote_id").in("id", data.quoteIds);
    let updated = 0;
    const statusOf = async (id: string) => {
      const q = await jobberGql<any>(`query($id: EncodedId!) { quote(id: $id) { quoteStatus } }`, { id });
      return JOBBER_STATUS_MAP[String(q.quote?.quoteStatus ?? "").toLowerCase()];
    };
    for (const r of rows ?? []) {
      try {
        const patch: { status?: string; plan_status?: string; closed_at?: string } = {};
        if (r.jobber_quote_id) {
          const next = await statusOf(r.jobber_quote_id);
          if (next && next !== r.status) {
            patch.status = next;
            if ((next === "approved" || next === "converted") && !r.jobber_plan_quote_id) patch.closed_at = new Date().toISOString();
          }
        }
        if (r.jobber_plan_quote_id) {
          const next = await statusOf(r.jobber_plan_quote_id);
          if (next && next !== r.plan_status) {
            patch.plan_status = next;
            if (next === "approved" || next === "converted") patch.closed_at = new Date().toISOString();
          }
        }
        if (Object.keys(patch).length) {
          await adminDb().from("quotes").update(patch).eq("id", r.id);
          updated++;
        }
      } catch {
        // Jobber hiccup: leave status as is and try again next time.
      }
    }
    return { updated };
  });
