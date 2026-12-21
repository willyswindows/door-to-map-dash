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
    if (quote.status !== "draft") return { ok: false, error: "This quote has already been sent from Jobber." };
    if (quote.jobber_quote_id && quote.jobber_quote_url) {
      return { ok: true, jobberQuoteId: quote.jobber_quote_id, jobberUrl: quote.jobber_quote_url };
    }

    // Only use what the rep collected: phone → text, email → email, both → both. Never try a blank one.
    const phone = quote.phone?.trim() ? toE164(quote.phone) : null;
    if (quote.phone?.trim() && !phone) return { ok: false, error: "That phone number doesn't look right. Fix it and try again." };
    const email = quote.email?.trim().toLowerCase() || null;
    if (!phone && !email) return { ok: false, error: "Add the customer's phone or email before sending." };

    const { data: rep } = await adminDb().from("profiles").select("full_name, email").eq("id", quote.user_id).maybeSingle();
    const repName = rep?.full_name || rep?.email || "a Willy's rep";
    const repFirst = repName.split(/\s+/)[0];

    // 1) Jobber: client, property, quote marked as sent (skipped if a previous attempt got this far).
    let jobberQuoteId = quote.jobber_quote_id;
    let link: string | null = quote.jobber_quote_url ?? null;
    try {
      if (!jobberQuoteId) {
        const { clientId, propertyId } = await findOrCreateClient(quote);
        const items = (quote.first_visit_items as any[]).map((li) => ({
          name: li.name,
          description: li.description,
          quantity: li.quantity,
          unitPrice: li.unitPrice,
          taxable: true,
          saveToProductsAndServices: false,
          ...(li.jobberId ? { productOrServiceId: li.jobberId } : {}),
        }));
        const created = await jobberGql<any>(
          `mutation($attributes: QuoteCreateAttributes!) {
            quoteCreate(attributes: $attributes) {
              quote { id quoteNumber jobberWebUri quoteStatus }
              userErrors { message path }
            }
          }`,
          {
            attributes: {
              clientId,
              ...(propertyId ? { propertyId } : {}),
              title: PLAN_TITLES[quote.plan] ?? "Window Cleaning",
              salespersonId: JOBBER_SALES_USER_ID,
              taxRateId: JOBBER_GST_TAX_RATE_ID,
              lineItems: items,
              // Left as a Draft: the rep sends it from Jobber, so customers get Jobber's sign-in link,
              // bounce alerts and follow-ups.
            },
          },
        );
        const errs = created.quoteCreate?.userErrors ?? [];
        if (errs.length) throw new Error(`Jobber quote: ${errs.map((e: any) => e.message).join("; ")}`);
        jobberQuoteId = created.quoteCreate.quote.id as string;
        link = created.quoteCreate.quote.jobberWebUri ?? null;

        await adminDb()
          .from("quotes")
          .update({ jobber_client_id: clientId, jobber_property_id: propertyId, jobber_quote_id: jobberQuoteId, jobber_quote_url: link })
          .eq("id", quote.id);

        // Internal note so the office can see which rep sold it (not shown to the customer).
        await jobberGql(
          `mutation($quoteId: EncodedId!, $input: QuoteCreateNoteInput!) {
            quoteCreateNote(quoteId: $quoteId, input: $input) { userErrors { message } }
          }`,
          { quoteId: jobberQuoteId, input: { message: `Door-to-door quote by ${repName} (Field Sales app).`, pinned: true } },
        ).catch(() => undefined);
      }
      if (!link) {
        const q = await jobberGql<any>(`query($id: EncodedId!) { quote(id: $id) { jobberWebUri } }`, { id: jobberQuoteId });
        link = q.quote?.jobberWebUri ?? null;
        if (link) await adminDb().from("quotes").update({ jobber_quote_url: link }).eq("id", quote.id);
      }
      if (!link) throw new Error("Jobber didn't return a link for this quote.");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Couldn't create the quote in Jobber.";
      await adminDb().from("quotes").update({ send_error: msg }).eq("id", quote.id);
      return { ok: false, error: msg };
    }

    // 2) Ready: the rep opens the quote in Jobber and sends it there. Status syncs back from Jobber.
    await adminDb().from("quotes").update({ status: "draft", send_error: null }).eq("id", quote.id);
    return { ok: true, jobberQuoteId: jobberQuoteId ?? undefined, jobberUrl: link };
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
    const { data: rows } = await db.from("quotes").select("id, status, jobber_quote_id").in("id", data.quoteIds);
    let updated = 0;
    for (const r of rows ?? []) {
      if (!r.jobber_quote_id) continue;
      try {
        const q = await jobberGql<any>(`query($id: EncodedId!) { quote(id: $id) { quoteStatus } }`, { id: r.jobber_quote_id });
        const raw = String(q.quote?.quoteStatus ?? "").toLowerCase();
        const next = JOBBER_STATUS_MAP[raw];
        if (next && next !== r.status) {
          await adminDb()
            .from("quotes")
            .update({ status: next, ...(next === "approved" || next === "converted" ? { closed_at: new Date().toISOString() } : {}) })
            .eq("id", r.id);
          updated++;
        }
      } catch {
        // Jobber hiccup: leave status as is and try again next time.
      }
    }
    return { updated };
  });
