import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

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

function userClient(accessToken: string) {
  const url = process.env.SUPABASE_URL || import.meta.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  return createClient<Database>(url, key, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export const sendQuoteFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown): SendQuoteInput => {
    const v = input as Partial<SendQuoteInput>;
    if (typeof v?.quoteId !== "string" || typeof v?.accessToken !== "string") {
      throw new Error("quoteId and accessToken required");
    }
    return { quoteId: v.quoteId, accessToken: v.accessToken };
  })
  .handler(async ({ data }): Promise<SendQuoteResult> => {
    const db = userClient(data.accessToken);

    const { data: auth, error: authError } = await db.auth.getUser(data.accessToken);
    if (authError || !auth.user) return { ok: false, error: "You're signed out. Sign in again and retry." };

    // RLS: reps can only read their own quotes; admins can read all.
    const { data: quote, error } = await db.from("quotes").select("*").eq("id", data.quoteId).maybeSingle();
    if (error || !quote) return { ok: false, error: "Quote not found." };
    if (quote.status !== "draft") return { ok: false, error: "This quote has already been sent." };

    const channels = sendChannels(quote);
    if (!channels.length) return { ok: false, error: "Add the customer's phone or email before sending." };

    // Jobber connection: client + quote creation and sending are added once the
    // Jobber app is set up (JOBBER_CLIENT_ID / JOBBER_CLIENT_SECRET + stored tokens).
    if (!process.env.JOBBER_CLIENT_ID || !process.env.JOBBER_CLIENT_SECRET) {
      return { ok: false, error: "Jobber isn't connected yet, so quotes can't be sent. The quote is saved as a draft." };
    }

    return { ok: false, error: "Sending through Jobber isn't finished yet. The quote is saved as a draft." };
  });
