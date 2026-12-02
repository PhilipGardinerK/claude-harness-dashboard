import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getRunner, resetRunner } from "@/lib/runs/runner";
import type { Run } from "@/lib/types";
import { HttpError } from "@/lib/validate";
import { setupEnv, sleep, stubCalls, type TestEnv } from "./helpers";

const DIGEST = "Harness: approved lessons.\n- [L-1] Put time in front of pnpm commands.";
let env: TestEnv;
beforeEach(() => {
  env = setupEnv();
  resetRunner();
});
afterEach(() => {
  resetRunner();
  env.cleanup();
});

async function go(prompt = "How do I run tests?", over: Record<string, unknown> = {}): Promise<Run> {
  const runner = getRunner();
  const id = await runner.start({ prompt, digest: DIGEST, lessonIds: ["L-1"], stack: ["node"], ...over });
  for (let i = 0; i < 300; i++) {
    const run = await runner.store.get(id);
    if (run && run.status !== "running") return run;
    await sleep(50);
  }
  throw new Error("run did not finish");
}

describe("a comparison", () => {
  it("runs both sides, differing only by the lessons", async () => {
    const run = await go();
    expect(run.status).toBe("done");
    expect([run.with.status, run.without.status]).toEqual(["done", "done"]);
    expect(run.with.text.startsWith("WITH:")).toBe(true);
    expect(run.without.text.startsWith("WITHOUT:")).toBe(true);
    const calls = stubCalls(env.log);
    expect(calls).toHaveLength(2);
    const withCall = calls.find((c) => c.args.includes("--append-system-prompt"))!;
    const withoutCall = calls.find((c) => !c.args.includes("--append-system-prompt"))!;
    expect(withCall.args[withCall.args.indexOf("--append-system-prompt") + 1]).toBe(DIGEST);
    const strip = (a: string[]) => a.filter((x, i) => x !== "--append-system-prompt" && a[i - 1] !== "--append-system-prompt");
    expect(strip(withCall.args)).toEqual(strip(withoutCall.args)); // nothing else differs
    expect(withCall.prompt).toBe("How do I run tests?");
    expect(withoutCall.prompt).toBe(withCall.prompt);
  });

  it("switches the real harness off for both, in a throwaway folder that is removed", async () => {
    process.env.HARNESS_ENABLED = "1";
    try {
      await go();
    } finally {
      delete process.env.HARNESS_ENABLED;
    }
    const calls = stubCalls(env.log);
    for (const c of calls) {
      expect(c.harness_kill).toBe("1");
      expect(c.harness_other).toEqual([]);
      expect(path.basename(c.cwd).startsWith("harness-dash-")).toBe(true);
      expect(fs.existsSync(c.cwd)).toBe(false);
    }
    expect(calls[0].cwd).not.toBe(calls[1].cwd);
  });

  it("captures numbers", async () => {
    const run = await go();
    expect(run.with.cost_usd).toBe(0.0123);
    expect(run.without.tokens).toEqual({ input: 40, output: 30 });
    expect(run.with.duration_s).not.toBeNull();
  });

  it("runs both at once", async () => {
    process.env.STUB_MODE = "slow";
    const id = await getRunner().start({ prompt: "p", digest: DIGEST });
    await sleep(1200);
    expect(stubCalls(env.log)).toHaveLength(2);
    expect(getRunner().cancel(id)).toBe(true);
  });

  it("saves, or keeps only in memory when asked", async () => {
    const saved = await go();
    const unsaved = await go("again", { save: false });
    expect(fs.existsSync(path.join(env.runs, `${saved.id}.json`))).toBe(true);
    expect(fs.existsSync(path.join(env.runs, `${unsaved.id}.json`))).toBe(false);
  });
});

