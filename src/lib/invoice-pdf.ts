import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { money, periodLabel, type CommissionLine, type PayPeriod } from "@/lib/commission";

export type InvoiceData = {
  number: string;
  date: string; // YYYY-MM-DD
  period: PayPeriod;
  rep: { legalName: string; address: string | null; email: string; gstNumber: string | null };
  billTo: string[];
  paying: CommissionLine[];
  chargebacks: CommissionLine[];
  subtotal: number;
  gst: number;
  total: number;
};

const SHORT = { spot: "On the spot", office: "Office", lead: "Lead", adjustment: "" } as const;

// Standard PDF fonts only cover Latin-1; swap anything else so the PDF never fails to build.
const safe = (s: string) =>
  s
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u00B7/g, "-")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "");

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "America/Vancouver" });

export async function buildInvoicePdf(d: InvoiceData): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Invoice ${d.number}`);
  pdf.setAuthor(d.rep.legalName);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 612;
  const H = 792;
  const M = 48;
  const grey = rgb(0.42, 0.45, 0.5);
  const ink = rgb(0.1, 0.12, 0.15);

  let page: PDFPage = pdf.addPage([W, H]);
  let y = H - M;

  const text = (s: string, x: number, yy: number, o: { size?: number; f?: PDFFont; color?: ReturnType<typeof rgb>; right?: boolean } = {}) => {
    const size = o.size ?? 10;
    const f = o.f ?? font;
    const str = safe(s);
    const xx = o.right ? x - f.widthOfTextAtSize(str, size) : x;
    page.drawText(str, { x: xx, y: yy, size, font: f, color: o.color ?? ink });
  };
  const fit = (s: string, max: number, size = 9, f = font) => {
    let str = safe(s);
    if (f.widthOfTextAtSize(str, size) <= max) return str;
    while (str.length > 1 && f.widthOfTextAtSize(str + "...", size) > max) str = str.slice(0, -1);
    return str + "...";
  };

  // Header
  text("INVOICE", M, y - 6, { size: 22, f: bold });
  text(`Invoice # ${d.number}`, W - M, y, { right: true, f: bold });
  text(`Date: ${d.date}`, W - M, y - 14, { right: true, color: grey });
  text(`Pay period: ${periodLabel(d.period)}`, W - M, y - 28, { right: true, color: grey });
  y -= 60;

  // From / Bill to
  text("FROM", M, y, { size: 8, f: bold, color: grey });
  text("BILL TO", W / 2 + 10, y, { size: 8, f: bold, color: grey });
  y -= 14;
  const from = [d.rep.legalName, ...(d.rep.address ? (d.rep.address.includes("\n") ? d.rep.address.split("\n") : d.rep.address.split(/,\s*(.*)/s).filter(Boolean)).map((x) => x.trim()) : []), d.rep.email];
  if (d.rep.gstNumber) from.push(`GST/HST # ${d.rep.gstNumber}`);
  const rows = Math.max(from.length, d.billTo.length);
  for (let i = 0; i < rows; i++) {
    if (from[i]) text(from[i], M, y, { f: i === 0 ? bold : font });
    if (d.billTo[i]) text(d.billTo[i], W / 2 + 10, y, { f: i === 0 ? bold : font });
    y -= 13;
  }
  y -= 14;
  text("Subcontracted sales commission", M, y, { size: 11, f: bold });
  y -= 22;

  const cols = { date: M, customer: M + 42, detail: M + 150, type: M + 318, base: W - M - 64, amount: W - M };
  const header = () => {
    page.drawRectangle({ x: M - 4, y: y - 4, width: W - 2 * M + 8, height: 16, color: rgb(0.94, 0.95, 0.96) });
    text("Date", cols.date, y, { size: 8, f: bold });
    text("Customer", cols.customer, y, { size: 8, f: bold });
    text("Details", cols.detail, y, { size: 8, f: bold });
    text("Type", cols.type, y, { size: 8, f: bold });
    text("Sale", cols.base, y, { size: 8, f: bold, right: true });
    text("Amount", cols.amount, y, { size: 8, f: bold, right: true });
    y -= 18;
  };
  const ensure = (need: number) => {
    if (y - need > M + 20) return;
    page = pdf.addPage([W, H]);
    y = H - M;
    header();
  };
  const section = (title: string, lines: CommissionLine[]) => {
    if (!lines.length) return;
    ensure(40);
    text(title, M, y, { size: 9, f: bold, color: grey });
    y -= 14;
    header();
    for (const l of lines) {
      ensure(14);
      text(shortDate(l.date), cols.date, y, { size: 9 });
      text(fit(l.customer, 102), cols.customer, y, { size: 9 });
      text(fit(l.detail, 162), cols.detail, y, { size: 9 });
      text(fit(l.type === "adjustment" ? "" : `${SHORT[l.type]}${l.rate != null ? ` ${l.rate}%` : ""}`, 80), cols.type, y, { size: 9 });
      text(l.base != null ? money(l.base) : "", cols.base, y, { size: 9, right: true });
      text(money(l.amount), cols.amount, y, { size: 9, right: true, f: bold });
      y -= 14;
      page.drawLine({ start: { x: M - 4, y: y + 9 }, end: { x: W - M + 4, y: y + 9 }, thickness: 0.4, color: rgb(0.9, 0.9, 0.92) });
    }
    y -= 10;
  };

  section("COMMISSION EARNED", d.paying);
  section("CHARGEBACKS & ADJUSTMENTS", d.chargebacks);

  ensure(70);
  const totalRow = (label: string, value: string, strong = false) => {
    text(label, W - M - 120, y, { right: true, f: strong ? bold : font, size: strong ? 11 : 10 });
    text(value, W - M, y, { right: true, f: strong ? bold : font, size: strong ? 11 : 10 });
    y -= 16;
  };
  totalRow("Subtotal", money(d.subtotal));
  if (d.gst) totalRow("GST (5%)", money(d.gst));
  totalRow("Total due", money(d.total), true);

  y -= 16;
  ensure(30);
  text("Commission is on pre-tax sale amounts. Chargebacks are for jobs cancelled after commission was paid.", M, y, { size: 8, color: grey });

  return pdf.save();
}

export function toBase64(bytes: Uint8Array) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
