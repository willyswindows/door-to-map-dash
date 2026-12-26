import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllPaged } from "@/lib/fetch-all-pins";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  SheetFooter,
} from "@/components/ui/sheet";
import { Label } from "@/components/ui/label";
import { Settings2, TrendingUp, TrendingDown, Minus, Plug } from "lucide-react";

const JOBBER_KPIS: { label: string; hint: string }[] = [
  { label: "Total Revenue", hint: "Booked job revenue" },
  { label: "Total $ Value Quoted", hint: "Sum of all quote amounts" },
];
import type { PinType } from "@/lib/pin-types";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/kpis")({
  head: () => ({
    meta: [
      { title: "KPIs — Field Sales" },
      { name: "description", content: "Performance KPIs by rep, graded against benchmarks." },
    ],
  }),
  component: KpisPage,
});

type KpiKey =
  | "knock_to_convo"
  | "convo_to_quote"
  | "quote_to_closed"
  | "doors_knocked"
  | "jobs_booked";

interface KpiDef {
  key: KpiKey;
  label: string;
  hint: string;
  format: "percent" | "count";
  defaults: { green: number; yellow: number };
}

const KPI_DEFS: KpiDef[] = [
  {
    key: "knock_to_convo",
    label: "Doors → Convos",
    hint: "Conversations per door knocked",
    format: "percent",
    defaults: { green: 30, yellow: 15 },
  },
  {
    key: "convo_to_quote",
    label: "Convos → Quotes",
    hint: "Quotes given per conversation",
    format: "percent",
    defaults: { green: 50, yellow: 25 },
  },
  {
    key: "quote_to_closed",
    label: "Quotes → Closed",
    hint: "Close rate on quotes given",
    format: "percent",
    defaults: { green: 40, yellow: 25 },
  },
  {
    key: "doors_knocked",
    label: "Doors Knocked",
    hint: "Total doors knocked in range",
    format: "count",
    defaults: { green: 200, yellow: 100 },
  },
  {
    key: "jobs_booked",
    label: "Jobs Booked",
    hint: "Total sales closed in range",
    format: "count",
    defaults: { green: 10, yellow: 5 },
  },
];

type Grade = "green" | "yellow" | "red";

function gradeValue(value: number, green: number, yellow: number): Grade {
  if (value >= green) return "green";
  if (value >= yellow) return "yellow";
  return "red";
}

function formatValue(value: number, fmt: KpiDef["format"]) {
  if (fmt === "percent") return `${value.toFixed(0)}%`;
  return value.toLocaleString();
}

const GRADE_CLASSES: Record<Grade, { bg: string; text: string; ring: string; dot: string; bar: string }> = {
  green: {
    bg: "bg-emerald-500/10",
    text: "text-emerald-600 dark:text-emerald-400",
    ring: "ring-emerald-500/30",
    dot: "bg-emerald-500",
    bar: "bg-emerald-500",
  },
  yellow: {
    bg: "bg-amber-500/10",
    text: "text-amber-600 dark:text-amber-400",
    ring: "ring-amber-500/30",
    dot: "bg-amber-500",
    bar: "bg-amber-500",
  },
  red: {
    bg: "bg-rose-500/10",
    text: "text-rose-600 dark:text-rose-400",
    ring: "ring-rose-500/30",
    dot: "bg-rose-500",
    bar: "bg-rose-500",
  },
};

const GRADE_ICON: Record<Grade, typeof TrendingUp> = {
  green: TrendingUp,
  yellow: Minus,
  red: TrendingDown,
};

function toLocalYmd(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function todayStr() {
  return toLocalYmd(new Date());
}
function daysAgoStr(n: number) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return toLocalYmd(d);
}

const BM_STORAGE_KEY = "kpi_benchmarks_v1";

interface PinLite {
  user_id: string;
  pin_type: PinType;
  occurred_at: string;
}
interface ProfileLite {
  id: string;
  full_name: string | null;
  email: string;
}

