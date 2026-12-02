import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { runBridge } from "@/lib/bridge";
import { getConfig } from "@/lib/config";
import { buildConversationArgs, childEnv, findClaude, parseStreamLine, userLine, type StreamResult } from "@/lib/runs/claude";
import { killGroup } from "@/lib/runs/runner";
import { ConversationStore } from "@/lib/runs/store";
import type { ConvSide, Conversation } from "@/lib/types";
import { DEFAULT_BUDGET, HttpError, MODEL, parseTurns } from "@/lib/validate";

const MAX_CAPTURE = 4 * 1024 * 1024;
const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
const blankSide = (): ConvSide => ({ status: "pending", turns: [], error: "", returncode: null });
const round8 = (n: number) => Math.round(n * 1e8) / 1e8;

/** The harness's plan for one message in relevant mode (see bridge.relevant): the lessons it matches, if any. */
export type RelevantPlan = { core_digest: string; core: { id: string }[]; added: { id: string; statement: string }[]; text: string };

type Arm = "with" | "without" | "relevant";
type Active = { conv: Conversation; procs: Set<ChildProcess>; cancelled: boolean; relevant?: NonNullable<ConversationInput["relevant"]> };

export type ConversationInput = {
  prompts: unknown;
  digest: string;
  lessonIds?: string[];
  trialIds?: string[];
  stack?: string[];
  projectId?: string | null;
  model?: string | null;
  budget?: number;
  save?: boolean;
  /** Also run the conversation a third time with relevant loading (a prototype): the always-on lessons at the start,
   *  then only the lessons each message matches. Costs a third as much again. */
  relevant?: { stack: string[]; projectId: string | null; coreDigest: string; coreIds: string[] };
};

/**
 * Runs a conversation twice at once, with and without the lessons. Each side is ONE `claude` process that is
 * given the next message only after it has answered the last, so the model sees a real conversation and the
 * cache behaves as it would in a session. Same safety as a single test: text-only, no saved session, the real
 * harness hooks switched off, an empty throwaway folder, a spending cap.
 */
export class ConversationRunner {
  active: Active | null = null;

  constructor(public readonly store: ConversationStore) {}

  available(): string | null {
    return findClaude(getConfig().claude || undefined);
  }

  async start(input: ConversationInput): Promise<string> {
    const prompts = parseTurns(input.prompts);
    const budget = input.budget ?? DEFAULT_BUDGET;
    if (input.model && !MODEL.test(input.model)) throw new HttpError(400, "that does not look like a model name");
    if (typeof budget !== "number" || !(budget >= 0.01 && budget <= 5)) throw new HttpError(400, "the spending cap must be between $0.01 and $5 for each side");
    if (!input.digest) throw new HttpError(400, "there are no lessons to add, so there is nothing to compare. Pick a project or stack that has approved lessons.");
    const claude = this.available();
    if (!claude) throw new HttpError(409, "the `claude` command was not found. Install Claude Code, or set DASHBOARD_CLAUDE.");
    if (this.active && this.active.conv.status === "running") throw new HttpError(409, "a conversation is already running; wait for it or cancel it");

    const conv: Conversation = {
      id: `c_${randomBytes(4).toString("hex")}`,
      created: nowIso(),
      status: "running",
      saved: input.save !== false,
      prompts,
      model: input.model ?? "",
      budget_usd: budget,
      digest: input.digest,
      lesson_ids: input.lessonIds ?? [],
      trial_ids: input.trialIds ?? [],
      stack: input.stack ?? [],
      project_id: input.projectId ?? null,
      with: blankSide(),
      without: blankSide(),
      ...(input.relevant ? { relevant: blankSide(), relevant_trace: { core_ids: input.relevant.coreIds, added: [] } } : {}),
    };
    const active: Active = { conv, procs: new Set(), cancelled: false, relevant: input.relevant };
    this.active = active;
    await this.store.save(conv);
    // Nothing here may reject unhandled: in a long-lived server that can take the whole process down.
    const settle = (side: Arm) =>
      this.runSide(active, side, claude).catch((e: unknown) => {
        const rec = conv[side] as ConvSide;
        rec.status = "error";
        rec.error = `could not run this side: ${e instanceof Error ? e.message : String(e)}`.slice(0, 500);
      });
    void Promise.all([settle("with"), settle("without"), ...(input.relevant ? [settle("relevant")] : [])])
      .then(async () => {
        conv.status = active.cancelled ? "cancelled" : "done";
        await this.store.save(conv).catch(() => undefined);
      })
      .catch(() => undefined);
    return conv.id;
  }

