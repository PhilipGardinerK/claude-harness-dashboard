import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as checkLesson from "@/app/api/lessons/check/route";
import * as proposeLesson from "@/app/api/lessons/propose/route";
import * as lessons from "@/app/api/lessons/route";
import * as preview from "@/app/api/preview/route";
import * as runsIndex from "@/app/api/runs/route";
import * as runOne from "@/app/api/runs/[id]/route";
import { resetRunner } from "@/lib/runs/runner";
import { getToken } from "@/lib/security";
import type { Run } from "@/lib/types";
import { HttpError, parseLessonInput } from "@/lib/validate";
import { setupEnv, sleep, snapshot, stubCalls, type TestEnv } from "./helpers";

const BASE = "http://127.0.0.1:8765";
const GOOD = "When a monorepo build is slow, enable the incremental build cache before changing anything else.";
let env: TestEnv;
beforeEach(() => {
  env = setupEnv();
  resetRunner();
});
afterEach(() => {
  resetRunner();
  env.cleanup();
});

type Opts = { body?: unknown; raw?: string; token?: boolean | string; origin?: string; host?: string };
function post(p: string, o: Opts = {}) {
  const headers: Record<string, string> = { host: o.host ?? "127.0.0.1:8765", "content-type": "application/json" };
  if (o.token === undefined || o.token === true) headers["x-dashboard-token"] = getToken();
  else if (typeof o.token === "string") headers["x-dashboard-token"] = o.token;
  if (o.origin) headers.origin = o.origin;
  return new Request(BASE + p, { method: "POST", headers, body: o.raw ?? JSON.stringify(o.body ?? {}) });
}
const get = (p: string) => new Request(BASE + p, { headers: { host: "127.0.0.1:8765" } });
const json = async (r: Response) => (await r.json()) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const ctx = (id: string) => ({ params: Promise.resolve({ id }) }) as never;
const inbox = () => fs.readdirSync(path.join(env.home, "inbox")).sort();
const learned = () => fs.readdirSync(path.join(env.home, "learnings")).sort();

describe("what a lesson from the page may look like", () => {
  it("accepts a normal lesson and tidies it", () => {
    expect(parseLessonInput({ text: `  ${GOOD}\n `, stack: " Node, pnpm,node ", kind: "convention" })).toEqual({ text: GOOD, stack: ["node", "pnpm"], kind: "convention" });
    expect(parseLessonInput({ text: GOOD }).kind).toBe("technique");
    expect(parseLessonInput({ text: GOOD, stack: ["node"] }).stack).toEqual(["node"]);
  });
  it("says what is wrong instead of dropping it quietly", () => {
    const bad = (body: Record<string, unknown>) => {
      try {
        parseLessonInput(body);
      } catch (e) {
        expect(e).toBeInstanceOf(HttpError);
        expect((e as HttpError).status).toBe(400);
        return (e as HttpError).message;
      }
      throw new Error("was accepted");
    };
    expect(bad({})).toContain("write the lesson");
    expect(bad({ text: "x".repeat(401) })).toContain("at most 400");
    expect(bad({ text: GOOD, stack: ["node", "../etc"] })).toContain("not a valid tag");
    expect(bad({ text: GOOD, stack: "a,b,c,d,e,f,g" })).toContain("at most 6");
    expect(bad({ text: GOOD, kind: "constructor" })).toContain("kind must be one of");
    expect(bad({ text: GOOD, kind: 5 })).toContain("kind must be one of");
    expect(bad({ text: 42 })).toContain("write the lesson");
  });
});

describe("checking a lesson", () => {
  it("asks the harness and saves nothing", async () => {
    const before = snapshot(env.home);
    const ok = await json(await checkLesson.POST(post("/api/lessons/check", { body: { text: GOOD, stack: ["node"] } })));
    expect(ok).toMatchObject({ ok: true, tags: ["node"] });
    const no = await json(await checkLesson.POST(post("/api/lessons/check", { body: { text: "Fix the Initech build by clearing the cache first.", stack: ["node"] } })));
    expect(no.ok).toBe(false);
    expect(no.message).toContain("not generic");
    expect(snapshot(env.home)).toEqual(before);
  });
  it("needs the token and our own origin, like everything that changes state", async () => {
    for (const token of [false, "wrong"] as const) expect((await checkLesson.POST(post("/x", { body: { text: GOOD }, token }))).status).toBe(403);
    expect((await checkLesson.POST(post("/x", { body: { text: GOOD }, origin: "http://evil.example.com" }))).status).toBe(403);
    expect((await checkLesson.POST(post("/x", { body: { text: GOOD }, host: "evil.example.com" }))).status).toBe(403);
  });
});

