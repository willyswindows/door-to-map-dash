import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { money } from "@/lib/commission";
import { localDate } from "@/lib/schedule";
import { format, formatDistanceToNow } from "date-fns";
import { CalendarCheck, CheckCircle2, Eye, FilePlus2, FileText, Lightbulb, Send, XCircle, type LucideIcon } from "lucide-react";

type Event = {
  id: string;
  occurred_at: string;
  kind: string;
  user_id: string | null;
  quote_id: string | null;
  lead_id: string | null;
  customer: string | null;
  city: string | null;
  amount: number | null;
  plan: string | null;
  pin_id: string | null;
};

const KIND: Record<string, { verb: string; icon: LucideIcon; color: string; group: "sent" | "closed" | "leads" | "other" }> = {
  quote_saved: { verb: "drafted a quote for", icon: FileText, color: "bg-muted text-muted-foreground", group: "other" },
  quote_in_jobber: { verb: "created a Jobber quote for", icon: FilePlus2, color: "bg-muted text-muted-foreground", group: "other" },
  quote_sent: { verb: "sent a quote to", icon: Send, color: "bg-sky-100 text-sky-700", group: "sent" },
  quote_viewed: { verb: "'s quote was viewed by", icon: Eye, color: "bg-violet-100 text-violet-700", group: "sent" },
  quote_approved: { verb: "closed", icon: CheckCircle2, color: "bg-emerald-100 text-emerald-700", group: "closed" },
  job_booked: { verb: "'s job was booked for", icon: CalendarCheck, color: "bg-emerald-50 text-emerald-700", group: "closed" },
  quote_lost: { verb: "'s quote was archived for", icon: XCircle, color: "bg-red-100 text-red-700", group: "other" },
  lead_logged: { verb: "logged a lead:", icon: Lightbulb, color: "bg-amber-100 text-amber-700", group: "leads" },
  lead_booked: { verb: "'s lead booked:", icon: CheckCircle2, color: "bg-emerald-100 text-emerald-700", group: "leads" },
  job_cancelled: { verb: "'s job was deleted for", icon: XCircle, color: "bg-red-100 text-red-700", group: "other" },
};

const PLAN_LABEL: Record<string, string> = { bi_annual: "Bi-Annual", quarterly: "Quarterly" };
type Filter = "all" | "sent" | "closed" | "leads";

