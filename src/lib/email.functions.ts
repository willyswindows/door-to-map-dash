import { createServerFn } from "@tanstack/react-start";

export interface EmailDomainCheck {
  /** true = domain accepts mail; false = it can't; null = couldn't check (don't block). */
  deliverable: boolean | null;
  reason?: string;
}

async function dnsQuery(name: string, type: "MX" | "A") {
  const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`, {
    headers: { accept: "application/dns-json" },
  });
  if (!res.ok) throw new Error(`DNS ${res.status}`);
  return (await res.json()) as { Status: number; Answer?: { type: number; data: string }[] };
}

/** Checks that an email's domain exists and can receive mail (has MX, or at least an A record). */
export const checkEmailDomainFn = createServerFn({ method: "GET" })
  .inputValidator((input: unknown): { email: string } => {
    const v = input as { email?: unknown };
    if (typeof v?.email !== "string") throw new Error("email required");
    return { email: v.email };
  })
  .handler(async ({ data }): Promise<EmailDomainCheck> => {
    const domain = data.email.trim().toLowerCase().split("@")[1];
    if (!domain || !domain.includes(".")) return { deliverable: false, reason: "That email is missing its domain." };
    try {
      const mx = await dnsQuery(domain, "MX");
      if (mx.Status === 3) return { deliverable: false, reason: `"${domain}" doesn't exist.` };
      const mxRecords = (mx.Answer ?? []).filter((a) => a.type === 15);
      // A single "0 ." MX record means the domain explicitly refuses email.
      if (mxRecords.length === 1 && /^0\s+\.$/.test(mxRecords[0].data.trim())) {
        return { deliverable: false, reason: `"${domain}" doesn't accept email.` };
      }
      if (mxRecords.length) return { deliverable: true };
      const a = await dnsQuery(domain, "A");
      if ((a.Answer ?? []).some((r) => r.type === 1)) return { deliverable: true };
      return { deliverable: false, reason: `"${domain}" can't receive email.` };
    } catch {
      return { deliverable: null };
    }
  });
