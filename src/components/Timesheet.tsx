import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Download, Clock } from "lucide-react";
import { format } from "date-fns";
import {
  bucketShiftsByDay,
  formatHours,
  shiftsToCsv,
  downloadCsv,
  type ShiftRow,
} from "@/lib/timesheet";
import { toast } from "sonner";

interface TimesheetProps {
  userId: string;
  repName: string;
  /** Show export button. */
  canExport?: boolean;
}

export function Timesheet({ userId, repName, canExport = true }: TimesheetProps) {
  const [shifts, setShifts] = useState<ShiftRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      const { data, error } = await supabase
        .from("shifts")
        .select("id, user_id, clock_in_time, clock_out_time, total_minutes")
        .eq("user_id", userId)
        .order("clock_in_time", { ascending: false })
        .limit(200);
      if (cancelled) return;
      if (error) {
        toast.error("Failed to load timesheet");
        setLoading(false);
        return;
      }
      setShifts(data ?? []);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Tick once a minute so active shifts update
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  const days = useMemo(() => bucketShiftsByDay(shifts, now), [shifts, now]);
  const totalMinutes = useMemo(
    () => days.reduce((acc, d) => acc + d.totalMinutes, 0),
    [days],
  );

  const handleExport = () => {
    const csv = shiftsToCsv(repName, shifts, now);
    const safe = repName.replace(/[^a-z0-9]/gi, "_").toLowerCase();
    const stamp = format(new Date(), "yyyy-MM-dd");
    downloadCsv(`timesheet_${safe}_${stamp}.csv`, csv);
  };

  if (loading) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="h-16 rounded-xl bg-muted animate-pulse" />
        ))}
      </div>
    );
  }

  if (shifts.length === 0) {
    return (
      <div className="text-center py-10 text-sm text-muted-foreground">
        <Clock className="h-8 w-8 mx-auto mb-2 opacity-50" />
        No shifts yet. Clock in from the map to start tracking hours.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between bg-card border border-border rounded-xl p-4">
        <div>
          <p className="text-xs text-muted-foreground uppercase tracking-wide font-medium">
            Total
          </p>
          <p className="text-2xl font-bold tabular-nums">{formatHours(totalMinutes)}</p>
          <p className="text-xs text-muted-foreground">
            across {shifts.length} shift{shifts.length === 1 ? "" : "s"}
          </p>
        </div>
        {canExport && (
          <Button size="sm" variant="outline" className="gap-1.5" onClick={handleExport}>
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </Button>
        )}
      </div>

      <ul className="space-y-2">
        {days.map((day) => (
          <li key={day.dateIso} className="bg-card border border-border rounded-xl p-4">
            <div className="flex items-center justify-between mb-2">
              <p className="font-semibold">{day.dateLabel}</p>
              <p className="text-sm font-semibold tabular-nums">
                {formatHours(day.totalMinutes)}
              </p>
            </div>
            <ul className="space-y-1">
              {day.shifts.map((s) => {
                const start = new Date(s.clock_in_time);
                const end = s.clock_out_time ? new Date(s.clock_out_time) : null;
                return (
                  <li
                    key={s.id}
                    className="flex items-center justify-between text-xs text-muted-foreground"
                  >
                    <span>
                      {format(start, "h:mm a")} →{" "}
                      {end ? (
                        format(end, "h:mm a")
                      ) : (
                        <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                          active
                        </span>
                      )}
                    </span>
                    <span className="tabular-nums">
                      {formatHours(
                        s.total_minutes ??
                          (end
                            ? Math.max(
                                0,
                                Math.round((end.getTime() - start.getTime()) / 60000),
                              )
                            : Math.max(
                                0,
                                Math.round((now - start.getTime()) / 60000),
                              )),
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}
