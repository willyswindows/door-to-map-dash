import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import { SalesFeed } from "@/components/activity/SalesFeed";
import { DoorsActivity } from "@/components/activity/DoorsActivity";
import { Commissions } from "@/components/activity/Commissions";

type Tab = "sales" | "pay" | "doors";

export const Route = createFileRoute("/_authenticated/activity")({
  validateSearch: (s: Record<string, unknown>): { tab?: Tab } => ({
    tab: s.tab === "pay" || s.tab === "doors" ? s.tab : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Activity — Field Sales" },
      { name: "description", content: "Quotes sent, jobs closed, commission and doors knocked." },
    ],
  }),
  component: ActivityPage,
});

function ActivityPage() {
  const { tab = "sales" } = Route.useSearch();
  const navigate = useNavigate({ from: "/activity" });
  const tabs: [Tab, string][] = [
    ["sales", "Sales"],
    ["pay", "Commission"],
    ["doors", "Doors"],
  ];
  return (
    <div className="max-w-2xl mx-auto px-4 pt-6 pb-24">
      <header className="mb-4">
        <h1 className="text-2xl font-bold tracking-tight">Activity</h1>
      </header>
      <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1 mb-4">
        {tabs.map(([v, label]) => (
          <button
            key={v}
            onClick={() => void navigate({ search: { tab: v === "sales" ? undefined : v }, replace: true })}
            className={cn(
              "h-9 rounded-md text-sm font-medium transition-colors",
              tab === v ? "bg-background shadow-sm text-foreground" : "text-muted-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "sales" && <SalesFeed />}
      {tab === "pay" && <Commissions />}
      {tab === "doors" && <DoorsActivity />}
    </div>
  );
}
