import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as cancelRoute from "@/app/api/conversations/[id]/cancel/route";
import * as exportRoute from "@/app/api/conversations/[id]/export/route";
import * as oneRoute from "@/app/api/conversations/[id]/route";
import * as convsRoute from "@/app/api/conversations/route";
import { conversationToHtml, conversationToMarkdown, RELEVANT_CAVEAT } from "@/lib/export-conversation";
import { compareConversation, relevantHeadline } from "@/lib/conversation-stats";
import { buildConversationArgs, childEnv, parseStreamLine, userLine } from "@/lib/runs/claude";
import { resetConversationRunner } from "@/lib/runs/conversation";
import { resetRunner } from "@/lib/runs/runner";
import { getToken } from "@/lib/security";
import type { Conversation } from "@/lib/types";
import { parseTurns } from "@/lib/validate";
import { setupEnv, sleep, snapshot, stubCalls, type TestEnv } from "./helpers";

const BASE = "http://127.0.0.1:8765";
let env: TestEnv;
beforeEach(() => {
  env = setupEnv();
  resetRunner();
  resetConversationRunner();
});
afterEach(() => {
  resetConversationRunner();
  resetRunner();
  delete process.env.DASHBOARD_TIMEOUT_S;
  env.cleanup();
});

type Opts = { method?: string; body?: unknown; raw?: string; token?: boolean | string; origin?: string; host?: string };
function req(p: string, o: Opts = {}) {
  const headers: Record<string, string> = { host: o.host ?? "127.0.0.1:8765" };
  if (o.token === true) headers["x-dashboard-token"] = getToken();
  else if (typeof o.token === "string") headers["x-dashboard-token"] = o.token;
  if (o.origin) headers.origin = o.origin;
  const has = o.raw !== undefined || o.body !== undefined;
  if (has) headers["content-type"] = "application/json";
  return new Request(BASE + p, { method: o.method ?? "GET", headers, body: o.raw ?? (has ? JSON.stringify(o.body) : undefined) });
}
const json = async (r: Response) => (await r.json()) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const ctx = (id: string) => ({ params: Promise.resolve({ id }) }) as never;
const PROMPTS = ["My Python tests fail in CI. First checks?", "It is a different Python version. How do I pin it?", "Now installs are slow. How can I speed them up?"];
const GOOD = { prompts: PROMPTS, project_id: "p_abc123", stack: ["node", "pnpm"] };

async function start(over: Record<string, unknown> = {}) {
  const res = await convsRoute.POST(req("/api/conversations", { method: "POST", body: { ...GOOD, ...over }, token: true }));
  return { res, body: await json(res) };
}
async function waitConv(id: string): Promise<Conversation> {
  for (let i = 0; i < 400; i++) {
    const c = (await json(await oneRoute.GET(req(`/api/conversations/${id}`), ctx(id)))) as unknown as Conversation;
    if (c.status !== "running") return c;
    await sleep(50);
  }
  throw new Error("did not finish");
}

describe("what a conversation may contain", () => {
  it("drops blank messages, and needs 2 to 8 sensible ones", () => {
    expect(parseTurns(["  a  ", "", "b"])).toEqual(["a", "b"]);
    const bad = (v: unknown) => {
      try {
        parseTurns(v);
      } catch (e) {
        return (e as Error).message;
      }
      throw new Error("was accepted");
    };
    expect(bad("one")).toContain("list of messages");
    expect(bad(["only one"])).toContain("at least 2");
    expect(bad(["a", "  "])).toContain("at least 2");
    expect(bad(Array(9).fill("x"))).toContain("at most 8");
    expect(bad(["a", 5])).toContain("must be text");
    expect(bad(["a", "x".repeat(4001)])).toContain("4000");
    expect(bad(Array(6).fill("x".repeat(3900)))).toContain("whole conversation");
  });
});

