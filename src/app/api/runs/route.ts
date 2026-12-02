import { handle, readJson } from "@/lib/api";
import { startComparison } from "@/lib/compare";
import { getRunner } from "@/lib/runs/runner";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(request, { write: false }, async () => ({ runs: await getRunner().store.list() }));
}

export async function POST(request: Request) {
  return handle(request, { write: true }, async () => startComparison(await readJson(request)));
}
