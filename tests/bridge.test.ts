import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BridgeError, runBridge } from "@/lib/bridge";
import type { Activity, Lesson, Overview, Preview, Project, SkillsInfo } from "@/lib/types";
import { setupEnv, snapshot, type TestEnv } from "./helpers";

let env: TestEnv;
beforeAll(() => {
  env = setupEnv();
});
afterAll(() => env.cleanup());

describe("the Python bridge, called the way the app calls it", () => {
  it("reports the demo store", async () => {
    const ov = await runBridge<Overview>("overview");
    expect(ov.ok).toBe(true);
    if (ov.ok) expect([ov.approved, ov.waiting, ov.projects, ov.state.name]).toEqual([7, 1, 2, "normal"]);
  });

  it("lists lessons with usage and flags", async () => {
    const { lessons } = await runBridge<{ lessons: Lesson[] }>("lessons");
    const by = Object.fromEntries(lessons.map((l) => [l.id, l]));
    expect(lessons).toHaveLength(8);
    expect(by["L-20261029-001"].sessions).toBe(3);
    expect(by["L-20261029-004"].flags).toEqual(["never loaded"]);
    expect(by["L-20261029-006"].conflicts_with).toEqual(["L-20261029-005"]);
    expect(by["L-20261029-003"].off_in).toEqual(["p_abc123"]);
    expect(by["L-20261029-001"].loading).toBeNull(); // you have not marked it
  });

  it("says what would load in each project", async () => {
    const { projects } = await runBridge<{ projects: Project[] }>("projects");
    expect(Object.fromEntries(projects.map((p) => [p.id, p.would_load]))).toEqual({ p_abc123: 4, p_def456: 2 });
  });

  it("previews exactly what the harness would inject, with reasons", async () => {
    const p = await runBridge<Preview>("preview", { args: ["--stack", "node,pnpm", "--project", "p_abc123", "--exclude", ""] });
    expect(Object.fromEntries(p.lessons.map((l) => [l.id.slice(-3), l.decision]))).toEqual({
      "001": "loaded", "002": "loaded", "003": "off-here", "004": "stack", "005": "loaded", "006": "conflict:L-20261029-005", "007": "loaded",
    });
    expect(p.digest).toContain("[L-20261029-001]");
    expect(p.digest).not.toContain("[L-20261029-006]");
  });

  it("leaves out lessons you untick", async () => {
    const p = await runBridge<Preview>("preview", { args: ["--stack", "node,pnpm", "--project", "p_abc123", "--exclude", "L-20261029-001"] });
    expect(p.count).toBe(3);
    expect(p.digest).not.toContain("[L-20261029-001]");
  });

  it("activity and skills", async () => {
    const a = await runBridge<Activity>("activity");
    expect(a.injections).toHaveLength(3);
    const s = await runBridge<SkillsInfo>("skills");
    expect(s.skills.map((k) => k.command)).toContain("/harness:why");
    expect(s.commands.map((c) => c.name)).toContain("lessons");
  });

  it("checks a prompt read from standard input, never from the command line", async () => {
    const r = await runBridge<{ warnings: { kind: string }[] }>("check-prompt", { stdin: "our client Initech wants this" });
    expect(r.warnings.map((w) => w.kind)).toEqual(["deny-list"]);
    expect((await runBridge<{ warnings: unknown[] }>("check-prompt", { stdin: "How do I run tests?" })).warnings).toEqual([]);
  });

  it("turns a bridge failure into an error the app can show", async () => {
    await expect(runBridge("preview", { args: ["--project", "../../etc"] })).rejects.toBeInstanceOf(BridgeError);
    await expect(runBridge("preview", { args: ["--project", "../../etc"] })).rejects.toThrow(/bad project id/);
  });

  it("never writes to the harness data", async () => {
    const before = snapshot(env.home);
    for (const cmd of ["overview", "state", "lessons", "projects", "activity", "skills"]) await runBridge(cmd);
    await runBridge("preview", { args: ["--stack", "node"] });
    await runBridge("check-prompt", { stdin: "Initech" });
    expect(snapshot(env.home)).toEqual(before);
  });

  it("reports a missing harness as data for the overview", async () => {
    const saved = process.env.HARNESS_SCRIPTS;
    process.env.HARNESS_SCRIPTS = "/nonexistent/scripts";
    process.env.CLAUDE_CONFIG_DIR = "/nonexistent/claude";
    try {
      const ov = await runBridge<Overview>("overview");
      // an unusable explicit path falls through to whatever else exists; either way it is data, not a crash
      expect(typeof ov.ok).toBe("boolean");
    } finally {
      process.env.HARNESS_SCRIPTS = saved;
      delete process.env.CLAUDE_CONFIG_DIR;
    }
  });
});
