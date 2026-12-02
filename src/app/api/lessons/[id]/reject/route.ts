import { handle } from "@/lib/api";
import { runBridge } from "@/lib/bridge";
import { parseLessonId } from "@/lib/validate";

export const dynamic = "force-dynamic";

/** Reject ONE waiting lesson, through the harness's own reject (it is not proposed again in the same words). */
export async function POST(request: Request, ctx: RouteContext<"/api/lessons/[id]/reject">) {
  const { id } = await ctx.params;
  return handle(request, { write: true }, async () => runBridge("reject", { args: ["--id", parseLessonId(id)] }));
}
