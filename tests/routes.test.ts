import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as activity from "@/app/api/activity/route";
import * as checkPrompt from "@/app/api/check-prompt/route";
import * as lessons from "@/app/api/lessons/route";
import * as overview from "@/app/api/overview/route";
import * as preview from "@/app/api/preview/route";
import * as projects from "@/app/api/projects/route";
import * as runsIndex from "@/app/api/runs/route";
import * as runCancel from "@/app/api/runs/[id]/cancel/route";
import * as runOne from "@/app/api/runs/[id]/route";
import * as runRate from "@/app/api/runs/[id]/rate/route";
import * as skills from "@/app/api/skills/route";
import { resetRunner } from "@/lib/runs/runner";
import { getToken } from "@/lib/security";
import type { Run } from "@/lib/types";
import { setupEnv, sleep, snapshot, stubCalls, type TestEnv } from "./helpers";

const BASE = "http://127.0.0.1:8765";
let env: TestEnv;
beforeEach(() => {
  env = setupEnv();
  resetRunner();
});
afterEach(() => {
  resetRunner();
  env.cleanup();
});

type Opts = { method?: string; body?: unknown; token?: boolean | string; host?: string; origin?: string; raw?: string };
function request(path: string, o: Opts = {}) {
  const headers: Record<string, string> = { host: o.host ?? "127.0.0.1:8765" };
  if (o.token === true) headers["x-dashboard-token"] = getToken();
  else if (typeof o.token === "string") headers["x-dashboard-token"] = o.token;
  if (o.origin) headers.origin = o.origin;
  const hasBody = o.raw !== undefined || o.body !== undefined;
  if (hasBody) headers["content-type"] = "application/json";
  return new Request(BASE + path, { method: o.method ?? "GET", headers, body: o.raw ?? (o.body !== undefined ? JSON.stringify(o.body) : undefined) });
}
const json = async (r: Response) => (await r.json()) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const ctx = (id: string) => ({ params: Promise.resolve({ id }) }) as never;
const GOOD = { prompt: "How do I run one package's tests?", project_id: "p_abc123", stack: ["node", "pnpm"] };

async function start(over: Record<string, unknown> = {}) {
  const res = await runsIndex.POST(request("/api/runs", { method: "POST", body: { ...GOOD, ...over }, token: true }));
  return { res, body: await json(res) };
}
async function waitRun(id: string): Promise<Run> {
  for (let i = 0; i < 300; i++) {
    const r = (await json(await runOne.GET(request(`/api/runs/${id}`), ctx(id)))) as unknown as Run;
    if (r.status !== "running") return r;
    await sleep(50);
  }
  throw new Error("did not finish");
}

describe("reading", () => {
  it("answers each read endpoint", async () => {
    const ov = await json(await overview.GET(request("/api/overview")));
    expect([ov.approved, ov.waiting]).toEqual([7, 1]);
    expect(ov.dashboard.claude).toBe(env.stub);
    expect((await json(await lessons.GET(request("/api/lessons")))).lessons).toHaveLength(8);
    expect((await json(await projects.GET(request("/api/projects")))).projects).toHaveLength(2);
    expect((await json(await activity.GET(request("/api/activity")))).injections).toHaveLength(3);
    const sk = await json(await skills.GET(request("/api/skills")));
    expect(sk.skills.length && sk.commands.length).toBeTruthy();
  });

  it("previews with validated parameters", async () => {
    const ok = await json(await preview.GET(request("/api/preview?project=p_abc123&stack=node,pnpm")));
    expect(ok.count).toBe(4);
    const ex = await json(await preview.GET(request("/api/preview?project=p_abc123&stack=node,pnpm&exclude=L-20261029-001,junk,../x")));
    expect(ex.count).toBe(3);
    expect((await preview.GET(request("/api/preview?project=bad"))).status).toBe(400);
    expect((await preview.GET(request("/api/preview?project=../../etc"))).status).toBe(400);
    expect((await json(await preview.GET(request("/api/preview?stack=node;rm,%20,PNPM")))).stack).toEqual(["pnpm"]);
  });

  it("checks a prompt (advice only)", async () => {
    const r = await json(await checkPrompt.POST(request("/api/check-prompt", { method: "POST", body: { prompt: "Initech and ghp_" + "a".repeat(36) }, token: true })));
    expect(r.warnings.map((w: { kind: string }) => w.kind).sort()).toEqual(["deny-list", "secret"]);
  });
});

