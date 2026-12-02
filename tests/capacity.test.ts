import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as capacityRoute from "@/app/api/capacity/route";
import * as projectsRoute from "@/app/api/projects/route";
import * as tagsRoute from "@/app/api/projects/[id]/tags/route";
import { capacityStatus, heldText, itemShare, tokenShare } from "@/lib/capacity";
import { getToken } from "@/lib/security";
import type { CapacityReport } from "@/lib/types";
import { setupEnv, snapshot, type TestEnv } from "./helpers";

let env: TestEnv;
beforeEach(() => {
  env = setupEnv();
});
afterEach(() => env.cleanup());

const BASE = "http://127.0.0.1:8765";
type Opts = { body?: unknown; raw?: string; token?: boolean | string; origin?: string; host?: string };
function post(p: string, o: Opts = {}) {
  const headers: Record<string, string> = { host: o.host ?? "127.0.0.1:8765", "content-type": "application/json" };
  if (o.token === undefined || o.token === true) headers["x-dashboard-token"] = getToken();
  else if (typeof o.token === "string") headers["x-dashboard-token"] = o.token;
  if (o.origin) headers.origin = o.origin;
  return new Request(BASE + p, { method: "POST", headers, body: o.raw ?? JSON.stringify(o.body ?? {}) });
}
const get = (p: string, host = "127.0.0.1:8765") => new Request(BASE + p, { headers: { host } });
const json = async (r: Response) => (await r.json()) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const tags = (id: string, o: Opts) => tagsRoute.POST(post(`/api/projects/${id}/tags`, o), { params: Promise.resolve({ id }) } as never);
const registry = () => JSON.parse(fs.readFileSync(path.join(env.home, "registry.json"), "utf8")).projects;
const cfg = (patch: Record<string, unknown>) => fs.writeFileSync(path.join(env.home, "config.json"), JSON.stringify({ schema_version: 1, deny_list: ["Initech", "Night Owl"], ...patch }));

describe("the capacity report", () => {
  it("is the harness's own, with the lessons named", async () => {
    cfg({ max_inject_items: 2 });
    const rep = (await json(await capacityRoute.GET(get("/api/capacity")))) as unknown as CapacityReport;
    expect(rep.item_cap).toBe(2);
    expect(rep.loading).toBe("always");
    expect(rep.universal.loads).toBe(1); // the demo has one untagged approved lesson
    const p = rep.projects.find((x) => x.project_id === "p_abc123")!;
    expect([p.loads, p.cut.length]).toEqual([2, 2]);
    for (const c of p.cut) {
      expect(c.statement.length).toBeGreaterThan(10);
      expect(c.why).toBe("item-cap");
    }
    expect(capacityStatus(rep)).toEqual({ status: "cut", cut: 2 });
  });

  it("has no count limit unless one is set, and says so", async () => {
    const rep = (await json(await capacityRoute.GET(get("/api/capacity")))) as unknown as CapacityReport;
    expect(rep.item_cap).toBeNull();
    expect(rep.universal.item_cap).toBeNull();
    expect(itemShare(rep.universal)).toBe(0);
    expect(rep.projects.every((p) => p.cut.length === 0)).toBe(true);
  });

  it("changes nothing, and answers only a loopback Host", async () => {
    const before = snapshot(env.home);
    for (let i = 0; i < 3; i++) await capacityRoute.GET(get("/api/capacity"));
    expect(snapshot(env.home)).toEqual(before);
    expect((await capacityRoute.GET(get("/api/capacity", "evil.example.com"))).status).toBe(403);
  });

  it("says when the limit is merely full, and when all is well", async () => {
    const rep = (await json(await capacityRoute.GET(get("/api/capacity")))) as unknown as CapacityReport;
    expect(capacityStatus(rep).status).toBe("ok");
    cfg({ max_inject_items: 1 });
    const full = (await json(await capacityRoute.GET(get("/api/capacity")))) as unknown as CapacityReport;
    expect(["full", "cut"]).toContain(capacityStatus(full).status);
  });

  it("has helpers that never divide by zero or go past the ends", () => {
    expect(tokenShare({ tokens: 10, budget: 0 })).toBe(0);
    expect(tokenShare({ tokens: 2000, budget: 1500 })).toBe(1);
    expect(itemShare({ loads: 3, item_cap: 15 })).toBeCloseTo(0.2);
    expect(itemShare({ loads: 3, item_cap: null })).toBe(0);
    expect(heldText("item-cap")).toContain("lesson-count");
    expect(heldText("something-new")).toBe("something-new");
  });
});