describe("when things go wrong", () => {
  it("reports a failing claude", async () => {
    process.env.STUB_MODE = "error";
    const run = await go();
    for (const side of [run.with, run.without]) {
      expect(side.status).toBe("error");
      expect(side.error).toContain("boom");
      expect(side.returncode).toBe(1);
    }
  });
  it("treats an API error inside a clean exit as an error", async () => {
    process.env.STUB_MODE = "apierror";
    const run = await go();
    expect(run.with.status).toBe("error");
    expect(run.with.error).toContain("credit balance");
  });
  it("keeps garbage output as the answer", async () => {
    process.env.STUB_MODE = "garbage";
    const run = await go();
    expect(run.with.status).toBe("done");
    expect(run.with.text).toContain("not json");
  });
  it("times out and kills the run", async () => {
    process.env.STUB_MODE = "slow";
    process.env.DASHBOARD_TIMEOUT_S = "1";
    const began = Date.now();
    const run = await go();
    expect(run.with.status).toBe("timeout");
    expect(run.with.error).toContain("1 seconds");
    expect(Date.now() - began).toBeLessThan(12_000);
  });
  it("cancels", async () => {
    process.env.STUB_MODE = "slow";
    const runner = getRunner();
    const id = await runner.start({ prompt: "p", digest: DIGEST });
    await sleep(700);
    expect(runner.cancel(id)).toBe(true);
    for (let i = 0; i < 200 && (await runner.store.get(id))?.status === "running"; i++) await sleep(50);
    const run = (await runner.store.get(id))!;
    expect([run.status, run.with.status]).toEqual(["cancelled", "cancelled"]);
    expect(runner.cancel(id)).toBe(false);
    expect(runner.cancel("r_00000000")).toBe(false);
  });
  it("records a side that cannot start, instead of throwing", async () => {
    const saved = process.env.TMPDIR;
    process.env.TMPDIR = "/nonexistent/tmp";
    try {
      const run = await go();
      expect(run.status).toBe("done");
      for (const side of [run.with, run.without]) {
        expect(side.status).toBe("error");
        expect(side.error).toContain("could not run this side");
      }
      expect(stubCalls(env.log)).toEqual([]);
    } finally {
      if (saved === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = saved;
    }
  });
  it("survives a failed save at the end of a comparison (the runs path became a file)", async () => {
    const unhandled: unknown[] = [];
    const on = (e: unknown) => unhandled.push(e);
    process.on("unhandledRejection", on);
    try {
      process.env.STUB_MODE = "slow";
      const runner = getRunner();
      const id = await runner.start({ prompt: "p", digest: DIGEST });
      await sleep(500);
      fs.rmSync(env.runs, { recursive: true, force: true });
      fs.writeFileSync(env.runs, "not a folder"); // now every save fails, deterministically
      runner.cancel(id);
      await sleep(800);
      expect((await runner.store.get(id))?.status).toBe("cancelled");
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", on);
    }
  });
  it("allows only one comparison at a time", async () => {
    process.env.STUB_MODE = "slow";
    const runner = getRunner();
    const id = await runner.start({ prompt: "p", digest: DIGEST });
    await expect(runner.start({ prompt: "again", digest: DIGEST })).rejects.toThrow(/already running/);
    runner.cancel(id);
  });
  it("reports a missing claude before starting anything", async () => {
    process.env.DASHBOARD_CLAUDE = "/nonexistent/claude";
    await expect(getRunner().start({ prompt: "p", digest: DIGEST })).rejects.toThrow(/`claude` command was not found/);
    expect(stubCalls(env.log)).toEqual([]);
  });
});

describe("validation", () => {
  const bad = (over: Record<string, unknown>) => expect(getRunner().start({ prompt: "p", digest: DIGEST, ...over })).rejects.toBeInstanceOf(HttpError);
  it("checks every input and starts nothing", async () => {
    await bad({ prompt: "" });
    await bad({ prompt: "   " });
    await bad({ prompt: "x".repeat(20_001) });
    await bad({ digest: "" });
    await bad({ model: "bad model; rm -rf /" });
    await bad({ model: "x".repeat(80) });
    await bad({ budget: 0 });
    await bad({ budget: 99 });
    await bad({ budget: "free" as unknown as number });
    expect(stubCalls(env.log)).toEqual([]);
  });
  it("accepts ordinary model names", async () => {
    for (const m of ["sonnet", "claude-sonnet-5-5", "opus[1m]"]) {
      const run = await go("p", { model: m });
      expect(run.status).toBe("done");
    }
  });
  it("rates, with a bounded note", async () => {
    const run = await go();
    const runner = getRunner();
    for (const good of ["with", "without", "same", null]) expect(await runner.rate(run.id, good, "note")).toBe(true);
    await expect(runner.rate(run.id, "maybe")).rejects.toBeInstanceOf(HttpError);
    expect(await runner.rate("r_00000000", "with")).toBe(false);
    await runner.rate(run.id, "with", "x".repeat(5000));
    expect((await runner.store.get(run.id))!.note).toHaveLength(1000);
  });
});
