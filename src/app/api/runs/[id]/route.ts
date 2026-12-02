import { handle } from "@/lib/api";
import { getRunner } from "@/lib/runs/runner";

export const dynamic = "force-dynamic";

export async function GET(request: Request, ctx: RouteContext<"/api/runs/[id]">) {
  const { id } = await ctx.params;
  return handle(request, { write: false }, () => getRunner().store.get(id));
}

export async function DELETE(request: Request, ctx: RouteContext<"/api/runs/[id]">) {
  const { id } = await ctx.params;
  return handle(request, { write: true }, async () => ((await getRunner().store.delete(id)) ? { deleted: true } : null));
}
