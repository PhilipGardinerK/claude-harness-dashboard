import fs from "node:fs";
import path from "node:path";

/**
 * How a test run calls Claude Code. What the harness changes about a session is the lessons text it
 * injects, so the two runs are identical except for that text:
 *
 *   without harness   the prompt alone
 *   with harness      the same prompt, plus the lessons the harness would inject, added to the system prompt
 *
 * Both run text-only (no tools), without saving a session, under a spending cap, with the real harness
 * hooks switched off (HARNESS_KILL=1), so nothing is injected by the harness itself or written to ~/.harness.
 */
function isExecutable(p: string): boolean {
  try {
    fs.accessSync(p, fs.constants.X_OK);
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

export function findClaude(explicit?: string): string | null {
  if (explicit) return isExecutable(explicit) ? explicit : null;
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, "claude");
    if (isExecutable(candidate)) return candidate;
  }
  return null;
}

/** Arguments after the executable. The prompt is never an argument: it goes in on stdin. */
export function buildArgs(opts: { digest?: string; model?: string; budget: number }): string[] {
  const args = ["-p", "--output-format", "json", "--tools", "", "--no-session-persistence", "--max-budget-usd", opts.budget.toFixed(2)];
  if (opts.model) args.push("--model", opts.model);
  if (opts.digest) args.push("--append-system-prompt", opts.digest);
  return args;
}

/** Your environment, with the harness switched off for the run and none of its other settings inherited. */
export function childEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env = {} as NodeJS.ProcessEnv;
  for (const [k, v] of Object.entries(base)) {
    if (!k.startsWith("HARNESS_")) env[k] = v;
  }
  env.HARNESS_KILL = "1";
  return env;
}

export type Parsed = {
  text: string;
  cost_usd: number | null;
  turns: number | null;
  tokens: { input: number | null; output: number | null } | null;
  is_error: boolean;
  detail: string;
};

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Pull the answer and the numbers out of `claude -p --output-format json`. Tolerant of its shape. */
export function parseOutput(stdout: string | null | undefined): Parsed {
  const out: Parsed = { text: "", cost_usd: null, turns: null, tokens: null, is_error: false, detail: "" };
  const raw = (stdout ?? "").trim();
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    out.text = raw;
    return out;
  }
  if (Array.isArray(data)) {
    data = [...data].reverse().find((d) => d && typeof d === "object" && (d as { type?: unknown }).type === "result") ?? {};
  }
  if (!data || typeof data !== "object") {
    out.text = raw;
    return out;
  }
  const d = data as Record<string, unknown>;
  out.text = typeof d.result === "string" ? d.result : "";
  out.cost_usd = num(d.total_cost_usd ?? d.cost_usd);
  out.turns = num(d.num_turns);
  const usage = d.usage;
  if (usage && typeof usage === "object") {
    const u = usage as Record<string, unknown>;
    out.tokens = { input: num(u.input_tokens), output: num(u.output_tokens) };
  }
  out.is_error = Boolean(d.is_error) || String(d.subtype ?? "").startsWith("error");
  if (out.is_error) out.detail = out.text || String(d.subtype ?? "");
  return out;
}

/** A conversation: one `claude` process per side, fed one message at a time, still text-only and unsaved. */
export function buildConversationArgs(opts: { digest?: string; model?: string; budget: number }): string[] {
  const args = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--tools", "", "--no-session-persistence", "--max-budget-usd", opts.budget.toFixed(2)];
  if (opts.model) args.push("--model", opts.model);
  if (opts.digest) args.push("--append-system-prompt", opts.digest);
  return args;
}

/** One user message in the stream-json input format. */
export const userLine = (text: string): string => JSON.stringify({ type: "user", message: { role: "user", content: text } }) + "\n";

export type StreamResult = {
  text: string;
  /** Cost of the whole session so far (claude reports it cumulatively). */
  cumulative_cost_usd: number | null;
  output_tokens: number | null;
  input_tokens: number | null;
  cache_write_tokens: number | null;
  cache_read_tokens: number | null;
  is_error: boolean;
  detail: string;
};

/** The "result" line that ends each turn of a stream-json session; anything else (init, partial text, noise) is ignored. */
export function parseStreamLine(line: string): StreamResult | null {
  let d: unknown;
  try {
    d = JSON.parse(line);
  } catch {
    return null;
  }
  if (!d || typeof d !== "object" || (d as { type?: unknown }).type !== "result") return null;
  const r = d as Record<string, unknown>;
  const u = r.usage && typeof r.usage === "object" ? (r.usage as Record<string, unknown>) : {};
  const text = typeof r.result === "string" ? r.result : "";
  const is_error = Boolean(r.is_error) || String(r.subtype ?? "").startsWith("error");
  return {
    text,
    cumulative_cost_usd: num(r.total_cost_usd ?? r.cost_usd),
    output_tokens: num(u.output_tokens),
    input_tokens: num(u.input_tokens),
    cache_write_tokens: num(u.cache_creation_input_tokens),
    cache_read_tokens: num(u.cache_read_input_tokens),
    is_error,
    detail: is_error ? text || String(r.subtype ?? "error") : "",
  };
}
