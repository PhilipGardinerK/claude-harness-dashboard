import { handle } from "@/lib/api";
import { getConversationRunner } from "@/lib/runs/conversation";

export const dynamic = "force-dynamic";

export async function GET(request: Request, ctx: RouteContext<"/api/conversations/[id]">) {
  const { id } = await ctx.params;
  return handle(request, { write: false }, () => getConversationRunner().store.get(id));
}

export async function DELETE(request: Request, ctx: RouteContext<"/api/conversations/[id]">) {
  const { id } = await ctx.params;
  return handle(request, { write: true }, async () => ((await getConversationRunner().store.delete(id)) ? { deleted: true } : null));
}
