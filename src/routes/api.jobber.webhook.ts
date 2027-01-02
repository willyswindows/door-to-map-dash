import { createFileRoute } from "@tanstack/react-router";
import { applyVisitWebhook, markScheduleStale } from "@/lib/schedule.functions";
import { bookApprovedQuote } from "@/lib/booking.server";
import { adminDb } from "@/lib/jobber.server";
import { handleJobDestroyed, refreshByJobberQuoteId } from "@/lib/quote-sync.server";
import { deleteJob, deleteProperty, syncClient, syncJob, syncJobOfVisit, syncProperty } from "@/lib/jobber-import.server";

/** Jobber signs each webhook with our app's client secret (HMAC-SHA256, base64). */
async function validSignature(body: string, signature: string | null) {
  const secret = process.env.JOBBER_CLIENT_SECRET;
  if (!secret || !signature) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
  const expected = btoa(String.fromCharCode(...mac));
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

export const Route = createFileRoute("/api/jobber/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const body = await request.text();
        if (!(await validSignature(body, request.headers.get("x-jobber-hmac-sha256")))) {
          return new Response("Bad signature", { status: 401 });
        }
        const event = (JSON.parse(body) as any)?.data?.webHookEvent ?? {};
        const topic = String(event.topic ?? "");
        const itemId = String(event.itemId ?? "");
        try {
          if (topic.startsWith("VISIT_")) {
            await applyVisitWebhook(topic, itemId);
            // Completing or moving a visit changes the house's customer status.
            if (topic !== "VISIT_DESTROY") await syncJobOfVisit(itemId).catch((e) => console.error("job refresh failed", e));
          }
          else if (topic === "QUOTE_SENT" || topic === "QUOTE_UPDATE") await refreshByJobberQuoteId(itemId);
          else if (topic === "QUOTE_APPROVED") {
            await refreshByJobberQuoteId(itemId).catch((e) => console.error("refresh failed", e));
            const result = await bookApprovedQuote(itemId);
            console.log(`QUOTE_APPROVED ${itemId}: ${result}`);
          } else if (topic === "JOB_DESTROY") {
            console.log(`JOB_DESTROY ${itemId}: ${await handleJobDestroyed(itemId)}`);
            await deleteJob(itemId);
            await markScheduleStale();
          } else if (topic.startsWith("JOB_")) {
            await markScheduleStale();
            await syncJob(itemId);
          } else if (topic === "PROPERTY_DESTROY") await deleteProperty(itemId);
          else if (topic.startsWith("PROPERTY_")) await syncProperty(itemId);
          else if (topic === "CLIENT_UPDATE") await syncClient(itemId);
        } catch (e) {
          // Record the failure on the quote where we can, so the office sees it in the app.
          console.error(`Jobber webhook ${topic} ${itemId} failed:`, e);
          if (topic === "QUOTE_APPROVED") {
            await adminDb()
              .from("quotes")
              .update({ booking_note: `Couldn't book automatically: ${e instanceof Error ? e.message : e}. Book it in Jobber.` })
              .or(`jobber_quote_id.eq.${itemId},jobber_plan_quote_id.eq.${itemId}`);
          }
        }
        // Always 200 after a valid signature so Jobber doesn't retry forever.
        return new Response("ok");
      },
    },
  },
});