describe("adding a lesson", () => {
  it("queues it for review and never approves it", async () => {
    const learnedBefore = snapshot(path.join(env.home, "learnings"));
    const res = await proposeLesson.POST(post("/api/lessons/propose", { body: { text: GOOD, stack: ["Node", "pnpm"], kind: "convention" } }));
    expect(res.status).toBe(200);
    const made = await json(res);
    expect(made.id).toMatch(/^L-\d{8}-\d{3}$/);
    expect(inbox()).toContain(`${made.id}.json`);
    const stored = JSON.parse(fs.readFileSync(path.join(env.home, "inbox", `${made.id}.json`), "utf8"));
    expect(stored).toMatchObject({ status: "proposed", kind: "convention", stack: ["node", "pnpm"], source: "explicit" });
    expect(stored.approved).toBeUndefined();
    expect(snapshot(path.join(env.home, "learnings"))).toEqual(learnedBefore); // nothing became active
    const listed = (await json(await lessons.GET(get("/api/lessons")))).lessons.find((l: { id: string }) => l.id === made.id);
    expect(listed.status).toBe("waiting");
  });

  it("cannot be talked into approving, whatever the page sends", async () => {
    const before = learned();
    const res = await proposeLesson.POST(
      post("/api/lessons/propose", { body: { text: GOOD, stack: ["node"], status: "approved", approved: "2026-01-01T00:00:00Z", approve: true, scope: "project", source: "suggested", id: "L-20260101-001" } }),
    );
    const made = await json(res);
    expect(learned()).toEqual(before);
    const stored = JSON.parse(fs.readFileSync(path.join(env.home, "inbox", `${made.id}.json`), "utf8"));
    expect(stored).toMatchObject({ status: "proposed", scope: "personal", source: "explicit" });
    expect(stored.id).not.toBe("L-20260101-001");
    expect(stored.approved).toBeUndefined();
  });

  it("does not put the lesson in the audit log", async () => {
    await proposeLesson.POST(post("/api/lessons/propose", { body: { text: GOOD, stack: ["node"] } }));
    const audit = fs.readFileSync(path.join(env.home, "audit.log"), "utf8");
    expect(audit).toContain("learning_proposed");
    expect(audit).not.toContain("incremental");
  });

  it("refuses what is not generic and writes nothing at all", async () => {
    const before = snapshot(env.home);
    for (const text of [
      "Fix the Initech build by clearing the cache first.",
      `Use the token ghp_${"a".repeat(40)} for the package install step in CI.`,
      "ok",
      "Use pnpm --filter to run one workspace's tests, otherwise it runs every workspace.",
    ]) {
      const res = await proposeLesson.POST(post("/api/lessons/propose", { body: { text, stack: ["node"] } }));
      const body = await json(res);
      expect(res.status, text).toBe(422);
      expect(body.refused, text).toBe(true);
      expect(typeof body.error).toBe("string");
    }
    expect(snapshot(env.home)).toEqual(before); // not the inbox, not the registry, not the audit log
  });

  it("is refused while the harness is halted or frozen", async () => {
    fs.writeFileSync(path.join(env.home, "FREEZE"), "");
    let before = snapshot(env.home);
    let res = await proposeLesson.POST(post("/api/lessons/propose", { body: { text: GOOD, stack: ["node"] } }));
    expect([res.status, (await json(res)).refused]).toEqual([422, true]);
    expect(snapshot(env.home)).toEqual(before);

    fs.unlinkSync(path.join(env.home, "FREEZE"));
    fs.writeFileSync(path.join(env.home, "KILL"), JSON.stringify({ reason: "drill" }));
    before = snapshot(env.home);
    res = await proposeLesson.POST(post("/api/lessons/propose", { body: { text: GOOD, stack: ["node"] } }));
    const body = await json(res);
    expect([res.status, body.refused]).toEqual([422, true]);
    expect(body.error).toContain("halted");
    expect(snapshot(env.home)).toEqual(before);
  });

  it("rejects malformed requests before the harness is asked", async () => {
    const before = snapshot(env.home);
    const status = async (o: Opts) => (await proposeLesson.POST(post("/api/lessons/propose", o))).status;
    expect(await status({ raw: "{nope" })).toBe(400);
    expect(await status({ raw: "[1]" })).toBe(400);
    expect(await status({ raw: "x".repeat(200_000) })).toBe(400);
    expect(await status({ body: { text: GOOD, stack: ["node", "--help"] } })).toBe(400);
    expect(await status({ body: { text: GOOD, kind: "--stack" } })).toBe(400);
    expect(await status({ body: { text: "x".repeat(401) } })).toBe(400);
    expect(snapshot(env.home)).toEqual(before);
  });

  it("needs the token and our own origin", async () => {
    const before = snapshot(env.home);
    for (const token of [false, "", "wrong", getToken().slice(1)] as const) {
      expect((await proposeLesson.POST(post("/x", { body: { text: GOOD }, token }))).status).toBe(403);
    }
    expect((await proposeLesson.POST(post("/x", { body: { text: GOOD }, origin: "http://evil.example.com" }))).status).toBe(403);
    expect((await proposeLesson.POST(post("/x", { body: { text: GOOD }, host: "evil.example.com" }))).status).toBe(403);
    expect(snapshot(env.home)).toEqual(before);
  });

  it("keeps the lesson out of what the harness injects until it is approved", async () => {
    const made = await json(await proposeLesson.POST(post("/api/lessons/propose", { body: { text: GOOD, stack: ["node"] } })));
    const prev = await json(await preview.GET(get("/api/preview?stack=node")));
    expect(prev.digest).not.toContain(made.id);
    expect(prev.waiting.map((w: { id: string }) => w.id)).toContain(made.id);
  });
});

