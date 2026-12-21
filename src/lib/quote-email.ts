// The quote email customers receive. Plain, mobile-friendly, links to the Jobber approval page.
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const money = (n: number) => n.toLocaleString("en-CA", { style: "currency", currency: "CAD" });

export function quoteEmail(o: {
  firstName: string;
  repFirst: string;
  planTitle: string;
  firstVisitTotal: number;
  recurringVisitTotal: number | null;
  recurringCount: number;
  link: string;
}) {
  const subject = `Your quote from Willy's Window Washing`;
  const later =
    o.recurringVisitTotal != null && o.recurringCount > 0
      ? `Then ${money(o.recurringVisitTotal)} per visit for the rest of the year (${o.recurringCount} more visit${o.recurringCount === 1 ? "" : "s"}).`
      : "";
  const text = [
    `Hi ${o.firstName},`,
    ``,
    `Thanks for chatting with ${o.repFirst} today! Here's your quote for ${o.planTitle}.`,
    ``,
    `First visit: ${money(o.firstVisitTotal)} (incl. GST)`,
    later,
    ``,
    `Review and approve your quote here: ${o.link}`,
    ``,
    `Questions? Just reply to this email or call/text us at (778) 200-7927.`,
    ``,
    `Willy's Window Washing`,
  ]
    .filter((l, i, a) => !(l === "" && a[i - 1] === ""))
    .join("\n");

  const html = `<!doctype html><html><body style="margin:0;background:#f4f6f8;font-family:Arial,Helvetica,sans-serif;color:#1f2933">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f8;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;overflow:hidden">
<tr><td style="background:#0b5cad;color:#ffffff;padding:20px 24px;font-size:20px;font-weight:bold">Willy's Window Washing</td></tr>
<tr><td style="padding:24px">
<p style="margin:0 0 12px;font-size:16px">Hi ${esc(o.firstName)},</p>
<p style="margin:0 0 16px;font-size:16px;line-height:1.5">Thanks for chatting with ${esc(o.repFirst)} today! Here's your quote for <strong>${esc(o.planTitle)}</strong>.</p>
<table role="presentation" width="100%" style="background:#f4f6f8;border-radius:8px;margin:0 0 20px"><tr><td style="padding:14px 16px;font-size:15px;line-height:1.6">
First visit: <strong>${money(o.firstVisitTotal)}</strong> <span style="color:#6b7785">(incl. GST)</span>${later ? `<br><span style="color:#4a5561">${esc(later)}</span>` : ""}
</td></tr></table>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px"><tr><td style="background:#0b5cad;border-radius:8px">
<a href="${esc(o.link)}" style="display:inline-block;padding:14px 24px;color:#ffffff;font-size:16px;font-weight:bold;text-decoration:none">Review &amp; approve quote</a>
</td></tr></table>
<p style="margin:0;font-size:14px;color:#4a5561;line-height:1.5">Questions? Just reply to this email or call/text us at <a href="tel:+17782007927" style="color:#0b5cad">(778) 200-7927</a>.</p>
</td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}
