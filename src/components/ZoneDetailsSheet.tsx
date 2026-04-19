import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatZoneRange, getZoneActivity, isZoneActiveToday, type ZoneWithAssignees } from "@/lib/zones";
import { Pencil, Users } from "lucide-react";

interface ZoneDetailsSheetProps {
  zone: ZoneWithAssignees | null;
  open: boolean;
  onClose: () => void;
  canEdit: boolean;
  onEdit?: (z: ZoneWithAssignees) => void;
}

export function ZoneDetailsSheet({ zone, open, onClose, canEdit, onEdit }: ZoneDetailsSheetProps) {
  if (!zone) return null;
  const activity = getZoneActivity(zone.activity);
  const active = isZoneActiveToday(zone);

  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent side="bottom" className="rounded-t-2xl">
        <SheetHeader className="text-left">
          <div className="flex items-center gap-2">
            <span
              className="h-3 w-3 rounded-full"
              style={{ background: zone.color }}
              aria-hidden
            />
            <SheetTitle className="flex-1">{zone.name}</SheetTitle>
            {active && (
              <Badge className="text-[10px]" style={{ background: zone.color, color: "#fff" }}>
                Active today
              </Badge>
            )}
          </div>
        </SheetHeader>

        <div className="space-y-3 mt-4 pb-4">
          <div className="flex items-center gap-2 text-sm">
            <span>{activity.emoji}</span>
            <span className="font-medium">{activity.label}</span>
            <span className="text-muted-foreground">·</span>
            <span className="text-muted-foreground">{formatZoneRange(zone.starts_on, zone.ends_on)}</span>
          </div>

          <div>
            <p className="text-xs font-medium text-muted-foreground flex items-center gap-1.5 mb-1.5">
              <Users className="h-3 w-3" />
              {zone.assignees.length === 0 ? "Open to whole team" : "Assigned reps"}
            </p>
            {zone.assignees.length > 0 && (
              <div className="flex gap-1.5 flex-wrap">
                {zone.assignees.map((a) => (
                  <Badge key={a.user_id} variant="secondary" className="text-xs">
                    {a.full_name || a.email}
                  </Badge>
                ))}
              </div>
            )}
          </div>

          {zone.note && (
            <div>
              <p className="text-xs font-medium text-muted-foreground mb-1">Note</p>
              <p className="text-sm whitespace-pre-wrap">{zone.note}</p>
            </div>
          )}

          {canEdit && (
            <Button className="w-full gap-2" variant="outline" onClick={() => onEdit?.(zone)}>
              <Pencil className="h-4 w-4" />
              Edit zone
            </Button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
