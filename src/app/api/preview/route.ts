import { handle } from "@/lib/api";
import { runBridge } from "@/lib/bridge";
import { previewArgs } from "@/lib/compare";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(request, { write: false }, () => {
    const q = new URL(request.url).searchParams;
    return runBridge("preview", { args: previewArgs(q.get("stack"), q.get("project") ?? "", q.get("exclude"), q.get("include")) });
  });
}