describe("talking to claude", () => {
  it("keeps the session text-only and unsaved, and sends one message per line", () => {
    const a = buildConversationArgs({ digest: "D", model: "m", budget: 0.5 });
    expect(a).toEqual(expect.arrayContaining(["--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--no-session-persistence", "--max-budget-usd", "0.50", "--append-system-prompt", "D", "--model", "m"]));
    expect(a[a.indexOf("--tools") + 1]).toBe("");
    expect(buildConversationArgs({ budget: 1 })).not.toContain("--append-system-prompt");
    expect(JSON.parse(userLine("hi \n there"))).toEqual({ type: "user", message: { role: "user", content: "hi \n there" } });
    expect(userLine("a\nb").trim().split("\n")).toHaveLength(1); // the newline inside is escaped, so one line
    expect(childEnv({ HARNESS_HOME: "x", PATH: "/bin", NODE_ENV: "test" }).HARNESS_KILL).toBe("1");
  });
  it("reads the end of a turn and ignores everything else", () => {
    expect(parseStreamLine("nope")).toBeNull();
    expect(parseStreamLine(JSON.stringify({ type: "assistant", message: {} }))).toBeNull();
    expect(parseStreamLine("[1]")).toBeNull();
    const r = parseStreamLine(JSON.stringify({ type: "result", subtype: "success", result: "hi", total_cost_usd: 0.5, usage: { input_tokens: 2, output_tokens: 7, cache_creation_input_tokens: 100, cache_read_input_tokens: 300 } }))!;
    expect(r).toMatchObject({ text: "hi", cumulative_cost_usd: 0.5, output_tokens: 7, input_tokens: 2, cache_write_tokens: 100, cache_read_tokens: 300, is_error: false });
    expect(parseStreamLine(JSON.stringify({ type: "result", subtype: "error_max_budget_usd", is_error: true, result: "cap" }))).toMatchObject({ is_error: true, detail: "cap" });
    expect(parseStreamLine(JSON.stringify({ type: "result", result: "ok" }))).toMatchObject({ cumulative_cost_usd: null, output_tokens: null });
  });
});

