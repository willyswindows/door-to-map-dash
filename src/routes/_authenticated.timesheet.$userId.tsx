import { createFileRoute, Link, Navigate, useParams } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Timesheet } from "@/components/Timesheet";
import { ChevronLeft, Clock } from "lucide-react";

export const Route = createFileRoute("/_authenticated/timesheet/$userId")({
  head: () => ({
    meta: [
      { title: "Timesheet — Field Sales" },
      { name: "description", content: "Per-rep timesheet with clock in/out history." },
    ],
  }),
  component: TimesheetPage,
});

function TimesheetPage() {
  const { isAdmin, loading: authLoading } = useAuth();
  const { userId } = useParams({ from: "/_authenticated/timesheet/$userId" });
  const [repName, setRepName] = useState<string>("");

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from("profiles")
        .select("full_name, email")
        .eq("id", userId)
        .maybeSingle();
      setRepName(data?.full_name || data?.email || "Rep");
    })();
  }, [userId]);

  if (authLoading) return null;
  if (!isAdmin) return <Navigate to="/" />;

  return (
    <div className="max-w-2xl mx-auto px-4 pt-6 pb-4">
      <Link
        to="/team"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-3"
      >
        <ChevronLeft className="h-4 w-4" />
        Back to team
      </Link>
      <header className="mb-5">
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <Clock className="h-6 w-6" />
          {repName}'s timesheet
        </h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          All clock in/out sessions, grouped by day.
        </p>
      </header>
      <Timesheet userId={userId} repName={repName} canExport />
    </div>
  );
}
