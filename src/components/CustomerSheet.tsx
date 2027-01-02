import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { AddressHistory, type JobberMatch } from "@/components/AddressHistory";

/** Tapped a Jobber customer badge on the map (a house with no pin of its own). */
export function CustomerSheet({ customer, onClose }: { customer: JobberMatch | null; onClose: () => void }) {
  return (
    <Sheet open={!!customer} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="bottom" className="rounded-t-3xl max-h-[80vh] overflow-y-auto z-[1000]">
        {customer && (
          <>
            <SheetHeader className="text-left">
              <SheetTitle>{customer.client_name ?? "Jobber client"}</SheetTitle>
              <SheetDescription>{customer.address}</SheetDescription>
            </SheetHeader>
            <div className="py-4">
              {customer.latitude != null && customer.longitude != null && (
                <AddressHistory lat={customer.latitude} lng={customer.longitude} address={customer.street ?? customer.address} jobber={customer} />
              )}
            </div>
            <Button variant="outline" className="w-full h-11" onClick={onClose}>
              Close
            </Button>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
