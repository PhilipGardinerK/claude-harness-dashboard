import type { ConflictFinding, ConflictReport } from "@/lib/types";

export type ConflictGroups = {
  /** Two approved lessons contradict and nobody chose to keep both: only one of them is loaded in a session. */
  live: ConflictFinding[];
  /** A waiting lesson contradicts another: approving it is refused until it is resolved. */
  waiting: ConflictFinding[];
  /** Contradictions you chose to keep. */
  kept: ConflictFinding[];
  duplicates: ConflictFinding[];
  overlaps: ConflictFinding[];
};

/** Sort a report into the groups the harness itself uses in `harness conflicts` (same rules, same order). */
export function groupFindings(report: Pick<ConflictReport, "findings">): ConflictGroups {
  const g: ConflictGroups = { live: [], waiting: [], kept: [], duplicates: [], overlaps: [] };
  for (const f of report.findings) {
    if (f.kind === "contradiction") {
      if (f.acknowledged) g.kept.push(f);
      else if (f.a.where === "approved" && f.b.where === "approved") g.live.push(f);
      else g.waiting.push(f);
    } else if (f.kind === "duplicate") g.duplicates.push(f);
    else g.overlaps.push(f);
  }
  return g;
}

export const percent = (similarity: number): string => `${Math.round(similarity * 100)}% alike`;
