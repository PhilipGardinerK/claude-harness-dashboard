import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as approveRoute from "@/app/api/lessons/[id]/approve/route";
import * as editRoute from "@/app/api/lessons/[id]/edit/route";
import * as checkRoute from "@/app/api/lessons/check/route";
import * as lessonsRoute from "@/app/api/lessons/route";
import * as preview from "@/app/api/preview/route";
import { resetRunner } from "@/lib/runs/runner";
import { getToken } from "@/lib/security";
import { setupEnv, snapshot, type TestEnv } from "./helpers";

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
const edit = (id: string, o: Opts = {}) => editRoute.POST(post(`/api/lessons/${id}/edit`, o), ctx(id));
const inboxFile = (id: string) => path.join(env.home, "inbox", `${id}.json`);
const stored = (id: string) => JSON.parse(fs.readFileSync(inboxFile(id), "utf8"));
const WAITING = "L-20261029-008"; // "Run the formatter before committing, or CI rejects the diff." [node] technique
const NEW = "Run the formatter before every commit so continuous integration does not reject the diff.";

describe("editing a waiting lesson", () => {
  it("rewords it, and it stays waiting: editing never approves", async () => {
    const learned = snapshot(path.join(env.home, "learnings"));
    const res = await edit(WAITING, { body: { text: NEW, stack: ["Node", "git"], kind: "convention" } });
    expect(res.status).toBe(200);
    expect(await json(res)).toMatchObject({ id: WAITING, status: "waiting", statement: NEW, stack: ["node", "git"], kind: "convention" });
    const rec = stored(WAITING);
    expect(rec).toMatchObject({ status: "proposed", statement: NEW, stack: ["node", "git"], kind: "convention" });
    expect(rec.edited).toBeTruthy();
    expect(rec.approved).toBeUndefined();
    expect(fs.existsSync(path.join(env.home, "learnings", `${WAITING}.json`))).toBe(false);
    expect(snapshot(path.join(env.home, "learnings"))).toEqual(learned);
    const listed = (await json(await lessonsRoute.GET(get("/api/lessons")))).lessons.find((l: { id: string }) => l.id === WAITING);
    expect([listed.status, listed.statement]).toEqual(["waiting", NEW]);
    expect((await json(await preview.GET(get("/api/preview?stack=node,git")))).digest).not.toContain(WAITING); // still not injected
    const audit = fs.readFileSync(path.join(env.home, "audit.log"), "utf8");
    expect(audit).toContain("learning_edited");
    expect(audit).not.toContain("continuous integration");
  });

  it("is what gets approved afterwards: the approval is of the new wording", async () => {
    await edit(WAITING, { body: { text: NEW, stack: ["node"], kind: "technique" } });
    await approveRoute.POST(post(`/api/lessons/${WAITING}/approve`), ctx(WAITING));
    expect(JSON.parse(fs.readFileSync(path.join(env.home, "learnings", `${WAITING}.json`), "utf8")).statement).toBe(NEW);
  });

  it("ignores any extra fields, so a page cannot slip in an approval or another id", async () => {
    await edit(WAITING, { body: { text: NEW, stack: ["node"], kind: "technique", status: "approved", approved: "2026-01-01T00:00:00Z", id: "L-20260101-001", scope: "project", source: "explicit" } });
    // the demo lesson was drafted by the model; an edit does not turn it into "written by you"
    expect(stored(WAITING)).toMatchObject({ id: WAITING, status: "proposed", scope: "personal", source: "suggested", statement: NEW });
    expect(stored(WAITING).approved).toBeUndefined();
    expect(fs.existsSync(path.join(env.home, "learnings", "L-20260101-001.json"))).toBe(false);
  });

  it("cannot edit an approved lesson, or one that does not exist", async () => {
    const before = snapshot(env.home);
    for (const id of ["L-20261029-001", "L-20990101-999"]) {
      const res = await edit(id, { body: { text: NEW, stack: ["node"] } });
      expect([res.status, (await json(res)).refused], id).toEqual([422, true]);
    }
    expect(snapshot(env.home)).toEqual(before);
  });

  it("runs the checks again; every refusal writes nothing", async () => {
    const before = snapshot(env.home);
    const cases: [string, Opts["body"], string][] = [
      ["a client name", { text: "Fix the Initech build by clearing the cache first.", stack: ["node"] }, "not generic"],
      ["a secret", { text: `Use the token ghp_${"a".repeat(40)} for the install step in CI.`, stack: ["node"] }, "not generic"],
      ["a duplicate of an approved lesson", { text: "Use pnpm --filter to run one workspace's tests, otherwise it runs every workspace.", stack: ["node"] }, "already known"],
      ["no change", { text: "Run the formatter before committing, or CI rejects the diff.", stack: ["node"], kind: "technique" }, "no change"],
    ];
    for (const [name, body, want] of cases) {
      const res = await edit(WAITING, { body });
      const out = await json(res);
      expect([res.status, out.refused], name).toEqual([422, true]);
      expect(out.error, name).toContain(want);
    }
    expect(snapshot(env.home)).toEqual(before);
  });

  it("is refused while the harness is frozen or halted, writing nothing", async () => {
    fs.writeFileSync(path.join(env.home, "FREEZE"), "");
    let before = snapshot(env.home);
    expect((await edit(WAITING, { body: { text: NEW, stack: ["node"] } })).status).toBe(422);
    expect(snapshot(env.home)).toEqual(before);
    fs.unlinkSync(path.join(env.home, "FREEZE"));
    fs.writeFileSync(path.join(env.home, "KILL"), JSON.stringify({ reason: "drill" }));
    before = snapshot(env.home);
    const res = await edit(WAITING, { body: { text: NEW, stack: ["node"] } });
    expect([res.status, (await json(res)).error]).toEqual([422, expect.stringContaining("halted")]);
    expect(snapshot(env.home)).toEqual(before);
  });

  it("is a deliberate act: needs the token, our origin and a well-formed request", async () => {
    const before = snapshot(env.home);
    const body = { text: NEW, stack: ["node"] };
    for (const token of [false, "", "wrong"] as const) expect((await edit(WAITING, { body, token })).status).toBe(403);
    expect((await edit(WAITING, { body, origin: "http://evil.example.com" })).status).toBe(403);
    expect((await edit(WAITING, { body, host: "evil.example.com" })).status).toBe(403);
    for (const id of ["../x", "L-1", "all", "L-20261029-008 --keep-both"]) expect((await edit(id, { body })).status, id).toBe(400);
    for (const bad of [{ raw: "{no" }, { raw: "[1]" }, { body: {} }, { body: { text: 5 } }, { body: { text: "x".repeat(401) } }, { body: { text: NEW, stack: ["node", "--help"] } }, { body: { text: NEW, kind: "--stack" } }]) {
      expect((await edit(WAITING, bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect(snapshot(env.home)).toEqual(before);
  });
});

describe("checking an edit", () => {
  it("does not count the lesson as a duplicate of itself, and still catches a real duplicate", async () => {
    const own = "Run the formatter before committing, or CI rejects the diff.";
    const asNew = await json(await checkRoute.POST(post("/api/lessons/check", { body: { text: own, stack: ["node"] } })));
    expect(asNew.ok).toBe(false);
    const asEdit = await json(await checkRoute.POST(post("/api/lessons/check", { body: { text: own, stack: ["node"], id: WAITING } })));
    expect(asEdit.ok).toBe(true);
    const dup = await json(await checkRoute.POST(post("/api/lessons/check", { body: { text: "Use pnpm --filter to run one workspace's tests, otherwise it runs every workspace.", stack: ["node"], id: WAITING } })));
    expect(dup.ok).toBe(false);
  });
  it("tells you up front that a frozen or halted harness will not take the edit", async () => {
    const body = { text: NEW, stack: ["node"], id: WAITING };
    fs.writeFileSync(path.join(env.home, "FREEZE"), "");
    expect((await json(await checkRoute.POST(post("/api/lessons/check", { body })))).ok).toBe(false);
    fs.unlinkSync(path.join(env.home, "FREEZE"));
    fs.writeFileSync(path.join(env.home, "KILL"), JSON.stringify({ reason: "drill" }));
    const out = await json(await checkRoute.POST(post("/api/lessons/check", { body })));
    expect([out.ok, out.message]).toEqual([false, expect.stringContaining("halted")]);
  });
  it("saves nothing, and rejects a bad id", async () => {
    const before = snapshot(env.home);
    await checkRoute.POST(post("/api/lessons/check", { body: { text: NEW, stack: ["node"], id: WAITING } }));
    expect(snapshot(env.home)).toEqual(before);
    expect((await checkRoute.POST(post("/api/lessons/check", { body: { text: NEW, id: "../x" } }))).status).toBe(400);
  });
});
