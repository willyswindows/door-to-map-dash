import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

// Leaflet uses window — load only on client
const MapView = lazy(() => import("@/components/MapView").then((m) => ({ default: m.MapView })));

export const Route = createFileRoute("/_authenticated/")({
  head: () => ({
    meta: [
      { title: "Map — Field Sales" },
      { name: "description", content: "Interactive map of all team leads and pins." },
    ],
  }),
  component: MapPage,
});

function MapPage() {
  return (
    <Suspense
      fallback={
        <div className="h-screen flex items-center justify-center">
          <div className="h-8 w-8 rounded-full border-4 border-primary border-t-transparent animate-spin" />
        </div>
      }
    >
      <MapView />
    </Suspense>
  );
}
