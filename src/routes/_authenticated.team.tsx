import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useAuth, ROLE_LABELS, ASSIGNABLE_ROLES, type AppRole } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { LiveIndicator } from "@/components/ClockButton";
import { Users, ShieldCheck, Shield, Clock } from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/team")({
  head: () => ({
    meta: [
      { title: "Team — Field Sales" },
      { name: "description", content: "Manage your sales team members and roles." },
    ],
  }),
  component: TeamPage,
});

interface TeamMember {
  id: string;
  email: string;
  full_name: string | null;
  is_active: boolean;
  created_at: string;
  roles: string[];
  pin_count: number;
  active_shift_started: string | null;
  last_ping: { lat: number; lng: number; recorded_at: string } | null;
}

function TeamPage() {
  const { isAdmin, user, loading: authLoading } = useAuth();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!isAdmin) return;
    loadMembers();
    // Refresh live state every 30s
    const id = setInterval(() => loadMembers(), 30_000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  const loadMembers = async () => {
    setLoading(true);
    const [profilesRes, rolesRes, pinsRes, shiftsRes, pingsRes] = await Promise.all([
      supabase.from("profiles").select("*").order("created_at", { ascending: true }),
      supabase.from("user_roles").select("user_id, role"),
      supabase.from("pins").select("user_id"),
      supabase
        .from("shifts")
        .select("user_id, clock_in_time")
        .is("clock_out_time", null),
      supabase
        .from("location_pings")
        .select("user_id, latitude, longitude, recorded_at")
        .order("recorded_at", { ascending: false })
        .limit(500),
    ]);
    if (profilesRes.error) {
      toast.error("Failed to load team");
      setLoading(false);
      return;
    }
    const rolesByUser = new Map<string, string[]>();
    for (const r of rolesRes.data ?? []) {
      const arr = rolesByUser.get(r.user_id) ?? [];
      arr.push(r.role);
      rolesByUser.set(r.user_id, arr);
    }
    const pinCounts = new Map<string, number>();
    for (const p of pinsRes.data ?? []) {
      pinCounts.set(p.user_id, (pinCounts.get(p.user_id) ?? 0) + 1);
    }
    const activeByUser = new Map<string, string>();
    for (const s of shiftsRes.data ?? []) {
      activeByUser.set(s.user_id, s.clock_in_time);
    }
    const lastPingByUser = new Map<
      string,
      { lat: number; lng: number; recorded_at: string }
    >();
    for (const p of pingsRes.data ?? []) {
      if (!lastPingByUser.has(p.user_id)) {
        lastPingByUser.set(p.user_id, {
          lat: p.latitude,
          lng: p.longitude,
          recorded_at: p.recorded_at,
        });
      }
    }
    setMembers(
      (profilesRes.data ?? []).map((p) => ({
        id: p.id,
        email: p.email,
        full_name: p.full_name,
        is_active: p.is_active,
        created_at: p.created_at,
        roles: rolesByUser.get(p.id) ?? [],
        pin_count: pinCounts.get(p.id) ?? 0,
        active_shift_started: activeByUser.get(p.id) ?? null,
        last_ping: lastPingByUser.get(p.id) ?? null,
      })),
    );
    setLoading(false);
  };

  const promoteToAdmin = async (userId: string) => {
    const { error } = await supabase.from("user_roles").insert({ user_id: userId, role: "admin" });
    if (error) return toast.error(error.message);
    toast.success("Promoted to admin");
    loadMembers();
  };

  const demoteFromAdmin = async (userId: string) => {
    if (userId === user?.id) {
      if (!confirm("Remove your own admin role? You'll lose access to this page.")) return;
    }
    const { error } = await supabase
      .from("user_roles")
      .delete()
      .eq("user_id", userId)
      .eq("role", "admin");
    if (error) return toast.error(error.message);
    toast.success("Admin role removed");
    loadMembers();
  };

  const toggleRole = async (userId: string, role: AppRole, hasIt: boolean) => {
    if (hasIt) {
      const { error } = await supabase
        .from("user_roles")
        .delete()
        .eq("user_id", userId)
        .eq("role", role);
      if (error) return toast.error(error.message);
      toast.success(`${ROLE_LABELS[role]} removed`);
    } else {
      const { error } = await supabase.from("user_roles").insert({ user_id: userId, role });
      if (error) return toast.error(error.message);
      toast.success(`Marked as ${ROLE_LABELS[role]}`);
    }
    loadMembers();
  };

  const toggleActive = async (member: TeamMember) => {
    const { error } = await supabase
      .from("profiles")
      .update({ is_active: !member.is_active })
      .eq("id", member.id);
    if (error) return toast.error(error.message);
    toast.success(member.is_active ? "Rep deactivated" : "Rep reactivated");
    loadMembers();
  };

  if (authLoading) return null;
  if (!isAdmin) return <Navigate to="/" />;

  return (
    <div className="max-w-2xl mx-auto px-4 pt-6 pb-4">
      <header className="mb-5">
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <Users className="h-6 w-6" />
          Team
        </h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          {members.length} member{members.length === 1 ? "" : "s"}. Anyone can sign up; promote them here.
        </p>
      </header>

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl bg-muted animate-pulse" />
          ))}
        </div>
      ) : (
        <ul className="space-y-2">
          {members.map((m) => {
            const isAdminMember = m.roles.includes("admin");
            return (
              <li
                key={m.id}
                className="bg-card border border-border rounded-xl p-4"
              >
                <div className="flex items-start gap-3">
                  <div className="h-10 w-10 rounded-full bg-primary/10 text-primary flex items-center justify-center font-semibold shrink-0">
                    {(m.full_name?.[0] || m.email[0] || "?").toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="font-semibold truncate">{m.full_name || m.email}</p>
                      {m.active_shift_started && <LiveIndicator label="Clocked in" />}
                      {isAdminMember && (
                        <Badge variant="default" className="text-[10px]">Admin</Badge>
                      )}
                      {ASSIGNABLE_ROLES.filter((r) => m.roles.includes(r)).map((r) => (
                        <Badge key={r} variant="secondary" className="text-[10px]">
                          {ROLE_LABELS[r]}
                        </Badge>
                      ))}
                      {!m.is_active && (
                        <Badge variant="outline" className="text-[10px] text-destructive border-destructive/40">
                          Inactive
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground truncate">{m.email}</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {m.pin_count} pin{m.pin_count === 1 ? "" : "s"} · joined{" "}
                      {format(new Date(m.created_at), "MMM d, yyyy")}
                    </p>
                    {m.active_shift_started && (
                      <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-1 font-medium">
                        On shift since {format(new Date(m.active_shift_started), "h:mm a")}
                        {m.last_ping && (
                          <>
                            {" · last seen "}
                            {format(new Date(m.last_ping.recorded_at), "h:mm a")}
                          </>
                        )}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex gap-1.5 mt-3 flex-wrap">
                  {ASSIGNABLE_ROLES.map((r) => {
                    const has = m.roles.includes(r);
                    return (
                      <button
                        key={r}
                        type="button"
                        onClick={() => toggleRole(m.id, r, has)}
                        className={cn(
                          "px-3 py-1.5 rounded-full text-xs font-medium border transition-colors",
                          has
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-card text-muted-foreground border-border hover:bg-accent",
                        )}
                      >
                        {ROLE_LABELS[r]}
                      </button>
                    );
                  })}
                </div>
                <div className="flex gap-2 mt-2">
                  <Button asChild size="sm" variant="outline" className="flex-1 gap-1.5">
                    <Link to="/timesheet/$userId" params={{ userId: m.id }}>
                      <Clock className="h-3.5 w-3.5" />
                      Timesheet
                    </Link>
                  </Button>
                  {isAdminMember ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1 gap-1.5"
                      onClick={() => demoteFromAdmin(m.id)}
                    >
                      <Shield className="h-3.5 w-3.5" />
                      Demote
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1 gap-1.5"
                      onClick={() => promoteToAdmin(m.id)}
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Promote
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    className="flex-1"
                    onClick={() => toggleActive(m)}
                  >
                    {m.is_active ? "Deactivate" : "Reactivate"}
                  </Button>
                </div>
                  </div>
                </div>
                <div className="flex gap-1.5 mt-3 flex-wrap">
                  {ASSIGNABLE_ROLES.map((r) => {
                    const has = m.roles.includes(r);
                    return (
                      <button
                        key={r}
                        type="button"
                        onClick={() => toggleRole(m.id, r, has)}
                        className={cn(
                          "px-3 py-1.5 rounded-full text-xs font-medium border transition-colors",
                          has
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-card text-muted-foreground border-border hover:bg-accent",
                        )}
                      >
                        {ROLE_LABELS[r]}
                      </button>
                    );
                  })}
                </div>
                <div className="flex gap-2 mt-2">
                  {isAdminMember ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1 gap-1.5"
                      onClick={() => demoteFromAdmin(m.id)}
                    >
                      <Shield className="h-3.5 w-3.5" />
                      Demote
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1 gap-1.5"
                      onClick={() => promoteToAdmin(m.id)}
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Promote
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    className="flex-1"
                    onClick={() => toggleActive(m)}
                  >
                    {m.is_active ? "Deactivate" : "Reactivate"}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
