import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { SchedulingAdmin } from "@/components/SchedulingAdmin";
import { JobberCustomersAdmin } from "@/components/JobberCustomersAdmin";
import { InvoiceDetailsForm, useInvoiceProfile } from "@/components/InvoiceDetailsForm";
import { startGoogleConnectFn, startJobberConnectFn } from "@/lib/jobber.functions";
import { useAuth, ROLE_LABELS } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { LogOut, User as UserIcon, Plug, Briefcase, Sheet, Sparkles, Clock, Mail, FileText } from "lucide-react";
import { Timesheet } from "@/components/Timesheet";
import { toast } from "sonner";

type Integration = {
  id: "jobber" | "gmail" | "google_sheets";
  name: string;
  description: string;
  icon: typeof Briefcase;
  iconBg: string;
};

const INTEGRATIONS: Integration[] = [
  {
    id: "jobber",
    name: "Jobber",
    description: "Send quotes from the app into Jobber as clients and quotes.",
    icon: Briefcase,
    iconBg: "#1a73e8",
  },
  {
    id: "gmail",
    name: "Email (Google Workspace)",
    description: "Send quote emails from sales@willyswindows.ca.",
    icon: Mail,
    iconBg: "#ea4335",
  },
  {
    id: "google_sheets",
    name: "Google Sheets",
    description: "Auto-export pin activity to a spreadsheet for reporting.",
    icon: Sheet,
    iconBg: "#0f9d58",
  },
];

export const Route = createFileRoute("/_authenticated/profile")({
  head: () => ({
    meta: [
      { title: "Profile — Field Sales" },
      { name: "description", content: "Your profile and account settings." },
    ],
  }),
  component: ProfilePage,
});

