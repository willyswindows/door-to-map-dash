import { createFileRoute } from "@tanstack/react-router";
import { isAdmin, jobberGql, requireUser } from "@/lib/jobber.server";
import { performSend } from "@/lib/jobber.functions";
import { performFindSlots, syncSchedule } from "@/lib/schedule.functions";
import { bookApprovedQuote } from "@/lib/booking.server";
import { estimateHouses } from "@/lib/routes.functions";
import { adminDb } from "@/lib/jobber.server";

// TEMPORARY admin-only diagnostic: reports what this Jobber API version supports
// for quotes, so the Send flow can be built against the real schema. Remove after use.
export const Route = createFileRoute("/api/jobber/probe")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
        if (!token) return new Response("Unauthorized", { status: 401 });
        try {
          const { user } = await requireUser(token);
          if (!(await isAdmin(user.id))) return new Response("Forbidden", { status: 403 });

          // Runs the same booking the QUOTE_APPROVED webhook does (Jobber has no API to approve a quote).
          const bookId = new URL(request.url).searchParams.get("book");
          if (bookId) {
            try {
              return Response.json({ result: await bookApprovedQuote(bookId) });
            } catch (e) {
              return Response.json({ error: e instanceof Error ? e.message : String(e) });
            }
          }
          // TEST: email a sample commission invoice for the signed-in admin's current pay period (not recorded).
          if (new URL(request.url).searchParams.get("testinvoice")) {
            const { repLines, BILL_TO } = await import("@/lib/commission.functions");
            const { periodOf, statement, todayLocal, invoiceTotals, money, periodLabel, INVOICE_TO } = await import("@/lib/commission");
            const { buildInvoicePdf, toBase64 } = await import("@/lib/invoice-pdf");
            const { sendGmail } = await import("@/lib/google.server");
            const period = periodOf(todayLocal());
            const { lines, invoicedKeys } = await repLines(user.id);
            const st = statement(lines, period, invoicedKeys);
            const totals = invoiceTotals(st.subtotal, null);
            const { data: who } = await adminDb().from("profiles").select("full_name, email").eq("id", user.id).maybeSingle();
            const name = who?.full_name || "Test Rep";
            const number = `TEST-${period.end.replace(/-/g, "")}`;
            const pdf = await buildInvoicePdf({
              number, date: todayLocal(), period,
              rep: { legalName: name, address: "35769 Marshall Rd, Abbotsford, BC", email: who?.email ?? "", gstNumber: null },
              billTo: BILL_TO, paying: st.paying, chargebacks: st.chargebacks, ...totals,
            });
            await sendGmail({
              to: INVOICE_TO,
              fromName: `${name} via Field Sales`,
              subject: `TEST commission invoice ${number} — ${name} — ${periodLabel(period)}`,
              text: `TEST invoice ${number} from ${name} for ${periodLabel(period)}.\n${st.paying.length} sales. Total due: ${money(totals.total)}\n\nPDF attached. This is a test, not a real invoice.`,
              html: `<p><b>TEST</b> invoice <b>${number}</b> from <b>${name}</b> for ${periodLabel(period)}.</p><p>${st.paying.length} sales. Total due: <b>${money(totals.total)}</b></p><p>PDF attached. This is a test, not a real invoice.</p>`,
              attachments: [{ filename: `Invoice ${number}.pdf`, mimeType: "application/pdf", base64: toBase64(pdf) }],
            });
            return Response.json({ sent: true, number, total: totals.total, sales: st.paying.length });
          }
          const housesId = new URL(request.url).searchParams.get("houses");
          if (housesId) {
            const t0 = Date.now();
            try {
              const { data: r } = await adminDb().from("routes").select("polygon").eq("id", housesId).maybeSingle();
              const n = await estimateHouses(r?.polygon as never);
              return Response.json({ n, ms: Date.now() - t0 });
            } catch (e) {
              return Response.json({ error: e instanceof Error ? e.message : String(e), ms: Date.now() - t0 });
            }
          }
          const slotsId = new URL(request.url).searchParams.get("slots");
          if (slotsId) return Response.json(await performFindSlots(token, slotsId, new URL(request.url).searchParams.get("from") ?? undefined));
          if (new URL(request.url).searchParams.get("sync")) {
            const at = await syncSchedule(true);
            const { count } = await adminDb().from("schedule_visits").select("id", { count: "exact", head: true });
            return Response.json({ at, count });
          }

          const sendId = new URL(request.url).searchParams.get("send");
          if (sendId) return Response.json(await performSend({ quoteId: sendId, accessToken: token }));

          const archiveId = new URL(request.url).searchParams.get("archive");
          if (archiveId) {
            return Response.json(
              await jobberGql<any>(`mutation($id: EncodedId!) { quoteArchive(id: $id) { quote { id quoteStatus } userErrors { message } } }`, { id: archiveId }).catch(
                (e) => ({ error: String(e) }),
              ),
            );
          }
          const taxTest = new URL(request.url).searchParams.get("taxtest");
          if (taxTest) {
            const [quoteId, taxRateId] = taxTest.split("|");
            return Response.json(
              await jobberGql<any>(
                `mutation($q: EncodedId!, $t: EncodedId!) { quoteEdit(quoteId: $q, attributes: { taxRateId: $t }) { quote { amounts { subtotal taxAmount total } } userErrors { message } } }`,
                { q: quoteId, t: taxRateId },
              ).catch((e) => ({ error: String(e) })),
            );
          }
          const gql = new URL(request.url).searchParams.get("gql");
          if (gql) return Response.json(await jobberGql<any>(gql).catch((e) => ({ error: String(e) })));

          const typeNames = new URL(request.url).searchParams.get("types");
          if (typeNames) {
            const out: Record<string, unknown> = {};
            for (const n of typeNames.split(",").filter((x) => /^[A-Za-z_]+$/.test(x))) {
              const t = await jobberGql<any>(`{ t: __type(name: "${n}") { kind enumValues { name } fields { name args { name } type { name kind ofType { name kind ofType { name } } } } inputFields { name type { name kind ofType { name kind ofType { name kind ofType { name } } } } } } }`);
              out[n] = t.t;
            }
            return Response.json(out);
          }

          const schema = await jobberGql<any>(`{
            __schema { mutationType { fields { name args { name type { name kind ofType { name kind } } } } } }
            quoteCreateAttributes: __type(name: "QuoteCreateAttributes") { inputFields { name type { name kind ofType { name kind ofType { name } } } } }
            quoteEditAttributes: __type(name: "QuoteEditAttributes") { inputFields { name type { name kind ofType { name } } } }
            quoteType: __type(name: "Quote") { fields { name } }
            lineItemAttrs: __type(name: "QuoteCreateLineItemAttributes") { inputFields { name type { name kind ofType { name } } } }
            clientCreateInput: __type(name: "ClientCreateInput") { inputFields { name type { name kind ofType { name } } } }
          }`);
          const mutations = (schema.__schema.mutationType.fields as any[])
            .filter((f) => /quote|client|property|sms|email|send|mark|status/i.test(f.name))
            .map((f) => ({ name: f.name, args: f.args.map((a: any) => a.name) }));

          const users = await jobberGql<any>(`{ users(first: 50) { nodes { id name { full } email { raw } isAccountOwner isAccountAdmin status } } }`).catch(
            (e) => ({ error: String(e) }),
          );
          const extraTypes = await jobberGql<any>(`{
            qca: __type(name: "QuoteCreateAttributes") { inputFields { name type { name kind ofType { name kind } } } }
          }`);
          const enumNames: string[] = [];
          for (const f of extraTypes.qca.inputFields as any[]) {
            if (["transitionQuoteTo", "clientViewOptions"].includes(f.name)) {
              enumNames.push(f.type.name || f.type.ofType?.name);
            }
          }
          const enums: Record<string, unknown> = {};
          for (const n of enumNames.filter(Boolean)) {
            enums[n] = await jobberGql<any>(`{ t: __type(name: "${n}") { kind enumValues { name description } inputFields { name type { name kind ofType { name } } } } }`);
          }
          const sourceAttr = await jobberGql<any>(`{ t: __type(name: "ClientCreateInput") { inputFields { name type { name kind ofType { name } } } } }`);
          const account = await jobberGql<any>(`{ account { id name } }`).catch((e) => ({ error: String(e) }));

          return Response.json({
            mutations,
            quoteCreateAttributes: schema.quoteCreateAttributes?.inputFields?.map((f: any) => f.name),
            quoteEditAttributes: schema.quoteEditAttributes?.inputFields?.map((f: any) => f.name),
            quoteFields: schema.quoteType?.fields?.map((f: any) => f.name),
            lineItemAttrs: schema.lineItemAttrs?.inputFields?.map((f: any) => f.name),
            clientCreateInput: schema.clientCreateInput?.inputFields?.map((f: any) => f.name),
            users,
            account,
            enums,
            clientInputTypes: sourceAttr,
          });
        } catch (e) {
          return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
        }
      },
    },
  },
});
