import type { Conversation, ConversationSummary, TurnStat } from "@/lib/types";

/**
 * Comparing the two sides of a conversation test. Pure functions, so the page, the exports and the tests all
 * read the same numbers. Only turns that BOTH sides finished are compared, so a side that stopped early
 * (spending cap, timeout) is never compared against turns the other side did not have to match.
 */
export type Totals = {
  cost_usd: number | null;
  output_tokens: number | null;
  input_tokens: number | null;
  cache_write_tokens: number | null;
  cache_read_tokens: number | null;
};

/** The third run of a conversation (relevant loading), set against the other two over the messages all three finished. */
export type RelevantCompare = {
  turns: number;
  totals: Totals;
  cumulative: (number | null)[];
  /** Relevant minus without, as a percentage of without: negative means cheaper. */
  vs_without_pct: number | null;
  /** Relevant minus always-load ("with"), as a percentage of with. */
  vs_with_pct: number | null;
  /** How many lessons were added to each message (not counting the always-on ones loaded at the start). */
  added_per_turn: number[];
};

export type Compare = {
  /** Turns both sides finished, and compared. */
  turns: number;
  /** Turns the conversation has in all. */
  planned: number;
  complete: boolean;
  with: Totals;
  without: Totals;
  /** With minus without: negative means the harness cost less. */
  cost_delta_usd: number | null;
  cost_delta_pct: number | null;
  output_delta_pct: number | null;
  /** Running cost after each turn (index 0 is after turn 1). Null once any turn's cost is unknown. */
  cumulative: { with: (number | null)[]; without: (number | null)[] };
  /** With minus without, per turn. */
  per_turn_delta: (number | null)[];
  /** The first turn from which the running cost with the harness stays at or below without it (1-based), or null. */
  cheaper_from_turn: number | null;
  first_turn_delta_usd: number | null;
  relevant: RelevantCompare | null;
};

const round8 = (n: number) => Math.round(n * 1e8) / 1e8;

function total(turns: TurnStat[], pick: (t: TurnStat) => number | null): number | null {
  if (turns.length === 0) return null;
  let sum = 0;
  for (const t of turns) {
    const v = pick(t);
    if (v === null || v === undefined) return null;
    sum += v;
  }
  return round8(sum);
}

const totals = (turns: TurnStat[]): Totals => ({
  cost_usd: total(turns, (t) => t.cost_usd),
  output_tokens: total(turns, (t) => t.output_tokens),
  input_tokens: total(turns, (t) => t.input_tokens),
  cache_write_tokens: total(turns, (t) => t.cache_write_tokens),
  cache_read_tokens: total(turns, (t) => t.cache_read_tokens),
});

function running(turns: TurnStat[]): (number | null)[] {
  const out: (number | null)[] = [];
  let sum: number | null = 0;
  for (const t of turns) {
    sum = sum === null || t.cost_usd === null || t.cost_usd === undefined ? null : round8(sum + t.cost_usd);
    out.push(sum);
  }
  return out;
}

const pct = (delta: number | null, base: number | null): number | null => (delta === null || base === null || base <= 0 ? null : Math.round((delta / base) * 1000) / 10);

