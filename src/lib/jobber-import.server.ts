// Copies Jobber properties (with client names) and jobs into the app so reps can see, at any door,
// whether we've done work there. Full import runs in pages from the admin screen; webhooks keep it current.
import { adminDb, jobberGql } from "@/lib/jobber.server";

type PropNode = {
  id: string;
  address?: { street?: string | null; city?: string | null; postalCode?: string | null; province?: string | null; coordinates?: { latitude?: number | null; longitude?: number | null } | null } | null;
  client?: { id: string; name?: string | null; companyName?: string | null; isCompany?: boolean | null } | null;
};
type JobNode = {
  id: string;
  jobNumber?: number | null;
  title?: string | null;
  jobStatus?: string | null;
  createdAt?: string | null;
  startAt?: string | null;
  completedAt?: string | null;
  jobType?: string | null;
  visitsInfo?: { futureCount?: number | null; unscheduledCount?: number | null } | null;
  visits?: { totalCount?: number | null; nodes?: { completedAt?: string | null }[] } | null;
  property?: { id: string } | null;
};

const ADDRESS_FIELDS_WITH_COORDS = "street city postalCode province coordinates { latitude longitude }";
const ADDRESS_FIELDS = "street city postalCode province";
let coordsSupported: boolean | null = null;

const propFields = (withCoords: boolean) =>
  `id address { ${withCoords ? ADDRESS_FIELDS_WITH_COORDS : ADDRESS_FIELDS} } client { id name companyName isCompany }`;
const JOB_FIELDS =
  "id jobNumber title jobStatus jobType createdAt startAt completedAt property { id } visitsInfo { futureCount unscheduledCount } visits(filter: { status: COMPLETED }, first: 20) { totalCount nodes { completedAt } }";

/** Run a query that asks for coordinates; if this Jobber API version has none, ask without. */
async function withCoordsFallback<T>(run: (withCoords: boolean) => Promise<T>): Promise<T> {
  if (coordsSupported !== false) {
    try {
      const r = await run(true);
      coordsSupported = true;
      return r;
    } catch (e) {
      if (!/coordinates/i.test(String(e))) throw e;
      coordsSupported = false;
    }
  }
  return run(false);
}

function propRow(n: PropNode) {
  const a = n.address ?? {};
  const name = n.client?.isCompany && n.client.companyName ? n.client.companyName : (n.client?.name ?? n.client?.companyName ?? null);
  const lat = Number(a.coordinates?.latitude);
  const lng = Number(a.coordinates?.longitude);
  const hasCoords = Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
  return {
    jobber_property_id: n.id,
    jobber_client_id: n.client?.id ?? null,
    client_name: name,
    street: a.street ?? null,
    city: a.city ?? null,
    postal_code: a.postalCode ?? null,
    address: [a.street, a.city, [a.province, a.postalCode].filter(Boolean).join(" ")].filter(Boolean).join(", ") || null,
    ...(hasCoords ? { latitude: lat, longitude: lng } : {}),
    synced_at: new Date().toISOString(),
  };
}

function jobRow(n: JobNode) {
  return {
    jobber_job_id: n.id,
    jobber_property_id: n.property?.id ?? null,
    job_number: n.jobNumber ?? null,
    title: n.title ?? null,
    status: n.jobStatus ? String(n.jobStatus).toLowerCase() : null,
    created_at: n.createdAt ?? null,
    start_at: n.startAt ?? null,
    completed_at: n.completedAt ?? null,
    job_type: n.jobType ? String(n.jobType).toLowerCase() : null,
    visits_completed: n.visits?.totalCount ?? 0,
    last_completed_at: (n.visits?.nodes ?? []).map((v) => v.completedAt).filter(Boolean).sort().pop() ?? null,
    future_visits: n.visitsInfo?.futureCount ?? 0,
    unscheduled_visits: n.visitsInfo?.unscheduledCount ?? 0,
    synced_at: new Date().toISOString(),
  };
}

