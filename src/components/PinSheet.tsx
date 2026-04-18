import { useEffect, useState } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { PIN_TYPES, getPinConfig, type PinType } from "@/lib/pin-types";
import { reverseGeocode } from "@/lib/geocode";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Trash2, Loader2 } from "lucide-react";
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
  follow_up_datetime: string | null;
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

  const [pinType, setPinType] = useState<PinType>("knocked");
  const [leadName, setLeadName] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [followUp, setFollowUp] = useState("");
  const [loadingAddr, setLoadingAddr] = useState(false);
  const [saving, setSaving] = useState(false);

  // Reset form when draft/existing changes
  useEffect(() => {
    if (existing) {
      setPinType(existing.pin_type);
      setLeadName(existing.lead_name ?? "");
      setAddress(existing.address ?? "");
      setNotes(existing.notes ?? "");
      setFollowUp(
        existing.follow_up_datetime
          ? format(new Date(existing.follow_up_datetime), "yyyy-MM-dd'T'HH:mm")
          : "",
      );
    } else if (draft) {
      setPinType("knocked");
      setLeadName("");
      setAddress("");
      setNotes("");
      setFollowUp("");
      setLoadingAddr(true);
      reverseGeocode(draft.latitude, draft.longitude)
        .then((a) => setAddress(a))
        .finally(() => setLoadingAddr(false));
    }
  }, [draft, existing]);

  const handleSave = async () => {
    if (!user) return;
    const lat = draft?.latitude ?? existing?.latitude;
    const lng = draft?.longitude ?? existing?.longitude;
    if (lat == null || lng == null) return;

    if (pinType === "comeback" && !followUp) {
      toast.error("Comeback pins need a follow-up date/time.");
      return;
    }

    setSaving(true);
    const payload = {
      lead_name: leadName.trim() || null,
      address: address.trim() || null,
      notes: notes.trim() || null,
      pin_type: pinType,
      follow_up_datetime: followUp ? new Date(followUp).toISOString() : null,
    };

    let error;
    if (isNew) {
      ({ error } = await supabase.from("pins").insert({
        ...payload,
        latitude: lat,
        longitude: lng,
        user_id: user.id,
      }));
    } else if (existing) {
      ({ error } = await supabase.from("pins").update(payload).eq("id", existing.id));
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
        className="rounded-t-3xl max-h-[92vh] overflow-y-auto p-0 z-[1000]"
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
              {isNew ? "New pin" : leadName || "Pin details"}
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

        <div className="px-5 py-4 space-y-5">
          {/* Pin type selector */}
          <div className="space-y-2">
            <Label>Pin type</Label>
            <div className="grid grid-cols-3 gap-2">
              {PIN_TYPES.map((t) => {
                const active = pinType === t.value;
                return (
                  <button
                    key={t.value}
                    type="button"
                    disabled={!canEdit}
                    onClick={() => setPinType(t.value)}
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
          </div>

          {/* Lead name */}
          <div className="space-y-2">
            <Label htmlFor="lead-name">Lead name</Label>
            <Input
              id="lead-name"
              value={leadName}
              onChange={(e) => setLeadName(e.target.value)}
              placeholder="e.g. John Smith"
              disabled={!canEdit}
              maxLength={120}
            />
          </div>

          {/* Address */}
          <div className="space-y-2">
            <Label htmlFor="address" className="flex items-center gap-2">
              Address
              {loadingAddr && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}
            </Label>
            <Input
              id="address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Auto-filled from map"
              disabled={!canEdit}
              maxLength={500}
            />
          </div>

          {/* Notes */}
          <div className="space-y-2">
            <Label htmlFor="notes">Notes</Label>
            <Textarea
              id="notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Anything important about this stop"
              disabled={!canEdit}
              rows={3}
              maxLength={2000}
            />
          </div>

          {/* Follow-up */}
          {(pinType === "comeback" || followUp) && (
            <div className="space-y-2">
              <Label htmlFor="follow-up">
                Follow-up date & time
                {pinType === "comeback" && <span className="text-destructive ml-1">*</span>}
              </Label>
              <Input
                id="follow-up"
                type="datetime-local"
                value={followUp}
                onChange={(e) => setFollowUp(e.target.value)}
                disabled={!canEdit}
              />
            </div>
          )}
        </div>

        {canEdit && (
          <div className="px-5 py-4 border-t border-border sticky bottom-0 bg-card flex gap-2 pb-[max(env(safe-area-inset-bottom),1rem)]">
            {!isNew && (isOwner || isAdmin) && (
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
            <Button type="button" className="flex-1 h-11" onClick={handleSave} disabled={saving}>
              {saving ? "Saving..." : isNew ? "Save pin" : "Update"}
            </Button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
