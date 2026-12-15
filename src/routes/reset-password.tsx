import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { MapPin } from "lucide-react";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Reset password — Field Sales" },
      { name: "description", content: "Set a new password for your Field Sales account." },
    ],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  // Links of the form /reset-password?token_hash=…&type=recovery wait for a tap before
  // using the one-time token, so link previews in chat or email apps can't use it up.
  const [tokenHash, setTokenHash] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");

  useEffect(() => {
    // Supabase exchanges the recovery link for a session automatically on load.
    // We just need to wait for the session to be established (or detect failure).
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN") {
        setReady(true);
      }
    });

    // Handle the link ourselves instead of relying only on Supabase's automatic
    // detection, which can miss the tokens if another part of the app starts first.
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const query = new URLSearchParams(window.location.search);
    const linkError = hash.get("error_description") || query.get("error_description");
    const accessToken = hash.get("access_token");
    const refreshToken = hash.get("refresh_token");
    const code = query.get("code");

    const finish = (ok: boolean, message?: string) => {
      if (ok) setReady(true);
      else setFailed(message ?? "This reset link is invalid or has expired. Request a new one.");
      // Remove tokens from the address bar.
      window.history.replaceState(null, "", window.location.pathname);
    };

    const th = query.get("token_hash");
    if (th && query.get("type") === "recovery") {
      setTokenHash(th);
    } else if (linkError) {
      finish(false, linkError.replace(/\+/g, " "));
    } else if (accessToken && refreshToken) {
      supabase.auth
        .setSession({ access_token: accessToken, refresh_token: refreshToken })
        .then(({ error }) => finish(!error, error?.message));
    } else if (code) {
      supabase.auth.exchangeCodeForSession(code).then(({ error }) => finish(!error, error?.message));
    } else {
      // No tokens in the link: fall back to an existing session, else give up after a few seconds.
      supabase.auth.getSession().then(({ data }) => {
        if (data.session) setReady(true);
      });
    }

    const timeout = th ? undefined : window.setTimeout(() => {
      setReady((r) => {
        if (!r) setFailed("Couldn't verify this reset link. Request a new one from the sign-in page.");
        return r;
      });
    }, 8000);

    return () => {
      sub.subscription.unsubscribe();
      if (timeout) window.clearTimeout(timeout);
    };
  }, []);

  const handleVerify = async () => {
    if (!tokenHash) return;
    setVerifying(true);
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
    setVerifying(false);
    window.history.replaceState(null, "", window.location.pathname);
    setTokenHash(null);
    if (error) setFailed(error.message);
    else setReady(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirm) {
      toast.error("Passwords don't match");
      return;
    }
    if (password.length < 6) {
      toast.error("Password must be at least 6 characters");
      return;
    }
    setSubmitting(true);
    const { error } = await supabase.auth.updateUser({ password });
    setSubmitting(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Password updated. You're signed in.");
    navigate({ to: "/" });
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-gradient-to-br from-background to-accent">
      <div className="w-full max-w-md">
        <div className="flex flex-col items-center mb-8">
          <div className="h-14 w-14 rounded-2xl bg-primary text-primary-foreground flex items-center justify-center mb-3 shadow-lg">
            <MapPin className="h-7 w-7" strokeWidth={2.5} />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Set a new password</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Choose a strong password you'll remember.
          </p>
        </div>

        <div className="bg-card rounded-2xl shadow-lg border border-border p-6">
          {!ready ? (
            <div className="text-center text-sm text-muted-foreground py-6">
              {failed ? (
                <>
                  <p className="text-destructive">{failed}</p>
                  <Button variant="outline" className="mt-4" onClick={() => navigate({ to: "/auth" })}>
                    Back to sign in
                  </Button>
                </>
              ) : tokenHash ? (
                <Button className="w-full h-11" onClick={handleVerify} disabled={verifying}>
                  {verifying ? "Verifying…" : "Continue to reset password"}
                </Button>
              ) : (
                "Verifying your reset link…"
              )}
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="new-password">New password</Label>
                <Input
                  id="new-password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="confirm-password">Confirm password</Label>
                <Input
                  id="confirm-password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
              </div>
              <Button type="submit" className="w-full h-11" disabled={submitting}>
                {submitting ? "Updating…" : "Update password"}
              </Button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
