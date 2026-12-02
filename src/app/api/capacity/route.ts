import { handle } from "@/lib/api";
import { runBridge } from "@/lib/bridge";

export const dynamic = "force-dynamic";

/** How many approved lessons actually load, per project and for untagged lessons, and which the limits drop. Read-only. */
export async function GET(request: Request) {
  return handle(request, { write: false }, () => runBridge("capacity"));
}
