import { describe, expect, it } from "vitest";
import { runToMarkdown } from "@/lib/export-markdown";
import { ago, decisionText, money } from "@/lib/format";
import type { Run, RunSide } from "@/lib/types";
import { TAG, parseLessonIds, parseProjectId, parseTags, HttpError } from "@/lib/validate";

describe("format", () => {
  it("says how long ago", () => {
    const now = Date.parse("2026-10-30T12:00:00Z");
    expect(ago("2026-10-30T11:59:30Z", now)).toBe("just now");
    expect(ago("2026-10-30T11:30:00Z", now)).toBe("30 min ago");
    expect(ago("2026-10-30T09:00:00Z", now)).toBe("3 h ago");
    expect(ago("2026-10-20T12:00:00Z", now)).toBe("10 days ago");
    expect(ago(null)).toBe("never");
    expect(ago("not a date")).toBe("not a date");
  });
  it("formats money and decisions", () => {
    expect(money(0.0123)).toBe("$0.0123");
    expect(money(null)).toBe("n/a");
    expect(decisionText("off-here")).toBe("switched off for this project");
    expect(decisionText("conflict:L-20261029-005")).toBe("skipped: contradicts L-20261029-005");
    expect(decisionText("brand-new")).toBe("brand-new");
    expect(decisionText(undefined)).toBe("");
  });
});

describe("validation", () => {
  it("keeps only well-formed tags and lesson ids, without duplicates", () => {
    expect(parseTags("Node, pnpm;rm, ,PNPM, a b")).toEqual(["node", "pnpm"]);
    expect(parseTags(["node", "../x", "A B"])).toEqual(["node"]);
    expect(parseTags(null)).toEqual([]);
    expect(parseLessonIds("L-20261029-001,junk,../x,L-20261029-002")).toEqual(["L-20261029-001", "L-20261029-002"]);
    expect(TAG.test("c++")).toBe(true);
  });
  it("accepts an empty project and refuses a malformed one", () => {
    expect(parseProjectId("")).toBe("");
    expect(parseProjectId("p_abc123")).toBe("p_abc123");
    expect(() => parseProjectId("../../etc")).toThrow(HttpError);
    expect(() => parseProjectId("p_ABC123")).toThrow(HttpError);
  });
});

describe("markdown export", () => {
  const side = (text: string): RunSide => ({ status: "done", text, error: "", duration_s: 2.8, cost_usd: 0.01, turns: 1, tokens: null, returncode: 0 });
  const run = { prompt: "How?", lesson_ids: ["L-1"], with: side("with answer"), without: { ...side(""), error: "boom" }, rating: "with", note: "clearer" } as Run;
  it("includes both answers, errors and the verdict", () => {
    const md = runToMarkdown(run);
    for (const part of ["How?", "L-1", "with answer", "_Error: boom_", "**Verdict:** with — clearer", "## With harness", "## Without harness"]) expect(md).toContain(part);
  });
  it("copes with no lessons and no verdict", () => {
    const md = runToMarkdown({ ...run, lesson_ids: [], rating: null });
    expect(md).toContain("none");
    expect(md).not.toContain("Verdict");
  });
});
