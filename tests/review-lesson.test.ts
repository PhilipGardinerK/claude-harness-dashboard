import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as approveRoute from "@/app/api/lessons/[id]/approve/route";
import * as rejectRoute from "@/app/api/lessons/[id]/reject/route";
import * as proposeRoute from "@/app/api/lessons/propose/route";
import * as lessonsRoute from "@/app/api/lessons/route";
import * as preview from "@/app/api/preview/route";
import * as runsIndex from "@/app/api/runs/route";
import * as runOne from "@/app/api/runs/[id]/route";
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

type Opts = { body?: unknown; token?: boolean | string; origin?: string; host?: string };
function post(p: string, o: Opts = {}) {
  const headers: Record<string, string> = { host: o.host ?? "127.0.0.1:8765", "content-type": "application/json" };
  if (o.token === undefined || o.token === true) headers["x-dashboard-token"] = getToken();
  else if (typeof o.token === "string") headers["x-dashboard-token"] = o.token;
  if (o.origin) headers.origin = o.origin;
  return new Request(BASE + p, { method: "POST", headers, body: JSON.stringify(o.body ?? {}) });
}
const get = (p: string) => new Request(BASE + p, { headers: { host: "127.0.0.1:8765" } });
const json = async (r: Response) => (await r.json()) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const ctx = (id: string) => ({ params: Promise.resolve({ id }) }) as never;
const approve = (id: string, o: Opts = {}) => approveRoute.POST(post(`/api/lessons/${id}/approve`, o), ctx(id));
const reject = (id: string, o: Opts = {}) => rejectRoute.POST(post(`/api/lessons/${id}/reject`, o), ctx(id));
const inboxFile = (id: string) => path.join(env.home, "inbox", `${id}.json`);
const learnedFile = (id: string) => path.join(env.home, "learnings", `${id}.json`);
const WAITING = "L-20261029-008"; // "Run the formatter before committing…" in the demo store

function addWaiting(id: string, statement: string, stack: string[]) {
  const rec = { schema_version: 1, id, status: "proposed", scope: "personal", kind: "technique", statement, stack, source: "explicit", origin_projects: [], sensitivity_of_origin: null, created: "2026-10-30T09:00:00Z", transfer: { helped_in: 0, misses_in: 0 } };
  fs.writeFileSync(inboxFile(id), JSON.stringify(rec));
}