export function SalesFeed() {
  const { user, isAdmin } = useAuth();
  const navigate = useNavigate();
  const openPin = (pinId: string) => void navigate({ to: "/", search: { pin: pinId } as never });
  const [events, setEvents] = useState<Event[]>([]);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>("all");
  const [rep, setRep] = useState<string>(isAdmin ? "all" : "mine");

  useEffect(() => {
    let live = true;
    void (async () => {
      const since = new Date(Date.now() - 90 * 86_400_000).toISOString();
      const [ev, prof] = await Promise.all([
        supabase.from("activity_events").select("*").gte("occurred_at", since).order("occurred_at", { ascending: false }).limit(1000),
        supabase.from("profiles").select("id, full_name, email"),
      ]);
      if (!live) return;
      setEvents((ev.data ?? []) as Event[]);
      setNames(new Map((prof.data ?? []).map((p) => [p.id, p.full_name || p.email.split("@")[0]])));
      setLoading(false);
    })();
    const ch = supabase
      .channel("activity-feed")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "activity_events" }, (p) =>
        setEvents((cur) => [p.new as Event, ...cur].sort((a, b) => b.occurred_at.localeCompare(a.occurred_at))),
      )
      .subscribe();
    return () => {
      live = false;
      void supabase.removeChannel(ch);
    };
  }, []);

  const TEAM_KINDS = new Set(["quote_sent", "quote_approved", "job_booked", "lead_booked"]);
  const scoped = useMemo(
    () =>
      events.filter((e) => {
        // Reps see the whole team's quotes sent and jobs booked; everything else only for their own quotes.
        if (!isAdmin && e.user_id !== user?.id && !TEAM_KINDS.has(e.kind)) return false;
        if (rep === "mine") return e.user_id === user?.id;
        if (rep !== "all") return e.user_id === rep;
        return true;
      }),
    [events, rep, user?.id, isAdmin],
  );

  const shown = useMemo(
    () =>
      scoped.filter((e) => {
        const k = KIND[e.kind];
        if (!k) return false;
        if (filter === "all") return true;
        return k.group === filter;
      }),
    [scoped, filter],
  );

  const stats = useMemo(() => {
    const today = localDate(new Date());
    const weekAgo = localDate(new Date(Date.now() - 6 * 86_400_000));
    const s = { sentToday: 0, closedToday: 0, closedTodayAmt: 0, sentWeek: 0, closedWeek: 0, closedWeekAmt: 0 };
    for (const e of scoped) {
      const d = localDate(new Date(e.occurred_at));
      const sent = e.kind === "quote_sent";
      const closed = e.kind === "quote_approved" || e.kind === "lead_booked";
      if (d === today) {
        if (sent) s.sentToday++;
        if (closed) (s.closedToday++, (s.closedTodayAmt += Number(e.amount ?? 0)));
      }
      if (d >= weekAgo) {
        if (sent) s.sentWeek++;
        if (closed) (s.closedWeek++, (s.closedWeekAmt += Number(e.amount ?? 0)));
      }
    }
    return s;
  }, [scoped]);

  const byDay = useMemo(() => {
    const groups: { day: string; items: Event[] }[] = [];
    for (const e of shown) {
      const day = localDate(new Date(e.occurred_at));
      const g = groups[groups.length - 1];
      if (g?.day === day) g.items.push(e);
      else groups.push({ day, items: [e] });
    }
    return groups;
  }, [shown]);

  const dayLabel = (d: string) => {
    const today = localDate(new Date());
    const yest = localDate(new Date(Date.now() - 86_400_000));
    if (d === today) return "Today";
    if (d === yest) return "Yesterday";
    return format(new Date(`${d}T12:00:00`), "EEEE, MMM d");
  };

  const repOptions = useMemo(() => {
    const ids = new Set(events.map((e) => e.user_id).filter(Boolean) as string[]);
    return [...ids].map((id) => ({ id, name: names.get(id) ?? "Rep" })).sort((a, b) => a.name.localeCompare(b.name));
  }, [events, names]);

  return (
    <div>
      <div className="grid grid-cols-2 gap-2 mb-4">
        <Stat title="Today" sent={stats.sentToday} closed={stats.closedToday} amount={stats.closedTodayAmt} />
        <Stat title="Last 7 days" sent={stats.sentWeek} closed={stats.closedWeek} amount={stats.closedWeekAmt} />
      </div>

      <div className="sticky top-0 z-10 bg-background py-2 -mx-1 px-1 mb-2 space-y-2">
        <div className="flex gap-1 overflow-x-auto">
          {(
            [
              ["all", "All"],
              ["sent", "Quotes sent"],
              ["closed", "Jobs closed"],
              ["leads", "Leads"],
            ] as [Filter, string][]
          ).map(([v, l]) => (
            <button
              key={v}
              onClick={() => setFilter(v)}
              className={cn(
                "px-3 h-8 rounded-full text-sm font-medium border whitespace-nowrap",
                filter === v ? "bg-primary text-primary-foreground border-primary" : "bg-card border-border text-muted-foreground",
              )}
            >
              {l}
            </button>
          ))}
        </div>
        {isAdmin ? (
          <Select value={rep} onValueChange={setRep}>
            <SelectTrigger className="h-10">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All reps</SelectItem>
              {repOptions.map((r) => (
                <SelectItem key={r.id} value={r.id}>
                  {r.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <div className="flex gap-1 border border-border rounded-md p-0.5">
            <Button size="sm" variant={rep === "all" ? "default" : "ghost"} className="flex-1 h-9" onClick={() => setRep("all")}>
              Team
            </Button>
            <Button size="sm" variant={rep === "mine" ? "default" : "ghost"} className="flex-1 h-9" onClick={() => setRep("mine")}>
              Mine
            </Button>
          </div>
        )}
      </div>

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-16 rounded-xl bg-muted animate-pulse" />
          ))}
        </div>
      ) : byDay.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground">
          <Send className="h-10 w-10 mx-auto mb-3 opacity-30" />
          <p className="font-medium">Nothing here yet</p>
          <p className="text-sm">Quotes sent and jobs closed show up here as they happen.</p>
        </div>
      ) : (
        <div className="space-y-5">
          {byDay.map((g) => (
            <section key={g.day}>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">{dayLabel(g.day)}</h3>
              <ul className="rounded-xl border border-border bg-card divide-y divide-border">
                {g.items.map((e) => {
                  const k = KIND[e.kind]!;
                  const Icon = k.icon;
                  const who = e.user_id === user?.id ? "You" : (names.get(e.user_id ?? "") ?? "A rep");
                  const possessive = k.verb.startsWith("'s");
                  return (
                    <li
                      key={e.id}
                      className={cn("flex gap-3 p-3", e.pin_id && "cursor-pointer hover:bg-muted/50 active:bg-muted")}
                      onClick={e.pin_id ? () => openPin(e.pin_id!) : undefined}
                      role={e.pin_id ? "button" : undefined}
                    >
                      <div className={cn("h-9 w-9 rounded-full flex items-center justify-center shrink-0", k.color)}>
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm leading-snug">
                          <span className="font-semibold">{possessive && who === "You" ? "Your" : who}</span>
                          {possessive ? (who === "You" ? k.verb.slice(2) : k.verb) : ` ${k.verb}`}{" "}
                          <span className="font-medium">{e.customer || "a customer"}</span>
                        </p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {format(new Date(e.occurred_at), "h:mm a")}
                          {e.city ? ` · ${e.city}` : ""}
                          {e.plan && PLAN_LABEL[e.plan] ? ` · ${PLAN_LABEL[e.plan]} plan` : ""}
                          {" · "}
                          {formatDistanceToNow(new Date(e.occurred_at), { addSuffix: true })}
                        </p>
                      </div>
                      {e.amount != null && Number(e.amount) > 0 && (
                        <span
                          className={cn(
                            "text-sm font-semibold tabular-nums shrink-0",
                            k.group === "closed" || e.kind === "lead_booked" ? "text-emerald-700" : "text-foreground",
                          )}
                        >
                          {money(Number(e.amount))}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function Stat({ title, sent, closed, amount }: { title: string; sent: number; closed: number; amount: number }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium">{title}</p>
      <div className="flex items-baseline gap-3 mt-1">
        <div>
          <p className="text-xl font-bold tabular-nums">{sent}</p>
          <p className="text-[11px] text-muted-foreground">sent</p>
        </div>
        <div>
          <p className="text-xl font-bold tabular-nums text-emerald-700">{closed}</p>
          <p className="text-[11px] text-muted-foreground">closed</p>
        </div>
        <div className="ml-auto text-right">
          <p className="text-sm font-semibold tabular-nums">{money(amount)}</p>
          <p className="text-[11px] text-muted-foreground">sold</p>
        </div>
      </div>
    </div>
  );
}
