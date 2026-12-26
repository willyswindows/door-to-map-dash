import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { setShiftActive } from "@/lib/shift-guard";

export interface ActiveShift {
  id: string;
  user_id: string;
  clock_in_time: string;
  clock_in_lat: number | null;
  clock_in_lng: number | null;
}

const PING_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

function getCurrentPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Geolocation not available"));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 5000,
    });
  });
}

export function useShift() {
  const { user } = useAuth();
  const [activeShift, setActiveShift] = useState<ActiveShift | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const pingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Load any active shift for this user
  useEffect(() => {
    if (!user) {
      setActiveShift(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from("shifts")
        .select("id, user_id, clock_in_time, clock_in_lat, clock_in_lng")
        .eq("user_id", user.id)
        .is("clock_out_time", null)
        .order("clock_in_time", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (cancelled) return;
      if (error) {
        console.error("load active shift", error);
      }
      setActiveShift(data ?? null);
      setShiftActive(user.id, !!data);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  const recordPing = useCallback(
    async (shiftId: string, userId: string) => {
      try {
        const pos = await getCurrentPosition();
        await supabase.from("location_pings").insert({
          shift_id: shiftId,
          user_id: userId,
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        });
      } catch (e) {
        // Silent — we don't want to nag the rep every 5 min
        console.warn("ping failed", e);
      }
    },
    [],
  );

  // Manage the ping interval based on active shift
  useEffect(() => {
    if (pingTimerRef.current) {
      clearInterval(pingTimerRef.current);
      pingTimerRef.current = null;
    }
    if (!activeShift || !user) return;
    // Schedule pings every 5 min while clocked in
    pingTimerRef.current = setInterval(() => {
      void recordPing(activeShift.id, user.id);
    }, PING_INTERVAL_MS);
    return () => {
      if (pingTimerRef.current) {
        clearInterval(pingTimerRef.current);
        pingTimerRef.current = null;
      }
    };
  }, [activeShift, user, recordPing]);

  const clockIn = useCallback(async () => {
    if (!user || busy) return;
    setBusy(true);
    let lat: number | null = null;
    let lng: number | null = null;
    try {
      const pos = await getCurrentPosition();
      lat = pos.coords.latitude;
      lng = pos.coords.longitude;
    } catch (e) {
      // Don't block clock-in on missing GPS — just warn and continue.
      console.warn("clock-in geolocation failed", e);
      toast.warning("Clocked in without location", {
        description:
          "We couldn't read your GPS. Enable location access so admins can see where you are.",
      });
    }
    const { data, error } = await supabase
      .from("shifts")
      .insert({
        user_id: user.id,
        clock_in_lat: lat,
        clock_in_lng: lng,
      })
      .select("id, user_id, clock_in_time, clock_in_lat, clock_in_lng")
      .single();
    setBusy(false);
    if (error || !data) {
      toast.error("Couldn't clock in", { description: error?.message });
      return;
    }
    setActiveShift(data);
    setShiftActive(user.id, true);
    // Record an immediate ping so admins see the rep's start location right away
    if (lat != null && lng != null) {
      void supabase.from("location_pings").insert({
        shift_id: data.id,
        user_id: user.id,
        latitude: lat,
        longitude: lng,
      });
    }
    toast.success("Clocked in. Have a great shift! 🚀");
    // Lets the map show today's open slots to fill, near where the rep is.
    window.dispatchEvent(new CustomEvent("shift-started", { detail: { lat, lng } }));
  }, [user, busy]);

  const clockOut = useCallback(async () => {
    if (!user || !activeShift || busy) return;
    setBusy(true);
    let lat: number | null = null;
    let lng: number | null = null;
    try {
      const pos = await getCurrentPosition();
      lat = pos.coords.latitude;
      lng = pos.coords.longitude;
    } catch {
      // Don't block clock-out on a missing location
    }
    const now = new Date();
    const start = new Date(activeShift.clock_in_time);
    const totalMinutes = Math.max(
      1,
      Math.round((now.getTime() - start.getTime()) / 60000),
    );
    const { error } = await supabase
      .from("shifts")
      .update({
        clock_out_time: now.toISOString(),
        clock_out_lat: lat,
        clock_out_lng: lng,
        total_minutes: totalMinutes,
      })
      .eq("id", activeShift.id);
    setBusy(false);
    if (error) {
      toast.error("Couldn't clock out", { description: error.message });
      return;
    }
    setActiveShift(null);
    setShiftActive(user.id, false);
    const hrs = Math.floor(totalMinutes / 60);
    const mins = totalMinutes % 60;
    toast.success(
      `Clocked out · ${hrs > 0 ? `${hrs}h ` : ""}${mins}m logged`,
    );
  }, [user, activeShift, busy]);

  return { activeShift, loading, busy, clockIn, clockOut };
}

/** Format an elapsed duration like "1:23:45" or "12:34". */
export function formatElapsed(fromIso: string, now: number): string {
  const ms = Math.max(0, now - new Date(fromIso).getTime());
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => n.toString().padStart(2, "0");
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
  return `${pad(m)}:${pad(s)}`;
}
