import { handle, readJson } from "@/lib/api";
import { runBridge } from "@/lib/bridge";
import { parseLessonId, parseLessonInput } from "@/lib/validate";

export const dynamic = "force-dynamic";

/**
 * Would the harness accept this lesson? Asks its own checks and saves nothing. With an `id`, it is checked as
 * an edit of that waiting lesson (so it is not a duplicate of itself).
 */
export async function POST(request: Request) {
  return handle(request, { write: true }, async () => {
    const body = await readJson(request);
    const { text, stack } = parseLessonInput(body);
    const args = ["--stack", stack.join(",")];
    if (body.id !== undefined && body.id !== null) args.push("--id", parseLessonId(body.id));
    return runBridge("check-lesson", { args, stdin: text });
  });
}