describe("approving a waiting lesson", () => {
  it("moves exactly that lesson into the approved store, and the harness can then offer it", async () => {
    const other = snapshot(path.join(env.home, "learnings"));
    const res = await approve(WAITING);
    expect(res.status).toBe(200);
    expect(await json(res)).toMatchObject({ id: WAITING, status: "approved" });
    expect(fs.existsSync(inboxFile(WAITING))).toBe(false);
    expect(JSON.parse(fs.readFileSync(learnedFile(WAITING), "utf8"))).toMatchObject({ status: "approved" });
    for (const [file, sig] of Object.entries(other)) expect(snapshot(path.join(env.home, "learnings"))[file]).toBe(sig); // the rest untouched
    const listed = (await json(await lessonsRoute.GET(get("/api/lessons")))).lessons.find((l: { id: string }) => l.id === WAITING);
    expect(listed.status).toBe("approved");
    const prev = await json(await preview.GET(get("/api/preview?stack=node")));
    expect(prev.digest).toContain(`[${WAITING}]`);
  });

  it("only approves the one named, never the others waiting", async () => {
    addWaiting("L-20261030-001", "Use the incremental compiler flag when type checking a large project.", ["node"]);
    await approve("L-20261030-001");
    expect(fs.existsSync(learnedFile("L-20261030-001"))).toBe(true);
    expect(fs.existsSync(inboxFile(WAITING))).toBe(true);
    expect(fs.existsSync(learnedFile(WAITING))).toBe(false);
  });

  it("is a decision for a person: no token, no foreign origin, no odd ids, no options", async () => {
    const before = snapshot(env.home);
    for (const token of [false, "", "wrong"] as const) expect((await approve(WAITING, { token })).status).toBe(403);
    expect((await approve(WAITING, { origin: "http://evil.example.com" })).status).toBe(403);
    expect((await approve(WAITING, { host: "evil.example.com" })).status).toBe(403);
    for (const id of ["../x", "L-1", "L-20261029-008 --keep-both", "all", "%2e%2e"]) expect((await approve(id)).status, id).toBe(400);
    expect(snapshot(env.home)).toEqual(before);
  });

  it("refuses a contradiction, and a page cannot override that", async () => {
    addWaiting("L-20261030-002", "Never use pnpm for installs because lockfile merges are painful.", ["node", "pnpm"]);
    const before = snapshot(env.home);
    const res = await approve("L-20261030-002", { body: { keep_both: true, keepBoth: true, "keep-both": true, force: true } });
    const body = await json(res);
    expect([res.status, body.refused]).toEqual([422, true]);
    expect(body.error).toContain("contradict");
    expect(snapshot(env.home)).toEqual(before);
  });

  it("runs the leak check again, and refuses with nothing written", async () => {
    addWaiting("L-20261030-003", "Fix the Initech build by clearing the cache before anything else.", ["node"]);
    const before = snapshot(env.home);
    const res = await approve("L-20261030-003");
    expect([res.status, (await json(res)).refused]).toEqual([422, true]);
    expect(snapshot(env.home)).toEqual(before);
  });

  it("is refused for an unknown id and for one that is already approved, writing nothing", async () => {
    const before = snapshot(env.home);
    for (const id of ["L-20990101-999", "L-20261029-001"]) expect((await approve(id)).status, id).toBe(422);
    expect(snapshot(env.home)).toEqual(before);
  });

  it("is refused while the harness is frozen or halted, writing nothing", async () => {
    fs.writeFileSync(path.join(env.home, "FREEZE"), "");
    let before = snapshot(env.home);
    expect((await approve(WAITING)).status).toBe(422);
    expect(snapshot(env.home)).toEqual(before);

    fs.unlinkSync(path.join(env.home, "FREEZE"));
    fs.writeFileSync(path.join(env.home, "KILL"), JSON.stringify({ reason: "drill" }));
    before = snapshot(env.home);
    const res = await approve(WAITING);
    const body = await json(res);
    expect([res.status, body.refused]).toEqual([422, true]);
    expect(body.error).toContain("halted");
    expect(snapshot(env.home)).toEqual(before);
    expect(fs.existsSync(inboxFile(WAITING))).toBe(true);
    expect(fs.existsSync(learnedFile(WAITING))).toBe(false);
  });
});

describe("rejecting a waiting lesson", () => {
  it("takes it out of the queue, leaves a tombstone, and activates nothing", async () => {
    const learned = snapshot(path.join(env.home, "learnings"));
    const res = await reject(WAITING);
    expect(await json(res)).toMatchObject({ id: WAITING, status: "rejected" });
    expect(fs.existsSync(inboxFile(WAITING))).toBe(false);
    expect(fs.existsSync(path.join(env.home, "rejected", `${WAITING}.json`))).toBe(true);
    expect(snapshot(path.join(env.home, "learnings"))).toEqual(learned);
    const again = await proposeRoute.POST(post("/api/lessons/propose", { body: { text: "Run the formatter before committing, or CI rejects the diff.", stack: ["node"] } }));
    expect(again.status).toBe(422);
  });
  it("needs the token and a real id, and cannot reject an approved lesson", async () => {
    const before = snapshot(env.home);
    expect((await reject(WAITING, { token: false })).status).toBe(403);
    expect((await reject("nope")).status).toBe(400);
    expect((await reject("L-20261029-001")).status).toBe(422);
    expect(snapshot(env.home)).toEqual(before);
  });
});

describe("after a lesson is approved from the page", () => {
  it("is what the next with-harness test uses", async () => {
    await approve(WAITING);
    const res = await runsIndex.POST(post("/api/runs", { body: { prompt: "How do I commit?", project_id: "p_abc123", stack: ["node", "pnpm"] } }));
    const id = (await json(res)).id;
    let run: Run | undefined;
    for (let i = 0; i < 300; i++) {
      run = (await json(await runOne.GET(get(`/api/runs/${id}`), ctx(id)))) as unknown as Run;
      if (run.status !== "running") break;
      await sleep(50);
    }
    expect(run!.lesson_ids).toContain(WAITING);
    expect(run!.trial_ids).toEqual([]);
    const withCall = stubCalls(env.log).find((c) => c.args.includes("--append-system-prompt"))!;
    expect(withCall.args[withCall.args.indexOf("--append-system-prompt") + 1]).toContain(`[${WAITING}]`);
  });
});
