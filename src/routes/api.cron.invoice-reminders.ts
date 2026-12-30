import { createFileRoute } from "@tanstack/react-router";
import { adminDb } from "@/lib/jobber.server";
import { repLines } from "@/lib/commission.functions";
import { money, periodLabel, periodOf, shiftPeriod, statement, todayLocal } from "@/lib/commission";
import { sendGmail } from "@/lib/google.server";

const APP_URL = "https://door-to-map-dash.willy-c46.workers.dev/activity?tab=pay";

/**
 * Called daily by Supabase pg_cron. On the day before a pay period ends (Friday) and on its last day
 * (Saturday, invoice day), emails every rep who has commission to invoice and hasn't sent it yet.
 */
export const Route = createFileRoute("/api/cron/invoice-reminders")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const db = adminDb();
        const { data: secret } = await db.from("app_secrets").select("value").eq("name", "cron_key").maybeSingle();
        if (!secret?.value || request.headers.get("x-cron-key") !== secret.value) return new Response("Forbidden", { status: 403 });

        const url = new URL(request.url);
        const today = url.searchParams.get("today") ?? todayLocal(); // ?today= only for testing
        const dryRun = url.searchParams.get("dry") === "1";
        const cur = periodOf(today);
        const tomorrowEnds = shiftPeriod(cur, 0).end === addDays(today, 1);
        const todayEnds = cur.end === today;
        if (!tomorrowEnds && !todayEnds) return Response.json({ skipped: "not a reminder day", today, period: cur });
        const kind = todayEnds ? "day_of" : "day_before";

        const [{ data: profiles }, { data: sentLog }] = await Promise.all([
          db.from("profiles").select("id, full_name, email, is_active"),
          db.from("invoice_reminders").select("user_id").eq("period_start", cur.start).eq("kind", kind),
        ]);
        const already = new Set((sentLog ?? []).map((r) => r.user_id));
        const results: { name: string; amount: number; status: string }[] = [];

        const people = (profiles ?? []).filter((p) => p.is_active !== false && p.email && !already.has(p.id));
        const data = await Promise.all(people.map(async (p) => ({ p, ...(await repLines(p.id)) })));
        for (const { p, lines, invoicedKeys, invoices } of data) {
          if (invoices.some((i) => i.period_start === cur.start)) continue;
          const st = statement(lines, cur, invoicedKeys);
          if (!st.paying.length && !st.chargebacks.length) continue;
          const name = p.full_name?.split(" ")[0] ?? "there";
          const subject =
            kind === "day_of"
              ? `Send your commission invoice today — ${money(st.subtotal)}`
              : `Reminder: your commission invoice is due tomorrow — ${money(st.subtotal)}`;
          const body =
            kind === "day_of"
              ? `Hi ${name}, today is the last day of the pay period (${periodLabel(cur)}). Open the app and tap "Send invoice" to get paid for ${st.paying.length} sale${st.paying.length === 1 ? "" : "s"} (${money(st.subtotal)}${st.chargebacks.length ? " after chargebacks" : ""}).`
              : `Hi ${name}, the pay period (${periodLabel(cur)}) ends tomorrow. You'll be able to send your invoice tomorrow from the app: ${st.paying.length} sale${st.paying.length === 1 ? "" : "s"} so far, ${money(st.subtotal)}.`;
          if (dryRun) {
            results.push({ name: p.full_name ?? p.email, amount: st.subtotal, status: "would send" });
            continue;
          }
          try {
            await sendGmail({
              to: p.email!,
              subject,
              fromName: "Willy's Field Sales",
              text: `${body}\n\nOpen your commission: ${APP_URL}`,
              html: `<p>${body}</p><p><a href="${APP_URL}">Open your commission</a></p>`,
            });
            await db.from("invoice_reminders").insert({ user_id: p.id, period_start: cur.start, kind });
            results.push({ name: p.full_name ?? p.email, amount: st.subtotal, status: "sent" });
          } catch (e) {
            results.push({ name: p.full_name ?? p.email, amount: st.subtotal, status: `failed: ${e instanceof Error ? e.message : e}` });
          }
        }
        return Response.json({ today, kind, period: cur, results });
      },
    },
  },
});

function addDays(date: string, n: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
