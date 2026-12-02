import { CompareWorkbench } from "@/components/compare/compare-workbench";
import { runBridge } from "@/lib/bridge";
import { getConversationRunner } from "@/lib/runs/conversation";
import { getRunner } from "@/lib/runs/runner";
import type { Overview, Project } from "@/lib/types";
import { parseLessonIds } from "@/lib/validate";

export default async function ComparePage({ searchParams }: PageProps<"/compare">) {
  const params = await searchParams;
  const tryParam = params.try;
  const mode = params.mode === "conversation" ? "conversation" : "single";
  const tryIds = parseLessonIds(Array.isArray(tryParam) ? tryParam.join(",") : (tryParam ?? ""));
  const runner = getRunner();
  const [{ projects }, overview, runs, convs] = await Promise.all([
    runBridge<{ projects: Project[] }>("projects"),
    runBridge<Overview>("overview"),
    runner.store.list(),
    getConversationRunner().store.list(),
  ]);
  const state = overview.ok ? overview.state : null;
  return (
    <CompareWorkbench
      projects={projects}
      initialRuns={runs}
      initialConvs={convs}
      initialMode={mode}
      halted={state?.name === "halted"}
      haltedReason={state?.reason ?? ""}
      claude={runner.available()}
      initialTry={tryIds}
    />
  );
}
