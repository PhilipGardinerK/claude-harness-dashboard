import { handle } from "@/lib/api";
import { runBridge } from "@/lib/bridge";
import { getRunner } from "@/lib/runs/runner";
import { getConfig } from "@/lib/config";
import type { Overview } from "@/lib/types";
import { DASHBOARD_VERSION } from "@/lib/version";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(request, { write: false }, async () => {
    const overview = await runBridge<Overview>("overview");
    const cfg = getConfig();
    return { ...overview, dashboard: { version: DASHBOARD_VERSION, claude: getRunner().available(), runs_dir: cfg.runsDir, timeout_s: cfg.timeoutMs / 1000 } };
  });
}
