import { handle } from "@/lib/api";
import { getRunner } from "@/lib/runs/runner";

export const dynamic = "force-dynamic";

export async function POST(request: Request, ctx: RouteContext<"/api/runs/[id]/cancel">) {
  const { id } = await ctx.params;
  return handle(request, { write: true }, async () => (getRunner().cancel(id) ? { cancelled: true } : null));
}
