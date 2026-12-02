import { handle, readJson } from "@/lib/api";
import { runBridge } from "@/lib/bridge";
import { parseLessonInput } from "@/lib/validate";

export const dynamic = "force-dynamic";

/**
 * Queue a lesson for review, through the harness's own propose: same leak check, same duplicate and
 * contradiction checks, same refusal when halted or frozen. It lands in "waiting for review" and is
 * never approved by this route; approving is a separate, explicit click (see ./[id]/approve).
 */
export async function POST(request: Request) {
  return handle(request, { write: true }, async () => {
    const { text, stack, kind } = parseLessonInput(await readJson(request));
    return runBridge("propose", { args: ["--stack", stack.join(","), "--kind", kind], stdin: text });
  });
}
