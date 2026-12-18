// Catch common email typos at the door, before a quote is saved or sent.

const COMMON_DOMAINS = [
  "gmail.com",
  "hotmail.com",
  "outlook.com",
  "yahoo.com",
  "yahoo.ca",
  "icloud.com",
  "me.com",
  "live.com",
  "live.ca",
  "msn.com",
  "shaw.ca",
  "telus.net",
  "hotmail.ca",
  "outlook.ca",
  "rogers.com",
  "sympatico.ca",
  "aol.com",
  "protonmail.com",
  "proton.me",
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase().replace(/\s+/g, "");
}

export function isEmailFormatValid(email: string) {
  return EMAIL_RE.test(normalizeEmail(email));
}

function distance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      // adjacent swap (gmial → gmail)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[a.length][b.length];
}

/**
 * Suggest a corrected email when the domain is a near-miss of a common provider
 * (e.g. "jo@gmial.com" → "jo@gmail.com", "jo@shaw.cs" → "jo@shaw.ca"). Returns null if it looks fine.
 */
export function suggestEmail(email: string): string | null {
  const e = normalizeEmail(email);
  const at = e.lastIndexOf("@");
  if (at < 1) return null;
  const local = e.slice(0, at);
  const domain = e.slice(at + 1);
  if (!domain || COMMON_DOMAINS.includes(domain)) return null;

  let best: string | null = null;
  let bestDist = Infinity;
  for (const d of COMMON_DOMAINS) {
    const dist = distance(domain, d);
    if (dist < bestDist) {
      bestDist = dist;
      best = d;
    }
  }
  // Only suggest for close misses, so real business domains aren't "corrected".
  const limit = domain.length <= 8 ? 1 : 2;
  if (best && bestDist > 0 && bestDist <= limit) return `${local}@${best}`;
  return null;
}
