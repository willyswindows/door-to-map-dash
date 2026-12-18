// Server-only Jobber helpers. Never import this from browser code: it uses the
// Supabase service-role key and Jobber's client secret.
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export const JOBBER_AUTHORIZE_URL = "https://api.getjobber.com/api/oauth/authorize";
export const JOBBER_TOKEN_URL = "https://api.getjobber.com/api/oauth/token";
export const JOBBER_GRAPHQL_URL = "https://api.getjobber.com/api/graphql";
/** Jobber API version sent with every request. Bump when Jobber retires it. */
export const JOBBER_API_VERSION = process.env.JOBBER_API_VERSION || "2025-04-16";
/** Public identifier of the "Willys Field Sales" app in Jobber's Developer Center (not a secret). */
export const JOBBER_CLIENT_ID = process.env.JOBBER_CLIENT_ID || "ea12f0a5-eef6-45b2-8140-9ebaceee83ed";

function supabaseUrl() {
  return process.env.SUPABASE_URL || import.meta.env.VITE_SUPABASE_URL;
}

/** Service-role client: bypasses RLS. Only for the jobber_* tables and admin checks. */
export function adminDb() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not configured");
  return createClient<Database>(supabaseUrl(), key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Client that acts as the signed-in user, so RLS applies. */
export function userDb(accessToken: string) {
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  return createClient<Database>(supabaseUrl(), key, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function requireUser(accessToken: string) {
  const db = userDb(accessToken);
  const { data, error } = await db.auth.getUser(accessToken);
  if (error || !data.user) throw new Error("You're signed out. Sign in again and retry.");
  return { db, user: data.user };
}

export async function isAdmin(userId: string) {
  const { data } = await adminDb()
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "admin")
    .maybeSingle();
  return !!data;
}

interface TokenResponse {
  access_token: string;
  refresh_token: string;
}

/** Jobber access tokens are JWTs; read their expiry so we refresh in time. */
function tokenExpiry(accessToken: string): Date {
  try {
    const payload = JSON.parse(atob(accessToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    if (typeof payload.exp === "number") return new Date(payload.exp * 1000);
  } catch {
    // fall through
  }
  return new Date(Date.now() + 55 * 60 * 1000); // Jobber tokens last 60 minutes
}

async function tokenRequest(params: Record<string, string>): Promise<TokenResponse> {
  const secret = process.env.JOBBER_CLIENT_SECRET;
  if (!secret) throw new Error("JOBBER_CLIENT_SECRET is not configured");
  const body = new URLSearchParams({ client_id: JOBBER_CLIENT_ID, client_secret: secret, ...params });
  const res = await fetch(JOBBER_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) throw new Error(`Jobber token request failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as TokenResponse;
}

export async function exchangeCodeForTokens(code: string, redirectUri: string) {
  return tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri });
}

export async function saveTokens(tokens: TokenResponse, extra: { account_name?: string | null; connected_by?: string } = {}) {
  const { error } = await adminDb()
    .from("jobber_connection")
    .upsert({
      id: 1,
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      expires_at: tokenExpiry(tokens.access_token).toISOString(),
      updated_at: new Date().toISOString(),
      ...(extra.account_name !== undefined ? { account_name: extra.account_name } : {}),
      ...(extra.connected_by ? { connected_by: extra.connected_by, connected_at: new Date().toISOString() } : {}),
    });
  if (error) throw new Error(`Couldn't save the Jobber connection: ${error.message}`);
}

/** A valid Jobber access token, refreshed (and rotated) when it's close to expiring. */
export async function getJobberAccessToken(): Promise<string> {
  const db = adminDb();
  const { data: conn } = await db.from("jobber_connection").select("*").eq("id", 1).maybeSingle();
  if (!conn) throw new Error("Jobber isn't connected yet. An admin needs to connect it from the Profile page.");
  if (new Date(conn.expires_at).getTime() - Date.now() > 5 * 60 * 1000) return conn.access_token;

  const tokens = await tokenRequest({ grant_type: "refresh_token", refresh_token: conn.refresh_token });
  await saveTokens(tokens);
  return tokens.access_token;
}

export interface GqlResult<T> {
  data?: T;
  errors?: { message: string }[];
}

export async function jobberGql<T = any>(query: string, variables?: Record<string, unknown>, token?: string): Promise<T> {
  const accessToken = token ?? (await getJobberAccessToken());
  const res = await fetch(JOBBER_GRAPHQL_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      "X-JOBBER-GRAPHQL-VERSION": JOBBER_API_VERSION,
    },
    body: JSON.stringify({ query, variables }),
  });
  const json = (await res.json().catch(() => ({}))) as GqlResult<T>;
  if (!res.ok || json.errors?.length) {
    const msg = json.errors?.map((e) => e.message).join("; ") || `HTTP ${res.status}`;
    throw new Error(`Jobber API error: ${msg}`);
  }
  return json.data as T;
}
