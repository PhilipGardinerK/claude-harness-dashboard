import { money } from "@/lib/format";
import type { Run, RunSide } from "@/lib/types";

const side = (title: string, r: RunSide) =>
  `## ${title}\n\n${r.error ? `_Error: ${r.error}_\n\n` : ""}${r.text || ""}\n\n_${r.duration_s != null ? `${r.duration_s} s` : ""}, ${money(r.cost_usd)}_\n`;

/** A finished comparison as a Markdown document, for sharing or keeping. */
export function runToMarkdown(run: Run): string {
  return (
    `# Harness test\n\n**Prompt**\n\n${run.prompt}\n\n` +
    `**Lessons added to “with harness”:** ${run.lesson_ids.join(", ") || "none"}\n\n` +
    ((run.trial_ids ?? []).length ? `**Tried before approval (not live in the real harness):** ${(run.trial_ids ?? []).join(", ")}\n\n` : "") +
    `${side("With harness", run.with)}\n${side("Without harness", run.without)}` +
    (run.rating ? `\n**Verdict:** ${run.rating}${run.note ? ` — ${run.note}` : ""}\n` : "")
  );
}