/** One chunk of the full import. Returns the cursor for the next call, or null when that phase is done. */
export async function importPage(phase: "properties" | "jobs", cursor: string | null, pages = 4) {
  const db = adminDb();
  let after = cursor;
  let rows = 0;
  for (let i = 0; i < pages; i++) {
    try {
    if (phase === "properties") {
      const r = await withCoordsFallback((wc) =>
        jobberGql<{ properties: { nodes: PropNode[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } }>(
          `query($after: String) { properties(first: 50, after: $after) { nodes { ${propFields(wc)} } pageInfo { hasNextPage endCursor } } }`,
          { after },
        ),
      );
      const nodes = r.properties.nodes ?? [];
      // Upsert rows with and without coordinates separately, so a row Jobber has no coordinates for
      // keeps the location an admin filled in earlier.
      const mapped = nodes.map(propRow);
      for (const batch of [mapped.filter((m) => "latitude" in m), mapped.filter((m) => !("latitude" in m))]) {
        if (!batch.length) continue;
        const { error } = await db.from("jobber_properties").upsert(batch as never, { onConflict: "jobber_property_id" });
        if (error) throw new Error(error.message);
      }
      rows += nodes.length;
      after = r.properties.pageInfo.hasNextPage ? r.properties.pageInfo.endCursor : null;
    } else {
      const r = await jobberGql<{ jobs: { nodes: JobNode[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } }>(
        `query($after: String) { jobs(first: 25, after: $after) { nodes { ${JOB_FIELDS} } pageInfo { hasNextPage endCursor } } }`,
        { after },
      );
      const nodes = r.jobs.nodes ?? [];
      if (nodes.length) {
        const { error } = await db.from("jobber_jobs").upsert(nodes.map(jobRow) as never, { onConflict: "jobber_job_id" });
        if (error) throw new Error(error.message);
      }
      rows += nodes.length;
      after = r.jobs.pageInfo.hasNextPage ? r.jobs.pageInfo.endCursor : null;
    }
    } catch (e) {
      // Jobber rate limit: hand back the last good cursor so the screen waits and carries on from there.
      if (/throttl/i.test(String(e))) return { rows, next: after ?? cursor ?? "", throttled: true, coords: coordsSupported };
      throw e;
    }
    if (!after) break;
  }
  if (!after) {
    const table = phase === "properties" ? "jobber_properties" : "jobber_jobs";
    const { count } = await db.from(table).select("*", { count: "exact", head: true });
    await db
      .from("jobber_import_state")
      .update(
        (phase === "properties"
          ? { properties_done_at: new Date().toISOString(), properties_count: count ?? 0 }
          : { jobs_done_at: new Date().toISOString(), jobs_count: count ?? 0 }) as never,
      )
      .eq("id", 1);
  }
  return { rows, next: after, throttled: false, coords: coordsSupported };
}

// ---------- Live updates from webhooks ----------

export async function syncProperty(id: string) {
  const r = await withCoordsFallback((wc) => jobberGql<{ property: PropNode | null }>(`query($id: EncodedId!) { property(id: $id) { ${propFields(wc)} } }`, { id }));
  if (!r.property) return deleteProperty(id);
  await adminDb().from("jobber_properties").upsert(propRow(r.property) as never, { onConflict: "jobber_property_id" });
}

export async function deleteProperty(id: string) {
  await adminDb().from("jobber_properties").delete().eq("jobber_property_id", id);
}

export async function syncClient(id: string) {
  const r = await jobberGql<{ client: { name?: string | null; companyName?: string | null; isCompany?: boolean | null } | null }>(
    `query($id: EncodedId!) { client(id: $id) { name companyName isCompany } }`,
    { id },
  );
  if (!r.client) return;
  const name = r.client.isCompany && r.client.companyName ? r.client.companyName : (r.client.name ?? r.client.companyName ?? null);
  await adminDb().from("jobber_properties").update({ client_name: name } as never).eq("jobber_client_id", id);
}

export async function syncJob(id: string) {
  const r = await jobberGql<{ job: JobNode | null }>(`query($id: EncodedId!) { job(id: $id) { ${JOB_FIELDS} } }`, { id });
  if (!r.job) return deleteJob(id);
  await adminDb().from("jobber_jobs").upsert(jobRow(r.job) as never, { onConflict: "jobber_job_id" });
  // New property from the office that we haven't seen yet.
  const pid = r.job.property?.id;
  if (pid) {
    const { data } = await adminDb().from("jobber_properties").select("jobber_property_id").eq("jobber_property_id", pid).maybeSingle();
    if (!data) await syncProperty(pid);
  }
}

export async function deleteJob(id: string) {
  await adminDb().from("jobber_jobs").delete().eq("jobber_job_id", id);
}

export async function syncJobOfVisit(visitId: string) {
  const r = await jobberGql<{ visit: { job?: { id: string } | null } | null }>(`query($id: EncodedId!) { visit(id: $id) { job { id } } }`, { id: visitId });
  if (r.visit?.job?.id) await syncJob(r.visit.job.id);
}
