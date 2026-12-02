import { handle, readJson } from "@/lib/api";
import { runBridge } from "@/lib/bridge";
import { parseLessonId, parseLessonInput } from "@/lib/validate";

export const dynamic = "force-dynamic";

/**
 * Reword, retag or re-kind ONE waiting lesson, through the harness's own edit: the same checks as a new
 * lesson, and it stays waiting (editing never approves). The harness refuses to edit an approved lesson.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/lessons/[id]/edit">) {
  const { id } = await ctx.params;
  return handle(request, { write: true }, async () => {
    const lessonId = parseLessonId(id);
    const { text, stack, kind } = parseLessonInput(await readJson(request));
    return runBridge("edit", { args: ["--id", lessonId, "--stack", stack.join(","), "--kind", kind], stdin: text });
  });
}
