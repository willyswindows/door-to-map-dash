import { createServerFn } from "@tanstack/react-start";
import { isAdmin, requireUser } from "@/lib/jobber.server";

/** Admin: import one chunk of Jobber properties or jobs. The screen calls this in a loop until next is null. */
export const jobberImportFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown): { accessToken: string; phase: "properties" | "jobs"; cursor: string | null } => {
    const v = input as { accessToken?: unknown; phase?: unknown; cursor?: unknown };
    if (typeof v?.accessToken !== "string" || (v.phase !== "properties" && v.phase !== "jobs")) throw new Error("Bad request");
    return { accessToken: v.accessToken, phase: v.phase, cursor: typeof v.cursor === "string" && v.cursor ? v.cursor : null };
  })
  .handler(async ({ data }): Promise<{ ok: boolean; error?: string; rows?: number; next?: string | null; throttled?: boolean; coords?: boolean | null }> => {
    try {
      const { user } = await requireUser(data.accessToken);
      if (!(await isAdmin(user.id))) return { ok: false, error: "Admins only" };
      const { importPage } = await import("@/lib/jobber-import.server");
      const r = await importPage(data.phase, data.cursor);
      return { ok: true, ...r };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });
