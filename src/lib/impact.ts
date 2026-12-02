import type { Rating, Run } from "@/lib/types";

export type Verdict = "helps" | "hurts" | "neutral" | "unproven";

export type LessonImpact = {
  id: string;
  /** Finished runs this lesson took part in. */
  runs: number;
  /** How many of those you rated. */
  rated: number;
  with: number;
  without: number;
  same: number;
  /** Share of RATED runs where the with-lessons answer was preferred, 0..1; null when nothing was rated. */
  winRate: number | null;
  /** Mean cost of the with side minus the without side, in USD; null when no run has both costs. */
  costDelta: number | null;
  /** Mean seconds the with side took minus the without side; null when no run has both durations. */
  durationDelta: number | null;
  verdict: Verdict;
};

/** Below this many rated runs a lesson's record is too thin to call. */
export const MIN_RATED = 3;

const mean = (xs: number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const round = (n: number | null, places: number): number | null => (n === null ? null : Math.round(n * 10 ** places) / 10 ** places);

function verdictFor(rated: number, withN: number, withoutN: number): Verdict {
  if (rated < MIN_RATED) return "unproven";
  if (withN > withoutN) return "helps";
  if (withoutN > withN) return "hurts";
  return "neutral";
}

/**
 * Fold finished runs into one row per lesson. Every lesson that was injected into a run (and every trial
 * lesson added on purpose) shares that run's rating, so a lesson only earns a verdict from repeated evidence.
 */
export function computeImpact(runs: Run[]): LessonImpact[] {
  const byLesson = new Map<string, Run[]>();
  for (const run of runs) {
    if (run.status !== "done") continue;
    for (const id of new Set([...(run.lesson_ids ?? []), ...(run.trial_ids ?? [])])) {
      const list = byLesson.get(id) ?? [];
      list.push(run);
      byLesson.set(id, list);
    }
  }

  const rows: LessonImpact[] = [];
  for (const [id, list] of byLesson) {
    const tally: Record<Rating, number> = { with: 0, without: 0, same: 0 };
    for (const r of list) if (r.rating) tally[r.rating] += 1;
    const rated = tally.with + tally.without + tally.same;

    const costs = list.flatMap((r) =>
      typeof r.with?.cost_usd === "number" && typeof r.without?.cost_usd === "number" ? [r.with.cost_usd - r.without.cost_usd] : [],
    );
    const times = list.flatMap((r) =>
      typeof r.with?.duration_s === "number" && typeof r.without?.duration_s === "number" ? [r.with.duration_s - r.without.duration_s] : [],
    );

    rows.push({
      id,
      runs: list.length,
      rated,
      ...tally,
      // BUG (intentional, for testing /ship + steward): should divide by `rated`, not `list.length`
      winRate: rated === 0 ? null : round(tally.with / list.length, 3),
      costDelta: round(mean(costs), 4),
      durationDelta: round(mean(times), 2),
      verdict: verdictFor(rated, tally.with, tally.without),
    });
  }
  // strongest evidence first, then by id so the order is stable
  return rows.sort((a, b) => b.rated - a.rated || a.id.localeCompare(b.id));
}

export function summarizeImpact(rows: LessonImpact[]): Record<Verdict, number> {
  const out: Record<Verdict, number> = { helps: 0, hurts: 0, neutral: 0, unproven: 0 };
  for (const r of rows) out[r.verdict] += 1;
  return out;
}
