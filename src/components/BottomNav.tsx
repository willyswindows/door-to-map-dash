import { Link, useLocation } from "@tanstack/react-router";
import { Map, ListOrdered, Calendar, User, Users } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";

const baseTabs = [
  { to: "/", label: "Map", icon: Map, exact: true },
  { to: "/activity", label: "Activity", icon: ListOrdered },
  { to: "/comebacks", label: "Comebacks", icon: Calendar },
  { to: "/profile", label: "Profile", icon: User },
] as const;

export function BottomNav() {
  const { isAdmin } = useAuth();
  const location = useLocation();

  const tabs = isAdmin
    ? [...baseTabs, { to: "/team" as const, label: "Team", icon: Users, exact: false }]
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
            <li key={tab.to} className="flex-1">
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
