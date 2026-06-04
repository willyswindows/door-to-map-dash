import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllPaged } from "@/lib/fetch-all-pins";
import { useAuth } from "@/contexts/AuthContext";
import { PIN_TYPES, getPinConfig, type PinType } from "@/lib/pin-types";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { format, formatDistanceToNow } from "date-fns";
import { MapPin } from "lucide-react";
import { toast } from "sonner";
import type { PinRecord } from "@/components/PinSheet";

export const Route = createFileRoute("/_authenticated/activity")({
  head: () => ({
    meta: [
      { title: "Activity — Field Sales" },
      { name: "description", content: "Recent interactions logged by your team." },
    ],
  }),
  component: ActivityPage,
});

interface ProfileLite {
  id: string;
  full_name: string | null;
  email: string;
}

function ActivityPage() {
  const { user, isAdmin } = useAuth();
  const [pins, setPins] = useState<PinRecord[]>([]);
  const [profiles, setProfiles] = useState<ProfileLite[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterType, setFilterType] = useState<"all" | PinType>("all");
  const [filterRep, setFilterRep] = useState<string>("all");
  const [filterScope, setFilterScope] = useState<"all" | "mine">(isAdmin ? "all" : "mine");

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const [pins, profilesRes] = await Promise.all([
          fetchAllPaged<PinRecord>(() =>
            supabase.from("pins").select("*").order("created_at", { ascending: false }),
          ),
          supabase.from("profiles").select("id, full_name, email"),
        ]);
        if (!active) return;
        setPins(pins);
        setProfiles((profilesRes.data ?? []) as ProfileLite[]);
      } catch {
        toast.error("Failed to load activity");
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, []);

  const profileMap = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);

  const filtered = useMemo(() => {
    return pins.filter((p) => {
      if (filterType !== "all" && p.pin_type !== filterType) return false;
      if (isAdmin && filterRep !== "all" && p.user_id !== filterRep) return false;
      if (filterScope === "mine" && p.user_id !== user?.id) return false;
      return true;
    });
  }, [pins, filterType, filterRep, filterScope, isAdmin, user?.id]);

  // Scope used for stats — ignore the type filter so totals always make sense
  const scopedForStats = useMemo(() => {
    return pins.filter((p) => {
      if (isAdmin && filterRep !== "all" && p.user_id !== filterRep) return false;
      if (filterScope === "mine" && p.user_id !== user?.id) return false;
      return true;
    });
  }, [pins, filterRep, filterScope, isAdmin, user?.id]);

  const stats = useMemo(() => {
    const counts: Record<PinType, number> = PIN_TYPES.reduce(
      (acc, t) => {
        acc[t.value] = 0;
        return acc;
      },
      {} as Record<PinType, number>,
    );
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    let today = 0;
    const weekStart = new Date();
    weekStart.setDate(weekStart.getDate() - 6);
    weekStart.setHours(0, 0, 0, 0);
    let week = 0;

    for (const p of scopedForStats) {
      counts[p.pin_type] = (counts[p.pin_type] ?? 0) + 1;
      const created = new Date(p.created_at);
      if (created >= todayStart) today++;
      if (created >= weekStart) week++;
    }
    const knocked = counts.knocked ?? 0;
    const quotes = counts.quote ?? 0;
    const sales = counts.sale ?? 0;
    const notHome = counts.not_home ?? 0;
    const notInterested = counts.not_interested ?? 0;
    // Close rate = sales / quotes given (industry standard for D2D)
    const closeRate = quotes > 0 ? (sales / quotes) * 100 : 0;
    // Contact rate = (knocked) / (knocked + not_home)
    const contactRate =
      knocked + notHome > 0 ? (knocked / (knocked + notHome)) * 100 : 0;
    // Quote rate = quotes / knocked (how often a knock turns into a quote)
    const quoteRate = knocked > 0 ? (quotes / knocked) * 100 : 0;

    return {
      counts,
      total: scopedForStats.length,
      today,
      week,
      sales,
      quotes,
      knocked,
      notHome,
      notInterested,
      closeRate,
      contactRate,
      quoteRate,
    };
  }, [scopedForStats]);

  return (
    <div className="max-w-2xl mx-auto px-4 pt-6 pb-4">
      <header className="mb-5">
        <h1 className="text-2xl font-bold tracking-tight">Activity</h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          {filtered.length} {filtered.length === 1 ? "entry" : "entries"}
        </p>
      </header>

      {/* Reports / Stats */}
      {!loading && stats.total > 0 && (
        <section className="mb-5 space-y-3">
          {/* Headline KPIs */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-border bg-card p-3">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium">
                Today
              </p>
              <p className="text-2xl font-bold tabular-nums mt-0.5">{stats.today}</p>
              <p className="text-[11px] text-muted-foreground">pins logged</p>
            </div>
            <div className="rounded-xl border border-border bg-card p-3">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium">
                7 days
              </p>
              <p className="text-2xl font-bold tabular-nums mt-0.5">{stats.week}</p>
              <p className="text-[11px] text-muted-foreground">pins logged</p>
            </div>
            <div className="rounded-xl border border-border bg-card p-3">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium">
                Total
              </p>
              <p className="text-2xl font-bold tabular-nums mt-0.5">{stats.total}</p>
              <p className="text-[11px] text-muted-foreground">all-time</p>
            </div>
          </div>

          {/* Conversion KPIs */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-border bg-card p-3">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium">
                Close rate
              </p>
              <p className="text-2xl font-bold tabular-nums mt-0.5 text-pin-sale">
                {stats.closeRate.toFixed(0)}%
              </p>
              <p className="text-[11px] text-muted-foreground">
                {stats.sales}/{stats.quotes} quotes
              </p>
            </div>
            <div className="rounded-xl border border-border bg-card p-3">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium">
                Quote rate
              </p>
              <p className="text-2xl font-bold tabular-nums mt-0.5 text-pin-quote">
                {stats.quoteRate.toFixed(0)}%
              </p>
              <p className="text-[11px] text-muted-foreground">
                {stats.quotes}/{stats.knocked} knocks
              </p>
            </div>
            <div className="rounded-xl border border-border bg-card p-3">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium">
                Contact rate
              </p>
              <p className="text-2xl font-bold tabular-nums mt-0.5 text-pin-knocked">
                {stats.contactRate.toFixed(0)}%
              </p>
              <p className="text-[11px] text-muted-foreground">
                vs not home
              </p>
            </div>
          </div>

          {/* Per-type breakdown bar */}
          <div className="rounded-xl border border-border bg-card p-3">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium mb-2">
              By pin type
            </p>
            <div className="space-y-1.5">
              {PIN_TYPES.map((t) => {
                const n = stats.counts[t.value] ?? 0;
                const pct = stats.total > 0 ? (n / stats.total) * 100 : 0;
                return (
                  <div key={t.value} className="flex items-center gap-2">
                    <span className="text-base w-5 text-center">{t.emoji}</span>
                    <span className="text-xs font-medium flex-1 truncate">
                      {t.label}
                    </span>
                    <div className="flex-1 h-2 rounded-full bg-muted overflow-hidden max-w-[40%]">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${pct}%`, background: t.color }}
                      />
                    </div>
                    <span className="text-xs font-semibold tabular-nums w-10 text-right">
                      {n}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Filters */}
      <div className="grid grid-cols-2 gap-2 mb-4 sticky top-0 z-10 bg-background py-2 -mx-1 px-1">
        <Select value={filterType} onValueChange={(v) => setFilterType(v as typeof filterType)}>
          <SelectTrigger className="h-10">
            <SelectValue placeholder="All types" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All pin types</SelectItem>
            {PIN_TYPES.map((t) => (
              <SelectItem key={t.value} value={t.value}>
                {t.emoji} {t.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {isAdmin ? (
          <Select value={filterRep} onValueChange={setFilterRep}>
            <SelectTrigger className="h-10">
              <SelectValue placeholder="All reps" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All reps</SelectItem>
              {profiles.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.full_name || p.email}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <div className="flex gap-1 border border-border rounded-md p-0.5">
            <Button
              size="sm"
              variant={filterScope === "all" ? "default" : "ghost"}
              className="flex-1 h-9"
              onClick={() => setFilterScope("all")}
            >
              Team
            </Button>
            <Button
              size="sm"
              variant={filterScope === "mine" ? "default" : "ghost"}
              className="flex-1 h-9"
              onClick={() => setFilterScope("mine")}
            >
              Mine
            </Button>
          </div>
        )}
      </div>

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-20 rounded-xl bg-muted animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground">
          <MapPin className="h-10 w-10 mx-auto mb-3 opacity-30" />
          <p className="font-medium">No activity yet</p>
          <p className="text-sm">Drop your first pin from the map.</p>
        </div>
      ) : (
        <ul className="space-y-2">
          {filtered.map((pin) => {
            const cfg = getPinConfig(pin.pin_type);
            const rep = profileMap.get(pin.user_id);
            const repName = rep?.full_name || rep?.email?.split("@")[0] || "Unknown";
            return (
              <li
                key={pin.id}
                className="bg-card border border-border rounded-xl p-3.5 flex gap-3"
              >
                <div
                  className="h-10 w-10 rounded-full flex items-center justify-center shrink-0 text-base"
                  style={{ background: cfg.color, color: "#fff" }}
                >
                  {cfg.emoji}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="font-semibold truncate">
                      {pin.lead_name || cfg.label}
                    </p>
                    <span className="text-xs text-muted-foreground shrink-0">
                      {formatDistanceToNow(new Date(pin.created_at), { addSuffix: true })}
                    </span>
                  </div>
                  {pin.address && (
                    <p className="text-sm text-muted-foreground truncate mt-0.5">
                      {pin.address}
                    </p>
                  )}
                  <div className="flex items-center gap-2 mt-1.5 text-xs text-muted-foreground">
                    <span className="font-medium">{repName}</span>
                    <span>·</span>
                    <span>{cfg.label}</span>
                    {pin.follow_up_datetime && (
                      <>
                        <span>·</span>
                        <span className="text-pin-comeback font-medium">
                          Follow up {format(new Date(pin.follow_up_datetime), "MMM d, h:mm a")}
                        </span>
                      </>
                    )}
                  </div>
                  {pin.notes && (
                    <p className="text-sm mt-2 text-foreground/80 line-clamp-2">{pin.notes}</p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
