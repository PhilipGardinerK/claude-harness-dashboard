import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as conflictsRoute from "@/app/api/conflicts/route";
import { runBridge } from "@/lib/bridge";
import { groupFindings, percent } from "@/lib/conflicts";
import type { ConflictFinding, ConflictReport } from "@/lib/types";
import { ROOT, setupEnv, snapshot, type TestEnv } from "./helpers";

let env: TestEnv;
beforeEach(() => {
  env = setupEnv();
});
afterEach(() => env.cleanup());

const side = (id: string, where: "approved" | "waiting" = "approved") => ({ id, statement: `lesson ${id}`, stack: ["node"], where });
const finding = (over: Partial<ConflictFinding> & Pick<ConflictFinding, "kind">): ConflictFinding => ({ a: side("L-1"), b: side("L-2"), tools: ["npm"], similarity: 0, acknowledged: false, ...over });
const get = (p = "/api/conflicts", host = "127.0.0.1:8765") => new Request(`http://127.0.0.1:8765${p}`, { headers: { host } });

describe("grouping what the check found", () => {
  it("sorts findings the way the harness's own report does", () => {
    const live = finding({ kind: "contradiction" });
    const waiting = finding({ kind: "contradiction", b: side("L-3", "waiting") });
    const waitingFirst = finding({ kind: "contradiction", a: side("L-4", "waiting"), b: side("L-5", "waiting") });
    const kept = finding({ kind: "contradiction", acknowledged: true });
    const dup = finding({ kind: "duplicate", similarity: 0.95 });
    const over = finding({ kind: "overlap", similarity: 0.8 });
    const g = groupFindings({ findings: [live, waiting, waitingFirst, kept, dup, over] });
    expect(g).toEqual({ live: [live], waiting: [waiting, waitingFirst], kept: [kept], duplicates: [dup], overlaps: [over] });
  });
  it("a contradiction you chose to keep is never counted as live, even between two approved lessons", () => {
    expect(groupFindings({ findings: [finding({ kind: "contradiction", acknowledged: true })] }).live).toEqual([]);
  });
  it("handles nothing, and says how alike two lessons are", () => {
    expect(groupFindings({ findings: [] })).toEqual({ live: [], waiting: [], kept: [], duplicates: [], overlaps: [] });
    expect(percent(0.876)).toBe("88% alike");
  });
});

describe("the contradiction check", () => {
  it("is the harness's own check, as data", async () => {
    const res = (await (await conflictsRoute.GET(get())).json()) as ConflictReport;
    expect([res.approved, res.waiting, res.pairs]).toEqual([7, 1, 28]);
    expect(res.ok).toBe(false);
    expect(res.live).toBe(1);
    const g = groupFindings(res);
    expect(g.live).toHaveLength(1);
    expect([g.live[0].a.id, g.live[0].b.id, g.live[0].tools]).toEqual(["L-20261029-005", "L-20261029-006", ["npm"]]);
    expect(res.limits).toContain("cannot catch every disagreement");
  });

  it("changes nothing: reading it, over and over, leaves the harness's data as it was", async () => {
    const before = snapshot(env.home);
    for (let i = 0; i < 3; i++) await conflictsRoute.GET(get());
    expect(snapshot(env.home)).toEqual(before);
  });

  it("is answered only to a loopback Host, like every other route", async () => {
    expect((await conflictsRoute.GET(get("/api/conflicts", "evil.example.com"))).status).toBe(403);
  });

  it("sees a choice to keep both, and reports it as ok without hiding the pair", async () => {
    for (const [lid, other] of [["L-20261029-005", "L-20261029-006"], ["L-20261029-006", "L-20261029-005"]]) {
      const file = path.join(env.home, "learnings", `${lid}.json`);
      const rec = JSON.parse(fs.readFileSync(file, "utf8"));
      rec.kept_both_with = [other];
      fs.writeFileSync(file, JSON.stringify(rec));
    }
    const res = (await (await conflictsRoute.GET(get())).json()) as ConflictReport;
    expect([res.ok, res.live]).toEqual([true, 0]);
    expect(groupFindings(res).kept).toHaveLength(1);
  });

  it("through the bridge, an older harness is a clear message, not a crash", async () => {
    // a copy of the harness that has no audit function at all, taken from whichever harness the bridge is using
    const real = ((await runBridge("overview")) as { scripts: string }).scripts;
    const fake = path.join(env.tmp, "old-harness");
    fs.mkdirSync(path.join(fake, "scripts"), { recursive: true });
    fs.mkdirSync(path.join(fake, ".claude-plugin"));
    fs.writeFileSync(path.join(fake, ".claude-plugin", "plugin.json"), JSON.stringify({ version: "0.8.0" }));
    for (const f of fs.readdirSync(real)) if (f.endsWith(".py")) fs.copyFileSync(path.join(real, f), path.join(fake, "scripts", f));
    const text = fs.readFileSync(path.join(fake, "scripts", "learnings.py"), "utf8").replace("def audit_conflicts", "def _removed_audit_conflicts");
    fs.writeFileSync(path.join(fake, "scripts", "learnings.py"), text);
    const saved = process.env.HARNESS_SCRIPTS;
    process.env.HARNESS_SCRIPTS = path.join(fake, "scripts");
    try {
      await expect(runBridge("conflicts")).rejects.toThrow(/0\.9\.0 or newer/);
    } finally {
      process.env.HARNESS_SCRIPTS = saved;
    }
  });
});

describe("the dialog can only read", () => {
  it("never posts, and never offers to change a lesson itself", () => {
    const src = fs.readFileSync(path.join(ROOT, "src", "components", "conflicts-dialog.tsx"), "utf8");
    expect(src).not.toMatch(/method:\s*["'](POST|DELETE)/);
    expect(src).not.toMatch(/\/api\/lessons\//);
    expect(src).toContain('"/api/conflicts"');
    // fixing a pair is a terminal command the person copies; the harness does it
    expect(src).toContain("harness review remove");
    expect(src).toContain("harness conflicts keep");
  });
});
