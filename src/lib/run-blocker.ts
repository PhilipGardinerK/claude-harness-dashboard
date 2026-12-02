import type { Preview } from "@/lib/types";

type Input = { halted: boolean; claude: string | null; running: boolean; starting: boolean; prompt: string; preview: Preview | null; conversation?: boolean };

/** Why "Run both" is disabled, in words the user can act on, or null if it can run. */
export function runBlocker(i: Input): string | null {
  if (i.running || i.starting) return null; // the button says so itself
  if (i.halted) return "The harness is halted, so this test is switched off. Resume it with `harness resume` in a terminal.";
  if (!i.claude) return "The `claude` command was not found. Install Claude Code, or set DASHBOARD_CLAUDE in .env.local.";
  if (!i.prompt.trim()) return i.conversation ? "Write at least two messages to enable the button." : "Write a prompt to enable the button.";
  if (!i.preview) return "Loading the lessons…";
  if (i.preview.count === 0) {
    if (i.preview.lessons.length === 0) {
      return i.preview.waiting.length > 0
        ? "You have no approved lessons yet. Tick a waiting lesson below to try it before you approve it, or approve one on the Lessons page (Waiting)."
        : "You have no approved lessons yet, so there is nothing to add to the “with harness” run. Add one with “Add a lesson” on the Lessons page, then press Approve next to it in the Waiting list. You can also tick it below to try it before approving.";
    }
    return i.preview.waiting.length > 0
      ? "No approved lessons would load for this project or stack (or you unticked them all). Tick one above, or tick a waiting lesson to try it."
      : "No lessons would load for this project or stack (or you unticked them all). Pick a project or stack that has approved lessons, or tick one above.";
  }
  return null;
}
