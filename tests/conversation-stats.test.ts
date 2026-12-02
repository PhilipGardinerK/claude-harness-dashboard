import { describe, expect, it } from "vitest";
import { chartGeometry, compareConversation, headline, niceCeil, signedMoney, signedPct, summarizeConversation } from "@/lib/conversation-stats";
import type { Conversation, ConvSide, TurnStat } from "@/lib/types";

const turn = (cost: number | null, out = 100): TurnStat => ({
  text: "x", duration_s: 1, cost_usd: cost, cumulative_cost_usd: null, output_tokens: out, input_tokens: 2, cache_write_tokens: 10, cache_read_tokens: 20,
});
const side = (costs: (number | null)[], out = 100): ConvSide => ({ status: "done", turns: costs.map((c) => turn(c, out)), error: "", returncode: 0 });
function conv(withCosts: (number | null)[], withoutCosts: (number | null)[], planned = Math.max(withCosts.length, withoutCosts.length), over: { withOut?: number; withoutOut?: number } = {}): Conversation {
  return {
    id: "c_0123abcd", created: "2026-10-30T10:00:00Z", status: "done", saved: true, prompts: Array.from({ length: planned }, (_, i) => `message ${i + 1}`),
    model: "", budget_usd: 0.5, digest: "d", lesson_ids: [], trial_ids: [], stack: [], project_id: null,
    with: side(withCosts, over.withOut ?? 80), without: side(withoutCosts, over.withoutOut ?? 100),
  };
}

describe("comparing a conversation", () => {
  it("adds up each side, the difference, and the running cost", () => {
    const c = compareConversation(conv([0.03, 0.01, 0.01], [0.02, 0.02, 0.02]));
    expect(c.turns).toBe(3);
    expect(c.with.cost_usd).toBeCloseTo(0.05, 8);
    expect(c.without.cost_usd).toBeCloseTo(0.06, 8);
    expect(c.cost_delta_usd).toBeCloseTo(-0.01, 8);
    expect(c.cost_delta_pct).toBe(-16.7);
    expect(c.cumulative.with).toEqual([0.03, 0.04, 0.05]);
    expect(c.cumulative.without).toEqual([0.02, 0.04, 0.06]);
    expect(c.per_turn_delta).toEqual([0.01, -0.01, -0.01]);
    expect(c.first_turn_delta_usd).toBe(0.01);
    expect(c.output_delta_pct).toBe(-20);
    expect(c.complete).toBe(true);
  });

  it("finds the message from which the harness stays cheaper", () => {
    expect(compareConversation(conv([0.03, 0.01, 0.01], [0.02, 0.02, 0.02])).cheaper_from_turn).toBe(2); // equal at 2, below at 3
    expect(compareConversation(conv([0.01, 0.01], [0.02, 0.02])).cheaper_from_turn).toBe(1);
    expect(compareConversation(conv([0.04, 0.01], [0.02, 0.02])).cheaper_from_turn).toBeNull(); // never caught up
    expect(compareConversation(conv([0.01, 0.05], [0.02, 0.02])).cheaper_from_turn).toBeNull(); // was ahead, then fell behind
  });

  it("only compares the messages both sides finished, and says it stopped early", () => {
    const c = compareConversation(conv([0.01, 0.01, 0.01], [0.02, 0.02], 3));
    expect(c.turns).toBe(2);
    expect(c.complete).toBe(false);
    expect(c.with.cost_usd).toBeCloseTo(0.02, 8);
    expect(headline(c)!.detail).toContain("Compared the first 2 of 3 messages");
  });

  it("does not invent a total when a cost is unknown", () => {
    const c = compareConversation(conv([0.01, null], [0.02, 0.02]));
    expect(c.with.cost_usd).toBeNull();
    expect(c.cost_delta_pct).toBeNull();
    expect(c.cumulative.with).toEqual([0.01, null]);
    expect(chartGeometry(c)).toBeNull();
    expect(headline(c)!.title).toBe("Cost comparison unavailable");
  });

  it("copes with nothing to compare", () => {
    const c = compareConversation(conv([], []));
    expect(c.turns).toBe(0);
    expect(headline(c)).toBeNull();
    expect(chartGeometry(c)).toBeNull();
    expect(summarizeConversation(conv([], [])).delta_pct).toBeNull();
  });

  it("says 'more' as plainly as 'less'", () => {
    expect(headline(compareConversation(conv([0.01, 0.01], [0.02, 0.02])))).toMatchObject({ tone: "good", title: "50.0% cheaper with the harness" });
    expect(headline(compareConversation(conv([0.03, 0.03], [0.02, 0.02])))).toMatchObject({ tone: "warn", title: "50.0% more expensive with the harness" });
    expect(headline(compareConversation(conv([0.02, 0.02], [0.02, 0.02])))).toMatchObject({ tone: "neutral", title: "Same cost with and without the harness" });
    expect(headline(compareConversation(conv([0.04, 0.01], [0.02, 0.02])))!.breakEven).toContain("did not catch up");
    expect(headline(compareConversation(conv([0.03, 0.01, 0.01], [0.02, 0.02, 0.02])))!.breakEven).toContain("cheaper from message 2");
  });

  it("formats signs with a real minus", () => {
    expect(signedPct(-12.4)).toBe("−12.4%");
    expect(signedPct(3.1)).toBe("+3.1%");
    expect(signedPct(0)).toBe("0.0%");
    expect(signedPct(null)).toBe("n/a");
    expect(signedMoney(-0.0021)).toBe("−$0.0021");
    expect(signedMoney(0.0034)).toBe("+$0.0034");
  });

  it("summarises for the list", () => {
    expect(summarizeConversation(conv([0.01, 0.01], [0.02, 0.02]))).toMatchObject({ id: "c_0123abcd", turns: 2, with_cost_usd: 0.02, without_cost_usd: 0.04, delta_pct: -50, title: "message 1" });
  });
});

