import { useEffect, useState } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { PIN_TYPES, getPinConfig, type PinType } from "@/lib/pin-types";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Trash2 } from "lucide-react";
import { format } from "date-fns";

export interface PinDraft {
  latitude: number;
  longitude: number;
}

export interface PinRecord {
  id: string;
  user_id: string;
  lead_name: string | null;
  address: string | null;
  latitude: number;
  longitude: number;
  pin_type: PinType;
  notes: string | null;
  
  created_at: string;
  updated_at: string;
  profiles?: { full_name: string | null; email: string } | null;
}

interface PinSheetProps {
  draft: PinDraft | null;
  existing: PinRecord | null;
  onClose: () => void;
  onSaved: () => void;
}

export function PinSheet({ draft, existing, onClose, onSaved }: PinSheetProps) {
  const { user, isAdmin } = useAuth();
  const open = draft !== null || existing !== null;
  const isNew = draft !== null;
  const isOwner = existing?.user_id === user?.id;
  const canEdit = isNew || isOwner || isAdmin;

  const [pinType, setPinType] = useState<PinType>("flyer");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (existing) {
      setPinType(existing.pin_type);
    } else if (draft) {
      setPinType("flyer");
    }
  }, [draft, existing]);

  const handleSave = async (typeOverride?: PinType) => {
    if (!user) return;
    const lat = draft?.latitude ?? existing?.latitude;
    const lng = draft?.longitude ?? existing?.longitude;
    if (lat == null || lng == null) return;

    const type = typeOverride ?? pinType;
    setSaving(true);
    let error;
    let pinId: string | undefined;
    if (isNew) {
      const res = await supabase
        .from("pins")
        .insert({
          latitude: lat,
          longitude: lng,
          user_id: user.id,
          pin_type: type,
        })
        .select("id")
        .single();
      error = res.error;
      pinId = res.data?.id;
    } else if (existing) {
      ({ error } = await supabase.from("pins").update({ pin_type: type }).eq("id", existing.id));
      pinId = existing.id;
    }

    // Every save — new drop or revisit — is a distinct door interaction for KPIs.
    if (!error && pinId) {
      await supabase.from("pin_events").insert({
        pin_id: pinId,
        user_id: user.id,
        pin_type: type,
      });
    }
    setSaving(false);

    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(isNew ? "Pin saved" : "Pin updated");
    onSaved();
    onClose();
  };

  const handleDelete = async () => {
    if (!existing) return;
    if (!confirm("Delete this pin?")) return;
    setSaving(true);
    const { error } = await supabase.from("pins").delete().eq("id", existing.id);
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Pin deleted");
    onSaved();
    onClose();
  };

  const repName =
    existing?.profiles?.full_name ?? existing?.profiles?.email?.split("@")[0] ?? "Unknown rep";
  const cfg = getPinConfig(pinType);

  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent
        side="bottom"
        className="rounded-t-3xl max-h-[80vh] overflow-y-auto p-0 z-[1000]"
      >
        <div className="px-5 pt-5 pb-3 border-b border-border sticky top-0 bg-card z-10">
          <div className="mx-auto h-1.5 w-12 rounded-full bg-muted mb-3" />
          <SheetHeader className="text-left">
            <SheetTitle className="flex items-center gap-2">
              <span
                className="h-7 w-7 rounded-full flex items-center justify-center text-sm shrink-0"
                style={{ background: cfg.color, color: "#fff" }}
              >
                {cfg.emoji}
              </span>
              {isNew ? "Drop a pin" : "Pin details"}
            </SheetTitle>
            {!isNew && (
              <SheetDescription>
                Logged by <span className="font-medium text-foreground">{repName}</span>
                {existing && (
                  <> · {format(new Date(existing.created_at), "MMM d, yyyy h:mm a")}</>
                )}
              </SheetDescription>
            )}
          </SheetHeader>
        </div>

        <div className="px-5 py-4 space-y-3">
          <Label>Pin type</Label>
          <div className="grid grid-cols-3 gap-2">
            {PIN_TYPES.map((t) => {
              const active = pinType === t.value;
              return (
                <button
                  key={t.value}
                  type="button"
                  disabled={!canEdit}
                  onClick={() => {
                    setPinType(t.value);
                    if (isNew) void handleSave(t.value);
                  }}
                  className={cn(
                    "flex flex-col items-center gap-1 p-3 rounded-xl border-2 transition-all min-h-[72px]",
                    active
                      ? "scale-[1.02] shadow-md"
                      : "border-border bg-card hover:bg-accent opacity-80",
                    !canEdit && "cursor-not-allowed",
                  )}
                  style={
                    active
                      ? { background: t.color, borderColor: t.color, color: "#fff" }
                      : undefined
                  }
                >
                  <span className="text-xl leading-none">{t.emoji}</span>
                  <span className="text-[11px] font-medium leading-tight text-center">
                    {t.label}
                  </span>
                </button>
              );
            })}
          </div>
          {isNew && (
            <p className="text-xs text-muted-foreground text-center pt-1">
              Tap a type to drop the pin.
            </p>
          )}
        </div>

        {canEdit && !isNew && (
          <div className="px-5 py-4 border-t border-border sticky bottom-0 bg-card flex gap-2 pb-[max(env(safe-area-inset-bottom),1rem)]">
            {(isOwner || isAdmin) && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-11 w-11 text-destructive hover:text-destructive hover:bg-destructive/10"
                onClick={handleDelete}
                disabled={saving}
                aria-label="Delete pin"
              >
                <Trash2 className="h-5 w-5" />
              </Button>
            )}
            <Button type="button" variant="outline" className="flex-1 h-11" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="button" className="flex-1 h-11" onClick={() => handleSave()} disabled={saving}>
              {saving ? "Saving..." : "Update"}
            </Button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
