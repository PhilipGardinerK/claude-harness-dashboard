import fs from "node:fs/promises";
import path from "node:path";
import type { Conversation, ConversationSummary, Run, RunSummary } from "@/lib/types";
import { CONV_ID, RUN_ID } from "@/lib/validate";
import { summarizeConversation } from "@/lib/conversation-stats";

const costOf = (run: Run): number | null => {
  const vals = [run.with?.cost_usd, run.without?.cost_usd].filter((v): v is number => typeof v === "number");
  return vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) * 1e4) / 1e4 : null;
};

export function summarize(run: Run): RunSummary {
  return {
    id: run.id,
    created: run.created,
    status: run.status,
    prompt: (run.prompt ?? "").slice(0, 140),
    rating: run.rating ?? null,
    lessons: (run.lesson_ids ?? []).length,
    saved: Boolean(run.saved),
    cost_usd: costOf(run),
  };
}

type Record_ = { id: string; created: string; saved: boolean };

/** Saved records, one JSON file each, in the dashboard's own folder (never in ~/.harness). */
export class RecordStore<T extends Record_, S extends { created: string }> {
  private mem = new Map<string, T>();

  constructor(
    public readonly dir: string,
    private readonly idPattern: RegExp,
    private readonly summary: (r: T) => S,
  ) {}

  private file(id: string): string {
    return path.join(this.dir, `${id}.json`);
  }

  async save(rec: T): Promise<void> {
    this.mem.set(rec.id, rec);
    if (!rec.saved) return;
    await fs.mkdir(this.dir, { recursive: true, mode: 0o700 });
    const tmp = `${this.file(rec.id)}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(rec, null, 2), { mode: 0o600 });
    await fs.rename(tmp, this.file(rec.id));
  }

  async get(id: string): Promise<T | null> {
    if (!this.idPattern.test(id ?? "")) return null;
    const live = this.mem.get(id);
    if (live) return live;
    try {
      const data = JSON.parse(await fs.readFile(this.file(id), "utf8"));
      return data && typeof data === "object" ? (data as T) : null;
    } catch {
      return null;
    }
  }

  async delete(id: string): Promise<boolean> {
    if (!this.idPattern.test(id ?? "")) return false;
    const existed = this.mem.delete(id);
    try {
      await fs.unlink(this.file(id));
      return true;
    } catch {
      return existed;
    }
  }

  /** Every full record (saved ones from disk, plus any still in memory), newest first. */
  async all(): Promise<T[]> {
    const all = new Map<string, T>();
    try {
      for (const name of await fs.readdir(this.dir)) {
        if (!name.endsWith(".json") || !this.idPattern.test(name.slice(0, -5))) continue;
        try {
          const r = JSON.parse(await fs.readFile(path.join(this.dir, name), "utf8")) as T;
          if (r && this.idPattern.test(String(r.id))) all.set(r.id, r);
        } catch {
          /* a damaged file is skipped */
        }
      }
    } catch {
      /* no folder yet */
    }
    for (const [id, r] of this.mem) all.set(id, r);
    return [...all.values()].sort((a, b) => b.created.localeCompare(a.created));
  }

  async list(): Promise<S[]> {
    return (await this.all()).map(this.summary);
  }
}

export class RunStore extends RecordStore<Run, RunSummary> {
  constructor(dir: string) {
    super(dir, RUN_ID, summarize);
  }
}

export class ConversationStore extends RecordStore<Conversation, ConversationSummary> {
  constructor(dir: string) {
    super(dir, CONV_ID, summarizeConversation);
  }
}
