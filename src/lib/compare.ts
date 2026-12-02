import { runBridge } from "@/lib/bridge";
import { getConversationRunner } from "@/lib/runs/conversation";
import { getRunner } from "@/lib/runs/runner";
import type { HarnessState, Preview } from "@/lib/types";
import { DEFAULT_BUDGET, HttpError, parseLessonIds, parseProjectId, parseTags, parseTurns } from "@/lib/validate";

export function previewArgs(stack: unknown, project: unknown, exclude: unknown, include: unknown = ""): string[] {
  return [
    "--stack", parseTags(stack).join(","),
    "--project", parseProjectId(project),
    "--exclude", parseLessonIds(exclude).join(","),
    "--include", parseLessonIds(include).join(","),
  ];
}

/**
 * What a with/without test would inject, worked out on the SERVER from the harness's own selection: nothing
 * the page sends can choose what goes into the system prompt. Shared by the single-prompt and the conversation test.
 */
async function plan(body: Record<string, unknown>) {
  const state = await runBridge<HarnessState>("state");
  if (state.name === "halted") {
    throw new HttpError(
      409,
      `the harness is halted [${state.scope}]${state.reason ? `: ${state.reason}` : ""}, so it is not injecting anything. Resume it with \`harness resume\` in a terminal to test with its lessons.`,
    );
  }
  const preview = await runBridge<Preview>("preview", { args: previewArgs(body.stack, body.project_id, body.exclude, body.include) });
  const budget = body.budget === undefined ? DEFAULT_BUDGET : (body.budget as number);
  return {
    digest: preview.digest,
    lessonIds: preview.lessons.filter((l) => l.included).map((l) => l.id),
    trialIds: preview.waiting.filter((w) => w.included).map((w) => w.id),
    stack: preview.stack,
    projectId: preview.project_id,
    model: typeof body.model === "string" && body.model.trim() ? body.model.trim() : null,
    budget: typeof budget === "number" ? budget : -1,
    save: body.save !== false,
  };
}

/** Start a with/without comparison of one prompt. */
export async function startComparison(body: Record<string, unknown>): Promise<{ id: string }> {
  const p = await plan(body);
  const id = await getRunner().start({ prompt: typeof body.prompt === "string" ? body.prompt : "", ...p });
  return { id };
}

/** Start a with/without comparison of a whole conversation. */
export async function startConversation(body: Record<string, unknown>): Promise<{ id: string }> {
  parseTurns(body.prompts); // cheap checks first, before asking the harness anything
  const p = await plan(body);
  let relevant: Parameters<ReturnType<typeof getConversationRunner>["start"]>[0]["relevant"];
  if (body.relevant === true) {
    // the always-on lessons the relevant run starts with; the rest are chosen per message, as it goes
    const start = await runBridge<{ core_digest: string; core: { id: string }[] }>("relevant", { args: ["--stack", p.stack.join(","), "--project", p.projectId ?? "", "--already", ""], stdin: "" });
    relevant = { stack: p.stack, projectId: p.projectId, coreDigest: start.core_digest, coreIds: start.core.map((c) => c.id) };
  }
  const id = await getConversationRunner().start({ prompts: body.prompts, ...p, relevant });
  return { id };
}