describe("a conversation test", () => {
  it("runs every message on both sides, in order, and costs each turn on its own", async () => {
    const { res, body } = await start();
    expect(res.status).toBe(200);
    const c = await waitConv(body.id);
    expect(c.status).toBe("done");
    for (const s of ["with", "without"] as const) {
      expect(c[s].status).toBe(s === "with" ? "done" : "done");
      expect(c[s].turns).toHaveLength(3);
      expect(c[s].turns[0].text).toContain(s === "with" ? "WITH answer 1" : "WITHOUT answer 1");
      // the command reports a running total; each turn's own cost is the step between totals
      const costs = c[s].turns.map((t) => t.cost_usd as number);
      expect(costs.every((v) => v > 0)).toBe(true);
      expect(costs.reduce((a, b) => a + b, 0)).toBeCloseTo(c[s].turns[2].cumulative_cost_usd as number, 6);
      expect(c[s].turns[0].cost_usd).toBeCloseTo(c[s].turns[0].cumulative_cost_usd as number, 8);
      expect(c[s].turns[0]).toMatchObject({ input_tokens: 2 });
      expect(c[s].turns[0].cache_write_tokens).toBe(s === "with" ? 1500 : 300);
    }
    // the stub makes the harness side write more cache on message 1 and answer more briefly afterwards
    const cmp = compareConversation(c);
    expect(cmp.turns).toBe(3);
    expect(cmp.first_turn_delta_usd as number).toBeGreaterThan(0);
    expect(cmp.output_delta_pct as number).toBeLessThan(0);
  });

  it("gives each side the same messages in the same order, and only the harness side the lessons", async () => {
    const { body } = await start();
    await waitConv(body.id);
    const calls = stubCalls(env.log);
    const withCalls = calls.filter((x) => x.args.includes("--append-system-prompt"));
    const without = calls.filter((x) => !x.args.includes("--append-system-prompt"));
    expect(withCalls).toHaveLength(3);
    expect(without).toHaveLength(3);
    for (const group of [withCalls, without]) expect(group.map((x) => x.prompt)).toEqual(PROMPTS);
    const digest = withCalls[0].args[withCalls[0].args.indexOf("--append-system-prompt") + 1];
    expect(digest).toContain("[L-20261029-001]");
    for (const x of without) expect(JSON.stringify(x)).not.toContain("L-20261029-001");
    for (const x of calls) {
      expect(x.args).toEqual(expect.arrayContaining(["--input-format", "stream-json", "--no-session-persistence"]));
      expect(x.args[x.args.indexOf("--tools") + 1]).toBe("");
      expect(x.harness_kill).toBe("1");
      expect(x.harness_other).toEqual([]);
      expect(fs.existsSync(x.cwd)).toBe(false); // the throwaway folder is gone
    }
  });

  it("lets the SERVER decide what is injected, never the page", async () => {
    const { body } = await start({ digest: "EVIL", append_system_prompt: "EVIL", lesson_ids: ["L-evil"], exclude: ["L-20261029-001"] });
    const c = await waitConv(body.id);
    for (const x of stubCalls(env.log)) expect(JSON.stringify(x)).not.toContain("EVIL");
    expect(c.lesson_ids).not.toContain("L-20261029-001");
    expect(c.lesson_ids).not.toContain("L-evil");
  });

  it("can try a waiting lesson before it is approved, and says so", async () => {
    const { body } = await start({ include: ["L-20261029-008", "L-20990101-999"] });
    const c = await waitConv(body.id);
    expect(c.trial_ids).toEqual(["L-20261029-008"]);
    expect(c.lesson_ids).not.toContain("L-20261029-008");
    const w = stubCalls(env.log).find((x) => x.args.includes("--append-system-prompt"))!;
    expect(w.args[w.args.indexOf("--append-system-prompt") + 1]).toContain("[L-20261029-008]");
  });

  it("is a deliberate act with sensible limits, and runs nothing when refused", async () => {
    for (const token of [false, "", "wrong"] as const) expect((await convsRoute.POST(req("/x", { method: "POST", body: GOOD, token }))).status).toBe(403);
    expect((await convsRoute.POST(req("/x", { method: "POST", body: GOOD, token: true, origin: "http://evil.example.com" }))).status).toBe(403);
    expect((await convsRoute.POST(req("/x", { method: "POST", body: GOOD, token: true, host: "evil.example.com" }))).status).toBe(403);
    const bad = async (over: Record<string, unknown>) => (await start(over)).res.status;
    expect(await bad({ prompts: ["just one"] })).toBe(400);
    expect(await bad({ prompts: "nope" })).toBe(400);
    expect(await bad({ prompts: Array(9).fill("x") })).toBe(400);
    expect(await bad({ budget: 0 })).toBe(400);
    expect(await bad({ budget: 99 })).toBe(400);
    expect(await bad({ budget: "1" })).toBe(400);
    expect(await bad({ model: "bad model; rm" })).toBe(400);
    // an untagged lesson applies everywhere, so leave it out too: then there is nothing to add
    expect(await bad({ stack: ["cobol"], project_id: "", exclude: ["L-20261029-007"] })).toBe(400);
    expect((await convsRoute.POST(req("/x", { method: "POST", raw: "{no", token: true }))).status).toBe(400);
    expect(stubCalls(env.log)).toEqual([]);
  });

  it("is switched off while the harness is halted", async () => {
    fs.writeFileSync(path.join(env.home, "KILL"), JSON.stringify({ reason: "drill" }));
    const { res, body } = await start();
    expect([res.status, body.error]).toEqual([409, expect.stringContaining("halted")]);
    expect(stubCalls(env.log)).toEqual([]);
  });

  it("refuses a second conversation while one runs, and can cancel it", async () => {
    process.env.STUB_MODE = "slow";
    const first = await start();
    expect(first.res.status).toBe(200);
    expect((await start()).res.status).toBe(409);
    expect((await convsRoute.POST(req("/x", { method: "POST", body: GOOD, token: true }))).status).toBe(409);
    expect((await cancelRoute.POST(req("/x", { method: "POST", token: false }), ctx(first.body.id))).status).toBe(403);
    expect((await cancelRoute.POST(req("/x", { method: "POST", token: true }), ctx(first.body.id))).status).toBe(200);
    const c = await waitConv(first.body.id);
    expect([c.status, c.with.status, c.without.status]).toEqual(["cancelled", "cancelled", "cancelled"]);
    expect((await cancelRoute.POST(req("/x", { method: "POST", token: true }), ctx("c_00000000"))).status).toBe(404);
  });

  it("reports a failure on each side in plain words, keeping the messages that did finish", async () => {
    process.env.STUB_MODE = "apierror2";
    const c = await waitConv((await start()).body.id);
    for (const s of ["with", "without"] as const) {
      expect(c[s].status).toBe("error");
      expect(c[s].error).toContain("stopped at message 2 of 3");
      expect(c[s].error).toContain("spending cap");
      expect(c[s].turns).toHaveLength(1);
    }
    expect(compareConversation(c).turns).toBe(1);
    expect(compareConversation(c).complete).toBe(false);
  });

  it("times out a message that is never answered, per message", async () => {
    process.env.STUB_MODE = "slow2";
    process.env.DASHBOARD_TIMEOUT_S = "1";
    const c = await waitConv((await start()).body.id);
    for (const s of ["with", "without"] as const) {
      expect(c[s].status).toBe("timeout");
      expect(c[s].error).toContain("no answer to message 2");
      expect(c[s].turns).toHaveLength(1);
    }
  });

  it("handles a command that dies or talks nonsense", async () => {
    process.env.STUB_MODE = "error";
    let c = await waitConv((await start()).body.id);
    expect([c.with.status, c.without.status]).toEqual(["error", "error"]);
    expect(c.with.error).toContain("boom");
    resetConversationRunner();
    process.env.STUB_MODE = "garbage";
    process.env.DASHBOARD_TIMEOUT_S = "1";
    c = await waitConv((await start()).body.id);
    expect(c.with.turns).toHaveLength(0);
    expect(["error", "timeout"]).toContain(c.with.status);
  });

  it("saves privately, lists, opens and deletes; an unsaved one is only in memory", async () => {
    const a = (await start()).body.id;
    await waitConv(a);
    const file = path.join(env.tmp, "conversations", `${a}.json`);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect((await json(await convsRoute.GET(req("/api/conversations")))).conversations[0]).toMatchObject({ id: a, turns: 3 });
    const b = (await start({ save: false })).body.id;
    await waitConv(b);
    expect(fs.existsSync(path.join(env.tmp, "conversations", `${b}.json`))).toBe(false);
    expect((await oneRoute.GET(req(`/api/conversations/${b}`), ctx(b))).status).toBe(200);
    expect((await oneRoute.DELETE(req("/x", { method: "DELETE", token: false }), ctx(a))).status).toBe(403);
    expect((await oneRoute.DELETE(req("/x", { method: "DELETE", token: true }), ctx(a))).status).toBe(200);
    expect(fs.existsSync(file)).toBe(false);
    expect((await oneRoute.GET(req("/x"), ctx("../etc"))).status).toBe(404);
    expect((await oneRoute.GET(req("/x", { host: "evil.example.com" }), ctx(a))).status).toBe(403);
  });

  it("never touches the harness's data", async () => {
    const before = snapshot(env.home);
    const id = (await start()).body.id;
    await waitConv(id);
    await exportRoute.GET(req(`/api/conversations/${id}/export?format=html`), ctx(id));
    expect(snapshot(env.home)).toEqual(before);
  });
});

