import { handle } from "@/lib/api";
import { getConversationRunner } from "@/lib/runs/conversation";

export const dynamic = "force-dynamic";

export async function POST(request: Request, ctx: RouteContext<"/api/conversations/[id]/cancel">) {
  const { id } = await ctx.params;
  return handle(request, { write: true }, async () => (getConversationRunner().cancel(id) ? { cancelled: true } : null));
}