describe("the guard on every route", () => {
  it("refuses a wrong Host on reads", async () => {
    for (const h of [overview, lessons, projects, activity, skills, preview, runsIndex]) {
      expect((await h.GET(request("/x", { host: "evil.example.com" }))).status).toBe(403);
    }
    expect((await runOne.GET(request("/x", { host: "evil.example.com" }), ctx("r_00000000"))).status).toBe(403);
  });
  it("refuses changes without the token or from a foreign Origin", async () => {
    for (const token of [false, "", "wrong", getToken().slice(1)]) {
      expect((await runsIndex.POST(request("/api/runs", { method: "POST", body: GOOD, token }))).status, String(token)).toBe(403);
    }
    expect((await checkPrompt.POST(request("/x", { method: "POST", body: {}, token: false }))).status).toBe(403);
    expect((await runOne.DELETE(request("/x", { method: "DELETE", token: false }), ctx("r_00000000"))).status).toBe(403);
    expect((await runCancel.POST(request("/x", { method: "POST", token: false }), ctx("r_00000000"))).status).toBe(403);
    expect((await runRate.POST(request("/x", { method: "POST", body: {}, token: false }), ctx("r_00000000"))).status).toBe(403);
    expect((await runsIndex.POST(request("/api/runs", { method: "POST", body: GOOD, token: true, origin: "http://evil.example.com" }))).status).toBe(403);
    expect(stubCalls(env.log)).toEqual([]); // and nothing ran
  });
  it("checks bodies", async () => {
    const bad = async (raw: string) => (await runsIndex.POST(request("/api/runs", { method: "POST", raw, token: true }))).status;
    expect(await bad("{not json")).toBe(400);
    expect(await bad("[1,2]")).toBe(400);
    expect(await bad("x".repeat(200_000))).toBe(400);
  });
  it("sends a bland message, never internals, when something unexpected breaks", async () => {
    const runner = (await import("@/lib/runs/runner")).getRunner();
    runner.store.list = async () => {
      throw new Error("secret internals at /Users/someone/project/src/x.ts:12");
    };
    const res = await runsIndex.GET(request("/api/runs"));
    expect(res.status).toBe(500);
    const text = JSON.stringify(await res.json());
    expect(text).toBe('{"error":"something went wrong"}');
    for (const leak of ["secret", "/Users", ".ts", "Error:", "at "]) expect(text).not.toContain(leak);
  });
  it("does not leak details when the bridge cannot run", async () => {
    process.env.DASHBOARD_PYTHON = "/nonexistent/python";
    try {
      const res = await lessons.GET(request("/api/lessons"));
      expect(res.status).toBe(503);
      expect((await json(res)).error).not.toMatch(/at .*\.ts|Traceback/);
    } finally {
      delete process.env.DASHBOARD_PYTHON;
    }
  });
});

