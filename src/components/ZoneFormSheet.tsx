import { useEffect, useState } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CalendarIcon, Trash2, Loader2 } from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { ZONE_COLORS, ZONE_ACTIVITIES, todayLocalISO, type LatLng, type ZoneWithAssignees } from "@/lib/zones";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";

interface TeamProfile {
  id: string;
  full_name: string | null;
  email: string;
}

interface ZoneFormSheetProps {
  open: boolean;
  onClose: () => void;
  /** Polygon points for a NEW zone being created. */
  newPolygon?: LatLng[] | null;
  /** Existing zone to edit. */
  existing?: ZoneWithAssignees | null;
  onSaved?: () => void;
}

function isoToDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function dateToIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function ZoneFormSheet({ open, onClose, newPolygon, existing, onSaved }: ZoneFormSheetProps) {
  const { user } = useAuth();
  const [name, setName] = useState("");
  const [color, setColor] = useState<string>(ZONE_COLORS[0].value);
  const [activity, setActivity] = useState<string>("knocking");
  const [startsOn, setStartsOn] = useState<string>(todayLocalISO());
  const [endsOn, setEndsOn] = useState<string>(todayLocalISO());
  const [note, setNote] = useState<string>("");
  const [assigneeIds, setAssigneeIds] = useState<Set<string>>(new Set());
  const [team, setTeam] = useState<TeamProfile[]>([]);
  const [saving, setSaving] = useState(false);

  // Load team list when sheet opens
  useEffect(() => {
    if (!open) return;
    supabase
      .from("profiles")
      .select("id, full_name, email, is_active")
      .eq("is_active", true)
      .order("full_name", { ascending: true })
      .then(({ data }) => {
        setTeam((data ?? []).map((p) => ({ id: p.id, full_name: p.full_name, email: p.email })));
      });
  }, [open]);

  // Hydrate from existing or reset for new
  useEffect(() => {
    if (!open) return;
    if (existing) {
      setName(existing.name);
      setColor(existing.color);
      setActivity(existing.activity);
      setStartsOn(existing.starts_on);
      setEndsOn(existing.ends_on);
      setNote(existing.note ?? "");
      setAssigneeIds(new Set(existing.assignees.map((a) => a.user_id)));
    } else {
      setName("");
      setColor(ZONE_COLORS[0].value);
      setActivity("knocking");
      const t = todayLocalISO();
      setStartsOn(t);
      setEndsOn(t);
      setNote("");
      setAssigneeIds(new Set());
    }
  }, [open, existing]);

  const polygon = existing?.polygon ?? newPolygon ?? null;
  const isEditing = !!existing;

  const toggleAssignee = (id: string) => {
    setAssigneeIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSave = async () => {
    if (!user) return;
    if (!name.trim()) {
      toast.error("Give the zone a name");
      return;
    }
    if (!polygon || polygon.length < 3) {
      toast.error("Zone needs at least 3 corners");
      return;
    }
    if (endsOn < startsOn) {
      toast.error("End date can't be before start date");
      return;
    }

    setSaving(true);

    if (isEditing && existing) {
      const { error } = await supabase
        .from("zones")
        .update({
          name: name.trim(),
          color,
          activity,
          starts_on: startsOn,
          ends_on: endsOn,
          note: note.trim() || null,
        })
        .eq("id", existing.id);
      if (error) {
        toast.error(error.message);
        setSaving(false);
        return;
      }
      // Re-sync assignees: delete then insert (small lists, simple + safe)
      await supabase.from("zone_assignees").delete().eq("zone_id", existing.id);
      if (assigneeIds.size > 0) {
        const rows = Array.from(assigneeIds).map((uid) => ({ zone_id: existing.id, user_id: uid }));
        const { error: insErr } = await supabase.from("zone_assignees").insert(rows);
        if (insErr) {
          toast.error(insErr.message);
          setSaving(false);
          return;
        }
      }
      toast.success("Zone updated");
    } else {
      const { data, error } = await supabase
        .from("zones")
        .insert({
          created_by: user.id,
          name: name.trim(),
          color,
          activity,
          polygon: polygon as unknown as never,
          starts_on: startsOn,
          ends_on: endsOn,
          note: note.trim() || null,
        })
        .select()
        .single();
      if (error || !data) {
        toast.error(error?.message ?? "Couldn't save zone");
        setSaving(false);
        return;
      }
      if (assigneeIds.size > 0) {
        const rows = Array.from(assigneeIds).map((uid) => ({ zone_id: data.id, user_id: uid }));
        const { error: insErr } = await supabase.from("zone_assignees").insert(rows);
        if (insErr) {
          toast.error(insErr.message);
          setSaving(false);
          return;
        }
      }
      toast.success("Zone created");
    }

    setSaving(false);
    onSaved?.();
    onClose();
  };

  const handleDelete = async () => {
    if (!existing) return;
    if (!confirm(`Delete zone "${existing.name}"? This can't be undone.`)) return;
    const { error } = await supabase.from("zones").delete().eq("id", existing.id);
    if (error) return toast.error(error.message);
    toast.success("Zone deleted");
    onSaved?.();
    onClose();
  };

  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent side="bottom" className="max-h-[92vh] overflow-y-auto rounded-t-2xl">
        <SheetHeader className="text-left">
          <SheetTitle>{isEditing ? "Edit zone" : "New zone"}</SheetTitle>
          <SheetDescription>
            Assign reps an area + activity for a date range. Leave assignees empty to make it open to the team.
          </SheetDescription>
        </SheetHeader>

        <div className="space-y-4 mt-4 pb-4">
          <div>
            <Label htmlFor="zone-name">Name</Label>
            <Input
              id="zone-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Maple Street"
              maxLength={80}
            />
          </div>

          <div>
            <Label>Color</Label>
            <div className="flex gap-2 flex-wrap mt-1.5">
              {ZONE_COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  onClick={() => setColor(c.value)}
                  className={cn(
                    "h-9 w-9 rounded-full border-2 transition-all",
                    color === c.value ? "border-foreground scale-110" : "border-transparent hover:scale-105",
                  )}
                  style={{ background: c.value }}
                  aria-label={c.name}
                  title={c.name}
                />
              ))}
            </div>
          </div>

          <div>
            <Label>Activity</Label>
            <div className="flex gap-1.5 flex-wrap mt-1.5">
              {ZONE_ACTIVITIES.map((a) => (
                <button
                  key={a.value}
                  type="button"
                  onClick={() => setActivity(a.value)}
                  className={cn(
                    "px-3 py-1.5 rounded-full text-sm font-medium border transition-colors flex items-center gap-1.5",
                    activity === a.value
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-card border-border hover:bg-accent",
                  )}
                >
                  <span>{a.emoji}</span>
                  {a.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Starts</Label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" className="w-full justify-start text-left font-normal mt-1.5">
                    <CalendarIcon className="mr-2 h-4 w-4" />
                    {format(isoToDate(startsOn), "MMM d")}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={isoToDate(startsOn)}
                    onSelect={(d) => {
                      if (!d) return;
                      const iso = dateToIso(d);
                      setStartsOn(iso);
                      if (endsOn < iso) setEndsOn(iso);
                    }}
                    initialFocus
                    className={cn("p-3 pointer-events-auto")}
                  />
                </PopoverContent>
              </Popover>
            </div>
            <div>
              <Label>Ends</Label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" className="w-full justify-start text-left font-normal mt-1.5">
                    <CalendarIcon className="mr-2 h-4 w-4" />
                    {format(isoToDate(endsOn), "MMM d")}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={isoToDate(endsOn)}
                    onSelect={(d) => d && setEndsOn(dateToIso(d))}
                    disabled={(date) => dateToIso(date) < startsOn}
                    initialFocus
                    className={cn("p-3 pointer-events-auto")}
                  />
                </PopoverContent>
              </Popover>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <Label>Assigned reps</Label>
              <span className="text-xs text-muted-foreground">
                {assigneeIds.size === 0 ? "Open to team" : `${assigneeIds.size} selected`}
              </span>
            </div>
            <div className="flex gap-1.5 flex-wrap mt-1.5 max-h-40 overflow-y-auto rounded-lg border border-border p-2">
              {team.length === 0 ? (
                <p className="text-xs text-muted-foreground p-2">No active team members yet.</p>
              ) : (
                team.map((p) => {
                  const selected = assigneeIds.has(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => toggleAssignee(p.id)}
                      className={cn(
                        "px-2.5 py-1 rounded-full text-xs font-medium border transition-colors",
                        selected
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-card border-border hover:bg-accent",
                      )}
                    >
                      {p.full_name || p.email}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div>
            <Label htmlFor="zone-note">Note (optional)</Label>
            <Textarea
              id="zone-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Instructions, scripts, anything reps should know."
              rows={3}
              maxLength={500}
            />
          </div>

          <div className="flex gap-2 pt-2">
            {isEditing && (
              <Button variant="outline" size="icon" onClick={handleDelete} aria-label="Delete zone">
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            )}
            <Button variant="outline" className="flex-1" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button className="flex-1" onClick={handleSave} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : isEditing ? "Save changes" : "Create zone"}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