function ProfilePage() {
  const { profile, user, isAdmin, primaryRole, signOut, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [fullName, setFullName] = useState(profile?.full_name ?? "");
  const [saving, setSaving] = useState(false);
  const invoice = useInvoiceProfile();
  const [jobber, setJobber] = useState<{ connected: boolean; account_name: string | null } | null>(null);
  const [connecting, setConnecting] = useState<null | "jobber" | "gmail">(null);
  const [gmail, setGmail] = useState<{ connected: boolean; email: string | null } | null>(null);

  // Admins see whether Jobber is connected; also show the result after returning from Jobber.
  useEffect(() => {
    if (!isAdmin) return;
    void supabase.rpc("jobber_status").then(({ data }) => {
      const row = Array.isArray(data) ? data[0] : null;
      setJobber(row ? { connected: true, account_name: row.account_name } : { connected: false, account_name: null });
    });
    void supabase.rpc("google_status").then(({ data }) => {
      const row = Array.isArray(data) ? data[0] : null;
      setGmail(row ? { connected: true, email: row.email } : { connected: false, email: null });
    });
    const params = new URLSearchParams(window.location.search);
    const g = params.get("google");
    if (g === "connected") toast.success(`Email connected${params.get("message") ? ` (${params.get("message")})` : ""}`);
    else if (g === "error") toast.error(params.get("message") || "Couldn't connect Google");
    const result = params.get("jobber");
    if (result === "connected") toast.success("Jobber connected");
    else if (result === "error") toast.error(params.get("message") || "Couldn't connect Jobber");
    if (result || g) window.history.replaceState(null, "", window.location.pathname);
  }, [isAdmin]);

  const connect = async (which: "jobber" | "gmail") => {
    setConnecting(which);
    const { data: sess } = await supabase.auth.getSession();
    const token = sess.session?.access_token;
    if (!token) {
      setConnecting(null);
      toast.error("You're signed out. Sign in again and retry.");
      return;
    }
    const fn = which === "jobber" ? startJobberConnectFn : startGoogleConnectFn;
    const res = await fn({ data: { accessToken: token, origin: window.location.origin } });
    if (res.ok && res.url) {
      window.location.href = res.url;
    } else {
      setConnecting(null);
      toast.error(res.error ?? "Couldn't start the connection");
    }
  };

  const handleReplayTour = async () => {
    await navigate({ to: "/" });
    setTimeout(() => {
      window.dispatchEvent(new Event("replay-tour"));
    }, 250);
  };

  const handleSave = async () => {
    if (!user) return;
    setSaving(true);
    const { error } = await supabase
      .from("profiles")
      .update({ full_name: fullName.trim() || null })
      .eq("id", user.id);
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    await refreshProfile();
    toast.success("Profile updated");
  };

  return (
    <div className="max-w-md mx-auto px-4 pt-6 pb-4">
      <header className="mb-6 flex flex-col items-center text-center">
        <div className="h-20 w-20 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-2xl font-bold mb-3">
          {(profile?.full_name?.[0] || profile?.email?.[0] || "?").toUpperCase()}
        </div>
        <h1 className="text-xl font-bold">{profile?.full_name || "Your profile"}</h1>
        <p className="text-sm text-muted-foreground">{profile?.email}</p>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
          {isAdmin && <Badge variant="default">Admin</Badge>}
          <Badge variant={isAdmin ? "secondary" : "default"}>{ROLE_LABELS[primaryRole]}</Badge>
        </div>
      </header>

      <div className="bg-card border border-border rounded-2xl p-5 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="full-name">Full name</Label>
          <Input
            id="full-name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            maxLength={120}
          />
        </div>
        <Button onClick={handleSave} disabled={saving} className="w-full h-11">
          {saving ? "Saving..." : "Save changes"}
        </Button>
      </div>

      {/* Invoice details (reps are subcontractors) */}
      <section className="mt-6">
        <div className="flex items-center gap-2 mb-3 px-1">
          <FileText className="h-4 w-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Invoice details</h2>
        </div>
        <div className="bg-card border border-border rounded-2xl p-5">
          <p className="text-xs text-muted-foreground mb-3">Printed on your commission invoices. Only you and the office can see this.</p>
          <InvoiceDetailsForm profile={invoice.profile} onSaved={invoice.reload} submitLabel="Save invoice details" />
        </div>
      </section>

      {/* My timesheet */}
      {user && (
        <section className="mt-6">
          <div className="flex items-center gap-2 mb-3 px-1">
            <Clock className="h-4 w-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              My hours
            </h2>
          </div>
          <Timesheet
            userId={user.id}
            repName={profile?.full_name || profile?.email || "Me"}
            canExport
          />
        </section>
      )}

      {isAdmin && <SchedulingAdmin />}
      {isAdmin && <JobberCustomersAdmin />}

      {/* Integrations — skeleton/placeholder UI */}
      <section className="mt-6">
        <div className="flex items-center gap-2 mb-3 px-1">
          <Plug className="h-4 w-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Integrations
          </h2>
        </div>
        <div className="bg-card border border-border rounded-2xl divide-y divide-border overflow-hidden">
          {INTEGRATIONS.filter((it) => it.id === "google_sheets" || isAdmin).map((it) => {
            const Icon = it.icon;
            const live = it.id === "jobber" || it.id === "gmail";
            const status = it.id === "jobber" ? jobber : it.id === "gmail" ? gmail : null;
            const detail =
              it.id === "jobber" && jobber?.connected && jobber.account_name
                ? `Connected to ${jobber.account_name}`
                : it.id === "gmail" && gmail?.connected && gmail.email
                  ? `Sending as ${gmail.email}`
                  : it.description;
            return (
              <div key={it.id} className="flex items-center gap-3 p-4">
                <div
                  className="h-10 w-10 rounded-lg flex items-center justify-center text-white shrink-0"
                  style={{ background: it.iconBg }}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="font-semibold truncate">{it.name}</p>
                    {live && status?.connected ? (
                      <Badge className="text-[10px] py-0 px-1.5 font-medium bg-emerald-600">Connected</Badge>
                    ) : !live ? (
                      <Badge variant="secondary" className="text-[10px] py-0 px-1.5 font-medium">
                        Coming soon
                      </Badge>
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5">
                    {detail}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!live || connecting !== null}
                  className="shrink-0 h-9"
                  onClick={() =>
                    live ? void connect(it.id as "jobber" | "gmail") : toast.message(`${it.name} integration coming soon`)
                  }
                >
                  {live ? (connecting === it.id ? "Opening…" : status?.connected ? "Reconnect" : "Connect") : "Connect"}
                </Button>
              </div>
            );
          })}
        </div>
      </section>

      <Button
        variant="outline"
        className="w-full h-11 mt-6 gap-2"
        onClick={handleReplayTour}
      >
        <Sparkles className="h-4 w-4" />
        Replay tutorial
      </Button>

      <Button
        variant="outline"
        className="w-full h-11 mt-3 gap-2"
        onClick={() => signOut()}
      >
        <LogOut className="h-4 w-4" />
        Sign out
      </Button>

      <p className="text-center text-xs text-muted-foreground mt-6 flex items-center justify-center gap-1">
        <UserIcon className="h-3 w-3" />
        Field Sales · v1
      </p>
    </div>
  );
}