describe("a comparison through the API", () => {
  it("runs end to end", async () => {
    const { res, body } = await start();
    expect(res.status).toBe(200);
    const run = await waitRun(body.id);
    expect(run.status).toBe("done");
    expect(run.with.text.startsWith("WITH:")).toBe(true);
    expect(run.lesson_ids).toEqual(["L-20261029-001", "L-20261029-002", "L-20261029-005", "L-20261029-007"]);
    expect((await json(await runsIndex.GET(request("/api/runs")))).runs[0].id).toBe(body.id);
  });

  it("lets the SERVER decide what is injected, never the page", async () => {
    const { body } = await start({ digest: "EVIL INSTRUCTIONS", append_system_prompt: "EVIL", lesson_ids: ["L-evil"] });
    await waitRun(body.id);
    for (const c of stubCalls(env.log)) expect(JSON.stringify(c)).not.toContain("EVIL");
    const withCall = stubCalls(env.log).find((c) => c.args.includes("--append-system-prompt"))!;
    expect(withCall.args[withCall.args.indexOf("--append-system-prompt") + 1]).toContain("[L-20261029-001]");
  });

  it("leaves out lessons the user unticked", async () => {
    const { body } = await start({ exclude: ["L-20261029-001", "L-20261029-002"] });
    expect((await waitRun(body.id)).lesson_ids).toEqual(["L-20261029-005", "L-20261029-007"]);
  });

  it("rejects bad requests without running anything", async () => {
    for (const over of [{ prompt: "" }, { project_id: "nope" }, { model: "bad model!" }, { budget: 50 }, { budget: "x" }]) {
      expect((await start(over)).res.status, JSON.stringify(over)).toBe(400);
    }
    const none = await start({ stack: ["cobol"], project_id: "", exclude: ["L-20261029-007"] });
    expect(none.res.status).toBe(400);
    expect(none.body.error).toContain("no lessons to add");
    expect(stubCalls(env.log)).toEqual([]);
  });

  it("is switched off while the harness is halted, but not while frozen", async () => {
    fs.writeFileSync(`${env.home}/KILL`, JSON.stringify({ reason: "drill" }));
    const halted = await start();
    expect(halted.res.status).toBe(409);
    expect(halted.body.error).toMatch(/halted.*drill/);
    expect(stubCalls(env.log)).toEqual([]);
    fs.unlinkSync(`${env.home}/KILL`);
    fs.writeFileSync(`${env.home}/FREEZE`, "");
    const frozen = await start();
    expect(frozen.res.status).toBe(200);
    await waitRun(frozen.body.id);
  });

  it("refuses a second comparison while one runs, and can cancel", async () => {
    process.env.STUB_MODE = "slow";
    const first = await start();
    expect(first.res.status).toBe(200);
    const second = await start();
    expect([second.res.status, second.body.error]).toEqual([409, expect.stringContaining("already running")]);
    expect((await runCancel.POST(request("/x", { method: "POST", token: true, body: {} }), ctx(first.body.id))).status).toBe(200);
    expect((await waitRun(first.body.id)).status).toBe("cancelled");
    expect((await runCancel.POST(request("/x", { method: "POST", token: true, body: {} }), ctx(first.body.id))).status).toBe(404);
  });

  it("rates and deletes", async () => {
    const { body } = await start();
    await waitRun(body.id);
    const rate = (b: unknown, id = body.id) => runRate.POST(request("/x", { method: "POST", body: b, token: true }), ctx(id));
    expect((await rate({ rating: "with", note: "better" })).status).toBe(200);
    expect((await json(await runOne.GET(request("/x"), ctx(body.id)))).rating).toBe("with");
    expect((await rate({ rating: "bogus" })).status).toBe(400);
    expect((await rate({ rating: "with" }, "r_00000000")).status).toBe(404);
    expect((await runOne.DELETE(request("/x", { method: "DELETE", token: true }), ctx(body.id))).status).toBe(200);
    expect((await runOne.GET(request("/x"), ctx(body.id))).status).toBe(404);
  });

  it("does not save a run on request", async () => {
    const { body } = await start({ save: false });
    await waitRun(body.id);
    expect(fs.existsSync(env.runs) ? fs.readdirSync(env.runs).filter((f) => f.startsWith("r_")) : []).toEqual([]);
    expect((await runOne.GET(request("/x"), ctx(body.id))).status).toBe(200);
  });

  it("reports an unusable claude as a clear message", async () => {
    process.env.DASHBOARD_CLAUDE = "/nonexistent/claude";
    const r = await start();
    expect(r.res.status).toBe(409);
    expect(r.body.error).toContain("`claude` command was not found");
  });
});

describe("the harness data", () => {
  it("is left byte-for-byte untouched by a whole session", async () => {
    const before = snapshot(env.home);
    for (const [h, p] of [[overview, "/api/overview"], [lessons, "/api/lessons"], [projects, "/api/projects"], [activity, "/api/activity"], [skills, "/api/skills"], [runsIndex, "/api/runs"]] as const) {
      await h.GET(request(p));
    }
    await preview.GET(request("/api/preview?project=p_abc123&stack=node,pnpm"));
    await checkPrompt.POST(request("/x", { method: "POST", body: { prompt: "Initech" }, token: true }));
    const { body } = await start();
    await waitRun(body.id);
    await runRate.POST(request("/x", { method: "POST", body: { rating: "with" }, token: true }), ctx(body.id));
    await runOne.DELETE(request("/x", { method: "DELETE", token: true }), ctx(body.id));
    expect(snapshot(env.home)).toEqual(before);
    expect(fs.readdirSync(env.home).sort()).toEqual(["audit.log", "config.json", "inbox", "injections.log", "learnings", "registry.json"]);
  });
});
