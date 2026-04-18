import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useAuth, ROLE_LABELS } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { LogOut, User as UserIcon } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/profile")({
  head: () => ({
    meta: [
      { title: "Profile — Field Sales" },
      { name: "description", content: "Your profile and account settings." },
    ],
  }),
  component: ProfilePage,
});

function ProfilePage() {
  const { profile, user, isAdmin, primaryRole, signOut, refreshProfile } = useAuth();
  const [fullName, setFullName] = useState(profile?.full_name ?? "");
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!user) return;
    setSaving(true);
    const { error } = await supabase
      .from("profiles")
      .update({ full_name: fullName.trim() || null })
      .eq("id", user.id);
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    await refreshProfile();
    toast.success("Profile updated");
  };

  return (
    <div className="max-w-md mx-auto px-4 pt-6 pb-4">
      <header className="mb-6 flex flex-col items-center text-center">
        <div className="h-20 w-20 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-2xl font-bold mb-3">
          {(profile?.full_name?.[0] || profile?.email?.[0] || "?").toUpperCase()}
        </div>
        <h1 className="text-xl font-bold">{profile?.full_name || "Your profile"}</h1>
        <p className="text-sm text-muted-foreground">{profile?.email}</p>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
          {isAdmin && <Badge variant="default">Admin</Badge>}
          <Badge variant={isAdmin ? "secondary" : "default"}>{ROLE_LABELS[primaryRole]}</Badge>
        </div>
      </header>

      <div className="bg-card border border-border rounded-2xl p-5 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="full-name">Full name</Label>
          <Input
            id="full-name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            maxLength={120}
          />
        </div>
        <Button onClick={handleSave} disabled={saving} className="w-full h-11">
          {saving ? "Saving..." : "Save changes"}
        </Button>
      </div>

      <Button
        variant="outline"
        className="w-full h-11 mt-4 gap-2"
        onClick={() => signOut()}
      >
        <LogOut className="h-4 w-4" />
        Sign out
      </Button>

      <p className="text-center text-xs text-muted-foreground mt-6 flex items-center justify-center gap-1">
        <UserIcon className="h-3 w-3" />
        Field Sales · v1
      </p>
    </div>
  );
}
