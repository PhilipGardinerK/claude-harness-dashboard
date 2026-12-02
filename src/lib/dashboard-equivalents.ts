export type Equivalent = { label: string; href: string };

/**
 * Where in this dashboard you can do (or see) what a skill or command does, so the skills page can point there.
 * Keys are the exact command strings the harness reports; a test checks every key still exists in the harness.
 * Labels are short on purpose: they sit after a description on the same line. Only things the dashboard really does are listed: it cannot kill, resume, delete lessons or change settings.
 */
export const DASHBOARD_EQUIVALENTS: Record<string, Equivalent> = {
  "harness conflicts": { label: "Contradictions", href: "/lessons" },
  "harness review": { label: "Approve, Edit, Reject", href: "/lessons" },
  "harness learn": { label: "Add a lesson", href: "/lessons" },
  "harness lessons": { label: "Lessons page", href: "/lessons" },
  "harness stack": { label: "Capacity", href: "/lessons" },
  "harness relevant": { label: "Test: a conversation", href: "/compare?mode=conversation" },
  "harness why": { label: "Seen from a project", href: "/lessons" },
  "harness status": { label: "Overview", href: "/" },
  "/harness:review": { label: "Approve, Edit, Reject", href: "/lessons" },
  "/harness:learn": { label: "Add a lesson", href: "/lessons" },
  "/harness:why": { label: "Seen from a project", href: "/lessons" },
  "/harness:status": { label: "Overview", href: "/" },
};

/** The words to search for a command, so typing "dashboard" or "contradictions" finds what the dashboard can do. */
export const equivalentText = (command: string): string => {
  const e = DASHBOARD_EQUIVALENTS[command];
  return e ? `dashboard ${e.label}` : "";
};
