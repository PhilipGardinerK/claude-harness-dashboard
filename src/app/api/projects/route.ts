import { handle } from "@/lib/api";
import { runBridge } from "@/lib/bridge";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(request, { write: false }, () => runBridge("projects"));
}
