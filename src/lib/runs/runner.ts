import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { getConfig } from "@/lib/config";
import { buildArgs, childEnv, findClaude, parseOutput } from "@/lib/runs/claude";
import { RunStore } from "@/lib/runs/store";
import type { Rating, Run, RunSide } from "@/lib/types";
import { DEFAULT_BUDGET, HttpError, MAX_PROMPT, MODEL } from "@/lib/validate";

const RATINGS: Rating[] = ["with", "without", "same"];
const MAX_CAPTURE = 4 * 1024 * 1024;

const blankSide = (): RunSide => ({ status: "pending", text: "", error: "", duration_s: null, cost_usd: null, turns: null, tokens: null, returncode: null });
const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");

type Active = { run: Run; procs: Set<ChildProcess>; cancelled: boolean };

export type StartInput = {
  prompt: string;
  digest: string;
  lessonIds?: string[];
  trialIds?: string[];
  stack?: string[];
  projectId?: string | null;
  model?: string | null;
  budget?: number;
  save?: boolean;
};

export function killGroup(child: ChildProcess) {
  if (!child.pid) return;
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    /* already gone */
  }
  setTimeout(() => {
    try {
      process.kill(-child.pid!, "SIGKILL");
    } catch {
      /* already gone */
    }
  }, 3000).unref();
}

/** Starts the two runs together, tracks them, and lets one batch be cancelled. */
export class Runner {
  active: Active | null = null;

  constructor(public readonly store: RunStore) {}

  available(): string | null {
    return findClaude(getConfig().claude || undefined);
  }

  async start(input: StartInput): Promise<string> {
    const prompt = (input.prompt ?? "").trim();
    const budget = input.budget ?? DEFAULT_BUDGET;
    if (!prompt) throw new HttpError(400, "write a prompt first");
    if (prompt.length > MAX_PROMPT) throw new HttpError(400, `the prompt is too long (at most ${MAX_PROMPT} characters)`);
    if (input.model && !MODEL.test(input.model)) throw new HttpError(400, "that does not look like a model name");
    if (typeof budget !== "number" || !(budget >= 0.01 && budget <= 5)) throw new HttpError(400, "the spending cap must be between $0.01 and $5 per run");
    if (!input.digest) {
      throw new HttpError(400, "there are no lessons to add, so there is nothing to compare. Pick a project or stack that has approved lessons.");
    }
    const claude = this.available();
    if (!claude) throw new HttpError(409, "the `claude` command was not found. Install Claude Code, or set DASHBOARD_CLAUDE.");
    if (this.active && this.active.run.status === "running") throw new HttpError(409, "a comparison is already running; wait for it or cancel it");

    const run: Run = {
      id: `r_${randomBytes(4).toString("hex")}`,
      created: nowIso(),
      status: "running",
      saved: input.save !== false,
      prompt,
      model: input.model ?? "",
      budget_usd: budget,
      digest: input.digest,
      lesson_ids: input.lessonIds ?? [],
      trial_ids: input.trialIds ?? [],
      stack: input.stack ?? [],
      project_id: input.projectId ?? null,
      with: blankSide(),
      without: blankSide(),
      rating: null,
      note: "",
    };
    const active: Active = { run, procs: new Set(), cancelled: false };
    this.active = active;
    await this.store.save(run);
    // Nothing here may reject unhandled: in a long-lived server that can take the whole process down.
    const settle = (side: "with" | "without") =>
      this.runSide(active, side, claude).catch((e: unknown) => {
        run[side].status = "error";
        run[side].error = `could not run this side: ${e instanceof Error ? e.message : String(e)}`.slice(0, 500);
      });
    void Promise.all([settle("with"), settle("without")])
      .then(async () => {
        run.status = active.cancelled ? "cancelled" : "done";
        await this.store.save(run).catch(() => undefined); // e.g. the runs folder was deleted: the answer is still in memory
      })
      .catch(() => undefined);
    return run.id;
  }

  private async runSide(active: Active, side: "with" | "without", claude: string): Promise<void> {
    const { run } = active;
    const rec = run[side];
    rec.status = "running";
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "harness-dash-"));
    const args = buildArgs({ digest: side === "with" ? run.digest : undefined, model: run.model || undefined, budget: run.budget_usd });
    const began = Date.now();
    const timeoutMs = getConfig().timeoutMs;
    try {
      await new Promise<void>((resolve) => {
        let settled = false;
        let out = "";
        let err = "";
        let timedOut = false;
        const done = () => {
          if (!settled) {
            settled = true;
            resolve();
          }
        };
        const child = spawn(claude, args, { cwd: dir, env: childEnv(), stdio: ["pipe", "pipe", "pipe"], detached: true });
        active.procs.add(child);
        const timer = setTimeout(() => {
          timedOut = true;
          killGroup(child);
        }, timeoutMs);
        child.stdout.on("data", (d: Buffer) => {
          if (out.length < MAX_CAPTURE) out += d.toString("utf8");
        });
        child.stderr.on("data", (d: Buffer) => {
          if (err.length < MAX_CAPTURE) err += d.toString("utf8");
        });
        child.stdin.on("error", () => undefined);
        child.on("error", (e) => {
          clearTimeout(timer);
          rec.status = "error";
          rec.error = `could not start claude: ${e.message}`;
          done();
        });
        child.on("close", (code) => {
          clearTimeout(timer);
          rec.returncode = code;
          if (active.cancelled) {
            rec.status = "cancelled";
            rec.error = "cancelled";
          } else if (timedOut) {
            rec.status = "timeout";
            rec.error = `no answer within ${Math.round(timeoutMs / 1000)} seconds`;
          } else {
            const parsed = parseOutput(out);
            rec.text = parsed.text;
            rec.cost_usd = parsed.cost_usd;
            rec.turns = parsed.turns;
            rec.tokens = parsed.tokens;
            if (code !== 0 || parsed.is_error) {
              rec.status = "error";
              rec.error = (parsed.detail || err.trim() || `claude exited with code ${code}`).slice(0, 2000);
            } else {
              rec.status = "done";
            }
          }
          done();
        });
        child.stdin.end(run.prompt);
      });
    } finally {
      rec.duration_s = Math.round((Date.now() - began) / 100) / 10;
      await fs.rm(dir, { recursive: true, force: true });
    }
  }

  cancel(id: string): boolean {
    const a = this.active;
    if (!a || a.run.id !== id || a.run.status !== "running") return false;
    a.cancelled = true;
    for (const p of a.procs) killGroup(p);
    return true;
  }

  async rate(id: string, rating: unknown, note = ""): Promise<boolean> {
    const run = await this.store.get(id);
    if (!run) return false;
    if (rating !== null && !RATINGS.includes(rating as Rating)) throw new HttpError(400, `rating must be one of: ${RATINGS.join(", ")}`);
    run.rating = rating as Rating | null;
    run.note = String(note ?? "").slice(0, 1000);
    await this.store.save(run);
    return true;
  }
}

const globalState = globalThis as unknown as { __harnessRunner?: Runner };

/** One runner per server process (it must outlive a single request). */
export function getRunner(): Runner {
  globalState.__harnessRunner ??= new Runner(new RunStore(getConfig().runsDir));
  return globalState.__harnessRunner;
}

/** For tests: stop anything running and start fresh with the current settings. */
export function resetRunner(): void {
  const r = globalState.__harnessRunner;
  if (r?.active && r.active.run.status === "running") r.cancel(r.active.run.id);
  globalState.__harnessRunner = undefined;
}
