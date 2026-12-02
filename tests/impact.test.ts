import { describe, expect, it } from "vitest";
import { computeImpact, summarizeImpact } from "@/lib/impact";
import type { Rating, Run } from "@/lib/types";

const side = { status: "done", text: "", error: "", duration_s: 10, cost_usd: 0.02, turns: 1, tokens: null, returncode: 0 } as const;
const run = (id: string, lessons: string[], rating: Rating | null, over: Partial<Run> = {}): Run => ({
  id, created: "2026-10-30T09:00:00Z", status: "done", saved: true, prompt: "p", model: "", budget_usd: 0.5, digest: "d",
  lesson_ids: lessons, stack: [], project_id: null, with: { ...side, cost_usd: 0.03, duration_s: 12 }, without: side, rating, note: "", ...over,
});

describe("computeImpact", () => {
  it("returns nothing for no runs", () => {
    expect(computeImpact([])).toEqual([]);
  });

  it("ignores runs that are not finished", () => {
    expect(computeImpact([run("r_1", ["L-1"], "with", { status: "running" })])).toEqual([]);
  });

  it("computes the win rate over rated runs only", () => {
    const rows = computeImpact([run("r_1", ["L-1"], "with"), run("r_2", ["L-1"], "without"), run("r_3", ["L-1"], null), run("r_4", ["L-1"], null)]);
    expect(rows[0]).toMatchObject({ id: "L-1", runs: 4, rated: 2, with: 1, without: 1, winRate: 0.5 });
  });

  it("averages the cost and time difference", () => {
    const [row] = computeImpact([run("r_1", ["L-1"], "with"), run("r_2", ["L-1"], "with")]);
    expect(row.costDelta).toBe(0.01);
    expect(row.durationDelta).toBe(2);
  });

  it("calls a lesson only once it has enough ratings", () => {
    const two = computeImpact([run("r_1", ["L-1"], "with"), run("r_2", ["L-1"], "with")]);
    expect(two[0].verdict).toBe("unproven");
    const three = computeImpact([run("r_1", ["L-1"], "with"), run("r_2", ["L-1"], "with"), run("r_3", ["L-1"], "without")]);
    expect(three[0].verdict).toBe("helps");
  });

  it("does not call a lesson helpful when most ratings say no difference", () => {
    const rows = computeImpact([run("r_1", ["L-1"], "with"), run("r_2", ["L-1"], "same"), run("r_3", ["L-1"], "same")]);
    expect(rows[0].verdict).toBe("neutral");
  });

  it("skips unsaved runs, runs with an errored side, and unknown ratings", () => {
    const errored = run("r_2", ["L-1"], "without", { with: { ...side, status: "error" } });
    const odd = run("r_3", ["L-1"], "both" as Rating);
    const rows = computeImpact([run("r_1", ["L-1"], "with", { saved: false }), errored, odd]);
    expect(rows[0]).toMatchObject({ runs: 1, rated: 0, winRate: null });
    expect(rows[0]).not.toHaveProperty("both");
  });

  it("counts trial lessons and tallies verdicts", () => {
    const runs = [1, 2, 3].map((n) => run(`r_${n}`, ["L-1"], "without", { trial_ids: ["L-2"] }));
    const rows = computeImpact(runs);
    expect(rows.map((r) => r.id)).toEqual(["L-1", "L-2"]);
    expect(summarizeImpact(rows)).toEqual({ helps: 0, hurts: 2, neutral: 0, unproven: 0 });
  });
});
