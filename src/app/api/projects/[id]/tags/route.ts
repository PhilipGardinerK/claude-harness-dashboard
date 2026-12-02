import { handle, readJson } from "@/lib/api";
import { runBridge } from "@/lib/bridge";
import { HttpError, parseProjectId, parseStrictTags } from "@/lib/validate";

export const dynamic = "force-dynamic";

/**
 * Add or remove YOUR tags for one project, through the harness's own function: it checks the tags like a lesson,
 * refuses while halted, and keeps them in your personal registry (never the project's committed config). The only
 * thing it changes is which of your lessons can load in that project.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/projects/[id]/tags">) {
  const { id } = await ctx.params;
  return handle(request, { write: true }, async () => {
    const project = parseProjectId(id);
    if (!project) throw new HttpError(400, "bad project id");
    const body = await readJson(request);
    if (body.action !== "add" && body.action !== "remove") throw new HttpError(400, "action must be add or remove");
    const tags = parseStrictTags(body.tags);
    if (tags.length === 0) throw new HttpError(400, "give at least one tag");
    return runBridge("stack", { args: ["--project", project, "--action", body.action, "--tags", tags.join(",")] });
  });
}
