import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export type InvoiceProfile = { legal_name: string; address: string | null; gst_number: string | null };

/** The signed-in rep's subcontractor invoice details (null = not set up yet, undefined = loading). */
export function useInvoiceProfile() {
  const { user } = useAuth();
  const [profile, setProfile] = useState<InvoiceProfile | null | undefined>(undefined);
  const reload = async () => {
    if (!user) return;
    const { data } = await supabase.from("rep_invoice_profiles").select("legal_name, address, gst_number").eq("user_id", user.id).maybeSingle();
    setProfile((data as InvoiceProfile | null) ?? null);
  };
  useEffect(() => {
    void reload();
  }, [user?.id]);
  return { profile, reload };
}

/** Street on line 1, "City, BC V2S 1A1" on line 2 (that's how it prints on the invoice). */
const splitAddress = (a: string | null | undefined): [string, string] => {
  if (!a) return ["", ""];
  const i = a.indexOf("\n");
  if (i >= 0) return [a.slice(0, i).trim(), a.slice(i + 1).trim()];
  const c = a.indexOf(",");
  return c >= 0 ? [a.slice(0, c).trim(), a.slice(c + 1).trim()] : [a.trim(), ""];
};

export function InvoiceDetailsForm({
  profile,
  onSaved,
  submitLabel = "Save",
  onCancel,
}: {
  profile: InvoiceProfile | null | undefined;
  onSaved?: () => void | Promise<void>;
  submitLabel?: string;
  onCancel?: () => void;
}) {
  const { user } = useAuth();
  const [legal, setLegal] = useState("");
  const [street, setStreet] = useState("");
  const [cityLine, setCityLine] = useState("");
  const [gst, setGst] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setLegal(profile?.legal_name ?? "");
    const [s, c] = splitAddress(profile?.address);
    setStreet(s);
    setCityLine(c);
    setGst(profile?.gst_number ?? "");
  }, [profile]);

  const save = async () => {
    if (!user) return;
    if (!legal.trim()) return toast.error("Add your legal name (or business name).");
    if (!street.trim() || !cityLine.trim()) return toast.error("Add your full mailing address.");
    setSaving(true);
    const { error } = await supabase.from("rep_invoice_profiles").upsert({
      user_id: user.id,
      legal_name: legal.trim(),
      address: `${street.trim()}\n${cityLine.trim()}`,
      gst_number: gst.trim() || null,
      updated_at: new Date().toISOString(),
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success("Invoice details saved");
    await onSaved?.();
  };

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="inv-legal">Legal name or business name</Label>
        <Input id="inv-legal" value={legal} onChange={(e) => setLegal(e.target.value)} autoComplete="name" maxLength={120} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="inv-street">Mailing address</Label>
        <Input
          id="inv-street"
          value={street}
          onChange={(e) => setStreet(e.target.value)}
          placeholder="123 Main St"
          autoComplete="address-line1"
          maxLength={160}
        />
        <Input
          value={cityLine}
          onChange={(e) => setCityLine(e.target.value)}
          placeholder="Abbotsford, BC V2S 1A1"
          autoComplete="address-level2"
          maxLength={160}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="inv-gst">GST number (only if you're registered)</Label>
        <Input id="inv-gst" value={gst} onChange={(e) => setGst(e.target.value)} placeholder="123456789 RT0001" maxLength={40} />
        <p className="text-[11px] text-muted-foreground">With a GST number, 5% GST is added to your invoices.</p>
      </div>
      <div className="flex gap-2 pt-1">
        {onCancel && (
          <Button variant="outline" className="flex-1 h-11" onClick={onCancel} disabled={saving}>
            Cancel
          </Button>
        )}
        <Button className="flex-1 h-11" onClick={() => void save()} disabled={saving}>
          {saving ? "Saving…" : submitLabel}
        </Button>
      </div>
    </div>
  );
}
