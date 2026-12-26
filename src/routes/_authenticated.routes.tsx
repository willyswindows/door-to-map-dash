import { createFileRoute, Link, Navigate, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { personName, useRoutes } from "@/hooks/use-routes";
import { countRouteHousesFn, routeStatsFn } from "@/lib/routes.functions";
import {
  defaultWeek,
  housesLabel,
  isCurrent,
  isUpcoming,
  niceDate,
  niceRange,
  routeLabel,
  todayLocal,
  type RouteAssignment,
  type RouteRow,
  type RouteStats,
} from "@/lib/routes";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ChevronDown, ChevronRight, Map as MapIcon, MoreVertical, Plus, Route as RouteIcon, Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";

export const Route = createFileRoute("/_authenticated/routes")({
  head: () => ({
    meta: [
      { title: "Routes — Field Sales" },
      { name: "description", content: "Plan numbered routes per city and assign them to reps." },
    ],
  }),
  component: RoutesPage,
});

function RoutesPage() {
  const { isAdmin, loading: authLoading } = useAuth();
  const { cities, routes, assignments, people, loading } = useRoutes();
  const [stats, setStats] = useState<Record<string, RouteStats>>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [assignFor, setAssignFor] = useState<RouteRow | null>(null);
  const [newCity, setNewCity] = useState("");
  const countingRef = useRef(false);
  const [countFailed, setCountFailed] = useState<Set<string>>(new Set());
  const navigate = useNavigate();

  useEffect(() => {
    void (async () => {
      const token = (await supabase.auth.getSession()).data.session?.access_token;
      if (!token) return;
      const res = await routeStatsFn({ data: { accessToken: token } }).catch(() => null);
      if (res?.ok) setStats(res.stats ?? {});
      // Count houses for any route that doesn't have a count yet (new or redrawn).
      // Count houses for routes that don't have a count yet, one at a time.
      if (!countingRef.current) {
        countingRef.current = true;
        for (const r of routes.filter((x) => x.door_estimate == null && !countFailed.has(x.id))) {
          const c = await countRouteHousesFn({ data: { accessToken: token, routeId: r.id } }).catch(() => null);
          if (!c?.ok) setCountFailed((f) => new Set(f).add(r.id));
        }
        countingRef.current = false;
      }
    })();
  }, [routes.length, routes.map((r) => r.door_estimate ?? "x").join()]);

  const recount = async (r: RouteRow) => {
    const token = (await supabase.auth.getSession()).data.session?.access_token;
    if (!token) return;
    toast.message("Counting houses…");
    const res = await countRouteHousesFn({ data: { accessToken: token, routeId: r.id } }).catch(() => null);
    if (res?.ok) {
      toast.success(`${housesLabel(res.counts?.[r.id])} in this route`);
      setCountFailed((f) => {
        const n = new Set(f);
        n.delete(r.id);
        return n;
      });
    } else toast.error(res?.error ?? "Couldn't count houses.");
  };

  const cityName = (id: string) => cities.find((c) => c.id === id)?.name;
  const today = todayLocal();
  const thisWeek = defaultWeek();
  const weekAssignments = useMemo(
    () =>
      assignments
        .filter((a) => a.ends_on >= today && a.starts_on <= thisWeek.ends_on)
        .sort((a, b) => (a.starts_on < b.starts_on ? -1 : 1)),
    [assignments, today, thisWeek.ends_on],
  );

  if (authLoading) return null;
  if (!isAdmin) return <Navigate to="/" />;

  const addCity = async () => {
    const name = newCity.trim();
    if (!name) return;
    const { error } = await supabase.from("route_cities").insert({ name, sort: cities.length + 1 });
    if (error) return toast.error(error.message.includes("duplicate") ? "That city is already on the list." : error.message);
    setNewCity("");
  };

  const move = async (r: RouteRow, dir: -1 | 1) => {
    const list = routes.filter((x) => x.city_id === r.city_id).sort((a, b) => a.number - b.number);
    const i = list.findIndex((x) => x.id === r.id);
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    const { error } = await supabase.rpc("reorder_routes", { _city: r.city_id, _ids: list.map((x) => x.id) });
    if (error) toast.error(error.message);
  };

  const remove = async (r: RouteRow) => {
    if (!confirm(`Delete ${routeLabel(cityName(r.city_id), r)}? Its assignments go too. Pins are kept.`)) return;
    const { error } = await supabase.from("routes").delete().eq("id", r.id);
    if (error) return toast.error(error.message);
    // Close the gap in numbering.
    const rest = routes.filter((x) => x.city_id === r.city_id && x.id !== r.id).sort((a, b) => a.number - b.number);
    await supabase.rpc("reorder_routes", { _city: r.city_id, _ids: rest.map((x) => x.id) });
  };

  const rename = async (r: RouteRow) => {
    const nick = prompt("Nickname (optional, e.g. Auguston or 'north of Hwy 1')", r.nickname ?? "");
    if (nick === null) return;
    const { error } = await supabase.from("routes").update({ nickname: nick.trim() || null }).eq("id", r.id);
    if (error) toast.error(error.message);
  };

  return (
    <div className="max-w-2xl mx-auto px-4 pt-6 pb-24">
      <header className="mb-4">
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <RouteIcon className="h-6 w-6" /> Routes
        </h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          Draw each route once, number it, then hand it to a rep for a few days.{" "}
          <Link to="/zones" className="underline">Activity zones →</Link>
        </p>
      </header>

      {/* Who's where */}
      <section className="rounded-xl border border-border bg-card p-3 mb-5">
        <h2 className="text-sm font-semibold mb-2">
          This week · {niceRange(thisWeek.starts_on, thisWeek.ends_on)}
        </h2>
        {weekAssignments.length === 0 ? (
          <p className="text-xs text-muted-foreground">Nobody assigned yet. Tap "Assign" on a route below.</p>
        ) : (
          <ul className="space-y-1">
            {weekAssignments.map((a) => {
              const r = routes.find((x) => x.id === a.route_id);
              if (!r) return null;
              return (
                <li key={a.id} className="flex items-center justify-between text-sm gap-2">
                  <span className="font-medium truncate">{personName(people, a.user_id)}</span>
                  <span className="text-muted-foreground truncate text-right">
                    <span className="inline-block h-2 w-2 rounded-full mr-1.5 align-middle" style={{ background: r.color }} />
                    {routeLabel(cityName(r.city_id), r)} · {niceRange(a.starts_on, a.ends_on)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {loading && <div className="h-24 rounded-xl bg-muted animate-pulse" />}

      <div className="space-y-3">
        {cities.map((c) => {
          const list = routes.filter((r) => r.city_id === c.id).sort((a, b) => a.number - b.number);
          const isOpen = open[c.id] ?? list.length > 0;
          return (
            <section key={c.id} className="rounded-xl border border-border bg-card">
              <button
                type="button"
                onClick={() => setOpen((o) => ({ ...o, [c.id]: !isOpen }))}
                className="w-full flex items-center justify-between px-3 py-2.5"
              >
                <span className="font-semibold flex items-center gap-1.5">
                  {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                  {c.name}
                </span>
                <span className="text-xs text-muted-foreground">
                  {list.length} {list.length === 1 ? "route" : "routes"}
                </span>
              </button>
              {isOpen && (
                <div className="border-t border-border divide-y divide-border">
                  {list.map((r, idx) => (
                    <RouteItem
                      key={r.id}
                      route={r}
                      label={routeLabel(c.name, r)}
                      stats={stats[r.id]}
                      assignments={assignments.filter((a) => a.route_id === r.id)}
                      personName={(id) => personName(people, id)}
                      first={idx === 0}
                      last={idx === list.length - 1}
                      onAssign={() => setAssignFor(r)}
                      onMap={() => navigate({ to: "/", search: { route: r.id } as never })}
                      onMove={(d) => move(r, d)}
                      onRename={() => rename(r)}
                      onRecount={() => recount(r)}
                      countFailed={countFailed.has(r.id)}
                      onRedraw={() => navigate({ to: "/", search: { drawRoute: c.id, redraw: r.id } as never })}
                      onDelete={() => remove(r)}
                    />
                  ))}
                  <div className="p-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="w-full"
                      onClick={() => navigate({ to: "/", search: { drawRoute: c.id } as never })}
                    >
                      <Plus className="h-4 w-4 mr-1" /> Draw {c.name} {list.length + 1}
                    </Button>
                  </div>
                </div>
              )}
            </section>
          );
        })}
      </div>

      <div className="flex gap-2 mt-4">
        <Input placeholder="Add a city (e.g. Surrey)" value={newCity} onChange={(e) => setNewCity(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addCity()} />
        <Button variant="outline" onClick={addCity}>
          <Plus className="h-4 w-4 mr-1" /> City
        </Button>
      </div>

      <AssignSheet
        route={assignFor}
        label={assignFor ? routeLabel(cityName(assignFor.city_id), assignFor) : ""}
        people={people}
        assignments={assignFor ? assignments.filter((a) => a.route_id === assignFor.id) : []}
        onClose={() => setAssignFor(null)}
      />
    </div>
  );
}

function RouteItem(props: {
  route: RouteRow;
  label: string;
  stats?: RouteStats;
  assignments: RouteAssignment[];
  personName: (id: string) => string;
  first: boolean;
  last: boolean;
  onAssign: () => void;
  onMap: () => void;
  onMove: (dir: -1 | 1) => void;
  onRename: () => void;
  onRecount: () => void;
  countFailed?: boolean;
  onRedraw: () => void;
  onDelete: () => void;
}) {
  const { route: r, stats: s } = props;
  const current = props.assignments.filter((a) => isCurrent(a));
  const upcoming = props.assignments.filter((a) => isUpcoming(a)).slice(0, 2);
  return (
    <div className="px-3 py-2.5 flex gap-3 items-start">
      <span className="h-9 w-9 rounded-lg flex items-center justify-center text-sm font-bold text-white shrink-0" style={{ background: r.color }}>
        {r.number}
      </span>
      <div className="flex-1 min-w-0">
        <div className="font-medium text-sm truncate">{props.label}</div>
        <div className="text-xs text-muted-foreground">
          {r.door_estimate == null && props.countFailed ? (
            <button type="button" className="font-medium text-amber-700 underline" onClick={props.onRecount}>
              Houses not counted yet · tap to retry
            </button>
          ) : (
            <span className="font-medium text-foreground">{housesLabel(r.door_estimate) ?? "Counting houses…"}</span>
          )}
          {s &&
            ` · ${s.doors.toLocaleString()} knocked${r.door_estimate != null ? ` · ≈ ${Math.max(0, r.door_estimate - s.doors).toLocaleString()} left` : ""} · ${s.lastKnocked ? `last ${formatDistanceToNow(new Date(s.lastKnocked), { addSuffix: true })}` : "never worked"}`}
        </div>
        <div className="flex flex-wrap gap-1 mt-1">
          {current.map((a) => (
            <span key={a.id} className="text-[11px] rounded-full bg-emerald-100 text-emerald-800 px-2 py-0.5">
              {props.personName(a.user_id)} · now until {niceDate(a.ends_on)}
              {s ? ` · ${s.doorsThisAssignment} knocked so far${r.door_estimate != null ? `, ≈ ${Math.max(0, r.door_estimate - s.doorsThisAssignment)} left` : ""}` : ""}
            </span>
          ))}
          {upcoming.map((a) => (
            <span key={a.id} className="text-[11px] rounded-full bg-muted px-2 py-0.5">
              {props.personName(a.user_id)} · {niceRange(a.starts_on, a.ends_on)}
            </span>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <Button size="sm" variant="outline" className="h-8" onClick={props.onAssign}>
          <UserPlus className="h-3.5 w-3.5 mr-1" /> Assign
        </Button>
        <Button size="icon" variant="ghost" className="h-8 w-8" onClick={props.onMap} aria-label="View on map">
          <MapIcon className="h-4 w-4" />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="More">
              <MoreVertical className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem disabled={props.first} onClick={() => props.onMove(-1)}>Move up</DropdownMenuItem>
            <DropdownMenuItem disabled={props.last} onClick={() => props.onMove(1)}>Move down</DropdownMenuItem>
            <DropdownMenuItem onClick={props.onRename}>Nickname…</DropdownMenuItem>
            <DropdownMenuItem onClick={props.onRedraw}>Redraw on map</DropdownMenuItem>
            <DropdownMenuItem onClick={props.onRecount}>Recount houses</DropdownMenuItem>
            <DropdownMenuItem className="text-destructive" onClick={props.onDelete}>Delete route</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

function AssignSheet(props: {
  route: RouteRow | null;
  label: string;
  people: { id: string; full_name: string | null; email: string }[];
  assignments: RouteAssignment[];
  onClose: () => void;
}) {
  const week = defaultWeek();
  const [who, setWho] = useState("");
  const [start, setStart] = useState(week.starts_on);
  const [end, setEnd] = useState(week.ends_on);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (props.route) {
      setWho("");
      setStart(week.starts_on);
      setEnd(week.ends_on);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.route?.id]);

  const save = async () => {
    if (!props.route) return;
    if (!who) return toast.error("Pick a rep.");
    if (end < start) return toast.error("The end date is before the start date.");
    setSaving(true);
    const { error } = await supabase.from("route_assignments").insert({ route_id: props.route.id, user_id: who, starts_on: start, ends_on: end });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success("Assigned");
    setWho("");
  };
  const removeAssignment = async (id: string) => {
    const { error } = await supabase.from("route_assignments").delete().eq("id", id);
    if (error) toast.error(error.message);
  };
  const today = todayLocal();
  const shown = props.assignments.filter((a) => a.ends_on >= today);

  return (
    <Sheet open={!!props.route} onOpenChange={(v) => !v && props.onClose()}>
      <SheetContent side="bottom" className="rounded-t-3xl max-h-[85vh] overflow-y-auto">
        <SheetHeader className="text-left mb-3">
          <SheetTitle>Assign {props.label}</SheetTitle>
          <SheetDescription>
            {props.route?.door_estimate != null ? `${housesLabel(props.route.door_estimate)} to knock. ` : ""}
            The rep sees this route and its door count on their map for these days. Two reps can share a route.
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-2">
          <Select value={who} onValueChange={setWho}>
            <SelectTrigger>
              <SelectValue placeholder="Which rep?" />
            </SelectTrigger>
            <SelectContent>
              {props.people.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.full_name || p.email}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex items-center gap-2 text-sm">
            <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} aria-label="First day" />
            to
            <Input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} aria-label="Last day" />
          </div>
          <div className="flex gap-1">
            {[
              ["Today", today, today],
              ["This week", week.starts_on, week.ends_on],
            ].map(([label, a, b]) => (
              <Button key={label} type="button" size="sm" variant="secondary" onClick={() => { setStart(a); setEnd(b); }}>
                {label}
              </Button>
            ))}
          </div>
          <Button className="w-full" onClick={save} disabled={saving}>
            Assign
          </Button>
        </div>
        {shown.length > 0 && (
          <div className="mt-5">
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Current and upcoming</h3>
            <ul className="divide-y divide-border rounded-lg border border-border">
              {shown.map((a) => (
                <li key={a.id} className="flex items-center justify-between px-3 py-2 text-sm">
                  <span>
                    {props.people.find((p) => p.id === a.user_id)?.full_name ?? "Someone"} · {niceRange(a.starts_on, a.ends_on)}
                  </span>
                  <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" onClick={() => removeAssignment(a.id)} aria-label="Remove">
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
