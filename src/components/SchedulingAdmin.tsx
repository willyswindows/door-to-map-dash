import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { jobberUsersFn, registerWebhooksFn, webhookStatusFn } from "@/lib/schedule.functions";
import { CrewsEditor } from "@/components/CrewsEditor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CalendarOff, Loader2, Radio, Trash2 } from "lucide-react";
import { toast } from "sonner";

const token = async () => (await supabase.auth.getSession()).data.session?.access_token ?? "";
const nice = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });

/** Admin scheduling settings: live Jobber updates, crews, and time off. */
export function SchedulingAdmin() {
  return (
    <>
      <LiveUpdates />
      <CrewsEditor />
      <TimeOffEditor />
    </>
  );
}

function LiveUpdates() {
  const [topics, setTopics] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void (async () => {
      const res = await webhookStatusFn({ data: { accessToken: await token() } }).catch(() => null);
      setTopics(res?.ok ? res.topics ?? [] : []);
    })();
  }, []);
  const on = (topics?.length ?? 0) >= 15;
  const turnOn = async () => {
    setBusy(true);
    const res = await registerWebhooksFn({ data: { accessToken: await token(), origin: window.location.origin } }).catch(() => null);
    setBusy(false);
    if (!res?.ok) return toast.error(res?.error ?? "Couldn't turn on live updates.");
    setTopics(res.topics ?? []);
    toast.success("Live updates from Jobber are on.");
  };
  return (
    <section className="mt-6">
      <div className="flex items-center gap-2 mb-1 px-1">
        <Radio className="h-4 w-4 text-muted-foreground" />
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Live Jobber updates</h2>
      </div>
      <div className="rounded-xl border border-border bg-card p-3 flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          {topics === null
            ? "Checking…"
            : on
              ? "On. Moved or new visits show in the app right away, and approved quotes are booked in the picked time."
              : "Off. Turn on so schedule changes in Jobber show instantly and approved quotes get booked automatically."}
        </p>
        {!on && topics !== null && (
          <Button size="sm" onClick={turnOn} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Turn on"}
          </Button>
        )}
      </div>
    </section>
  );
}

type Row = { id: string; jobber_user_id: string | null; person_name: string; start_date: string; end_date: string; note: string | null };

function TimeOffEditor() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [users, setUsers] = useState<{ id: string; name: string }[]>([]);
  const [who, setWho] = useState<string>("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [why, setWhy] = useState("");
  const [saving, setSaving] = useState(false);

  const load = async () => {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Vancouver" });
    const { data } = await supabase.from("time_off").select("*").gte("end_date", today).order("start_date");
    setRows((data as Row[]) ?? []);
  };
  useEffect(() => {
    void load();
    void (async () => {
      const res = await jobberUsersFn({ data: { accessToken: await token() } }).catch(() => null);
      if (res?.ok) setUsers(res.users ?? []);
    })();
  }, []);

  const add = async () => {
    if (!who) return toast.error("Pick who's off.");
    if (!start) return toast.error("Pick the first day off.");
    const last = end || start;
    if (last < start) return toast.error("The last day is before the first day.");
    setSaving(true);
    const person = who === "everyone" ? null : users.find((u) => u.id === who);
    const { error } = await supabase.from("time_off").insert({
      jobber_user_id: person ? person.id : null,
      person_name: person ? person.name : "Everyone (company closed)",
      start_date: start,
      end_date: last,
      note: why.trim() || null,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    setStart("");
    setEnd("");
    setWhy("");
    void load();
  };

  const remove = async (id: string) => {
    const { error } = await supabase.from("time_off").delete().eq("id", id);
    if (error) return toast.error(error.message);
    void load();
  };

  return (
    <section className="mt-6">
      <div className="flex items-center gap-2 mb-1 px-1">
        <CalendarOff className="h-4 w-4 text-muted-foreground" />
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Time off</h2>
      </div>
      <p className="text-xs text-muted-foreground px-1 mb-3">BC stat holidays are skipped automatically.</p>
      <div className="rounded-xl border border-border bg-card divide-y divide-border">
        {rows?.length === 0 && <div className="p-3 text-sm text-muted-foreground">No upcoming time off.</div>}
        {rows?.map((r) => (
          <div key={r.id} className="p-3 flex items-center justify-between gap-2">
            <div>
              <div className="text-sm font-medium">{r.person_name}</div>
              <div className="text-xs text-muted-foreground">
                {r.start_date === r.end_date ? nice(r.start_date) : `${nice(r.start_date)} – ${nice(r.end_date)}`}
                {r.note ? ` · ${r.note}` : ""}
              </div>
            </div>
            <Button variant="ghost" size="icon" className="text-destructive" onClick={() => remove(r.id)} aria-label="Remove">
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ))}
        <div className="p-3 space-y-2 bg-muted/40">
          <Select value={who} onValueChange={setWho}>
            <SelectTrigger>
              <SelectValue placeholder="Who's off?" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="everyone">Everyone (company closed)</SelectItem>
              {users.map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {u.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex items-center gap-2 text-sm">
            <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} aria-label="First day off" />
            to
            <Input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} aria-label="Last day off" />
          </div>
          <Input placeholder="Note (optional)" value={why} onChange={(e) => setWhy(e.target.value)} />
          <Button type="button" className="w-full" onClick={add} disabled={saving}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Add time off"}
          </Button>
        </div>
      </div>
    </section>
  );
}
