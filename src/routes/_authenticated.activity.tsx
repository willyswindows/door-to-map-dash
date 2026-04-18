import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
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
      const [pinsRes, profilesRes] = await Promise.all([
        supabase.from("pins").select("*").order("created_at", { ascending: false }).limit(500),
        supabase.from("profiles").select("id, full_name, email"),
      ]);
      if (!active) return;
      if (pinsRes.error) toast.error("Failed to load activity");
      setPins((pinsRes.data ?? []) as PinRecord[]);
      setProfiles((profilesRes.data ?? []) as ProfileLite[]);
      setLoading(false);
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

  return (
    <div className="max-w-2xl mx-auto px-4 pt-6 pb-4">
      <header className="mb-5">
        <h1 className="text-2xl font-bold tracking-tight">Activity</h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          {filtered.length} {filtered.length === 1 ? "entry" : "entries"}
        </p>
      </header>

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