function KpisPage() {
  const { user, isAdmin } = useAuth();
  const [rep, setRep] = useState<string>(isAdmin ? "all" : "me");
  const [preset, setPreset] = useState<string>("7d");
  const [from, setFrom] = useState<string>(daysAgoStr(6));
  const [to, setTo] = useState<string>(todayStr());

  const [pins, setPins] = useState<PinLite[]>([]);
  const [profiles, setProfiles] = useState<ProfileLite[]>([]);
  const [loading, setLoading] = useState(true);

  const [benchmarks, setBenchmarks] = useState(() => {
    if (typeof window !== "undefined") {
      try {
        const raw = window.localStorage.getItem(BM_STORAGE_KEY);
        if (raw) return JSON.parse(raw) as Record<KpiKey, { green: number; yellow: number }>;
      } catch {}
    }
    return KPI_DEFS.reduce(
      (acc, d) => {
        acc[d.key] = { ...d.defaults };
        return acc;
      },
      {} as Record<KpiKey, { green: number; yellow: number }>,
    );
  });

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const fromIso = new Date(`${from}T00:00:00`).toISOString();
        const toIso = new Date(`${to}T23:59:59.999`).toISOString();
        const [pinsRows, profilesRes] = await Promise.all([
          fetchAllPaged<PinLite>(() =>
            supabase
              .from("pin_events")
              .select("user_id, pin_type, occurred_at")
              .gte("occurred_at", fromIso)
              .lte("occurred_at", toIso),
          ),
          isAdmin
            ? supabase.from("profiles").select("id, full_name, email").eq("is_active", true)
            : Promise.resolve({ data: [] as ProfileLite[] }),
        ]);
        if (!active) return;
        setPins(pinsRows);
        setProfiles((profilesRes.data ?? []) as ProfileLite[]);
      } catch {
        toast.error("Failed to load KPIs");
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [from, to, isAdmin]);

  const scoped = useMemo(() => {
    return pins.filter((p) => {
      if (rep === "me") return p.user_id === user?.id;
      if (rep !== "all") return p.user_id === rep;
      return true;
    });
  }, [pins, rep, user?.id]);

  const values = useMemo<Record<KpiKey, number>>(() => {
    let doors = 0;
    let convos = 0;
    let quotes = 0;
    let booked = 0;
    for (const p of scoped) {
      // Non-flyer pins represent doors knocked
      if (p.pin_type !== "flyer") doors++;
      // Conversations = someone answered (quote, not interested, sale, or asked us to come back)
      if (p.pin_type === "quote" || p.pin_type === "not_interested" || p.pin_type === "sale" || p.pin_type === "comeback") convos++;
      if (p.pin_type === "quote" || p.pin_type === "sale") quotes++;
      if (p.pin_type === "sale") booked++;
    }
    return {
      knock_to_convo: doors > 0 ? (convos / doors) * 100 : 0,
      convo_to_quote: convos > 0 ? (quotes / convos) * 100 : 0,
      quote_to_closed: quotes > 0 ? (booked / quotes) * 100 : 0,
      doors_knocked: doors,
      jobs_booked: booked,
    };
  }, [scoped]);

  const formulaUnits = useMemo<Record<KpiKey, { from: number; to: number }>>(() => {
    let doors = 0;
    let convos = 0;
    let quotes = 0;
    let booked = 0;
    for (const p of scoped) {
      if (p.pin_type !== "flyer") doors++;
      if (p.pin_type === "quote" || p.pin_type === "not_interested" || p.pin_type === "sale" || p.pin_type === "comeback") convos++;
      if (p.pin_type === "quote" || p.pin_type === "sale") quotes++;
      if (p.pin_type === "sale") booked++;
    }
    return {
      knock_to_convo: { from: doors, to: convos },
      convo_to_quote: { from: convos, to: quotes },
      quote_to_closed: { from: quotes, to: booked },
      doors_knocked: { from: doors, to: doors },
      jobs_booked: { from: booked, to: booked },
    };
  }, [scoped]);

  const handlePreset = (v: string) => {
    setPreset(v);
    if (v === "today") {
      setFrom(todayStr());
      setTo(todayStr());
    } else if (v === "7d") {
      setFrom(daysAgoStr(6));
      setTo(todayStr());
    } else if (v === "30d") {
      setFrom(daysAgoStr(29));
      setTo(todayStr());
    } else if (v === "mtd") {
      const d = new Date();
      setFrom(toLocalYmd(new Date(d.getFullYear(), d.getMonth(), 1)));
      setTo(todayStr());
    }
  };

  const saveBenchmarks = (b: Record<KpiKey, { green: number; yellow: number }>) => {
    setBenchmarks(b);
    try {
      window.localStorage.setItem(BM_STORAGE_KEY, JSON.stringify(b));
    } catch {}
    toast.success("Benchmarks saved");
  };

  return (
    <div className="max-w-2xl mx-auto px-4 pt-6 pb-4">
      <header className="mb-5 flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">KPIs</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Performance graded against your benchmarks.
          </p>
        </div>
        <BenchmarkSheet benchmarks={benchmarks} onSave={saveBenchmarks} />
      </header>

      {/* Filters */}
      <div className="grid grid-cols-2 gap-2 mb-3">
        <Select value={rep} onValueChange={setRep}>
          <SelectTrigger className="h-10">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {isAdmin && <SelectItem value="all">All reps</SelectItem>}
            <SelectItem value="me">Me</SelectItem>
            {isAdmin &&
              profiles
                .filter((p) => p.id !== user?.id)
                .map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.full_name || p.email}
                  </SelectItem>
                ))}
          </SelectContent>
        </Select>
        <Select value={preset} onValueChange={handlePreset}>
          <SelectTrigger className="h-10">
            <SelectValue placeholder="Date range" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="today">Today</SelectItem>
            <SelectItem value="7d">Last 7 days</SelectItem>
            <SelectItem value="30d">Last 30 days</SelectItem>
            <SelectItem value="mtd">Month to date</SelectItem>
            <SelectItem value="custom">Custom</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {preset === "custom" && (
        <div className="grid grid-cols-2 gap-2 mb-5">
          <div>
            <Label className="text-[11px] uppercase tracking-wide text-muted-foreground">From</Label>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-10" />
          </div>
          <div>
            <Label className="text-[11px] uppercase tracking-wide text-muted-foreground">To</Label>
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-10" />
          </div>
        </div>
      )}

      {/* KPI grid */}
      {loading ? (
        <div className="grid grid-cols-2 gap-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-32 rounded-xl bg-muted animate-pulse" />
          ))}
        </div>
      ) : (
        <section className="grid grid-cols-2 gap-2">
          {KPI_DEFS.map((def) => {
            const val = values[def.key];
            const bm = benchmarks[def.key];
            const grade = gradeValue(val, bm.green, bm.yellow);
            const cls = GRADE_CLASSES[grade];
            const Icon = GRADE_ICON[grade];
            // Bar fill scaled to green target
            const pct = Math.max(2, Math.min(100, (val / Math.max(bm.green, 1)) * 100));
            return (
              <div
                key={def.key}
                className={`relative rounded-2xl border border-border bg-card p-4 ring-1 ${cls.ring} overflow-hidden`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[11px] uppercase tracking-wide text-muted-foreground font-semibold leading-tight">
                    {def.label}
                  </p>
                  <span
                    className={`inline-flex items-center justify-center h-6 w-6 rounded-full ${cls.bg} ${cls.text}`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                </div>
                <p className={`text-3xl font-bold tabular-nums mt-2 ${cls.text}`}>
                  {formatValue(val, def.format)}
                  {def.format === "percent" && (
                    <span className="text-lg font-semibold opacity-70 ml-1">
                      ({formulaUnits[def.key].from}→{formulaUnits[def.key].to})
                    </span>
                  )}
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5 line-clamp-1">{def.hint}</p>

                <div className="mt-3">
                  <div className="relative h-1.5 rounded-full bg-muted overflow-hidden">
                    <div
                      className={`h-full ${cls.bar} transition-all`}
                      style={{ width: `${pct}%` }}
                    />
                    {/* benchmark ticks */}
                    <div
                      className="absolute top-0 bottom-0 w-px bg-amber-500/70"
                      style={{ left: `${Math.min(100, (bm.yellow / Math.max(bm.green, 1)) * 100)}%` }}
                    />
                    <div className="absolute top-0 bottom-0 right-0 w-px bg-emerald-500/70" />
                  </div>
                  <div className="flex justify-between text-[10px] text-muted-foreground mt-1 tabular-nums">
                    <span>{formatValue(bm.yellow, def.format)}</span>
                    <span>{formatValue(bm.green, def.format)}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Jobber-sourced KPIs — coming soon */}
      <section className="mt-3 grid grid-cols-2 gap-2">
        {JOBBER_KPIS.map((def) => (
          <div
            key={def.label}
            className="relative rounded-2xl border border-dashed border-border bg-card/50 p-4 overflow-hidden"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground font-semibold leading-tight">
                {def.label}
              </p>
              <span className="inline-flex items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">
                <Plug className="h-2.5 w-2.5" />
                Jobber
              </span>
            </div>
            <div className="mt-2 h-8 w-24 rounded-md bg-muted animate-pulse" />
            <div className="mt-1 h-3 w-32 rounded bg-muted/70 animate-pulse" />
            <div className="mt-3 h-1.5 w-full rounded-full bg-muted" />
            <p className="mt-2 text-[11px] text-muted-foreground italic">Coming soon</p>
          </div>
        ))}
      </section>

      {!loading && scoped.length === 0 && (
        <p className="mt-6 text-center text-sm text-muted-foreground">
          No pin activity in this range.
        </p>
      )}
    </div>
  );
}

function BenchmarkSheet({
  benchmarks,
  onSave,
}: {
  benchmarks: Record<KpiKey, { green: number; yellow: number }>;
  onSave: (b: Record<KpiKey, { green: number; yellow: number }>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(benchmarks);
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setDraft(benchmarks);
      }}
    >
      <SheetTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5">
          <Settings2 className="h-4 w-4" />
          Benchmarks
        </Button>
      </SheetTrigger>
      <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Benchmarks</SheetTitle>
        </SheetHeader>
        <div className="space-y-5 mt-4">
          {KPI_DEFS.map((def) => (
            <div key={def.key} className="space-y-2">
              <p className="text-sm font-semibold">{def.label}</p>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label className="text-[11px] text-emerald-600 dark:text-emerald-400">
                    Green ≥
                  </Label>
                  <Input
                    type="number"
                    value={draft[def.key].green}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        [def.key]: { ...draft[def.key], green: Number(e.target.value) },
                      })
                    }
                  />
                </div>
                <div>
                  <Label className="text-[11px] text-amber-600 dark:text-amber-400">
                    Yellow ≥
                  </Label>
                  <Input
                    type="number"
                    value={draft[def.key].yellow}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        [def.key]: { ...draft[def.key], yellow: Number(e.target.value) },
                      })
                    }
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
        <SheetFooter className="mt-4">
          <Button
            className="w-full"
            onClick={() => {
              onSave(draft);
              setOpen(false);
            }}
          >
            Save benchmarks
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
