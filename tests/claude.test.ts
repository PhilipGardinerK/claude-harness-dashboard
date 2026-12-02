import { describe, expect, it } from "vitest";
import { buildArgs, childEnv, parseOutput } from "@/lib/runs/claude";

const DIGEST = "Harness: approved lessons.\n- [L-1] Put time in front of pnpm commands.";

describe("buildArgs", () => {
  it("makes both sides text-only, unsaved and capped", () => {
    for (const digest of [undefined, DIGEST]) {
      const a = buildArgs({ digest, budget: 0.5 });
      expect(a.slice(0, 3)).toEqual(["-p", "--output-format", "json"]);
      expect(a[a.indexOf("--tools") + 1]).toBe(""); // no tools at all
      expect(a).toContain("--no-session-persistence");
      expect(a[a.indexOf("--max-budget-usd") + 1]).toBe("0.50");
    }
  });
  it("gives only the with side the lessons, and the model only when asked", () => {
    expect(buildArgs({ budget: 1 })).not.toContain("--append-system-prompt");
    expect(buildArgs({ budget: 1 })).not.toContain("--model");
    const a = buildArgs({ digest: DIGEST, model: "sonnet", budget: 1 });
    expect(a[a.indexOf("--append-system-prompt") + 1]).toBe(DIGEST);
    expect(a[a.indexOf("--model") + 1]).toBe("sonnet");
  });
  it("never puts the prompt on the command line", () => {
    expect(buildArgs({ digest: DIGEST, budget: 1 }).join(" ")).not.toContain("SECRET PROMPT");
  });
});

describe("childEnv", () => {
  it("switches the real harness off and inherits none of its other settings", () => {
    const env = childEnv({ HARNESS_ENABLED: "1", HARNESS_DEPTH: "2", HARNESS_KILL: "0", KEEP_ME: "yes", HOME: "/h" } as unknown as NodeJS.ProcessEnv);
    expect(env.HARNESS_KILL).toBe("1");
    expect(env.HARNESS_ENABLED).toBeUndefined();
    expect(env.HARNESS_DEPTH).toBeUndefined();
    expect(env.KEEP_ME).toBe("yes");
    expect(env.HOME).toBe("/h");
  });
});

describe("parseOutput", () => {
  it("reads a normal result", () => {
    const r = parseOutput(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "hi", total_cost_usd: 0.02, num_turns: 1, usage: { input_tokens: 3, output_tokens: 4 } }));
    expect(r).toMatchObject({ text: "hi", cost_usd: 0.02, turns: 1, is_error: false, tokens: { input: 3, output: 4 } });
  });
  it("recognises an error result inside a clean exit", () => {
    const r = parseOutput(JSON.stringify({ type: "result", subtype: "error_during_execution", is_error: true, result: "no credit" }));
    expect(r.is_error).toBe(true);
    expect(r.detail).toBe("no credit");
  });
  it("uses the last result object of a stream", () => {
    expect(parseOutput(JSON.stringify([{ type: "system" }, { type: "result", result: "answer", is_error: false }])).text).toBe("answer");
  });
  it("keeps non-JSON output as the answer text", () => {
    expect(parseOutput("plain words").text).toBe("plain words");
    expect(parseOutput("").text).toBe("");
    expect(parseOutput(null).text).toBe("");
    expect(parseOutput("[1, 2]").text).toBe("");
    expect(parseOutput("42").text).toBe("42");
  });
  it("never throws on odd field types", () => {
    const r = parseOutput(JSON.stringify({ result: 5, usage: "x", total_cost_usd: "free", num_turns: null }));
    expect(r).toMatchObject({ text: "", cost_usd: null, turns: null, tokens: null });
  });
});
