import { createFileRoute } from "@tanstack/react-router";
import { adminDb, exchangeCodeForTokens, jobberGql, saveTokens } from "@/lib/jobber.server";

// Jobber sends the admin back here after they approve "Willys Field Sales".
export const Route = createFileRoute("/api/jobber/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const back = (status: string, message?: string) => {
          const to = new URL("/profile", url.origin);
          to.searchParams.set("jobber", status);
          if (message) to.searchParams.set("message", message.slice(0, 200));
          return Response.redirect(to.toString(), 302);
        };

        const code = url.searchParams.get("code");
        const state = url.searchParams.get("state");
        const denied = url.searchParams.get("error");
        if (denied) return back("error", "Jobber connection was cancelled.");
        if (!code || !state) return back("error", "Jobber didn't return an approval code.");

        try {
          const db = adminDb();
          const { data: row } = await db.from("jobber_oauth_states").select("*").eq("state", state).maybeSingle();
          await db.from("jobber_oauth_states").delete().eq("state", state);
          if (!row || Date.now() - new Date(row.created_at).getTime() > 15 * 60 * 1000) {
            return back("error", "This connection link expired. Start again from the Profile page.");
          }

          const tokens = await exchangeCodeForTokens(code, `${url.origin}/api/jobber/callback`);
          let accountName: string | null = null;
          try {
            const acct = await jobberGql<{ account: { name: string } }>("{ account { name } }", undefined, tokens.access_token);
            accountName = acct.account?.name ?? null;
          } catch {
            // Name is only for display; the connection still works without it.
          }
          await saveTokens(tokens, { account_name: accountName, connected_by: row.user_id });
          return back("connected");
        } catch (e) {
          return back("error", e instanceof Error ? e.message : "Couldn't connect Jobber.");
        }
      },
    },
  },
});
