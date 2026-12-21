import { createFileRoute } from "@tanstack/react-router";
import { adminDb } from "@/lib/jobber.server";
import { connectGoogle } from "@/lib/google.server";

// Google sends the admin back here after they approve sending email as sales@.
export const Route = createFileRoute("/api/google/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const back = (status: string, message?: string) => {
          const to = new URL("/profile", url.origin);
          to.searchParams.set("google", status);
          if (message) to.searchParams.set("message", message.slice(0, 200));
          return Response.redirect(to.toString(), 302);
        };
        const code = url.searchParams.get("code");
        const state = url.searchParams.get("state");
        if (url.searchParams.get("error")) return back("error", "Google connection was cancelled.");
        if (!code || !state) return back("error", "Google didn't return an approval code.");
        try {
          const db = adminDb();
          const { data: row } = await db.from("jobber_oauth_states").select("*").eq("state", state).maybeSingle();
          await db.from("jobber_oauth_states").delete().eq("state", state);
          if (!row || (row as any).provider !== "google" || Date.now() - new Date(row.created_at).getTime() > 15 * 60 * 1000) {
            return back("error", "This connection link expired. Start again from the Profile page.");
          }
          const email = await connectGoogle(code, `${url.origin}/api/google/callback`, row.user_id);
          return back("connected", email);
        } catch (e) {
          return back("error", e instanceof Error ? e.message : "Couldn't connect Google.");
        }
      },
    },
  },
});
