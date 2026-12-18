import { createFileRoute } from "@tanstack/react-router";
import { isAdmin, jobberGql, requireUser } from "@/lib/jobber.server";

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
          });
        } catch (e) {
          return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
        }
      },
    },
  },
});