describe("the chart", () => {
  it("rounds the top of the axis to a clean number", () => {
    expect(niceCeil(0.0412)).toBeCloseTo(0.05, 10);
    expect(niceCeil(0.1)).toBeCloseTo(0.1, 10);
    expect(niceCeil(0.101)).toBeCloseTo(0.15, 10);
    expect(niceCeil(7)).toBe(8);
    expect(niceCeil(0)).toBe(0.01);
  });

  it("starts both lines at nothing spent, and puts bigger costs higher", () => {
    const g = chartGeometry(compareConversation(conv([0.03, 0.01], [0.02, 0.02])))!;
    expect(g.withPts).toHaveLength(3);
    expect(g.withPts[0].v).toBe(0);
    expect(g.withPts[0].y).toBe(g.plot.y1);
    expect(g.withPts[1].y).toBeLessThan(g.withoutPts[1].y); // 0.03 is more than 0.02, so higher on screen (smaller y)
    expect(g.yTicks).toHaveLength(5);
    expect(g.yTicks[0].v).toBe(0);
    for (const p of [...g.withPts, ...g.withoutPts]) {
      expect(p.x).toBeGreaterThanOrEqual(g.plot.x0 - 1e-6);
      expect(p.x).toBeLessThanOrEqual(g.plot.x1 + 1e-6);
      expect(p.y).toBeGreaterThanOrEqual(g.plot.y0 - 1e-6);
      expect(p.y).toBeLessThanOrEqual(g.plot.y1 + 1e-6);
    }
  });
});

import { relevantHeadline, spreadLabels } from "@/lib/conversation-stats";