describe("exporting a conversation", () => {
  const evil = '<script>alert(1)</script> "><img src=x onerror=alert(2)> `` ``` &amp;';
  async function finished(prompts = PROMPTS): Promise<Conversation> {
    const c = await waitConv((await start({ prompts })).body.id);
    return c;
  }

  it("is a standalone page: no scripts, no outside requests, a strict policy, and everything escaped", async () => {
    const c = await finished([evil, "second message", "third message"]);
    c.with.turns[0].text = evil;
    c.without.error = evil;
    const html = conversationToHtml(c);
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/<img/i);
    expect(html).not.toMatch(/<[^>]*onerror/i); // the attack text is inert: it is never inside a real tag
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("Content-Security-Policy");
    expect(html).toContain("default-src 'none'");
    expect(html).not.toMatch(/https?:\/\//);
    expect(html).not.toMatch(/<link|<iframe|<object|<embed/i);
    expect(html).not.toMatch(/<[^>]*\b(src|href)=/i);
    expect(html).toContain("<svg");
    expect(html).toContain("Read this first");
  });

  it("states the result, the per-message numbers, the whole conversation and the caveats", async () => {
    const c = await finished();
    const html = conversationToHtml(c);
    const cmp = compareConversation(c);
    expect(html).toContain(`$${cmp.with.cost_usd!.toFixed(4)}`);
    expect(html).toContain(`$${cmp.without.cost_usd!.toFixed(4)}`);
    for (const p of PROMPTS) expect(html).toContain(p.replace(/&/g, "&amp;"));
    expect(html).toContain("WITH answer 1");
    expect(html).toContain("one conversation, run once");
    expect(html).toContain("system prompt for this test");
    expect(html).toContain("The lessons cost something too");
    expect(html).not.toContain("prompt cache is used"); // an earlier guess about caching that the real numbers did not support
    expect(html).toContain("text-only");
    const md = conversationToMarkdown(c);
    expect(md).toContain("# Harness conversation test");
    expect(md).toContain("| Message |");
    expect(md).toContain("**Total**");
    expect(md).toContain("one conversation, run once");
    for (const p of PROMPTS) expect(md).toContain(p);
  });

  it("fences Markdown so an answer full of backticks cannot break out", async () => {
    const c = await finished();
    c.with.turns[0].text = "before\n```\nbroken out?\n````\nafter";
    const md = conversationToMarkdown(c);
    const fence = md.split("\n").find((l, i, a) => a[i + 1]?.startsWith("before"))!;
    expect(fence.length).toBeGreaterThan(4);
    expect(/^`+$/.test(fence)).toBe(true);
  });

  it("copes with a conversation that stopped early or has nothing finished", async () => {
    process.env.STUB_MODE = "apierror2";
    const c = await waitConv((await start()).body.id);
    expect(conversationToHtml(c)).toContain("Compared the first 1 of 3 messages");
    expect(conversationToHtml(c)).toContain("stopped at message 2 of 3");
    resetConversationRunner();
    process.env.STUB_MODE = "error";
    const none = await waitConv((await start()).body.id);
    expect(conversationToHtml(none)).toContain("No finished messages to compare");
    expect(conversationToMarkdown(none)).toContain("(no answer)");
  });

  it("downloads as a file through the API, read-only, with safe headers", async () => {
    const id = (await start()).body.id;
    await waitConv(id);
    const html = await exportRoute.GET(req(`/api/conversations/${id}/export?format=html`), ctx(id));
    expect(html.status).toBe(200);
    expect(html.headers.get("content-type")).toContain("text/html");
    expect(html.headers.get("content-disposition")).toBe(`attachment; filename="harness-conversation-${id}.html"`);
    expect(html.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await html.text()).toContain("<svg");
    const md = await exportRoute.GET(req(`/api/conversations/${id}/export?format=md`), ctx(id));
    expect(md.headers.get("content-disposition")).toContain(".md");
    expect((await exportRoute.GET(req(`/api/conversations/${id}/export`), ctx(id))).status).toBe(200); // html is the default
    expect((await exportRoute.GET(req(`/api/conversations/${id}/export?format=pdf`), ctx(id))).status).toBe(400);
    expect((await exportRoute.GET(req(`/api/conversations/c_00000000/export`), ctx("c_00000000"))).status).toBe(404);
    expect((await exportRoute.GET(req(`/api/conversations/${id}/export`, { host: "evil.example.com" }), ctx(id))).status).toBe(403);
  });
});

const askedFor = (calls: ReturnType<typeof stubCalls>, arm: string) => calls.filter((c) => c.arm === arm);
const systemPrompt = (c: { args: string[] }) => (c.args.includes("--append-system-prompt") ? c.args[c.args.indexOf("--append-system-prompt") + 1] : "");
const RELEVANT = { prompts: ["How do I run one workspace's tests with pnpm?", "Which flag runs a single workspace's tests with pnpm?", "Thanks, now write the short summary"], relevant: true };

describe("the relevant-loading run", () => {
  it("is not run unless asked for: two sessions, and no third arm in the record", async () => {
    const c = await waitConv((await start()).body.id);
    expect(c.relevant).toBeUndefined();
    expect(askedFor(stubCalls(env.log), "relevant")).toEqual([]);
    expect(stubCalls(env.log)).toHaveLength(6);
    expect(compareConversation(c).relevant).toBeNull();
  });

  it("is a third session that starts with only the always-on lessons", async () => {
    const c = await waitConv((await start(RELEVANT)).body.id);
    const calls = stubCalls(env.log);
    expect(calls).toHaveLength(9);
    expect(c.relevant?.status).toBe("done");
    expect(c.relevant?.turns).toHaveLength(3);
    expect(c.relevant_trace?.core_ids).toEqual(["L-20261029-001", "L-20261029-007"]); // the convention and the preference
    const rel = askedFor(calls, "relevant");
    const start0 = systemPrompt(rel[0]);
    expect(start0).toContain("[L-20261029-001]");
    expect(start0).toContain("[L-20261029-007]");
    expect(start0).not.toContain("[L-20261029-002]"); // a task lesson waits for a message that matches it
    expect(systemPrompt(askedFor(calls, "with")[0])).toContain("[L-20261029-002]"); // loading everything has it from the start
    expect(systemPrompt(askedFor(calls, "without")[0])).toBe("");
  });

  it("adds a lesson to the message that matches it, once, and nothing to the ones that do not", async () => {
    const c = await waitConv((await start(RELEVANT)).body.id);
    const rel = askedFor(stubCalls(env.log), "relevant");
    expect(rel[0].prompt).toContain("<harness-lessons>");
    expect(rel[0].prompt).toContain("[L-20261029-002]");
    expect(rel[0].prompt).toContain(RELEVANT.prompts[0]); // the message itself is intact, after the lessons
    expect(rel[0].prompt.indexOf("</harness-lessons>")).toBeLessThan(rel[0].prompt.indexOf(RELEVANT.prompts[0]));
    expect(rel[1].prompt).not.toContain("[L-20261029-002]"); // already in this conversation's context
    expect(rel[2].prompt).toBe(RELEVANT.prompts[2]); // nothing matches: the message is sent as it is
    const added = c.relevant_trace!.added;
    expect(added[0]).toContain("L-20261029-002");
    expect(added[0].length).toBeLessThanOrEqual(3); // a few per message, at most
    expect(added.flat()).toEqual([...new Set(added.flat())]); // none twice in the whole conversation
    expect(added[2]).toEqual([]);
    for (const other of ["with", "without"]) for (const call of askedFor(stubCalls(env.log), other)) expect(call.prompt).not.toContain("<harness-lessons>");
  });

  it("is compared with both other runs, turn by turn", async () => {
    const cmp = compareConversation(await waitConv((await start(RELEVANT)).body.id));
    expect(cmp.relevant?.turns).toBe(3);
    expect(cmp.relevant?.added_per_turn[0]).toBeGreaterThanOrEqual(1);
    expect(cmp.relevant?.added_per_turn[2]).toBe(0);
    expect(cmp.relevant?.cumulative.every((v) => typeof v === "number")).toBe(true);
    expect(typeof cmp.relevant?.vs_without_pct).toBe("number");
    expect(typeof cmp.relevant?.vs_with_pct).toBe("number");
    expect(relevantHeadline(cmp)?.title).toMatch(/^Relevant loading: /);
  });

  it("is told by the server what to add, never by the page", async () => {
    const { body } = await start({ ...RELEVANT, relevant_core: ["EVIL"], core_digest: "EVIL", coreDigest: "EVIL", coreIds: ["L-evil"], relevant_trace: { core_ids: ["L-evil"], added: [["L-evil"]] } });
    const c = await waitConv(body.id);
    for (const call of stubCalls(env.log)) expect(JSON.stringify(call)).not.toContain("EVIL");
    expect(c.relevant_trace?.core_ids).not.toContain("L-evil");
  });

  it("is a third of the cost again, and says so in the stub's own arm marker", async () => {
    await waitConv((await start(RELEVANT)).body.id);
    expect(new Set(stubCalls(env.log).map((c) => c.arm))).toEqual(new Set(["with", "without", "relevant"]));
    for (const call of stubCalls(env.log)) expect(call.harness_kill).toBe("1");
  });

  it("is cancelled with the others, and a failure of the lookup is never a failed run", async () => {
    process.env.STUB_MODE = "slow";
    const first = await start(RELEVANT);
    expect((await cancelRoute.POST(req("/x", { method: "POST", token: true }), ctx(first.body.id))).status).toBe(200);
    const c = await waitConv(first.body.id);
    expect([c.with.status, c.without.status, c.relevant?.status]).toEqual(["cancelled", "cancelled", "cancelled"]);
  });

  it("is exported with the other two: its answers, the lessons it was given, and what it is", async () => {
    const c = await waitConv((await start(RELEVANT)).body.id);
    const html = conversationToHtml(c);
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain("RELEVANT answer 1");
    expect(html).toContain("lessons added to this message: L-20261029-002");
    expect(html).toContain(RELEVANT_CAVEAT);
    expect(html).toContain('class="line relevant"');
    const md = conversationToMarkdown(c);
    expect(md).toContain("RELEVANT answer 1");
    expect(md).toContain("**Relevant loading** (lessons added to this message: L-20261029-002");
    expect(md).toContain(RELEVANT_CAVEAT);
    expect(md).toContain("Always-on lessons at the start: L-20261029-001, L-20261029-007.");
    // a conversation without the third run says nothing about it
    resetConversationRunner();
    const plain = await waitConv((await start()).body.id);
    expect(conversationToHtml(plain)).not.toContain("Relevant loading");
    expect(conversationToMarkdown(plain)).not.toContain(RELEVANT_CAVEAT);
  });

  it("is never a failed run when the harness cannot say what a message matches", async () => {
    // a python that works for everything except the per-message lookups (the ones that carry what is already in context)
    const wrapper = path.join(env.tmp, "py-wrap.sh");
    fs.writeFileSync(wrapper, '#!/bin/sh\ncase "$*" in *"relevant"*"--already L-"*) echo "boom" 1>&2; exit 1;; esac\nexec python3 "$@"\n', { mode: 0o755 });
    process.env.DASHBOARD_PYTHON = wrapper;
    try {
      const c = await waitConv((await start(RELEVANT)).body.id);
      expect(c.relevant?.status).toBe("done");
      expect(c.relevant?.turns).toHaveLength(3);
      expect(c.relevant_trace?.added).toEqual([[], [], []]);
      for (const call of askedFor(stubCalls(env.log), "relevant")) expect(call.prompt).not.toContain("<harness-lessons>");
    } finally {
      delete process.env.DASHBOARD_PYTHON;
    }
  });
});
