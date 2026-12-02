import { handle, readJson } from "@/lib/api";
import { getRunner } from "@/lib/runs/runner";

export const dynamic = "force-dynamic";

export async function POST(request: Request, ctx: RouteContext<"/api/runs/[id]/rate">) {
  const { id } = await ctx.params;
  return handle(request, { write: true }, async () => {
    const body = await readJson(request);
    return (await getRunner().rate(id, body.rating ?? null, String(body.note ?? ""))) ? { ok: true } : null;
  });
}
