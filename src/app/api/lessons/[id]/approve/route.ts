import { handle } from "@/lib/api";
import { runBridge } from "@/lib/bridge";
import { parseLessonId } from "@/lib/validate";

export const dynamic = "force-dynamic";

/**
 * Approve ONE waiting lesson, through the harness's own approve: it re-runs the leak check, refuses a lesson
 * that may contradict an approved one, and refuses while the harness is halted or frozen. The request body is
 * never read, so the page cannot pass options (such as approving a contradiction anyway).
 */
export async function POST(request: Request, ctx: RouteContext<"/api/lessons/[id]/approve">) {
  const { id } = await ctx.params;
  return handle(request, { write: true }, async () => runBridge("approve", { args: ["--id", parseLessonId(id)] }));
}
