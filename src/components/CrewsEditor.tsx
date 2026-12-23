import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { jobberUsersFn } from "@/lib/schedule.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { HardHat, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

type Member = { jobberUserId: string; name: string };
type CrewRow = {
  id?: string;
  name: string;
  members: Member[];
  work_days: number[];
  day_start: string;
  day_end: string;
};
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const blank = (): CrewRow => ({ name: "", members: [], work_days: [1, 2, 3, 4, 5], day_start: "08:00", day_end: "16:30" });

/** Admin: the fixed crew list the scheduler uses. Members are Jobber users, so visits match crews. */
export function CrewsEditor() {
  const [crews, setCrews] = useState<CrewRow[] | null>(null);
  const [users, setUsers] = useState<{ id: string; name: string }[]>([]);
  const [editing, setEditing] = useState<CrewRow | null>(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    const { data } = await supabase.from("crews").select("*").order("sort").order("name");
    setCrews(
      (data ?? []).map((c) => ({
        id: c.id,
        name: c.name,
        members: (c.members as Member[]) ?? [],
        work_days: c.work_days,
        day_start: c.day_start.slice(0, 5),
        day_end: c.day_end.slice(0, 5),
      })),
    );
  };

  useEffect(() => {
    void load();
    void (async () => {
      const { data: sess } = await supabase.auth.getSession();
      const token = sess.session?.access_token;
      if (!token) return;
      const res = await jobberUsersFn({ data: { accessToken: token } }).catch(() => null);
      if (res?.ok) setUsers(res.users ?? []);
    })();
  }, []);

  const save = async () => {
    if (!editing) return;
    if (!editing.name.trim()) return toast.error("Give the crew a name.");
    if (!editing.members.length) return toast.error("Pick at least one person.");
    setSaving(true);
    const row = { ...editing, name: editing.name.trim() };
    const { error } = row.id ? await supabase.from("crews").update(row).eq("id", row.id) : await supabase.from("crews").insert(row);
    setSaving(false);
    if (error) return toast.error(error.message);
    setEditing(null);
    void load();
  };

  const remove = async (id: string) => {
    const { error } = await supabase.from("crews").delete().eq("id", id);
    if (error) return toast.error(error.message);
    setEditing(null);
    void load();
  };

  const toggleMember = (u: { id: string; name: string }) =>
    setEditing((e) =>
      e && {
        ...e,
        members: e.members.some((m) => m.jobberUserId === u.id)
          ? e.members.filter((m) => m.jobberUserId !== u.id)
          : [...e.members, { jobberUserId: u.id, name: u.name }],
      },
    );

  return (
    <section className="mt-6">
      <div className="flex items-center gap-2 mb-1 px-1">
        <HardHat className="h-4 w-4 text-muted-foreground" />
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Crews</h2>
      </div>
      <p className="text-xs text-muted-foreground px-1 mb-3">
        Used to suggest booking times. Capacity is $1,000 per person per day.
      </p>

      <div className="rounded-xl border border-border bg-card divide-y divide-border">
        {crews === null && <div className="p-3 text-sm text-muted-foreground">Loading…</div>}
        {crews?.length === 0 && !editing && <div className="p-3 text-sm text-muted-foreground">No crews yet.</div>}
        {crews?.map((c) => (
          <button key={c.id} type="button" className="w-full text-left p-3 hover:bg-accent" onClick={() => setEditing({ ...c })}>
            <div className="font-medium text-sm">{c.name}</div>
            <div className="text-xs text-muted-foreground">
              {c.members.map((m) => m.name.split(" ")[0]).join(" + ")} · {c.work_days.map((d) => DAYS[d]).join(", ")} · {c.day_start}–{c.day_end} ·
              ${(c.members.length * 1000).toLocaleString()}/day
            </div>
          </button>
        ))}

        {editing && (
          <div className="p-3 space-y-3 bg-muted/40">
            <Input placeholder="Crew name, e.g. Crew 1" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            <div>
              <div className="text-xs font-medium mb-1.5">People (from Jobber)</div>
              {users.length === 0 && <div className="text-xs text-muted-foreground">Loading Jobber team…</div>}
              <div className="grid grid-cols-2 gap-1.5">
                {users.map((u) => (
                  <label key={u.id} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={editing.members.some((m) => m.jobberUserId === u.id)} onCheckedChange={() => toggleMember(u)} />
                    {u.name}
                  </label>
                ))}
              </div>
            </div>
            <div>
              <div className="text-xs font-medium mb-1.5">Work days</div>
              <div className="flex gap-1">
                {DAYS.map((d, i) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() =>
                      setEditing({
                        ...editing,
                        work_days: editing.work_days.includes(i)
                          ? editing.work_days.filter((x) => x !== i)
                          : [...editing.work_days, i].sort(),
                      })
                    }
                    className={`flex-1 rounded-md border text-xs py-1.5 ${
                      editing.work_days.includes(i) ? "bg-primary text-primary-foreground border-primary" : "border-border"
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2 text-sm">
              <Input type="time" value={editing.day_start} onChange={(e) => setEditing({ ...editing, day_start: e.target.value })} />
              to
              <Input type="time" value={editing.day_end} onChange={(e) => setEditing({ ...editing, day_end: e.target.value })} />
            </div>
            <div className="flex gap-2">
              {editing.id && (
                <Button type="button" variant="ghost" size="icon" className="text-destructive" onClick={() => remove(editing.id!)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
              <Button type="button" variant="outline" className="flex-1" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button type="button" className="flex-1" onClick={save} disabled={saving}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save crew"}
              </Button>
            </div>
          </div>
        )}
      </div>
      {!editing && (
        <Button type="button" variant="outline" className="w-full mt-2" onClick={() => setEditing(blank())}>
          <Plus className="h-4 w-4 mr-1" /> Add crew
        </Button>
      )}
    </section>
  );
}