async function waitRun(id: string): Promise<Run> {
  for (let i = 0; i < 300; i++) {
    const r = (await json(await runOne.GET(get(`/api/runs/${id}`), ctx(id)))) as unknown as Run;
    if (r.status !== "running") return r;
    await sleep(50);
  }
  throw new Error("did not finish");
}
const startRun = (over: Record<string, unknown> = {}) =>
  runsIndex.POST(post("/api/runs", { body: { prompt: "How do I run one package's tests?", project_id: "p_abc123", stack: ["node", "pnpm"], ...over } }));

describe("trying a lesson before it is approved", () => {
  it("adds only the lessons you ticked, only if they are really waiting, and says so", async () => {
    const res = await startRun({ include: ["L-20261029-008", "L-20261029-003", "L-20990101-999", "../x"] });
    const run = await waitRun((await json(res)).id);
    expect(run.trial_ids).toEqual(["L-20261029-008"]);
    expect(run.lesson_ids).not.toContain("L-20261029-008");
    expect(run.lesson_ids).toEqual(["L-20261029-001", "L-20261029-002", "L-20261029-005", "L-20261029-007"]);
    const calls = stubCalls(env.log);
    const withCall = calls.find((c) => c.args.includes("--append-system-prompt"))!;
    const injected = withCall.args[withCall.args.indexOf("--append-system-prompt") + 1];
    expect(injected).toContain("[L-20261029-008]");
    expect(injected).not.toContain("L-20990101-999"); // an id that is not waiting adds nothing to the text
    expect(injected).not.toContain("EVIL");
    expect(injected).not.toContain("[L-20261029-003]"); // approved but switched off here: not smuggled in as a "trial"
    const without = calls.find((c) => !c.args.includes("--append-system-prompt"))!;
    expect(JSON.stringify(without)).not.toContain("L-20261029-008");
  });

  it("is not added when you do not tick it", async () => {
    const run = await waitRun((await json(await startRun())).id);
    expect(run.trial_ids).toEqual([]);
    for (const c of stubCalls(env.log)) expect(JSON.stringify(c)).not.toContain("L-20261029-008");
  });

  it("lets a waiting lesson be tested when nothing is approved yet", async () => {
    for (const f of learned()) fs.unlinkSync(path.join(env.home, "learnings", f));
    const none = await startRun({ project_id: "", stack: ["node"] });
    expect(none.status).toBe(400);
    const res = await startRun({ project_id: "", stack: ["node"], include: ["L-20261029-008"] });
    expect(res.status).toBe(200);
    const run = await waitRun((await json(res)).id);
    expect([run.lesson_ids, run.trial_ids]).toEqual([[], ["L-20261029-008"]]);
  });

  it("writes nothing to the harness, even though a lesson was tried", async () => {
    const before = snapshot(env.home);
    await waitRun((await json(await startRun({ include: ["L-20261029-008"] }))).id);
    expect(snapshot(env.home)).toEqual(before);
  });
});
