import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllPaged } from "@/lib/fetch-all-pins";
import { useAuth } from "@/contexts/AuthContext";
import { format, isPast, isWithinInterval, addDays, startOfDay } from "date-fns";
import { Calendar, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import type { PinRecord } from "@/components/PinSheet";
import { getPinConfig } from "@/lib/pin-types";

export const Route = createFileRoute("/_authenticated/comebacks")({
  head: () => ({
    meta: [
      { title: "Comebacks — Field Sales" },
      { name: "description", content: "Upcoming follow-ups for your scheduled comebacks." },
    ],
  }),
  component: ComebacksPage,
});

interface ProfileLite {
  id: string;
  full_name: string | null;
  email: string;
}

function ComebacksPage() {
  const { user, isAdmin } = useAuth();
  const [pins, setPins] = useState<PinRecord[]>([]);
  const [profiles, setProfiles] = useState<ProfileLite[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const pins = await fetchAllPaged<PinRecord>(() => {
          let q = supabase
            .from("pins")
            .select("*")
            .not("follow_up_datetime", "is", null)
            .order("follow_up_datetime", { ascending: true });
          if (!isAdmin && user) q = q.eq("user_id", user.id);
          return q;
        });
        const profilesRes = await supabase.from("profiles").select("id, full_name, email");
        if (!active) return;
        setPins(pins);
        setProfiles((profilesRes.data ?? []) as ProfileLite[]);
      } catch {
        toast.error("Failed to load comebacks");
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [user, isAdmin]);

  const profileMap = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);

  const { dueNow, today, upcoming } = useMemo(() => {
    const now = new Date();
    const endOfToday = addDays(startOfDay(now), 1);
    const dueNow: PinRecord[] = [];
    const today: PinRecord[] = [];
    const upcoming: PinRecord[] = [];
    for (const p of pins) {
      if (!p.follow_up_datetime) continue;
      const d = new Date(p.follow_up_datetime);
      if (isPast(d)) dueNow.push(p);
      else if (isWithinInterval(d, { start: now, end: endOfToday })) today.push(p);
      else upcoming.push(p);
    }
    return { dueNow, today, upcoming };
  }, [pins]);

  const renderPin = (pin: PinRecord) => {
    const rep = profileMap.get(pin.user_id);
    const repName = rep?.full_name || rep?.email?.split("@")[0] || "Unknown";
    const cfg = getPinConfig(pin.pin_type);
    return (
      <li key={pin.id} className="bg-card border border-border rounded-xl p-3.5 flex gap-3">
        <div
          className="h-10 w-10 rounded-full flex items-center justify-center shrink-0"
          style={{ background: cfg.color, color: "#fff" }}
        >
          {cfg.emoji}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-baseline justify-between gap-2">
            <p className="font-semibold truncate">{pin.lead_name || "Unnamed lead"}</p>
            <span className="text-xs font-medium text-pin-comeback shrink-0">
              {format(new Date(pin.follow_up_datetime!), "MMM d · h:mm a")}
            </span>
          </div>
          {pin.address && (
            <p className="text-sm text-muted-foreground truncate mt-0.5">{pin.address}</p>
          )}
          <p className="text-xs text-muted-foreground mt-1.5">{repName}</p>
          {pin.notes && <p className="text-sm mt-2 text-foreground/80 line-clamp-2">{pin.notes}</p>}
        </div>
      </li>
    );
  };

  return (
    <div className="max-w-2xl mx-auto px-4 pt-6 pb-4">
      <header className="mb-5">
        <h1 className="text-2xl font-bold tracking-tight">Comebacks</h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          {pins.length} scheduled follow-up{pins.length === 1 ? "" : "s"}
        </p>
      </header>

      {dueNow.length > 0 && (
        <div className="mb-5 p-4 rounded-xl bg-pin-not-interested/10 border border-pin-not-interested/30 flex gap-3">
          <AlertCircle className="h-5 w-5 text-pin-not-interested shrink-0 mt-0.5" />
          <div className="text-sm">
            <p className="font-semibold text-pin-not-interested">
              {dueNow.length} overdue follow-up{dueNow.length === 1 ? "" : "s"}
            </p>
            <p className="text-muted-foreground">Catch up on these as soon as you can.</p>
          </div>
        </div>
      )}

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-20 rounded-xl bg-muted animate-pulse" />
          ))}
        </div>
      ) : pins.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground">
          <Calendar className="h-10 w-10 mx-auto mb-3 opacity-30" />
          <p className="font-medium">No comebacks scheduled</p>
          <p className="text-sm">Drop a comeback pin with a follow-up time.</p>
        </div>
      ) : (
        <div className="space-y-6">
          {dueNow.length > 0 && (
            <section>
              <h2 className="text-xs font-bold uppercase tracking-wide text-pin-not-interested mb-2 px-1">
                Overdue
              </h2>
              <ul className="space-y-2">{dueNow.map(renderPin)}</ul>
            </section>
          )}
          {today.length > 0 && (
            <section>
              <h2 className="text-xs font-bold uppercase tracking-wide text-muted-foreground mb-2 px-1">
                Today
              </h2>
              <ul className="space-y-2">{today.map(renderPin)}</ul>
            </section>
          )}
          {upcoming.length > 0 && (
            <section>
              <h2 className="text-xs font-bold uppercase tracking-wide text-muted-foreground mb-2 px-1">
                Upcoming
              </h2>
              <ul className="space-y-2">{upcoming.map(renderPin)}</ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
