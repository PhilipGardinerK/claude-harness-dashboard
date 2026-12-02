import { handle } from "@/lib/api";
import { runBridge } from "@/lib/bridge";

export const dynamic = "force-dynamic";

/** Do any stored lessons contradict each other? The harness's own whole-store check. Read-only. */
export async function GET(request: Request) {
  return handle(request, { write: false }, () => runBridge("conflicts"));
}
