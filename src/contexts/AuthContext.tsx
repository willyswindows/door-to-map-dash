import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export type AppRole = "admin" | "rep" | "setter" | "closer" | "flyer";

export const ROLE_LABELS: Record<AppRole, string> = {
  admin: "Admin",
  rep: "Rep",
  setter: "Setter",
  closer: "Closer",
  flyer: "Flyer",
};

export const ASSIGNABLE_ROLES: AppRole[] = ["setter", "closer", "flyer"];

interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  is_active: boolean;
}

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  roles: AppRole[];
  isAdmin: boolean;
  primaryRole: AppRole;
  loading: boolean;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [roles, setRoles] = useState<AppRole[]>([]);
  const [loading, setLoading] = useState(true);

  const loadUserData = async (userId: string) => {
    // Fetch in parallel
    const [profileRes, rolesRes] = await Promise.all([
      supabase.from("profiles").select("id, email, full_name, is_active").eq("id", userId).maybeSingle(),
      supabase.from("user_roles").select("role").eq("user_id", userId),
    ]);
    setProfile(profileRes.data ?? null);
    setRoles((rolesRes.data ?? []).map((r) => r.role as AppRole));
  };

  useEffect(() => {
    let loadedForUserId: string | null = null;

    const maybeLoad = (userId: string | undefined) => {
      if (!userId) {
        loadedForUserId = null;
        setProfile(null);
        setRoles([]);
        return;
      }
      if (loadedForUserId === userId) return;
      loadedForUserId = userId;
      setTimeout(() => loadUserData(userId), 0);
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
      setUser(newSession?.user ?? null);
      maybeLoad(newSession?.user?.id);
    });

    supabase.auth.getSession().then(({ data: { session: initialSession } }) => {
      setSession(initialSession);
      setUser(initialSession?.user ?? null);
      if (initialSession?.user) {
        loadedForUserId = initialSession.user.id;
        loadUserData(initialSession.user.id).finally(() => setLoading(false));
      } else {
        setLoading(false);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const signOut = async () => {
    await supabase.auth.signOut();
    setSession(null);
    setUser(null);
    setProfile(null);
    setRoles([]);
  };

  const refreshProfile = async () => {
    if (user) await loadUserData(user.id);
  };

  // Pick the most descriptive non-admin role to show as the user's primary role
  const primaryRole: AppRole =
    (["closer", "setter", "flyer"] as AppRole[]).find((r) => roles.includes(r)) ??
    (roles.includes("admin") ? "admin" : "rep");

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        profile,
        roles,
        isAdmin: roles.includes("admin"),
        primaryRole,
        loading,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
