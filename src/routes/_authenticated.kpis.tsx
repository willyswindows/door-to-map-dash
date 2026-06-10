import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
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
import { Settings2, TrendingUp } from "lucide-react";

export const Route = createFileRoute("/_authenticated/kpis")({
  head: () => ({
    meta: [
      { title: "KPIs — Field Sales" },
      { name: "description", content: "Performance KPIs by rep, with benchmark-graded results." },
    ],
  }),
  component: KpisPage,
});

type KpiKey = "contact_to_quote" | "quote_to_booked" | "revenue" | "quoted_value";

interface KpiDef {
  key: KpiKey;
  label: string;
  hint: string;
  format: "percent" | "currency";
  /** Higher is better for all current KPIs */
  defaults: { green: number; yellow: number };
}

const KPI_DEFS: KpiDef[] = [
  {
    key: "contact_to_quote",
    label: "Doors Knocked → Quote Sent",
    hint: "Quotes given per door knocked",
    format: "percent",
    defaults: { green: 20, yellow: 10 },
  },
  {
    key: "quote_to_booked",
    label: "Quote Sent → Jobs Booked",
    hint: "Close rate on quotes given",
    format: "percent",
    defaults: { green: 40, yellow: 25 },
  },
  {
    key: "revenue",
    label: "Total Revenue",
    hint: "Booked job revenue",
    format: "currency",
    defaults: { green: 10000, yellow: 5000 },
  },
  {
    key: "quoted_value",
    label: "Total $ Value Quoted",
    hint: "Sum of all quote amounts",
    format: "currency",
    defaults: { green: 25000, yellow: 12000 },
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
  return `$${value.toLocaleString()}`;
}

const GRADE_CLASSES: Record<Grade, { bg: string; text: string; ring: string; dot: string }> = {
  green: {
    bg: "bg-emerald-500/10",
    text: "text-emerald-600 dark:text-emerald-400",
    ring: "ring-emerald-500/30",
    dot: "bg-emerald-500",
  },
  yellow: {
    bg: "bg-amber-500/10",
    text: "text-amber-600 dark:text-amber-400",
    ring: "ring-amber-500/30",
    dot: "bg-amber-500",
  },
  red: {
    bg: "bg-rose-500/10",
    text: "text-rose-600 dark:text-rose-400",
    ring: "ring-rose-500/30",
    dot: "bg-rose-500",
  },
};

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}
function daysAgoStr(n: number) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

function KpisPage() {
  const { isAdmin } = useAuth();
  const [rep, setRep] = useState<string>("all");
  const [from, setFrom] = useState<string>(daysAgoStr(6));
  const [to, setTo] = useState<string>(todayStr());

  // Local-only benchmark state (skeleton). Wire to backend later.
  const [benchmarks, setBenchmarks] = useState(() =>
    KPI_DEFS.reduce(
      (acc, d) => {
        acc[d.key] = { ...d.defaults };
        return acc;
      },
      {} as Record<KpiKey, { green: number; yellow: number }>,
    ),
  );

  // Placeholder values until wired to data. All zero -> grades to "red".
  const values = useMemo<Record<KpiKey, number>>(
    () => ({
      contact_to_quote: 0,
      quote_to_booked: 0,
      revenue: 0,
      quoted_value: 0,
    }),
    [],
  );

  return (
    <div className="max-w-2xl mx-auto px-4 pt-6 pb-4">
      <header className="mb-5 flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">KPIs</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Performance by rep, graded against benchmarks.
          </p>
        </div>
        <BenchmarkSheet benchmarks={benchmarks} setBenchmarks={setBenchmarks} />
      </header>

      {/* Filters */}
      <div className="grid grid-cols-2 gap-2 mb-3">
        <Select value={rep} onValueChange={setRep}>
          <SelectTrigger className="h-10">
            <SelectValue placeholder="All reps" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{isAdmin ? "All reps" : "Me"}</SelectItem>
            {/* Skeleton — populated when wired to data */}
          </SelectContent>
        </Select>
        <Select
          onValueChange={(v) => {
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
              setFrom(new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10));
              setTo(todayStr());
            }
          }}
        >
          <SelectTrigger className="h-10">
            <SelectValue placeholder="Date range" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="today">Today</SelectItem>
            <SelectItem value="7d">Last 7 days</SelectItem>
            <SelectItem value="30d">Last 30 days</SelectItem>
            <SelectItem value="mtd">Month to date</SelectItem>
          </SelectContent>
        </Select>
      </div>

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

      {/* KPI cards */}
      <section className="space-y-3">
        {KPI_DEFS.map((def) => {
          const val = values[def.key];
          const bm = benchmarks[def.key];
          const grade = gradeValue(val, bm.green, bm.yellow);
          const cls = GRADE_CLASSES[grade];
          return (
            <div
              key={def.key}
              className={`rounded-xl border border-border bg-card p-4 ring-1 ${cls.ring}`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium">
                    {def.label}
                  </p>
                  <p className={`text-3xl font-bold tabular-nums mt-1 ${cls.text}`}>
                    {formatValue(val, def.format)}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">{def.hint}</p>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${cls.bg} ${cls.text}`}
                >
                  <span className={`h-2 w-2 rounded-full ${cls.dot}`} />
                  {grade === "green" ? "On target" : grade === "yellow" ? "Watch" : "Below"}
                </span>
              </div>

              {/* Benchmark scale */}
              <div className="mt-3">
                <div className="relative h-1.5 rounded-full bg-muted overflow-hidden">
                  <div className="absolute inset-y-0 left-0 bg-rose-500/60" style={{ width: "33%" }} />
                  <div
                    className="absolute inset-y-0 bg-amber-500/60"
                    style={{ left: "33%", width: "34%" }}
                  />
                  <div
                    className="absolute inset-y-0 right-0 bg-emerald-500/60"
                    style={{ width: "33%" }}
                  />
                </div>
                <div className="flex justify-between text-[10px] text-muted-foreground mt-1 tabular-nums">
                  <span>0</span>
                  <span>Yellow ≥ {formatValue(bm.yellow, def.format)}</span>
                  <span>Green ≥ {formatValue(bm.green, def.format)}</span>
                </div>
              </div>
            </div>
          );
        })}
      </section>

      <p className="mt-6 text-xs text-muted-foreground flex items-center gap-1.5">
        <TrendingUp className="h-3.5 w-3.5" />
        Skeleton view — values will populate once wired to live data.
      </p>
    </div>
  );
}

function BenchmarkSheet({
  benchmarks,
  setBenchmarks,
}: {
  benchmarks: Record<KpiKey, { green: number; yellow: number }>;
  setBenchmarks: (b: Record<KpiKey, { green: number; yellow: number }>) => void;
}) {
  const [draft, setDraft] = useState(benchmarks);
  return (
    <Sheet onOpenChange={(open) => open && setDraft(benchmarks)}>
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
              <p className="text-[11px] text-muted-foreground">
                Below {def.format === "percent" ? `${draft[def.key].yellow}%` : `$${draft[def.key].yellow.toLocaleString()}`} shows red.
              </p>
            </div>
          ))}
        </div>
        <SheetFooter className="mt-4">
          <Button className="w-full" onClick={() => setBenchmarks(draft)}>
            Save benchmarks
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
