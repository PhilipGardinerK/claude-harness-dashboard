import { handle, readJson } from "@/lib/api";
import { runBridge } from "@/lib/bridge";
import { MAX_PROMPT } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(request, { write: true }, async () => {
    const body = await readJson(request);
    return runBridge("check-prompt", { stdin: String(body.prompt ?? "").slice(0, MAX_PROMPT) });
  });
}