describe("changing your tags for a project", () => {
  it("adds and removes them through the harness, in your registry only", async () => {
    const res = await tags("p_abc123", { body: { action: "add", tags: ["Git", "testing"] } });
    expect(res.status).toBe(200);
    expect(await json(res)).toEqual({ project_id: "p_abc123", extra_tags: ["git", "testing"] });
    expect(registry().p_abc123.extra_tags).toEqual(["git", "testing"]);
    const proj = (await json(await projectsRoute.GET(get("/api/projects")))).projects.find((x: { id: string }) => x.id === "p_abc123");
    expect(proj.stack).toEqual(["node", "pnpm", "git", "testing"]); // the Test tab previews what really loads
    expect((await json(await tags("p_abc123", { body: { action: "remove", tags: ["git"] } }))).extra_tags).toEqual(["testing"]);
  });

  it("makes a topic lesson load there, and stop when the tag goes", async () => {
    const dir = path.join(env.home, "learnings");
    fs.writeFileSync(path.join(dir, "L-20261029-050.json"), JSON.stringify({ schema_version: 1, id: "L-20261029-050", status: "approved", kind: "convention", statement: "Write commit messages in the imperative mood.", stack: ["git"], source: "explicit", origin_projects: [], created: "2026-10-29T09:00:00Z", approved: "2026-10-29T09:00:00Z" }));
    const loads = async () => {
      const p = (await json(await projectsRoute.GET(get("/api/projects")))).projects.find((x: { id: string }) => x.id === "p_abc123");
      return p.would_load as number;
    };
    const before = await loads();
    await tags("p_abc123", { body: { action: "add", tags: ["git"] } });
    expect(await loads()).toBe(before + 1);
    await tags("p_abc123", { body: { action: "remove", tags: ["git"] } });
    expect(await loads()).toBe(before);
  });

  it("is a deliberate act: token, our origin, a real project, an action, and valid tags", async () => {
    const before = snapshot(env.home);
    const ok = { action: "add", tags: ["git"] };
    for (const token of [false, "", "wrong"] as const) expect((await tags("p_abc123", { body: ok, token })).status).toBe(403);
    expect((await tags("p_abc123", { body: ok, origin: "http://evil.example.com" })).status).toBe(403);
    expect((await tags("p_abc123", { body: ok, host: "evil.example.com" })).status).toBe(403);
    for (const id of ["../x", "p_ABC123", "all", "p_abc12"]) expect((await tags(id, { body: ok })).status, id).toBe(400);
    for (const body of [{}, { action: "drop", tags: ["git"] }, { action: "add" }, { action: "add", tags: [] }, { action: "add", tags: ["Bad Tag!"] }, { action: "add", tags: ["--help"] }, { action: "add", tags: "a,b,c,d,e,f,g" }]) {
      expect((await tags("p_abc123", { body })).status, JSON.stringify(body)).toBe(400);
    }
    expect((await tags("p_abc123", { raw: "{nope" })).status).toBe(400);
    expect(snapshot(env.home)).toEqual(before);
  });

  it("is the harness that says no: an unknown project, a client name, or a halt, with nothing written", async () => {
    const before = snapshot(env.home);
    const unknown = await tags("p_000000", { body: { action: "add", tags: ["git"] } });
    expect([unknown.status, (await json(unknown)).refused]).toEqual([422, true]);
    const client = await tags("p_abc123", { body: { action: "add", tags: ["initech"] } });
    expect([client.status, (await json(client)).refused]).toEqual([422, true]);
    const notMine = await tags("p_abc123", { body: { action: "remove", tags: ["node"] } }); // a tag the project itself has
    expect(notMine.status).toBe(422);
    fs.writeFileSync(path.join(env.home, "KILL"), JSON.stringify({ reason: "drill" }));
    const halted = await tags("p_abc123", { body: { action: "add", tags: ["git"] } });
    expect([halted.status, (await json(halted)).error]).toEqual([422, expect.stringContaining("halted")]);
    fs.unlinkSync(path.join(env.home, "KILL"));
    expect(snapshot(env.home)).toEqual({ ...before, ...{} });
  });

  it("never touches a project's own config, and the audit log holds no tag text", async () => {
    await tags("p_abc123", { body: { action: "add", tags: ["git"] } });
    const audit = fs.readFileSync(path.join(env.home, "audit.log"), "utf8");
    expect(audit).toContain("project_tags_changed");
    expect(audit).not.toContain('"git"');
    expect(Object.keys(registry().p_abc123).sort()).toEqual(expect.arrayContaining(["extra_tags", "stack"]));
    expect(registry().p_abc123.stack).toEqual(["node", "pnpm"]); // the project's own tags are unchanged
  });
});
