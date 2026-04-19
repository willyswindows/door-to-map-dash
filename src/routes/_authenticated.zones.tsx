import { createFileRoute, Navigate, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useZones } from "@/hooks/use-zones";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ZoneFormSheet } from "@/components/ZoneFormSheet";
import {
  formatZoneRange,
  getZoneActivity,
  isZoneActiveToday,
  isZonePast,
  isZoneUpcoming,
  type ZoneWithAssignees,
} from "@/lib/zones";
import { MapPin, Pencil, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/zones")({
  head: () => ({
    meta: [
      { title: "Zones — Field Sales" },
      { name: "description", content: "Schedule and manage map zones for your team." },
    ],
  }),
  component: ZonesPage,
});

function ZonesPage() {
  const { isAdmin, loading: authLoading } = useAuth();
  const { zones, loading } = useZones();
  const [editing, setEditing] = useState<ZoneWithAssignees | null>(null);
  const [formOpen, setFormOpen] = useState(false);

  if (authLoading) return null;
  if (!isAdmin) return <Navigate to="/" />;

  const active = zones.filter(isZoneActiveToday);
  const upcoming = zones.filter(isZoneUpcoming);
  const past = zones.filter(isZonePast);

  const remove = async (z: ZoneWithAssignees) => {
    if (!confirm(`Delete zone "${z.name}"?`)) return;
    const { error } = await supabase.from("zones").delete().eq("id", z.id);
    if (error) return toast.error(error.message);
    toast.success("Zone deleted");
  };

  return (
    <div className="max-w-2xl mx-auto px-4 pt-6 pb-4">
      <header className="mb-5">
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <MapPin className="h-6 w-6" />
          Zones
        </h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          Plan areas + activities for your team. Draw new zones from the map.
        </p>
        <Button asChild className="mt-3 w-full" variant="outline">
          <Link to="/">Go to map to draw a new zone →</Link>
        </Button>
      </header>

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-20 rounded-xl bg-muted animate-pulse" />
          ))}
        </div>
      ) : zones.length === 0 ? (
        <p className="text-center text-sm text-muted-foreground py-12">
          No zones yet. Tap the pencil icon on the map to draw your first one.
        </p>
      ) : (
        <div className="space-y-6">
          <Section title="Active today" zones={active} onEdit={(z) => { setEditing(z); setFormOpen(true); }} onDelete={remove} />
          <Section title="Upcoming" zones={upcoming} onEdit={(z) => { setEditing(z); setFormOpen(true); }} onDelete={remove} />
          <Section title="Past" zones={past} muted onEdit={(z) => { setEditing(z); setFormOpen(true); }} onDelete={remove} />
        </div>
      )}

      <ZoneFormSheet
        open={formOpen}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        existing={editing}
      />
    </div>
  );
}

function Section({
  title,
  zones,
  muted,
  onEdit,
  onDelete,
}: {
  title: string;
  zones: ZoneWithAssignees[];
  muted?: boolean;
  onEdit: (z: ZoneWithAssignees) => void;
  onDelete: (z: ZoneWithAssignees) => void;
}) {
  if (zones.length === 0) return null;
  return (
    <section>
      <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">{title}</h2>
      <ul className="space-y-2">
        {zones.map((z) => {
          const activity = getZoneActivity(z.activity);
          return (
            <li
              key={z.id}
              className={cn(
                "bg-card border border-border rounded-xl p-3 flex items-start gap-3",
                muted && "opacity-70",
              )}
            >
              <span
                className="h-10 w-10 rounded-lg flex items-center justify-center text-lg shrink-0"
                style={{ background: z.color, color: "#fff" }}
              >
                {activity.emoji}
              </span>
              <div className="flex-1 min-w-0">
                <p className="font-semibold truncate">{z.name}</p>
                <p className="text-xs text-muted-foreground">
                  {activity.label} · {formatZoneRange(z.starts_on, z.ends_on)}
                </p>
                <div className="flex gap-1 flex-wrap mt-1.5">
                  {z.assignees.length === 0 ? (
                    <Badge variant="outline" className="text-[10px]">Open to team</Badge>
                  ) : (
                    z.assignees.map((a) => (
                      <Badge key={a.user_id} variant="secondary" className="text-[10px]">
                        {a.full_name || a.email}
                      </Badge>
                    ))
                  )}
                </div>
              </div>
              <div className="flex flex-col gap-1 shrink-0">
                <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => onEdit(z)} aria-label="Edit">
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => onDelete(z)} aria-label="Delete">
                  <Trash2 className="h-3.5 w-3.5 text-destructive" />
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