describe("the third run (relevant loading)", () => {
  const withRelevant = (base: Conversation, costs: (number | null)[], added: string[][] = []): Conversation => ({
    ...base,
    relevant: side(costs, 70),
    relevant_trace: { core_ids: ["L-1"], added },
  });

  it("is set against without and against loading everything, over the messages all three finished", () => {
    const c = withRelevant(conv([0.03, 0.01, 0.01], [0.02, 0.02, 0.02]), [0.015, 0.01, 0.01], [["L-9"], [], ["L-8", "L-7"]]);
    const r = compareConversation(c).relevant!;
    expect(r.turns).toBe(3);
    expect(r.totals.cost_usd).toBeCloseTo(0.035, 8);
    expect(r.cumulative).toEqual([0.015, 0.025, 0.035]);
    expect(r.vs_without_pct).toBe(-41.7); // 0.035 against 0.06
    expect(r.vs_with_pct).toBe(-30); // 0.035 against 0.05
    expect(r.added_per_turn).toEqual([1, 0, 2]);
  });

  it("only counts messages all three finished", () => {
    const r = compareConversation(withRelevant(conv([0.01, 0.01, 0.01], [0.02, 0.02, 0.02]), [0.01], [])).relevant!;
    expect(r.turns).toBe(1);
    expect(r.vs_without_pct).toBe(-50);
  });

  it("does not reach beyond the messages the other two finished", () => {
    const longer = withRelevant(conv([0.01], [0.02], 3), [0.01, 0.01, 0.01], [["L-9"], [], []]);
    const r = compareConversation(longer).relevant!;
    expect(r.turns).toBe(1);
    expect(r.totals.cost_usd).toBeCloseTo(0.01, 8);
    expect(r.cumulative).toEqual([0.01]);
    expect(r.added_per_turn).toEqual([1]);
  });

  it("is absent when it was not run or has nothing yet", () => {
    expect(compareConversation(conv([0.01, 0.01], [0.02, 0.02])).relevant).toBeNull();
    expect(compareConversation(withRelevant(conv([0.01, 0.01], [0.02, 0.02]), [])).relevant).toBeNull();
  });

  it("says 'more' as plainly as 'less', and names both comparisons", () => {
    const less = relevantHeadline(compareConversation(withRelevant(conv([0.03, 0.03], [0.02, 0.02]), [0.01, 0.01], [["L-9"], []])))!;
    expect(less.title).toBe("Relevant loading: 50.0% cheaper than no lessons, 66.7% cheaper than loading everything");
    expect(less.detail).toContain("adding 1 lesson in total");
    const more = relevantHeadline(compareConversation(withRelevant(conv([0.01, 0.01], [0.02, 0.02]), [0.03, 0.03])))!;
    expect(more.title).toBe("Relevant loading: 50.0% more expensive than no lessons, 200.0% more expensive than loading everything");
    expect(relevantHeadline(compareConversation(conv([0.01], [0.02])))).toBeNull();
  });

  it("gets its own line on the chart, which makes room for it", () => {
    const base = conv([0.01, 0.01], [0.01, 0.01]);
    const g = chartGeometry(compareConversation(withRelevant(base, [0.09, 0.09])))!;
    expect(g.relevantPts).toHaveLength(3);
    expect(g.relevantPts![0].v).toBe(0);
    expect(g.yTicks[4].v).toBeGreaterThanOrEqual(0.18); // the axis reaches the highest line, whichever it is
    expect(chartGeometry(compareConversation(base))!.relevantPts).toBeNull();
  });
});

describe("naming the ends of lines that finish close together", () => {
  it("leaves labels alone when there is room", () => {
    expect(spreadLabels([20, 60, 120])).toEqual([20, 60, 120]);
  });
  it("keeps the order, spreads them at least a gap apart, and never moves a lone label", () => {
    const out = spreadLabels([100, 101, 102]);
    expect(out).toEqual([...out].sort((a, b) => a - b));
    for (let i = 1; i < out.length; i++) expect(out[i] - out[i - 1]).toBeGreaterThanOrEqual(15);
    expect(spreadLabels([100])).toEqual([100]);
    expect(spreadLabels([])).toEqual([]);
  });
  it("answers in the order it was asked, whatever the order of the lines", () => {
    const out = spreadLabels([102, 100, 101]);
    expect(out[1]).toBeLessThan(out[2]);
    expect(out[2]).toBeLessThan(out[0]);
  });
  it("stays inside the chart, pushing back from the bottom edge", () => {
    const out = spreadLabels([268, 269, 270], 15, 10, 270);
    expect(Math.max(...out)).toBeLessThanOrEqual(270);
    expect(Math.min(...out)).toBeGreaterThanOrEqual(10);
    for (let i = 1; i < out.length; i++) expect(out[i] - out[i - 1]).toBeGreaterThanOrEqual(15);
    expect(spreadLabels([2], 15, 10, 270)[0]).toBe(10);
  });
});
