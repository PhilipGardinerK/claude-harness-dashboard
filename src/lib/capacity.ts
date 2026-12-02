import type { CapacityReport, CapacityView } from "@/lib/types";

export type CapacityStatus = "ok" | "full" | "cut";

/** The worst state across the untagged lessons and every project: lessons being dropped beats being at the limit. */
export function capacityStatus(report: Pick<CapacityReport, "universal" | "projects">): { status: CapacityStatus; cut: number } {
  const views: CapacityView[] = [report.universal, ...report.projects];
  const cut = views.reduce((n, v) => Math.max(n, v.cut.length), 0);
  if (cut > 0) return { status: "cut", cut };
  return { status: views.some((v) => v.at_limit) ? "full" : "ok", cut: 0 };
}

/** "512 of 1,500 tokens" as a fraction between 0 and 1, for a meter. */
export const tokenShare = (v: Pick<CapacityView, "tokens" | "budget">): number => (v.budget > 0 ? Math.max(0, Math.min(1, v.tokens / v.budget)) : 0);
/** The lesson count as a fraction of the count limit; 0 when there is no limit. */
export const itemShare = (v: Pick<CapacityView, "loads" | "item_cap">): number => (v.item_cap ? Math.max(0, Math.min(1, v.loads / v.item_cap)) : 0);

const REASONS: Record<string, string> = {
  "item-cap": "over the lesson-count limit",
  budget: "over the token budget",
  "off-here": "switched off in this project",
  "deny-list": "holds a deny-listed term",
  conflict: "contradicts a higher-ranked lesson",
};
export const heldText = (reason: string): string => REASONS[reason] ?? reason;
