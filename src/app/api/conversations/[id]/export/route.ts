import { handle } from "@/lib/api";
import { conversationToHtml, conversationToMarkdown } from "@/lib/export-conversation";
import { getConversationRunner } from "@/lib/runs/conversation";
import { HttpError } from "@/lib/validate";

export const dynamic = "force-dynamic";

/**
 * A finished conversation as one downloadable file: a standalone page (no scripts) or Markdown. Read-only.
 * It is an attachment, so it is saved rather than shown in the dashboard's own origin; the page carries its
 * own policy and every piece of the conversation in it is escaped.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/conversations/[id]/export">) {
  const { id } = await ctx.params;
  return handle(request, { write: false }, async () => {
    const format = new URL(request.url).searchParams.get("format") ?? "html";
    if (format !== "html" && format !== "md") throw new HttpError(400, "format must be html or md");
    const conv = await getConversationRunner().store.get(id);
    if (!conv) return null;
    const html = format === "html";
    return new Response(html ? conversationToHtml(conv) : conversationToMarkdown(conv), {
      headers: {
        "Content-Type": html ? "text/html; charset=utf-8" : "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="harness-conversation-${conv.id}.${html ? "html" : "md"}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}
