import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

/**
 * Reps must be clocked in to drop or change pins (the database enforces it too). Admins are exempt.
 * The answer is cached briefly so quick-dropping pins stays instant; clock in/out updates it right away.
 */
let cache: { userId: string; active: boolean; at: number } | null = null;

export function setShiftActive(userId: string, active: boolean) {
  cache = { userId, active, at: Date.now() };
}

export async function canMarkPins(userId: string, isAdmin: boolean): Promise<boolean> {
  if (isAdmin) return true;
  let active = cache && cache.userId === userId && cache.active && Date.now() - cache.at < 60_000 ? true : null;
  if (active === null) {
    const { data } = await supabase
      .from("shifts")
      .select("id")
      .eq("user_id", userId)
      .is("clock_out_time", null)
      .limit(1)
      .maybeSingle();
    active = !!data;
    setShiftActive(userId, active);
  }
  if (!active) {
    toast.error("Clock in first", { description: "Tap the green Clock in button at the top right before marking doors." });
  }
  return active;
}
