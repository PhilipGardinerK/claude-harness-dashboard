import { handle } from "@/lib/api";
import { computeImpact, summarizeImpact } from "@/lib/impact";
import { getRunner } from "@/lib/runs/runner";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(request, { write: false }, async () => {
    const lessons = computeImpact(await getRunner().store.all());
    return { lessons, totals: summarizeImpact(lessons) };
  });
}
