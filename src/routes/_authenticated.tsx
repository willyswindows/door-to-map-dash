import { createFileRoute, Outlet, Navigate } from "@tanstack/react-router";
import { useAuth } from "@/contexts/AuthContext";
import { BottomNav } from "@/components/BottomNav";
import { InvoiceOnboarding } from "@/components/InvoiceOnboarding";
import { useInvoiceProfile } from "@/components/InvoiceDetailsForm";

export const Route = createFileRoute("/_authenticated")({
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const { session, loading } = useAuth();
  const invoice = useInvoiceProfile();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="h-8 w-8 rounded-full border-4 border-primary border-t-transparent animate-spin" />
      </div>
    );
  }

  if (!session) {
    return <Navigate to="/auth" />;
  }

  return (
    <InvoiceOnboarding profile={invoice.profile} onDone={invoice.reload}>
      <div className="min-h-screen pb-[68px]">
        <Outlet />
        <BottomNav />
      </div>
    </InvoiceOnboarding>
  );
}
