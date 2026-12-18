import { createServerFn } from "@tanstack/react-start";
import { JOBBER_AUTHORIZE_URL, JOBBER_CLIENT_ID, adminDb, isAdmin, requireUser } from "@/lib/jobber.server";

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

export const sendQuoteFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown): SendQuoteInput => {
    const v = input as Partial<SendQuoteInput>;
    if (typeof v?.quoteId !== "string" || typeof v?.accessToken !== "string") {
      throw new Error("quoteId and accessToken required");
    }
    return { quoteId: v.quoteId, accessToken: v.accessToken };
  })
  .handler(async ({ data }): Promise<SendQuoteResult> => {
    let db;
    try {
      ({ db } = await requireUser(data.accessToken));
    } catch {
      return { ok: false, error: "You're signed out. Sign in again and retry." };
    }

    // RLS: reps can only read their own quotes; admins can read all.
    const { data: quote, error } = await db.from("quotes").select("*").eq("id", data.quoteId).maybeSingle();
    if (error || !quote) return { ok: false, error: "Quote not found." };
    if (quote.status !== "draft") return { ok: false, error: "This quote has already been sent." };

    const channels = sendChannels(quote);
    if (!channels.length) return { ok: false, error: "Add the customer's phone or email before sending." };

    // Jobber connection: client + quote creation and sending are added once the
    // Jobber app is set up (JOBBER_CLIENT_ID / JOBBER_CLIENT_SECRET + stored tokens).
    if (!process.env.JOBBER_CLIENT_SECRET) {
      return { ok: false, error: "Jobber isn't connected yet, so quotes can't be sent. The quote is saved as a draft." };
    }

    return { ok: false, error: "Sending through Jobber isn't finished yet. The quote is saved as a draft." };
  });
