import { Link, useLocation } from "@tanstack/react-router";
import { Map, ListOrdered, User, Users, MapPin, TrendingUp, CalendarDays } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";

type Tab = {
  to: "/" | "/schedule" | "/activity" | "/kpis" | "/profile" | "/team" | "/zones" | "/routes";
  label: string;
  icon: typeof Map;
  exact?: boolean;
};

const baseTabs: Tab[] = [
  { to: "/", label: "Map", icon: Map, exact: true },
  { to: "/schedule", label: "Schedule", icon: CalendarDays },
  { to: "/activity", label: "Activity", icon: ListOrdered },
  { to: "/kpis", label: "KPIs", icon: TrendingUp },
  { to: "/profile", label: "Profile", icon: User },
];

export function BottomNav() {
  const { isAdmin } = useAuth();
  const location = useLocation();

  const tabs: Tab[] = isAdmin
    ? [
        ...baseTabs,
        { to: "/routes", label: "Routes", icon: MapPin },
        { to: "/team", label: "Team", icon: Users },
      ]
    : baseTabs;

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-40 border-t border-border bg-card/95 backdrop-blur-sm pb-[env(safe-area-inset-bottom)]">
      <ul className="flex items-stretch justify-around max-w-2xl mx-auto">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = tab.exact
            ? location.pathname === tab.to
            : location.pathname.startsWith(tab.to);
          return (
            <li key={tab.to} className="flex-1" data-tour={`nav-${tab.to === "/" ? "map" : tab.to.slice(1)}`}>
              <Link
                to={tab.to}
                className={cn(
                  "flex flex-col items-center justify-center gap-1 py-2.5 px-1 min-h-[56px] transition-colors",
                  isActive
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="h-5 w-5" strokeWidth={isActive ? 2.5 : 2} />
                <span className="text-[11px] font-medium">{tab.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
