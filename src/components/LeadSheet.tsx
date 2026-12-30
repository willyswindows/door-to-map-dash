import { useEffect, useState } from "react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";

/** A job the rep found but didn't quote (metal roof etc). The office quotes it; rep earns the lead rate if it books. */
export function LeadSheet({
  pin,
  onClose,
  onSaved,
}: {
  pin: { id: string; address: string | null; lead_name: string | null } | null;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const { user } = useAuth();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!pin) return;
    const [f, ...rest] = (pin.lead_name ?? "").trim().split(/\s+/);
    setFirstName(f ?? "");
    setLastName(rest.join(" "));
    setPhone("");
    setEmail("");
    setDescription("");
  }, [pin?.id]);

  const save = async () => {
    if (!pin || !user) return;
    if (!firstName.trim()) return toast.error("Add the customer's first name.");
    if (!phone.trim() && !email.trim()) return toast.error("Add a phone number or email so the office can reach them.");
    if (!description.trim()) return toast.error("Describe the job (e.g. metal roof clean, 2 storey).");
    setSaving(true);
    const { error } = await supabase.from("leads").insert({
      user_id: user.id,
      pin_id: pin.id,
      first_name: firstName.trim(),
      last_name: lastName.trim() || null,
      phone: phone.trim() || null,
      email: email.trim().toLowerCase() || null,
      address: pin.address,
      description: description.trim(),
    });
    setSaving(false);
    if (error) return toast.error(`Couldn't save the lead: ${error.message}`);
    toast.success("Lead sent to the office");
    onSaved?.();
    onClose();
  };

  return (
    <Sheet open={!!pin} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="bottom" className="max-h-[92dvh] overflow-y-auto rounded-t-2xl z-[1100]">
        <SheetHeader className="text-left">
          <SheetTitle>Log a lead</SheetTitle>
          <SheetDescription>
            For work you can't quote at the door. The office quotes and books it; you earn lead commission if it books.
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-3 py-4">
          {pin?.address && <p className="text-sm text-muted-foreground">{pin.address}</p>}
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label>First name</Label>
              <Input value={firstName} onChange={(e) => setFirstName(e.target.value)} autoComplete="off" />
            </div>
            <div className="space-y-1">
              <Label>Last name</Label>
              <Input value={lastName} onChange={(e) => setLastName(e.target.value)} autoComplete="off" />
            </div>
          </div>
          <div className="space-y-1">
            <Label>Phone</Label>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="off" />
          </div>
          <div className="space-y-1">
            <Label>Email</Label>
            <Input value={email} onChange={(e) => setEmail(e.target.value)} inputMode="email" autoComplete="off" />
          </div>
          <div className="space-y-1">
            <Label>What's the job?</Label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Metal roof clean, about 2,500 sq ft, wants it done before spring"
              rows={3}
            />
          </div>
        </div>
        <div className="flex gap-2 pb-2">
          <Button variant="outline" className="flex-1 h-11" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button className="flex-1 h-11" onClick={save} disabled={saving}>
            {saving ? "Saving…" : "Send to office"}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