export function compareConversation(c: Conversation): Compare {
  const n = Math.min(c.with?.turns?.length ?? 0, c.without?.turns?.length ?? 0);
  const w = (c.with?.turns ?? []).slice(0, n);
  const wo = (c.without?.turns ?? []).slice(0, n);
  const tw = totals(w);
  const two = totals(wo);
  const cw = running(w);
  const cwo = running(wo);
  const delta = tw.cost_usd !== null && two.cost_usd !== null ? round8(tw.cost_usd - two.cost_usd) : null;
  const perTurn = w.map((t, i) => (t.cost_usd !== null && wo[i].cost_usd !== null ? round8(t.cost_usd - wo[i].cost_usd) : null));

  // earliest turn from which the harness's running cost stays at or below the other side's, through to the end
  let cheaper: number | null = null;
  const ok = (i: number) => cw[i] !== null && cwo[i] !== null && (cw[i] as number) <= (cwo[i] as number);
  if (n > 0 && ok(n - 1)) {
    let k = n - 1;
    while (k > 0 && ok(k - 1)) k--;
    cheaper = k + 1;
  }

  // the third run, over the messages all three finished
  let relevant: RelevantCompare | null = null;
  const rl = c.relevant?.turns ?? [];
  const n3 = Math.min(n, rl.length);
  if (c.relevant && n3 > 0) {
    const r = rl.slice(0, n3);
    const tr = totals(r);
    const w3 = totals(w.slice(0, n3));
    const wo3 = totals(wo.slice(0, n3));
    relevant = {
      turns: n3,
      totals: tr,
      cumulative: running(r),
      vs_without_pct: pct(tr.cost_usd !== null && wo3.cost_usd !== null ? round8(tr.cost_usd - wo3.cost_usd) : null, wo3.cost_usd),
      vs_with_pct: pct(tr.cost_usd !== null && w3.cost_usd !== null ? round8(tr.cost_usd - w3.cost_usd) : null, w3.cost_usd),
      added_per_turn: Array.from({ length: n3 }, (_, i) => c.relevant_trace?.added?.[i]?.length ?? 0),
    };
  }

  const outDelta = tw.output_tokens !== null && two.output_tokens !== null ? tw.output_tokens - two.output_tokens : null;
  return {
    turns: n,
    planned: c.prompts?.length ?? 0,
    complete: n > 0 && n === (c.prompts?.length ?? 0),
    with: tw,
    without: two,
    cost_delta_usd: delta,
    cost_delta_pct: pct(delta, two.cost_usd),
    output_delta_pct: pct(outDelta, two.output_tokens),
    cumulative: { with: cw, without: cwo },
    per_turn_delta: perTurn,
    cheaper_from_turn: cheaper,
    first_turn_delta_usd: perTurn.length ? perTurn[0] : null,
    relevant,
  };
}

export function summarizeConversation(c: Conversation): ConversationSummary {
  const cmp = compareConversation(c);
  return {
    id: c.id,
    created: c.created,
    status: c.status,
    title: (c.prompts?.[0] ?? "").slice(0, 140),
    turns: c.prompts?.length ?? 0,
    saved: Boolean(c.saved),
    with_cost_usd: cmp.with.cost_usd,
    without_cost_usd: cmp.without.cost_usd,
    delta_pct: cmp.cost_delta_pct,
  };
}

/** "-12.4%" or "+3.1%", with a real minus sign. */
export function signedPct(p: number | null): string {
  if (p === null) return "n/a";
  return `${p > 0 ? "+" : p < 0 ? "−" : ""}${Math.abs(p).toFixed(1)}%`;
}

/** "-$0.0021" or "+$0.0034". */
export function signedMoney(v: number | null): string {
  if (v === null) return "n/a";
  return `${v > 0 ? "+" : v < 0 ? "−" : ""}$${Math.abs(v).toFixed(4)}`;
}

export const SERIES = { with: "With harness", without: "Without harness", relevant: "Relevant loading" } as const;

/** A round number at or above v, to end an axis on. */
export function niceCeil(v: number): number {
  if (!(v > 0)) return 0.01;
  const base = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (v <= m * base * (1 + 1e-9)) return m * base;
  return 10 * base;
}

/**
 * Where to put the end labels of lines that finish at heights `ys`, so that none overlaps another. Returns one label
 * height per input, in the same order. Labels keep their order, are at least `gap` apart and stay inside [lo, hi];
 * a label that had to move is joined to its line by a leader line, never left to float.
 */
export function spreadLabels(ys: number[], gap = 15, lo = 10, hi = 270): number[] {
  const order = ys.map((y, i) => i).sort((a, b) => ys[a] - ys[b] || a - b);
  const out = ys.slice();
  let prev = lo - gap;
  for (const i of order) {
    out[i] = Math.max(ys[i], prev + gap, lo);
    prev = out[i];
  }
  let next = hi + gap;
  for (const i of [...order].reverse()) {
    out[i] = Math.min(out[i], next - gap);
    next = out[i];
  }
  return out;
}

export type ChartPoint = { turn: number; x: number; y: number; v: number };
export type ChartGeometry = {
  width: number;
  height: number;
  plot: { x0: number; x1: number; y0: number; y1: number };
  yTicks: { v: number; y: number; label: string }[];
  withPts: ChartPoint[];
  withoutPts: ChartPoint[];
  /** The third run's line, when there is one (it may be shorter if that run stopped early). */
  relevantPts: ChartPoint[] | null;
};

