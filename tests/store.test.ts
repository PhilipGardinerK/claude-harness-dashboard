import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RunStore, summarize } from "@/lib/runs/store";
import type { Run } from "@/lib/types";

let dir: string;
let store: RunStore;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "store-test-"));
  store = new RunStore(path.join(dir, "runs"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const side = { status: "done", text: "", error: "", duration_s: 1, cost_usd: 0.01, turns: 1, tokens: null, returncode: 0 } as const;
const make = (id = "r_0123abcd", over: Partial<Run> = {}): Run => ({
  id, created: "2026-10-30T09:00:00Z", status: "done", saved: true, prompt: "p", model: "", budget_usd: 0.5, digest: "d",
  lesson_ids: ["L-1"], stack: [], project_id: null, with: { ...side, cost_usd: 0.01 }, without: { ...side, cost_usd: 0.02 }, rating: null, note: "", ...over,
});

describe("RunStore", () => {
  it("saves privately and reads back", async () => {
    await store.save(make());
    const f = path.join(dir, "runs", "r_0123abcd.json");
    expect(fs.statSync(f).mode & 0o777).toBe(0o600);
    expect(fs.statSync(path.dirname(f)).mode & 0o777).toBe(0o700);
    expect((await new RunStore(store.dir).get("r_0123abcd"))?.prompt).toBe("p");
  });
  it("keeps an unsaved run in memory only", async () => {
    await store.save(make("r_aaaaaaaa", { saved: false }));
    expect(fs.existsSync(store.dir)).toBe(false);
    expect((await store.get("r_aaaaaaaa"))?.prompt).toBe("p");
    expect((await store.list()).map((r) => r.id)).toEqual(["r_aaaaaaaa"]);
    expect(await new RunStore(store.dir).list()).toEqual([]);
  });
  it("lists newest first with a short summary and the total cost", async () => {
    await store.save(make("r_00000001", { created: "2026-01-01T00:00:00Z", prompt: "old ".repeat(100) }));
    await store.save(make("r_00000002", { created: "2026-02-01T00:00:00Z" }));
    const rows = await store.list();
    expect(rows.map((r) => r.id)).toEqual(["r_00000002", "r_00000001"]);
    expect(rows[1].prompt.length).toBeLessThanOrEqual(140);
    expect(rows[0]).toMatchObject({ cost_usd: 0.03, lessons: 1 });
    expect(summarize(make("r_00000003", { with: { ...side, cost_usd: null }, without: { ...side, cost_usd: null } })).cost_usd).toBeNull();
  });
  it("refuses ids that could escape the folder", async () => {
    fs.writeFileSync(path.join(dir, "secret.json"), '{"id":"x"}');
    for (const bad of ["../secret", "r_../../secret", "r_0123abcd/../x", "", "R_0123ABCD", "r_0123abc"]) {
      expect(await store.get(bad), bad).toBeNull();
      expect(await store.delete(bad), bad).toBe(false);
    }
    expect(fs.existsSync(path.join(dir, "secret.json"))).toBe(true);
  });
  it("deletes", async () => {
    await store.save(make());
    expect(await store.delete("r_0123abcd")).toBe(true);
    expect(await store.get("r_0123abcd")).toBeNull();
    expect(await store.delete("r_0123abcd")).toBe(false);
  });
  it("skips damaged files", async () => {
    fs.mkdirSync(store.dir, { recursive: true });
    fs.writeFileSync(path.join(store.dir, "r_deadbeef.json"), "{broken");
    fs.writeFileSync(path.join(store.dir, "r_cafecafe.json"), "[1]");
    fs.writeFileSync(path.join(store.dir, "notes.txt"), "x");
    expect(await store.list()).toEqual([]);
  });
});
