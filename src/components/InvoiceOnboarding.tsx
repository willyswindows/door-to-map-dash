import { useState } from "react";
import { FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { InvoiceDetailsForm, type InvoiceProfile } from "@/components/InvoiceDetailsForm";

const SKIP_KEY = "invoiceOnboardingSkipped";

/** Shown before the app until the rep has entered who their commission invoices are from. */
export function InvoiceOnboarding({
  profile,
  onDone,
  children,
}: {
  profile: InvoiceProfile | null | undefined;
  onDone: () => Promise<void>;
  children: React.ReactNode;
}) {
  const { isAdmin, profile: me } = useAuth();
  const [skipped, setSkipped] = useState(() => {
    try {
      return localStorage.getItem(SKIP_KEY) === "1";
    } catch {
      return false;
    }
  });

  if (profile === undefined) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="h-8 w-8 rounded-full border-4 border-primary border-t-transparent animate-spin" />
      </div>
    );
  }
  if (profile || (isAdmin && skipped)) return <>{children}</>;

  const skip = () => {
    try {
      localStorage.setItem(SKIP_KEY, "1");
    } catch {
      // storage blocked: skip for this visit only
    }
    setSkipped(true);
  };

  return (
    <div className="min-h-screen flex items-start sm:items-center justify-center px-4 py-10 bg-background">
      <div className="w-full max-w-md">
        <div className="h-12 w-12 rounded-full bg-primary/10 text-primary flex items-center justify-center mb-4">
          <FileText className="h-6 w-6" />
        </div>
        <h1 className="text-2xl font-bold tracking-tight">
          Welcome{me?.full_name ? `, ${me.full_name.split(" ")[0]}` : ""}! One quick thing.
        </h1>
        <p className="text-sm text-muted-foreground mt-1.5 mb-5">
          You work with Willy's as a subcontractor, so the app sends the office an invoice for your commission every pay period. Tell us who the
          invoices are from. Only you and the office can see this, and you can change it any time in your Profile.
        </p>
        <div className="rounded-2xl border border-border bg-card p-5">
          <InvoiceDetailsForm profile={null} onSaved={onDone} submitLabel="Continue" />
        </div>
        {isAdmin && (
          <Button variant="ghost" className="w-full mt-3 text-muted-foreground" onClick={skip}>
            Skip for now (admin)
          </Button>
        )}
      </div>
    </div>
  );
}