const tickLabel = (v: number, max: number) => `$${v.toFixed(max < 0.1 ? 3 : 2)}`;

/**
 * Where to draw the running-cost lines: turn 0 (nothing spent yet) to the last compared turn. Null when there
 * is nothing to draw, or a cost is unknown. Both the page and the exported file draw from this.
 */
export function chartGeometry(cmp: Compare, width = 640, height = 280): ChartGeometry | null {
  const n = cmp.turns;
  const w = cmp.cumulative.with;
  const wo = cmp.cumulative.without;
  if (n < 1 || w.some((v) => v === null) || wo.some((v) => v === null)) return null;
  const plot = { x0: 60, x1: width - 124, y0: 16, y1: height - 38 }; // room on the right for the end labels
  const rel = cmp.relevant && cmp.relevant.cumulative.every((v) => v !== null) ? (cmp.relevant.cumulative as number[]) : null;
  const vals = [...(w as number[]), ...(wo as number[]), ...(rel ?? [])];
  const yMax = niceCeil(Math.max(...vals));
  const x = (turn: number) => plot.x0 + ((plot.x1 - plot.x0) * turn) / n;
  const y = (v: number) => plot.y1 - ((plot.y1 - plot.y0) * v) / yMax;
  const pts = (series: number[]): ChartPoint[] => [0, ...series].map((v, turn) => ({ turn, x: x(turn), y: y(v), v }));
  const yTicks = [0, 1, 2, 3, 4].map((i) => {
    const v = (yMax * i) / 4;
    return { v, y: y(v), label: tickLabel(v, yMax) };
  });
  return { width, height, plot, yTicks, withPts: pts(w as number[]), withoutPts: pts(wo as number[]), relevantPts: rel ? pts(rel) : null };
}

/** One sentence on relevant loading against both other runs, saying "more" as plainly as "less". */
export function relevantHeadline(cmp: Compare): { title: string; detail: string } | null {
  const r = cmp.relevant;
  if (!r || r.totals.cost_usd === null) return null;
  const phrase = (p: number | null, what: string) =>
    p === null ? "" : p < 0 ? `${Math.abs(p).toFixed(1)}% cheaper than ${what}` : p > 0 ? `${p.toFixed(1)}% more expensive than ${what}` : `the same as ${what}`;
  const parts = [phrase(r.vs_without_pct, "no lessons"), phrase(r.vs_with_pct, "loading everything")].filter(Boolean);
  const added = r.added_per_turn.reduce((a, b) => a + b, 0);
  return {
    title: `Relevant loading: ${parts.join(", ")}`,
    detail: `$${r.totals.cost_usd.toFixed(4)} over ${r.turns} message${r.turns === 1 ? "" : "s"}, adding ${added} lesson${added === 1 ? "" : "s"} in total beyond the always-on ones.`,
  };
}

export type Headline = { tone: "good" | "warn" | "neutral"; title: string; detail: string; breakEven: string };

const dollars = (v: number | null) => (v === null ? "n/a" : `$${v.toFixed(4)}`);

/** The one-sentence result, in the same words on the page and in the exports. It says "more" as plainly as "less". */
export function headline(cmp: Compare): Headline | null {
  if (cmp.turns < 1) return null;
  const p = cmp.cost_delta_pct;
  const title =
    p === null ? "Cost comparison unavailable" : p < 0 ? `${Math.abs(p).toFixed(1)}% cheaper with the harness` : p > 0 ? `${p.toFixed(1)}% more expensive with the harness` : "Same cost with and without the harness";
  const early = cmp.complete ? "" : ` Compared the first ${cmp.turns} of ${cmp.planned} messages: a side stopped early.`;
  const detail = `${dollars(cmp.with.cost_usd)} with vs ${dollars(cmp.without.cost_usd)} without, over ${cmp.turns} message${cmp.turns === 1 ? "" : "s"}.${early}`;
  const k = cmp.cheaper_from_turn;
  const breakEven =
    p === null ? "" : k === null ? "The harness did not catch up within these messages." : k === 1 ? "Cheaper from the first message." : `It cost more at first and was cheaper from message ${k}.`;
  return { tone: p === null || p === 0 ? "neutral" : p < 0 ? "good" : "warn", title, detail, breakEven };
}
