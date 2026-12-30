// Server-only Google Workspace (Gmail send) helpers. Uses the service-role key and Google's client secret.
import { adminDb } from "@/lib/jobber.server";

export const GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
/** Only permission requested: send email as the connected account (no reading the inbox). */
export const GOOGLE_SCOPES = "openid email https://www.googleapis.com/auth/gmail.send";

export function googleClientId() {
  const id = process.env.GOOGLE_CLIENT_ID;
  if (!id) throw new Error("GOOGLE_CLIENT_ID isn't set in Cloudflare yet");
  return id;
}

interface GoogleTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  id_token?: string;
}

async function googleTokenRequest(params: Record<string, string>): Promise<GoogleTokenResponse> {
  const secret = process.env.GOOGLE_CLIENT_SECRET;
  if (!secret) throw new Error("GOOGLE_CLIENT_SECRET isn't set in Cloudflare yet");
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: googleClientId(), client_secret: secret, ...params }),
  });
  if (!res.ok) throw new Error(`Google token request failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as GoogleTokenResponse;
}

function emailFromIdToken(idToken?: string): string | null {
  if (!idToken) return null;
  try {
    const payload = JSON.parse(atob(idToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return typeof payload.email === "string" ? payload.email : null;
  } catch {
    return null;
  }
}

export async function connectGoogle(code: string, redirectUri: string, connectedBy: string) {
  const t = await googleTokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri });
  if (!t.refresh_token) {
    throw new Error("Google didn't grant ongoing access. Remove the app's access in the Google account and connect again.");
  }
  const email = emailFromIdToken(t.id_token) ?? "unknown";
  const { error } = await adminDb()
    .from("google_connection")
    .upsert({
      id: 1,
      email,
      access_token: t.access_token,
      refresh_token: t.refresh_token,
      expires_at: new Date(Date.now() + (t.expires_in - 60) * 1000).toISOString(),
      connected_by: connectedBy,
      connected_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
  if (error) throw new Error(`Couldn't save the Google connection: ${error.message}`);
  return email;
}

async function googleAccess(): Promise<{ token: string; email: string }> {
  const db = adminDb();
  const { data: conn } = await db.from("google_connection").select("*").eq("id", 1).maybeSingle();
  if (!conn) throw new Error("Email isn't connected yet. An admin needs to connect Google from the Profile page.");
  if (new Date(conn.expires_at).getTime() - Date.now() > 2 * 60 * 1000) return { token: conn.access_token, email: conn.email };

  const t = await googleTokenRequest({ grant_type: "refresh_token", refresh_token: conn.refresh_token });
  await db
    .from("google_connection")
    .update({
      access_token: t.access_token,
      ...(t.refresh_token ? { refresh_token: t.refresh_token } : {}),
      expires_at: new Date(Date.now() + (t.expires_in - 60) * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", 1);
  return { token: t.access_token, email: conn.email };
}

function b64url(s: string) {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function encodeHeader(v: string) {
  // RFC 2047 so names/subjects with apostrophes or accents survive.
  return /^[\x20-\x7e]*$/.test(v) ? v : `=?UTF-8?B?${b64url(v).replace(/-/g, "+").replace(/_/g, "/")}?=`;
}

export async function sendGmail(opts: {
  to: string;
  cc?: string;
  subject: string;
  html: string;
  text: string;
  fromName: string;
  attachments?: { filename: string; mimeType: string; base64: string }[];
}) {
  const { token, email } = await googleAccess();
  const alt = `a_${crypto.randomUUID()}`;
  const body = [
    `Content-Type: multipart/alternative; boundary="${alt}"`,
    "",
    `--${alt}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "",
    opts.text,
    `--${alt}`,
    'Content-Type: text/html; charset="UTF-8"',
    "",
    opts.html,
    `--${alt}--`,
  ];
  const headers = [
    `From: ${encodeHeader(opts.fromName)} <${email}>`,
    `To: ${opts.to}`,
    ...(opts.cc ? [`Cc: ${opts.cc}`] : []),
    `Reply-To: ${email}`,
    `Subject: ${encodeHeader(opts.subject)}`,
    "MIME-Version: 1.0",
  ];
  let mime: string;
  if (opts.attachments?.length) {
    const mixed = `m_${crypto.randomUUID()}`;
    mime = [
      ...headers,
      `Content-Type: multipart/mixed; boundary="${mixed}"`,
      "",
      `--${mixed}`,
      ...body,
      ...opts.attachments.flatMap((f) => [
        `--${mixed}`,
        `Content-Type: ${f.mimeType}; name="${f.filename}"`,
        `Content-Disposition: attachment; filename="${f.filename}"`,
        "Content-Transfer-Encoding: base64",
        "",
        f.base64.replace(/.{76}/g, "$&\r\n"),
      ]),
      `--${mixed}--`,
    ].join("\r\n");
  } else {
    mime = [...headers, ...body].join("\r\n");
  }

  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw: b64url(mime) }),
  });
  if (!res.ok) throw new Error(`Email failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
}
