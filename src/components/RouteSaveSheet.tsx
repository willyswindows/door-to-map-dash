import { useEffect, useState } from "react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { ROUTE_COLORS, type LatLng, type RouteCity, type RouteRow } from "@/lib/routes";
import { toast } from "sonner";

/** After drawing a route on the map: confirm its city, number, nickname and colour, then save. */
export function RouteSaveSheet(props: {
  polygon: LatLng[] | null;
  city: RouteCity | null;
  routes: RouteRow[];
  onDone: () => void;
  onCancel: () => void;
}) {
  const inCity = props.routes.filter((r) => r.city_id === props.city?.id);
  const next = inCity.length + 1;
  const [nickname, setNickname] = useState("");
  const [color, setColor] = useState(ROUTE_COLORS[0]);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (props.polygon) {
      setNickname("");
      setColor(ROUTE_COLORS[(next - 1) % ROUTE_COLORS.length]);
    }
  }, [props.polygon, next]);

  const save = async () => {
    if (!props.polygon || !props.city) return;
    setSaving(true);
    const { error } = await supabase.from("routes").insert({
      city_id: props.city.id,
      number: next,
      nickname: nickname.trim() || null,
      polygon: props.polygon as unknown as never,
      color,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(`${props.city.name} ${next} saved`);
    props.onDone();
  };

  return (
    <Sheet open={!!props.polygon} onOpenChange={(v) => !v && props.onCancel()}>
      <SheetContent side="bottom" className="rounded-t-3xl z-[1100]">
        <SheetHeader className="text-left mb-3">
          <SheetTitle>
            Save {props.city?.name} {next}
          </SheetTitle>
          <SheetDescription>You can reorder routes and change nicknames later on the Routes page.</SheetDescription>
        </SheetHeader>
        <div className="space-y-3">
          <Input placeholder="Nickname (optional, e.g. Auguston)" value={nickname} onChange={(e) => setNickname(e.target.value)} />
          <div className="flex gap-2">
            {ROUTE_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setColor(c)}
                className={`h-7 w-7 rounded-full border-2 ${color === c ? "border-foreground scale-110" : "border-transparent"}`}
                style={{ background: c }}
                aria-label="Route colour"
              />
            ))}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={props.onCancel}>
              Cancel
            </Button>
            <Button className="flex-1" onClick={save} disabled={saving}>
              Save route
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