  private async runSide(active: Active, side: Arm, claude: string): Promise<void> {
    const { conv } = active;
    const rec = conv[side] as ConvSide;
    rec.status = "running";
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "harness-dash-"));
    const digest = side === "with" ? conv.digest : side === "relevant" ? active.relevant?.coreDigest || undefined : undefined;
    const args = buildConversationArgs({ digest, model: conv.model || undefined, budget: conv.budget_usd });
    const inContext = [...(active.relevant?.coreIds ?? [])]; // what a relevant-loading session already has, so none is added twice
    const total = conv.prompts.length;
    const timeoutMs = getConfig().timeoutMs;
    try {
      // cancelled before this side got going (so there was no process to kill): do not start one
      if (active.cancelled) {
        rec.status = "cancelled";
        rec.error = "cancelled";
        return;
      }
      await new Promise<void>((resolve) => {
        let settled = false;
        let buf = "";
        let err = "";
        let timedOut = false;
        let sentAt = 0;
        let previous = 0; // the session's cost after the last turn: claude reports it cumulatively
        let timer: ReturnType<typeof setTimeout> | undefined;
        const done = () => {
          if (!settled) {
            settled = true;
            resolve();
          }
        };
        const child = spawn(claude, args, { cwd: dir, env: { ...childEnv(), DASHBOARD_ARM: side }, stdio: ["pipe", "pipe", "pipe"], detached: true });
        active.procs.add(child);
        child.stdin.on("error", () => undefined);

        // each message gets its own time allowance
        const send = async () => {
          const at = rec.turns.length;
          let text = conv.prompts[at];
          if (side === "relevant" && active.relevant && conv.relevant_trace) {
            // the harness's own plan says which lessons THIS message matches (never one the session already has)
            const r = active.relevant;
            try {
              const plan = await runBridge<RelevantPlan>("relevant", { args: ["--stack", r.stack.join(","), "--project", r.projectId ?? "", "--already", inContext.join(",")], stdin: text });
              conv.relevant_trace.added[at] = plan.added.map((a) => a.id);
              inContext.push(...plan.added.map((a) => a.id));
              if (plan.text) text = `<harness-lessons>\n${plan.text}\n</harness-lessons>\n\n${text}`;
            } catch {
              conv.relevant_trace.added[at] = []; // a failed lookup means no lessons for this message, never a failed run
            }
          }
          if (settled || active.cancelled) return;
          sentAt = Date.now();
          clearTimeout(timer);
          timer = setTimeout(() => {
            timedOut = true;
            killGroup(child);
          }, timeoutMs);
          child.stdin.write(userLine(text));
        };

        const onResult = (r: StreamResult) => {
          clearTimeout(timer);
          if (r.is_error) {
            rec.status = "error";
            rec.error = `stopped at message ${rec.turns.length + 1} of ${total}: ${r.detail}`.slice(0, 2000);
            killGroup(child);
            return;
          }
          const cumulative = r.cumulative_cost_usd;
          const cost = cumulative === null ? null : Math.max(0, round8(cumulative - previous));
          if (cumulative !== null) previous = cumulative;
          rec.turns.push({
            text: r.text,
            duration_s: Math.round((Date.now() - sentAt) / 100) / 10,
            cost_usd: cost,
            cumulative_cost_usd: cumulative,
            output_tokens: r.output_tokens,
            input_tokens: r.input_tokens,
            cache_write_tokens: r.cache_write_tokens,
            cache_read_tokens: r.cache_read_tokens,
          });
          if (rec.turns.length >= total) child.stdin.end();
          else void send();
        };

        child.stdout.on("data", (d: Buffer) => {
          buf += d.toString("utf8");
          let i: number;
          while ((i = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, i);
            buf = buf.slice(i + 1);
            const r = line.trim() ? parseStreamLine(line) : null;
            if (r) onResult(r);
          }
          if (buf.length > MAX_CAPTURE) buf = ""; // a line that never ends is not an answer
        });
        child.stderr.on("data", (d: Buffer) => {
          if (err.length < MAX_CAPTURE) err += d.toString("utf8");
        });
        child.on("error", (e) => {
          clearTimeout(timer);
          rec.status = "error";
          rec.error = `could not start claude: ${e.message}`;
          done();
        });
        child.on("close", (code) => {
          clearTimeout(timer);
          rec.returncode = code;
          const n = rec.turns.length;
          if (active.cancelled) {
            rec.status = "cancelled";
            rec.error = "cancelled";
          } else if (timedOut) {
            rec.status = "timeout";
            rec.error = `no answer to message ${n + 1} within ${Math.round(timeoutMs / 1000)} seconds`;
          } else if (rec.status === "error") {
            /* the message set when claude reported the error is kept */
          } else if (n >= total) {
            rec.status = "done";
          } else {
            rec.status = "error";
            rec.error = (err.trim() || `claude stopped after ${n} of ${total} messages (exit code ${code})`).slice(0, 2000);
          }
          done();
        });
        void send();
      });
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }

  cancel(id: string): boolean {
    const a = this.active;
    if (!a || a.conv.id !== id || a.conv.status !== "running") return false;
    a.cancelled = true;
    for (const p of a.procs) killGroup(p);
    return true;
  }
}

const globalState = globalThis as unknown as { __harnessConversations?: ConversationRunner };

/** One runner per server process (it must outlive a single request). */
export function getConversationRunner(): ConversationRunner {
  globalState.__harnessConversations ??= new ConversationRunner(new ConversationStore(getConfig().conversationsDir));
  return globalState.__harnessConversations;
}

/** For tests: stop anything running and start fresh with the current settings. */
export function resetConversationRunner(): void {
  const r = globalState.__harnessConversations;
  if (r?.active && r.active.conv.status === "running") r.cancel(r.active.conv.id);
  globalState.__harnessConversations = undefined;
}
